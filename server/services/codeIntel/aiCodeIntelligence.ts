import { z } from 'zod';
import { runStructuredGemini } from '../ai/geminiClient.ts';
import type {
  CodeDimensionAssessment,
  CodeEvidenceFinding,
  CodeUnderstandingEvaluation,
  CodeUnderstandingQuestion,
  HiddenStrengthItem,
  RecruitmentAuditPayload,
  StaticCodeMetrics,
} from '../../../src/db/schema.ts';
import type { AnalyzedSourceFile } from './staticAnalyzer.ts';

const DIMENSION_LIST = [
  'Readability & naming conventions',
  'Architecture & modularity',
  'Object-oriented programming principles',
  'Abstraction & separation of concerns',
  'Algorithmic problem-solving',
  'Time & space complexity',
  'Maintainability & code duplication',
  'Testing quality & edge-case coverage',
  'Error handling & reliability',
  'Security practices',
  'Documentation',
  'Performance considerations',
];

function buildBoundedCodeDigest(files: AnalyzedSourceFile[], maxChars = 48000): string {
  const parts: string[] = [];
  let used = 0;

  // Prioritize test files and main source files
  const sorted = [...files].sort((a, b) => {
    if (a.language === 'Java' && b.language !== 'Java') return -1;
    if (b.language === 'Java' && a.language !== 'Java') return 1;
    if (!a.isTest && b.isTest) return -1;
    if (a.isTest && !b.isTest) return 1;
    return b.lineCount - a.lineCount;
  });

  for (const f of sorted) {
    if (used >= maxChars) break;
    const numbered = f.content
      .split(/\r?\n/)
      .slice(0, 140)
      .map((line, i) => `${i + 1}: ${line}`)
      .join('\n');
    const block = `=== FILE: ${f.path} (${f.language}, ${f.lineCount} lines${f.isTest ? ', TEST' : ''}) ===\n${numbered}\n`;
    if (used + block.length > maxChars && parts.length > 0) {
      break;
    }
    parts.push(block.slice(0, maxChars - used));
    used += block.length;
  }

  return parts.join('\n');
}

function verifySnippetInFile(filePath: string, snippet: string, fileMap: Map<string, string>): boolean {
  const content = fileMap.get(filePath);
  if (!content) return false;
  if (!snippet || snippet.trim().length < 8) return true;
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const hay = norm(content);
  const firstMeaningful = snippet
    .split(/\r?\n/)
    .map((l) => l.replace(/^\d+:\s*/, '').trim())
    .find((l) => l.length >= 8);
  if (!firstMeaningful) return true;
  return hay.includes(norm(firstMeaningful).slice(0, 60));
}

// ---------- 1. Code Intelligence Report ----------
const codeReportZod = z.object({
  summary: z.string(),
  positiveSignals: z.array(z.string()),
  dimensions: z.array(
    z.object({
      dimension: z.string(),
      status: z.enum(['strong', 'moderate', 'needs_improvement', 'insufficient_evidence']),
      summary: z.string(),
      observedSignals: z.array(z.string()),
      factType: z.enum(['observed_fact', 'machine_interpretation', 'unverified_inference']),
    }),
  ),
  findings: z.array(
    z.object({
      category: z.enum([
        'strengths',
        'improvement_opportunities',
        'architecture',
        'problem_solving',
        'testing',
        'reliability',
        'security',
        'maintainability',
      ]),
      kind: z.enum(['strength', 'improvement', 'observation']),
      filePath: z.string(),
      lineRange: z.string(),
      snippet: z.string(),
      observedImplementation: z.string(),
      whyGoodOrProblematic: z.string(),
      engineeringPrinciple: z.string(),
      suggestedImprovement: z.string(),
      confidence: z.enum(['high', 'medium', 'low']),
      factType: z.enum(['observed_fact', 'machine_interpretation', 'unverified_inference']),
    }),
  ),
});

export async function generateCodeIntelligenceReport(params: {
  repoName: string;
  files: AnalyzedSourceFile[];
  staticMetrics: StaticCodeMetrics;
  jobContext?: string | null;
}): Promise<{
  summary: string;
  positiveSignals: string[];
  dimensions: CodeDimensionAssessment[];
  findings: CodeEvidenceFinding[];
  model: string;
}> {
  const fileMap = new Map(params.files.map((f) => [f.path, f.content]));
  const codeDigest = buildBoundedCodeDigest(params.files);
  const validPaths = params.files.map((f) => f.path);

  const systemInstruction = `You are a Principal Software Engineer writing an evidence-backed Code Intelligence Report for EasyHiring.
STRICT RULES:
1. Reference ONLY files and line numbers that ACTUALLY appear in the provided code digest. Never fabricate file paths, snippets, or line numbers.
2. Highlight POSITIVE engineering signals prominently alongside improvement opportunities.
3. Evaluate across all 12 core engineering dimensions: ${DIMENSION_LIST.join(', ')}.
4. When a dimension cannot be evaluated from the provided files, mark status as "insufficient_evidence".
5. NEVER use lines of code, commit count, repository stars, language popularity, or commit frequency as measures of talent.
6. Distinguish factType clearly: "observed_fact" (directly visible in code), "machine_interpretation" (design judgement), or "unverified_inference" (requires human interview follow-up).
7. For Java/Spring Boot repos, specifically inspect DI style, controller-service-repository layering, DTO/Entity separation, @Transactional, @Valid, exception handling, JUnit/Mockito tests, and SOLID principles.
8. Include findings across categories: strengths, improvement_opportunities, architecture, problem_solving, testing, reliability, security, maintainability.`;

  const userPrompt = [
    `Repository: ${params.repoName}`,
    params.jobContext ? `Target Role Context:\n${params.jobContext.slice(0, 1500)}` : '',
    `Deterministic Static Analysis Facts:\n${JSON.stringify(params.staticMetrics, null, 2)}`,
    `Valid File Paths:\n${validPaths.join('\n')}`,
    `Source Code Digest (secrets already redacted):\n${codeDigest}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const jsonSchema = {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      positiveSignals: { type: 'array', items: { type: 'string' } },
      dimensions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            dimension: { type: 'string' },
            status: { type: 'string', enum: ['strong', 'moderate', 'needs_improvement', 'insufficient_evidence'] },
            summary: { type: 'string' },
            observedSignals: { type: 'array', items: { type: 'string' } },
            factType: { type: 'string', enum: ['observed_fact', 'machine_interpretation', 'unverified_inference'] },
          },
          required: ['dimension', 'status', 'summary', 'observedSignals', 'factType'],
        },
      },
      findings: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            category: {
              type: 'string',
              enum: [
                'strengths',
                'improvement_opportunities',
                'architecture',
                'problem_solving',
                'testing',
                'reliability',
                'security',
                'maintainability',
              ],
            },
            kind: { type: 'string', enum: ['strength', 'improvement', 'observation'] },
            filePath: { type: 'string' },
            lineRange: { type: 'string' },
            snippet: { type: 'string' },
            observedImplementation: { type: 'string' },
            whyGoodOrProblematic: { type: 'string' },
            engineeringPrinciple: { type: 'string' },
            suggestedImprovement: { type: 'string' },
            confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
            factType: { type: 'string', enum: ['observed_fact', 'machine_interpretation', 'unverified_inference'] },
          },
          required: [
            'category',
            'kind',
            'filePath',
            'lineRange',
            'snippet',
            'observedImplementation',
            'whyGoodOrProblematic',
            'engineeringPrinciple',
            'suggestedImprovement',
            'confidence',
            'factType',
          ],
        },
      },
    },
    required: ['summary', 'positiveSignals', 'dimensions', 'findings'],
  };

  const { data, model } = await runStructuredGemini({
    systemInstruction,
    userPrompt,
    jsonSchema,
    zodSchema: codeReportZod,
    thinkingLevel: 'medium',
  });

  // Verify every finding references a real submitted file path (never accept fabricated file paths)
  const verifiedFindings: CodeEvidenceFinding[] = data.findings
    .filter((f) => fileMap.has(f.filePath))
    .slice(0, 32)
    .map((f, idx) => {
      const sourceVerified = verifySnippetInFile(f.filePath, f.snippet, fileMap);
      return {
        ...f,
        id: `finding_${idx + 1}`,
        repoName: params.repoName,
        snippet: f.snippet.slice(0, 500),
        confidence: sourceVerified ? f.confidence : 'low',
        sourceVerified,
      };
    });

  return {
    summary: data.summary,
    positiveSignals: data.positiveSignals.slice(0, 10),
    dimensions: data.dimensions,
    findings: verifiedFindings,
    model,
  };
}

// ---------- 2. Code Understanding Questions & Evaluation ----------
const cuQuestionsZod = z.object({
  title: z.string(),
  questions: z
    .array(
      z.object({
        type: z.enum([
          'architectural',
          'implementation_choice',
          'edge_case',
          'load_failure',
          'debugging',
          'refactoring',
          'testing',
          'alternatives',
        ]),
        filePath: z.string(),
        lineRange: z.string(),
        codeExcerpt: z.string(),
        question: z.string(),
        whatToLookFor: z.string(),
      }),
    )
    .min(3),
});

export async function generateCodeUnderstandingQuestions(params: {
  repoName: string;
  files: AnalyzedSourceFile[];
  findings?: CodeEvidenceFinding[];
}): Promise<{ title: string; questions: CodeUnderstandingQuestion[]; model: string }> {
  const fileMap = new Map(params.files.map((f) => [f.path, f.content]));
  const digest = buildBoundedCodeDigest(params.files, 32000);

  const { data, model } = await runStructuredGemini({
    systemInstruction: `You create Code Understanding Assessments anchored to a candidate's ACTUAL code.
Include 6–8 questions covering:
- Why an abstraction or design decision was chosen
- How an edge case is handled
- What could fail under higher load
- A realistic debugging scenario inside their code
- A small modification or refactoring challenge
- How to test the implementation and what alternatives were considered.
NEVER accuse candidates of copying or AI assistance. Never fabricate file paths or code excerpts.`,
    userPrompt: `Repository: ${params.repoName}\n\nCode Digest:\n${digest}\n\nKey Findings:\n${JSON.stringify((params.findings || []).slice(0, 8))}`,
    jsonSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        questions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                enum: ['architectural', 'implementation_choice', 'edge_case', 'load_failure', 'debugging', 'refactoring', 'testing', 'alternatives'],
              },
              filePath: { type: 'string' },
              lineRange: { type: 'string' },
              codeExcerpt: { type: 'string' },
              question: { type: 'string' },
              whatToLookFor: { type: 'string' },
            },
            required: ['type', 'filePath', 'lineRange', 'codeExcerpt', 'question', 'whatToLookFor'],
          },
        },
      },
      required: ['title', 'questions'],
    },
    zodSchema: cuQuestionsZod,
    thinkingLevel: 'low',
  });

  const safeQuestions: CodeUnderstandingQuestion[] = data.questions
    .filter((q) => fileMap.has(q.filePath) || params.files.length === 0)
    .slice(0, 8)
    .map((q, i) => ({
      ...q,
      id: `cuq_${i + 1}`,
      repoName: params.repoName,
      codeExcerpt: q.codeExcerpt.slice(0, 400),
    }));

  return {
    title: data.title,
    questions: safeQuestions.length > 0 ? safeQuestions : data.questions.slice(0, 6).map((q, i) => ({ ...q, id: `cuq_${i + 1}`, repoName: params.repoName })),
    model,
  };
}

const cuEvalZod = z.object({
  overallUnderstanding: z.enum([
    'strong_demonstrated',
    'developing_understanding',
    'partial_evidence',
    'needs_followup',
  ]),
  summary: z.string(),
  questionAssessments: z.array(
    z.object({
      questionId: z.string(),
      understandingLevel: z.enum(['strong', 'moderate', 'limited', 'unanswered']),
      feedback: z.string(),
      verifiedConcepts: z.array(z.string()),
      missingConcepts: z.array(z.string()),
    }),
  ),
});

export async function evaluateCodeUnderstandingAnswers(params: {
  questions: CodeUnderstandingQuestion[];
  answers: Record<string, string>;
}): Promise<{ evaluation: CodeUnderstandingEvaluation; model: string }> {
  const { data, model } = await runStructuredGemini({
    systemInstruction: `You evaluate a candidate's demonstrated engineering understanding of their own code based on their written answers.
STRICT RULES:
- Assess technical reasoning, trade-off awareness, debugging ability, and edge-case thinking ONLY.
- NEVER speculate about AI authorship, plagiarism percentages, or writing style.
- Human recruiters always make the final hiring decision.`,
    userPrompt: JSON.stringify(
      params.questions.map((q) => ({
        questionId: q.id,
        type: q.type,
        filePath: q.filePath,
        question: q.question,
        whatToLookFor: q.whatToLookFor,
        candidateAnswer: (params.answers[q.id] || '').slice(0, 4000),
      })),
      null,
      2,
    ),
    jsonSchema: {
      type: 'object',
      properties: {
        overallUnderstanding: {
          type: 'string',
          enum: ['strong_demonstrated', 'developing_understanding', 'partial_evidence', 'needs_followup'],
        },
        summary: { type: 'string' },
        questionAssessments: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              questionId: { type: 'string' },
              understandingLevel: { type: 'string', enum: ['strong', 'moderate', 'limited', 'unanswered'] },
              feedback: { type: 'string' },
              verifiedConcepts: { type: 'array', items: { type: 'string' } },
              missingConcepts: { type: 'array', items: { type: 'string' } },
            },
            required: ['questionId', 'understandingLevel', 'feedback', 'verifiedConcepts', 'missingConcepts'],
          },
        },
      },
      required: ['overallUnderstanding', 'summary', 'questionAssessments'],
    },
    zodSchema: cuEvalZod,
    thinkingLevel: 'low',
  });

  return {
    evaluation: {
      ...data,
      humanReviewNote:
        'Evaluates demonstrated technical understanding only (no AI-authorship inference). Final hiring decisions require human review.',
    },
    model,
  };
}

// ---------- 3. Hidden Strength Discovery ----------
const hiddenStrengthZod = z.object({
  summary: z.string(),
  strengths: z.array(
    z.object({
      strength: z.string(),
      supportingEvidence: z.string(),
      whereFound: z.string(),
      whyItMatters: z.string(),
      confidence: z.enum(['high', 'medium', 'low']),
      followUpQuestion: z.string(),
      factType: z.enum(['observed_fact', 'machine_interpretation', 'unverified_inference']),
    }),
  ),
});

export async function generateHiddenStrengthsReport(params: {
  jobTitle: string;
  jobDescription: string;
  resumeSummary: string;
  codeFindings: CodeEvidenceFinding[];
  staticMetricsList: StaticCodeMetrics[];
  practicalNotes: string[];
}): Promise<{ summary: string; strengths: HiddenStrengthItem[]; model: string }> {
  const { data, model } = await runStructuredGemini({
    systemInstruction: `You produce the report titled "Potential Strengths Beyond the Resume".
Identify meaningful engineering strengths that conventional resume screening might overlook (clean architecture in a small project, testing discipline, thoughtful error handling, efficient algorithms, clean abstractions, performance improvements, technical progression).
STRICT RULES:
- Cite concrete supporting evidence and exact source location from the provided findings/work.
- NEVER invent personality traits, soft-skill guesses, or unsupported claims.
- Every strength MUST include a practical follow-up question to validate the observation with the candidate.`,
    userPrompt: JSON.stringify(
      {
        targetRole: params.jobTitle,
        jobDescription: params.jobDescription.slice(0, 2000),
        resumeSummary: params.resumeSummary.slice(0, 2000),
        observedCodeStrengths: params.codeFindings.filter((f) => f.kind === 'strength' || f.category === 'architecture' || f.category === 'testing').slice(0, 14),
        staticSignals: params.staticMetricsList.slice(0, 3),
        practicalWork: params.practicalNotes.slice(0, 6),
      },
      null,
      2,
    ),
    jsonSchema: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        strengths: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              strength: { type: 'string' },
              supportingEvidence: { type: 'string' },
              whereFound: { type: 'string' },
              whyItMatters: { type: 'string' },
              confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
              followUpQuestion: { type: 'string' },
              factType: { type: 'string', enum: ['observed_fact', 'machine_interpretation', 'unverified_inference'] },
            },
            required: ['strength', 'supportingEvidence', 'whereFound', 'whyItMatters', 'confidence', 'followUpQuestion', 'factType'],
          },
        },
      },
      required: ['summary', 'strengths'],
    },
    zodSchema: hiddenStrengthZod,
    thinkingLevel: 'low',
  });

  return {
    summary: data.summary,
    strengths: data.strengths.slice(0, 10).map((s, idx) => ({ ...s, id: `hs_${idx + 1}` })),
    model,
  };
}

// ---------- 4. Recruitment Intelligence Auditor ----------
const auditZod = z.object({
  summary: z.string(),
  jdQualityFindings: z.array(
    z.object({
      jobTitle: z.string(),
      assessment: z.string(),
      recommendation: z.string(),
    }),
  ),
  qualificationAudit: z.array(
    z.object({
      item: z.string(),
      classification: z.enum(['required', 'potentially_unnecessary', 'needs_clarification']),
      reasoning: z.string(),
    }),
  ),
  consistencySignals: z.array(
    z.object({
      area: z.string(),
      observation: z.string(),
      action: z.string(),
    }),
  ),
  bottlenecksAndDropOff: z.array(
    z.object({
      stage: z.string(),
      issue: z.string(),
      suggestedAction: z.string(),
    }),
  ),
  practicalTestingAssessment: z.string(),
  rubricAlignmentNotes: z.array(z.string()),
  fairnessSignalsForHumanReview: z.array(
    z.object({
      signal: z.string(),
      explanation: z.string(),
      humanAction: z.string(),
    }),
  ),
});

export async function generateRecruitmentAuditReport(params: {
  metrics: RecruitmentAuditPayload['metrics'];
  jobsSummary: { title: string; description: string; requiredSkills: string[]; preferredSkills: string[]; criteriaCount: number }[];
  notesSample: string[];
}): Promise<{ report: RecruitmentAuditPayload; model: string }> {
  const { data, model } = await runStructuredGemini({
    systemInstruction: `You are a Recruitment Process Intelligence Auditor helping hiring teams improve quality, clarity, and fairness.
STRICT RULES:
- Base every finding on the provided actual pipeline metrics and job descriptions.
- NEVER infer protected characteristics (race, gender, age, religion, etc.) or assert discrimination as fact.
- Frame potential fairness issues strictly as process signals requiring human investigation.
- Keep recommendations concrete, practical, and honest about small sample sizes.`,
    userPrompt: JSON.stringify(
      {
        metrics: params.metrics,
        jobs: params.jobsSummary.slice(0, 6),
        noteCount: params.metrics.noteCount,
      },
      null,
      2,
    ),
    jsonSchema: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        jdQualityFindings: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              jobTitle: { type: 'string' },
              assessment: { type: 'string' },
              recommendation: { type: 'string' },
            },
            required: ['jobTitle', 'assessment', 'recommendation'],
          },
        },
        qualificationAudit: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              item: { type: 'string' },
              classification: { type: 'string', enum: ['required', 'potentially_unnecessary', 'needs_clarification'] },
              reasoning: { type: 'string' },
            },
            required: ['item', 'classification', 'reasoning'],
          },
        },
        consistencySignals: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              area: { type: 'string' },
              observation: { type: 'string' },
              action: { type: 'string' },
            },
            required: ['area', 'observation', 'action'],
          },
        },
        bottlenecksAndDropOff: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              stage: { type: 'string' },
              issue: { type: 'string' },
              suggestedAction: { type: 'string' },
            },
            required: ['stage', 'issue', 'suggestedAction'],
          },
        },
        practicalTestingAssessment: { type: 'string' },
        rubricAlignmentNotes: { type: 'array', items: { type: 'string' } },
        fairnessSignalsForHumanReview: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              signal: { type: 'string' },
              explanation: { type: 'string' },
              humanAction: { type: 'string' },
            },
            required: ['signal', 'explanation', 'humanAction'],
          },
        },
      },
      required: [
        'summary',
        'jdQualityFindings',
        'qualificationAudit',
        'consistencySignals',
        'bottlenecksAndDropOff',
        'practicalTestingAssessment',
        'rubricAlignmentNotes',
        'fairnessSignalsForHumanReview',
      ],
    },
    zodSchema: auditZod,
    thinkingLevel: 'low',
  });

  return {
    report: {
      ...data,
      metrics: params.metrics,
      disclaimer:
        'Recruitment audit findings are advisory process signals based strictly on observed workspace records. Protected characteristics are never inferred; potential fairness signals require human review.',
    },
    model,
  };
}
