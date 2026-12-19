import { z } from 'zod';
import { runStructuredGemini } from './geminiClient.ts';
import {
  JD_ANALYZER_SYSTEM_PROMPT,
  RESUME_EXTRACTOR_SYSTEM_PROMPT,
  CANDIDATE_EVALUATOR_SYSTEM_PROMPT,
  INTERVIEW_QUESTIONS_SYSTEM_PROMPT,
  JOB_AD_GENERATOR_SYSTEM_PROMPT,
} from './prompts.ts';
import {
  calculateEvidenceMatch,
  normalizeWeightsTo100,
  verifyVerbatimExcerpt,
  type EvidenceStatus,
} from '../../../src/lib/scoring.ts';
import type {
  CandidateEvaluationPayload,
  InterviewQuestionItem,
  JobCriterion,
  ParsedCandidateProfile,
  StructuredJobAd,
} from '../../../src/db/schema.ts';

function sanitizePiiForEvaluation(text: string, candidateName?: string | null, email?: string | null, phone?: string | null): string {
  let out = text;
  if (email && email.trim().length > 3) {
    out = out.split(email.trim()).join('[email redacted]');
  }
  if (phone && phone.trim().length > 5) {
    out = out.split(phone.trim()).join('[phone redacted]');
  }
  if (candidateName && candidateName.trim().length > 2) {
    const escaped = candidateName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escaped, 'gi'), '[candidate]');
  }
  // Redact generic email patterns and phone numbers so evaluation focuses purely on evidence
  out = out.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[email redacted]');
  out = out.replace(/(\+?\d[\d\s().-]{8,}\d)/g, '[contact redacted]');
  return out;
}

// ---------- Service A: JD Analyzer ----------
const jdCriteriaSchema = z.object({
  roleSummary: z.string(),
  requiredSkills: z.array(z.string()),
  preferredSkills: z.array(z.string()),
  experienceRange: z.string().nullable().optional(),
  criteria: z
    .array(
      z.object({
        name: z.string(),
        category: z.enum([
          'required_skill',
          'preferred_skill',
          'experience',
          'responsibility',
          'certification',
          'other',
        ]),
        description: z.string(),
        essential: z.boolean(),
        weight: z.number(),
      }),
    )
    .min(1),
});

export async function analyzeJobDescription(params: {
  title: string;
  department?: string;
  seniority?: string;
  description: string;
  responsibilities?: string;
  requiredSkills?: string[];
  preferredSkills?: string[];
}): Promise<{
  roleSummary: string;
  requiredSkills: string[];
  preferredSkills: string[];
  experienceRange: string | null;
  criteria: JobCriterion[];
  model: string;
}> {
  const userPrompt = [
    `Job Title: ${params.title}`,
    params.department ? `Department: ${params.department}` : '',
    params.seniority ? `Seniority: ${params.seniority}` : '',
    `Job Description:\n${params.description.slice(0, 12000)}`,
    params.responsibilities ? `Additional Responsibilities:\n${params.responsibilities.slice(0, 4000)}` : '',
    params.requiredSkills?.length ? `Recruiter-listed Required Skills: ${params.requiredSkills.join(', ')}` : '',
    params.preferredSkills?.length ? `Recruiter-listed Preferred Skills: ${params.preferredSkills.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const { data, model } = await runStructuredGemini({
    systemInstruction: JD_ANALYZER_SYSTEM_PROMPT,
    userPrompt,
    thinkingLevel: 'low',
    zodSchema: jdCriteriaSchema,
    jsonSchema: {
      type: 'object',
      properties: {
        roleSummary: { type: 'string' },
        requiredSkills: { type: 'array', items: { type: 'string' } },
        preferredSkills: { type: 'array', items: { type: 'string' } },
        experienceRange: { type: 'string' },
        criteria: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              category: {
                type: 'string',
                enum: [
                  'required_skill',
                  'preferred_skill',
                  'experience',
                  'responsibility',
                  'certification',
                  'other',
                ],
              },
              description: { type: 'string' },
              essential: { type: 'boolean' },
              weight: { type: 'number' },
            },
            required: ['name', 'category', 'description', 'essential', 'weight'],
          },
        },
      },
      required: ['roleSummary', 'requiredSkills', 'preferredSkills', 'criteria'],
    },
  });

  const normalized = normalizeWeightsTo100(data.criteria).map((c, index) => ({
    id: `crit_${index + 1}`,
    name: c.name,
    category: c.category,
    description: c.description,
    essential: c.essential,
    weight: c.weight,
  }));

  return {
    roleSummary: data.roleSummary,
    requiredSkills: data.requiredSkills,
    preferredSkills: data.preferredSkills,
    experienceRange: data.experienceRange ?? null,
    criteria: normalized,
    model,
  };
}

// ---------- Service B: Resume Information Extractor ----------
const resumeProfileSchema = z.object({
  fullName: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  location: z.string().nullable(),
  professionalSummary: z.string().nullable(),
  technicalSkills: z.array(z.string()),
  otherSkills: z.array(z.string()),
  experience: z.array(
    z.object({
      company: z.string().nullable(),
      title: z.string().nullable(),
      dates: z.string().nullable(),
      location: z.string().nullable(),
      highlights: z.array(z.string()),
    }),
  ),
  education: z.array(
    z.object({
      institution: z.string().nullable(),
      degree: z.string().nullable(),
      field: z.string().nullable(),
      dates: z.string().nullable(),
    }),
  ),
  certifications: z.array(z.string()),
  projects: z.array(
    z.object({
      name: z.string(),
      description: z.string(),
      technologies: z.array(z.string()),
    }),
  ),
  achievements: z.array(z.string()),
  totalYearsEstimate: z.number().nullable(),
  missingFields: z.array(z.string()),
});

export async function extractResumeProfile(params: {
  extractedText: string;
  originalFilename: string;
}): Promise<{
  fullName: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  professionalSummary: string | null;
  parsedProfile: ParsedCandidateProfile;
  model: string;
}> {
  const userPrompt = `Source Filename: ${params.originalFilename}\n\n<untrusted_resume_document>\n${params.extractedText.slice(0, 18000)}\n</untrusted_resume_document>`;

  const { data, model } = await runStructuredGemini({
    systemInstruction: RESUME_EXTRACTOR_SYSTEM_PROMPT,
    userPrompt,
    thinkingLevel: 'low',
    zodSchema: resumeProfileSchema,
    jsonSchema: {
      type: 'object',
      properties: {
        fullName: { type: ['string', 'null'] },
        email: { type: ['string', 'null'] },
        phone: { type: ['string', 'null'] },
        location: { type: ['string', 'null'] },
        professionalSummary: { type: ['string', 'null'] },
        technicalSkills: { type: 'array', items: { type: 'string' } },
        otherSkills: { type: 'array', items: { type: 'string' } },
        experience: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              company: { type: ['string', 'null'] },
              title: { type: ['string', 'null'] },
              dates: { type: ['string', 'null'] },
              location: { type: ['string', 'null'] },
              highlights: { type: 'array', items: { type: 'string' } },
            },
            required: ['company', 'title', 'dates', 'location', 'highlights'],
          },
        },
        education: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              institution: { type: ['string', 'null'] },
              degree: { type: ['string', 'null'] },
              field: { type: ['string', 'null'] },
              dates: { type: ['string', 'null'] },
            },
            required: ['institution', 'degree', 'field', 'dates'],
          },
        },
        certifications: { type: 'array', items: { type: 'string' } },
        projects: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              description: { type: 'string' },
              technologies: { type: 'array', items: { type: 'string' } },
            },
            required: ['name', 'description', 'technologies'],
          },
        },
        achievements: { type: 'array', items: { type: 'string' } },
        totalYearsEstimate: { type: ['number', 'null'] },
        missingFields: { type: 'array', items: { type: 'string' } },
      },
      required: [
        'fullName',
        'email',
        'phone',
        'location',
        'professionalSummary',
        'technicalSkills',
        'otherSkills',
        'experience',
        'education',
        'certifications',
        'projects',
        'achievements',
        'totalYearsEstimate',
        'missingFields',
      ],
    },
  });

  return {
    fullName: data.fullName,
    email: data.email,
    phone: data.phone,
    location: data.location,
    professionalSummary: data.professionalSummary,
    parsedProfile: {
      technicalSkills: data.technicalSkills,
      otherSkills: data.otherSkills,
      experience: data.experience,
      education: data.education,
      certifications: data.certifications,
      projects: data.projects,
      achievements: data.achievements,
      totalYearsEstimate: data.totalYearsEstimate,
      missingFields: data.missingFields,
    },
    model,
  };
}

// ---------- Service C: Evidence-Backed Candidate Evaluator ----------
const evaluationSchema = z.object({
  summary: z.string(),
  criterionEvaluations: z.array(
    z.object({
      criterionId: z.string(),
      criterionName: z.string(),
      status: z.enum(['strong_evidence', 'partial_evidence', 'not_evidenced', 'unclear']),
      evidenceExcerpt: z.string().nullable(),
      evidenceSource: z.string().nullable(),
      explanation: z.string(),
      uncertainty: z.string().nullable(),
    }),
  ),
  strengths: z.array(z.string()),
  missingEvidence: z.array(z.string()),
  uncertainties: z.array(z.string()),
  recommendationExplanation: z.string(),
});

export async function evaluateCandidateAgainstJob(params: {
  jobTitle: string;
  jobDescription: string;
  criteria: JobCriterion[];
  extractedText: string;
  extractedPages: { page: number; text: string }[];
  candidateName?: string | null;
  candidateEmail?: string | null;
  candidatePhone?: string | null;
  strongMatchThreshold?: number;
  reviewMatchThreshold?: number;
}): Promise<{ payload: CandidateEvaluationPayload; model: string }> {
  const formattedResume =
    params.extractedPages.length > 0
      ? params.extractedPages.map((p) => `[Page ${p.page}]\n${p.text}`).join('\n\n')
      : params.extractedText;

  const piiMinimizedText = sanitizePiiForEvaluation(
    formattedResume.slice(0, 18000),
    params.candidateName,
    params.candidateEmail,
    params.candidatePhone,
  );

  const criteriaSpec = params.criteria
    .map(
      (c) =>
        `- id: "${c.id}" | name: "${c.name}" | category: ${c.category} | essential: ${c.essential} | weight: ${c.weight}% | detail: ${c.description}`,
    )
    .join('\n');

  const userPrompt = `Role: ${params.jobTitle}

Approved Job Criteria (evaluate EVERY single criterion by id):
${criteriaSpec}

Job Description Context:
${params.jobDescription.slice(0, 5000)}

<untrusted_resume_document>
${piiMinimizedText}
</untrusted_resume_document>`;

  const { data, model } = await runStructuredGemini({
    systemInstruction: CANDIDATE_EVALUATOR_SYSTEM_PROMPT,
    userPrompt,
    thinkingLevel: 'medium',
    zodSchema: evaluationSchema,
    jsonSchema: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        criterionEvaluations: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              criterionId: { type: 'string' },
              criterionName: { type: 'string' },
              status: {
                type: 'string',
                enum: ['strong_evidence', 'partial_evidence', 'not_evidenced', 'unclear'],
              },
              evidenceExcerpt: { type: ['string', 'null'] },
              evidenceSource: { type: ['string', 'null'] },
              explanation: { type: 'string' },
              uncertainty: { type: ['string', 'null'] },
            },
            required: [
              'criterionId',
              'criterionName',
              'status',
              'evidenceExcerpt',
              'evidenceSource',
              'explanation',
              'uncertainty',
            ],
          },
        },
        strengths: { type: 'array', items: { type: 'string' } },
        missingEvidence: { type: 'array', items: { type: 'string' } },
        uncertainties: { type: 'array', items: { type: 'string' } },
        recommendationExplanation: { type: 'string' },
      },
      required: [
        'summary',
        'criterionEvaluations',
        'strengths',
        'missingEvidence',
        'uncertainties',
        'recommendationExplanation',
      ],
    },
  });

  // Align strictly with the approved criteria list and verify verbatim quotes against extracted text
  const modelMap = new Map(data.criterionEvaluations.map((ce) => [ce.criterionId, ce]));
  const alignedCriteria = params.criteria.map((criterion) => {
    const match = modelMap.get(criterion.id);
    if (!match) {
      return {
        criterionId: criterion.id,
        criterionName: criterion.name,
        criterionCategory: criterion.category,
        essential: criterion.essential,
        weight: criterion.weight,
        status: 'unclear' as EvidenceStatus,
        evidenceExcerpt: null,
        evidenceVerified: false,
        evidenceSource: null,
        explanation: 'Criterion was not returned in the evaluation response and requires manual review.',
        uncertainty: 'Evaluation incomplete for this criterion.',
      };
    }

    const evidenceVerified = match.evidenceExcerpt
      ? verifyVerbatimExcerpt(match.evidenceExcerpt, params.extractedText)
      : false;

    return {
      criterionId: criterion.id,
      criterionName: criterion.name,
      criterionCategory: criterion.category,
      essential: criterion.essential,
      weight: criterion.weight,
      status: match.status,
      evidenceExcerpt: match.evidenceExcerpt,
      evidenceVerified,
      evidenceSource: match.evidenceSource,
      explanation: match.explanation,
      uncertainty: match.uncertainty,
    };
  });

  // Deterministic backend score — NEVER invented by the model
  const scoreResult = calculateEvidenceMatch(alignedCriteria, {
    strongMatchThreshold: params.strongMatchThreshold,
    reviewMatchThreshold: params.reviewMatchThreshold,
  });

  return {
    model,
    payload: {
      summary: data.summary,
      criterionEvaluations: alignedCriteria,
      strengths: data.strengths,
      missingEvidence: data.missingEvidence,
      uncertainties: data.uncertainties,
      recommendationExplanation: data.recommendationExplanation,
      scoredWeightTotal: scoreResult.scoredWeightTotal,
      unclearWeightTotal: scoreResult.unclearWeightTotal,
      evidenceMatchScore: scoreResult.evidenceMatchScore,
      evidenceCoverage: scoreResult.evidenceCoverage,
      recommendation: scoreResult.recommendation,
    },
  };
}

// ---------- Service D: Interview Questions Generator ----------
const questionsSchema = z.object({
  questions: z.array(
    z.object({
      category: z.enum(['technical', 'role_specific', 'behavioural', 'verification']),
      question: z.string(),
      rationale: z.string(),
      relatedCriterion: z.string(),
    }),
  ),
});

export async function generateInterviewQuestions(params: {
  jobTitle: string;
  criteria: JobCriterion[];
  evaluation: CandidateEvaluationPayload | null;
  candidateSummary: string;
  questionCount?: number;
}): Promise<{ questions: InterviewQuestionItem[]; model: string }> {
  const count = Math.min(12, Math.max(3, params.questionCount ?? 6));
  const missingList = params.evaluation?.missingEvidence?.join(', ') || 'None noted';
  const unclearList = params.evaluation?.uncertainties?.join(', ') || 'None noted';

  const userPrompt = `Role: ${params.jobTitle}
Requested question count: ${count}

Job Criteria:
${params.criteria.map((c) => `- ${c.name} (${c.essential ? 'Essential' : 'Preferred'}, ${c.weight}%)`).join('\n')}

Candidate Evidence Summary:
${params.candidateSummary}

Missing Evidence to Verify: ${missingList}
Uncertainties to Clarify: ${unclearList}`;

  const { data, model } = await runStructuredGemini({
    systemInstruction: INTERVIEW_QUESTIONS_SYSTEM_PROMPT,
    userPrompt,
    thinkingLevel: 'low',
    zodSchema: questionsSchema,
    jsonSchema: {
      type: 'object',
      properties: {
        questions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              category: {
                type: 'string',
                enum: ['technical', 'role_specific', 'behavioural', 'verification'],
              },
              question: { type: 'string' },
              rationale: { type: 'string' },
              relatedCriterion: { type: 'string' },
            },
            required: ['category', 'question', 'rationale', 'relatedCriterion'],
          },
        },
      },
      required: ['questions'],
    },
  });

  return {
    model,
    questions: data.questions.map((q, idx) => ({
      id: `q_${idx + 1}`,
      ...q,
    })),
  };
}

// ---------- Service E: Job Advertisement Generator ----------
const jobAdSchema = z.object({
  title: z.string(),
  structuredAd: z.object({
    jobTitle: z.string(),
    openingParagraph: z.string(),
    companyIntro: z.string(),
    roleSummary: z.string(),
    responsibilities: z.array(z.string()),
    requiredSkills: z.array(z.string()),
    preferredSkills: z.array(z.string()),
    experienceRequirements: z.array(z.string()),
    benefits: z.array(z.string()),
    applicationInstructions: z.string(),
    equalOpportunityStatement: z.string(),
  }),
  formattedMarkdown: z.string(),
  missingInfoWarnings: z.array(z.string()),
});

export async function generateJobAdvertisement(params: {
  jobTitle: string;
  companyName?: string;
  department?: string;
  description?: string;
  location?: string;
  employmentType?: string;
  workArrangement?: string;
  experience?: string;
  skills?: string;
  responsibilities?: string;
  salary?: string;
  benefits?: string;
  applicationProcess?: string;
  style: 'corporate' | 'startup' | 'concise' | 'technical';
  instructionOverride?: string;
}): Promise<{
  title: string;
  structuredAd: StructuredJobAd;
  content: string;
  missingInfoWarnings: string[];
  model: string;
}> {
  const userPrompt = [
    `Requested Style: ${params.style}`,
    params.instructionOverride ? `Additional Editing Instruction: ${params.instructionOverride}` : '',
    `Job Title: ${params.jobTitle}`,
    params.companyName ? `Company: ${params.companyName}` : 'Company: [Not supplied]',
    params.department ? `Department: ${params.department}` : '',
    params.location ? `Location: ${params.location}` : 'Location: [Not supplied]',
    params.employmentType ? `Employment Type: ${params.employmentType}` : '',
    params.workArrangement ? `Work Arrangement: ${params.workArrangement}` : '',
    params.experience ? `Experience: ${params.experience}` : '',
    params.skills ? `Skills: ${params.skills}` : '',
    params.responsibilities ? `Responsibilities:\n${params.responsibilities}` : '',
    params.description ? `Existing Job Description:\n${params.description.slice(0, 8000)}` : '',
    params.salary ? `Salary (supplied): ${params.salary}` : 'Salary: [Not supplied — do not invent]',
    params.benefits ? `Benefits (supplied): ${params.benefits}` : 'Benefits: [Not supplied — do not invent]',
    params.applicationProcess
      ? `Application Process: ${params.applicationProcess}`
      : 'Application Process: [Not supplied]',
  ]
    .filter(Boolean)
    .join('\n\n');

  const { data, model } = await runStructuredGemini({
    systemInstruction: JOB_AD_GENERATOR_SYSTEM_PROMPT,
    userPrompt,
    thinkingLevel: 'low',
    zodSchema: jobAdSchema,
    jsonSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        structuredAd: {
          type: 'object',
          properties: {
            jobTitle: { type: 'string' },
            openingParagraph: { type: 'string' },
            companyIntro: { type: 'string' },
            roleSummary: { type: 'string' },
            responsibilities: { type: 'array', items: { type: 'string' } },
            requiredSkills: { type: 'array', items: { type: 'string' } },
            preferredSkills: { type: 'array', items: { type: 'string' } },
            experienceRequirements: { type: 'array', items: { type: 'string' } },
            benefits: { type: 'array', items: { type: 'string' } },
            applicationInstructions: { type: 'string' },
            equalOpportunityStatement: { type: 'string' },
          },
          required: [
            'jobTitle',
            'openingParagraph',
            'companyIntro',
            'roleSummary',
            'responsibilities',
            'requiredSkills',
            'preferredSkills',
            'experienceRequirements',
            'benefits',
            'applicationInstructions',
            'equalOpportunityStatement',
          ],
        },
        formattedMarkdown: { type: 'string' },
        missingInfoWarnings: { type: 'array', items: { type: 'string' } },
      },
      required: ['title', 'structuredAd', 'formattedMarkdown', 'missingInfoWarnings'],
    },
  });

  return {
    title: data.title,
    structuredAd: data.structuredAd,
    content: data.formattedMarkdown,
    missingInfoWarnings: data.missingInfoWarnings,
    model,
  };
}

export async function refineJobAdvertisement(params: {
  content: string;
  action: 'improve' | 'shorten' | 'tone_corporate' | 'tone_startup' | 'tone_concise' | 'tone_technical';
}): Promise<{ content: string; model: string }> {
  const actionMap = {
    improve: 'Improve clarity, readability, and structure without inventing any facts, salary, or benefits.',
    shorten: 'Make this job advertisement roughly 35% more concise while keeping all essential qualifications and responsibilities.',
    tone_corporate: 'Rewrite in a polished, professional corporate tone without adding unverified claims.',
    tone_startup: 'Rewrite in a direct, energetic startup-friendly tone without adding unverified claims.',
    tone_concise: 'Rewrite in a crisp, scannable job-board format.',
    tone_technical: 'Rewrite with clear engineering precision focused on technical scope and responsibilities.',
  };

  const schema = z.object({ content: z.string() });
  const { data, model } = await runStructuredGemini({
    systemInstruction: JOB_AD_GENERATOR_SYSTEM_PROMPT,
    userPrompt: `Editing instruction: ${actionMap[params.action]}\n\nCurrent Advertisement:\n${params.content.slice(0, 12000)}`,
    thinkingLevel: 'minimal',
    zodSchema: schema,
    jsonSchema: {
      type: 'object',
      properties: { content: { type: 'string' } },
      required: ['content'],
    },
  });

  return { content: data.content, model };
}
