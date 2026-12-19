import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../../src/db/index.ts';
import {
  applicantProfiles,
  assessmentResults,
  candidateEvaluations,
  candidateNotes,
  candidates,
  codeIntelligenceReports,
  codeSubmissions,
  codeUnderstandingAssessments,
  hiddenStrengthReports,
  jobApplications,
  jobCandidates,
  jobDimensionWeights,
  jobs,
  pipelineEvents,
  practicalChallengeReviews,
  practicalChallengeSubmissions,
  talentDecisionAudit,
  talentEvaluations,
  type JobCriterion,
  type RecruiterBriefingPayload,
} from '../../../src/db/schema.ts';
import {
  buildJourneySummary,
  calculateMultidimensionalRank,
  computeCrossRoleMatches,
  DEFAULT_DIMENSION_WEIGHTS,
  detectRequirementIssues,
  getDefaultRequirementClass,
  normalizeDimensionWeights,
  recommendNextAction,
  type ClassifiedCriterion,
  type EvaluationDimensionWeights,
  type RequirementClass,
  type TalentTierKey,
} from '../../../src/lib/talentFirst.ts';
import { runStructuredGemini } from '../ai/geminiClient.ts';

// ---------------------------------------------------------------------------
// Audit Logging Helper
// ---------------------------------------------------------------------------

export async function logTalentAudit(params: {
  workspaceId: string;
  jobId?: string | null;
  jobCandidateId?: string | null;
  actorType: 'ai' | 'human';
  actorId?: string | null;
  eventType: string;
  previousValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
  reason?: string | null;
}) {
  await db.insert(talentDecisionAudit).values({
    workspaceId: params.workspaceId,
    jobId: params.jobId ?? null,
    jobCandidateId: params.jobCandidateId ?? null,
    actorType: params.actorType,
    actorId: params.actorId ?? null,
    eventType: params.eventType,
    previousValue: params.previousValue ?? null,
    newValue: params.newValue ?? null,
    reason: params.reason ?? null,
  });
}

// ---------------------------------------------------------------------------
// Load Job Dimension Weights & Classified Requirements
// ---------------------------------------------------------------------------

export async function getJobRequirementsBundle(workspaceId: string, jobId: string) {
  const [job] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.id, jobId), eq(jobs.workspaceId, workspaceId)))
    .limit(1);
  if (!job) return null;

  const [weightRow] = await db
    .select()
    .from(jobDimensionWeights)
    .where(and(eq(jobDimensionWeights.jobId, jobId), eq(jobDimensionWeights.workspaceId, workspaceId)))
    .limit(1);

  const classifiedCriteria: ClassifiedCriterion[] = (job.criteria || []).map((c) => ({
    ...c,
    requirementClass: getDefaultRequirementClass(c),
  }));

  const weights = normalizeDimensionWeights(
    (weightRow?.weights as Partial<EvaluationDimensionWeights> | undefined) || DEFAULT_DIMENSION_WEIGHTS,
  );

  const issues = detectRequirementIssues({
    title: job.title,
    seniority: job.seniority,
    workArrangement: job.workArrangement,
    description: job.description,
    criteria: classifiedCriteria,
  });

  return {
    job,
    criteria: classifiedCriteria,
    weights,
    issues,
    updatedAt: weightRow?.updatedAt ?? job.updatedAt,
  };
}

// ---------------------------------------------------------------------------
// Classify JD Requirements with AI + Deterministic Fallback
// ---------------------------------------------------------------------------

export async function classifyJobRequirements(params: {
  workspaceId: string;
  jobId: string;
  actorId: string;
}) {
  const bundle = await getJobRequirementsBundle(params.workspaceId, params.jobId);
  if (!bundle) throw new Error('Job not found.');

  let nextCriteria: ClassifiedCriterion[] = bundle.criteria.map((c) => ({
    ...c,
    requirementClass: getDefaultRequirementClass(c),
    rationale: c.rationale || 'Classified from category and skill transferability heuristics.',
  }));
  let model = 'deterministic-fallback';

  if (nextCriteria.length > 0) {
    try {
      const schema = z.object({
        classifications: z.array(
          z.object({
            id: z.string(),
            requirementClass: z.enum(['essential', 'important', 'trainable', 'preferred', 'transferable']),
            rationale: z.string(),
          }),
        ),
      });

      const prompt = `Job Title: ${bundle.job.title}
Seniority: ${bundle.job.seniority}
Work Arrangement: ${bundle.job.workArrangement}
Description: ${bundle.job.description.slice(0, 3500)}

Classify each requirement into EXACTLY one of:
- "essential" (objectively necessary day-one capability)
- "important" (significantly beneficial, not strictly mandatory)
- "trainable" (specific tool/skill reasonably learned after joining)
- "preferred" (bonus advantage; never excludes a candidate)
- "transferable" (demonstrable via equivalent experience or adjacent tech)

Requirements:
${nextCriteria.map((c) => `- id: "${c.id}" | name: "${c.name}" | detail: ${c.description}`).join('\n')}`;

      const aiRes = await runStructuredGemini({
        systemInstruction:
          'You are an objective, fairness-first HR analyst. Avoid unnecessary gatekeeping and never classify college prestige or learnable tools as essential.',
        userPrompt: prompt,
        zodSchema: schema,
        jsonSchema: {
          type: 'object',
          properties: {
            classifications: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  requirementClass: {
                    type: 'string',
                    enum: ['essential', 'important', 'trainable', 'preferred', 'transferable'],
                  },
                  rationale: { type: 'string' },
                },
                required: ['id', 'requirementClass', 'rationale'],
              },
            },
          },
          required: ['classifications'],
        },
      });

      const classMap = new Map(aiRes.data.classifications.map((x) => [x.id, x]));
      model = aiRes.model;
      nextCriteria = nextCriteria.map((c) => {
        const hit = classMap.get(c.id);
        if (!hit) return c;
        return {
          ...c,
          requirementClass: hit.requirementClass,
          essential: hit.requirementClass === 'essential',
          rationale: hit.rationale,
        };
      });
    } catch {
      // Fall back cleanly to deterministic heuristics
    }
  }

  const issues = detectRequirementIssues({
    title: bundle.job.title,
    seniority: bundle.job.seniority,
    workArrangement: bundle.job.workArrangement,
    description: bundle.job.description,
    criteria: nextCriteria,
  });

  await db
    .update(jobs)
    .set({
      criteria: nextCriteria as JobCriterion[],
      updatedAt: new Date(),
    })
    .where(and(eq(jobs.id, params.jobId), eq(jobs.workspaceId, params.workspaceId)));

  await db
    .insert(jobDimensionWeights)
    .values({
      workspaceId: params.workspaceId,
      jobId: params.jobId,
      weights: bundle.weights as unknown as Record<string, number>,
      requirementIssues: issues,
      updatedBy: params.actorId,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: jobDimensionWeights.jobId,
      set: {
        requirementIssues: issues,
        updatedBy: params.actorId,
        updatedAt: new Date(),
      },
    });

  await logTalentAudit({
    workspaceId: params.workspaceId,
    jobId: params.jobId,
    actorType: 'ai',
    actorId: params.actorId,
    eventType: 'ai_requirements_classified',
    newValue: {
      model,
      counts: nextCriteria.reduce<Record<string, number>>((acc, c) => {
        acc[c.requirementClass] = (acc[c.requirementClass] || 0) + 1;
        return acc;
      }, {}),
      issuesCount: issues.length,
    },
    reason: 'Classified job requirements into Essential, Important, Trainable, Preferred, and Transferable.',
  });

  return {
    criteria: nextCriteria,
    weights: bundle.weights,
    issues,
    model,
  };
}

// ---------------------------------------------------------------------------
// Build Multidimensional Talent Evaluation for One Candidate
// ---------------------------------------------------------------------------

export async function evaluateTalentForJobCandidate(params: {
  workspaceId: string;
  jobCandidateId: string;
  actorId?: string | null;
}) {
  const [row] = await db
    .select({
      jc: jobCandidates,
      candidate: candidates,
      job: jobs,
    })
    .from(jobCandidates)
    .innerJoin(candidates, eq(jobCandidates.candidateId, candidates.id))
    .innerJoin(jobs, eq(jobCandidates.jobId, jobs.id))
    .where(and(eq(jobCandidates.id, params.jobCandidateId), eq(jobCandidates.workspaceId, params.workspaceId)))
    .limit(1);

  if (!row) return null;

  const [existingEval] = await db
    .select()
    .from(talentEvaluations)
    .where(eq(talentEvaluations.jobCandidateId, row.jc.id))
    .limit(1);

  const [latestResumeEval] = await db
    .select()
    .from(candidateEvaluations)
    .where(eq(candidateEvaluations.jobCandidateId, row.jc.id))
    .orderBy(desc(candidateEvaluations.createdAt))
    .limit(1);

  const [weightRow] = await db
    .select()
    .from(jobDimensionWeights)
    .where(eq(jobDimensionWeights.jobId, row.job.id))
    .limit(1);

  const [notes, hiddenReports, codeSubs, appRows, otherJobs] = await Promise.all([
    db.select().from(candidateNotes).where(eq(candidateNotes.jobCandidateId, row.jc.id)),
    db
      .select()
      .from(hiddenStrengthReports)
      .where(eq(hiddenStrengthReports.jobCandidateId, row.jc.id))
      .orderBy(desc(hiddenStrengthReports.createdAt))
      .limit(1),
    db
      .select()
      .from(codeSubmissions)
      .where(eq(codeSubmissions.jobCandidateId, row.jc.id)),
    db
      .select()
      .from(jobApplications)
      .where(eq(jobApplications.jobCandidateId, row.jc.id))
      .limit(1),
    db
      .select({
        id: jobs.id,
        title: jobs.title,
        department: jobs.department,
        requiredSkills: jobs.requiredSkills,
        preferredSkills: jobs.preferredSkills,
        discipline: jobs.discipline,
      })
      .from(jobs)
      .where(and(eq(jobs.workspaceId, params.workspaceId), eq(jobs.status, 'active'))),
  ]);

  const linkedApp = appRows[0] ?? null;
  let assessmentPct: number | null = null;
  let practicalScore: number | null = null;

  if (linkedApp) {
    const [aResults, pSubs] = await Promise.all([
      db
        .select()
        .from(assessmentResults)
        .where(eq(assessmentResults.applicantId, linkedApp.applicantId))
        .orderBy(desc(assessmentResults.evaluatedAt))
        .limit(1),
      db
        .select()
        .from(practicalChallengeSubmissions)
        .where(eq(practicalChallengeSubmissions.applicantId, linkedApp.applicantId))
        .orderBy(desc(practicalChallengeSubmissions.updatedAt))
        .limit(1),
    ]);
    if (aResults[0]) {
      assessmentPct = aResults[0].percentage;
    }
    if (pSubs[0]) {
      const [rev] = await db
        .select()
        .from(practicalChallengeReviews)
        .where(eq(practicalChallengeReviews.submissionId, pSubs[0].id))
        .orderBy(desc(practicalChallengeReviews.reviewedAt))
        .limit(1);
      if (rev) practicalScore = rev.totalScore;
    }
  }

  // Code intelligence & understanding signals
  const subIds = codeSubs.map((s) => s.id);
  let codeQualityScore: number | null = null;
  let codeUnderstandingLevel:
    | 'strong_demonstrated'
    | 'developing_understanding'
    | 'partial_evidence'
    | 'needs_followup'
    | null = null;

  if (subIds.length > 0) {
    const reports = await db
      .select()
      .from(codeIntelligenceReports)
      .where(inArray(codeIntelligenceReports.submissionId, subIds));
    if (reports.length > 0) {
      let strong = 0;
      let moderate = 0;
      let total = 0;
      for (const r of reports) {
        for (const d of r.dimensions || []) {
          if (d.status === 'insufficient_evidence') continue;
          total += 1;
          if (d.status === 'strong') strong += 1;
          else if (d.status === 'moderate') moderate += 1;
        }
      }
      if (total > 0) {
        codeQualityScore = Math.round(((strong * 100 + moderate * 65 + (total - strong - moderate) * 35) / total) * 10) / 10;
      }
    }

    const understandings = await db
      .select()
      .from(codeUnderstandingAssessments)
      .where(inArray(codeUnderstandingAssessments.submissionId, subIds))
      .orderBy(desc(codeUnderstandingAssessments.evaluatedAt));
    const evalDone = understandings.find((u) => u.evaluation);
    if (evalDone?.evaluation) {
      codeUnderstandingLevel = evalDone.evaluation.overallUnderstanding;
    }
  }

  // Breakdown of classified criteria (Essential vs Transferable)
  const classifiedCriteria: ClassifiedCriterion[] = (row.job.criteria || []).map((c) => ({
    ...c,
    requirementClass: getDefaultRequirementClass(c),
  }));
  const classMap = new Map<string, RequirementClass>(classifiedCriteria.map((c) => [c.id, c.requirementClass]));

  const criterionEvals = latestResumeEval?.evaluation?.criterionEvaluations || [];
  let essTotal = 0;
  let essEarned = 0;
  let transTotal = 0;
  let transEarned = 0;
  const demonstratedStrengths: string[] = [];
  const skillGaps: string[] = [];
  const unverifiedRequirements: string[] = [];
  let verifiedQuotesCount = 0;

  for (const ce of criterionEvals) {
    if (ce.evidenceVerified) verifiedQuotesCount += 1;
    const cls = classMap.get(ce.criterionId) || (ce.essential ? 'essential' : 'important');
    const pts = ce.status === 'strong_evidence' ? 1 : ce.status === 'partial_evidence' ? 0.5 : 0;

    if (cls === 'essential') {
      essTotal += ce.weight;
      if (ce.status !== 'unclear') essEarned += ce.weight * pts;
    }
    if (cls === 'transferable' || cls === 'important') {
      transTotal += ce.weight;
      if (ce.status !== 'unclear') transEarned += ce.weight * pts;
    }

    if (ce.status === 'strong_evidence') {
      demonstratedStrengths.push(ce.criterionName);
    } else if (ce.status === 'unclear') {
      unverifiedRequirements.push(`${ce.criterionName} (${cls})`);
    } else if (ce.status === 'not_evidenced') {
      if (cls === 'essential' || cls === 'important') {
        skillGaps.push(`${ce.criterionName} (${cls})`);
      } else {
        unverifiedRequirements.push(`${ce.criterionName} (${cls} — never disqualifying)`);
      }
    }
  }

  const parsedProjects = row.candidate.parsedProfile?.projects || [];
  const projectsWithNotesCount = parsedProjects.filter((p) => (p.description?.trim().length ?? 0) >= 20).length;
  const hiddenStrengths = (hiddenReports[0]?.strengths || []).map((s) => `${s.strength}: ${s.supportingEvidence}`);

  const multi = calculateMultidimensionalRank({
    resumeEvidenceScore: row.jc.evidenceMatchScore,
    resumeEvidenceCoverage: row.jc.evidenceCoverage,
    essentialMatchScore: essTotal > 0 ? Math.round((essEarned / essTotal) * 1000) / 10 : null,
    transferableMatchScore: transTotal > 0 ? Math.round((transEarned / transTotal) * 1000) / 10 : null,
    assessmentPercentage: assessmentPct,
    practicalRubricScore: practicalScore,
    codeQualityScore,
    codeUnderstandingLevel,
    projectsCount: parsedProjects.length,
    projectsWithNotesCount,
    relevantExperienceYears: row.jc.relevantExperienceYears ?? row.candidate.parsedProfile?.totalYearsEstimate ?? null,
    hasLearningSignals: parsedProjects.length >= 2 || hiddenStrengths.length > 0,
    recruiterNoteSignalsCount: notes.length,
    hiddenStrengthsCount: hiddenStrengths.length,
    weights: (weightRow?.weights as Partial<EvaluationDimensionWeights> | undefined) || DEFAULT_DIMENSION_WEIGHTS,
  });

  // Cross-role talent discovery (workspace-scoped ONLY!)
  const candidateSkills = [
    ...(row.candidate.parsedProfile?.technicalSkills || []),
    ...(row.candidate.parsedProfile?.otherSkills || []),
    ...codeSubs.flatMap((s) => [s.primaryLanguage || '', ...(s.detectedFrameworks || [])]),
  ].filter(Boolean);

  const crossRoleSuggestions = computeCrossRoleMatches(
    {
      candidateSkills,
      candidateText: row.candidate.extractedText || '',
      currentJobId: row.job.id,
    },
    otherJobs,
  );

  // Preserve any human tier override!
  const effectiveTier = (existingEval?.humanOverrideTier || multi.recommendedTier) as TalentTierKey;

  const nextAction = recommendNextAction({
    tier: effectiveTier,
    evidenceConfidence: multi.evidenceConfidence,
    hasPracticalScore: practicalScore !== null,
    hasAssessmentScore: assessmentPct !== null,
    hasCodeSubmission: codeSubs.length > 0,
    hasCodeUnderstanding: codeUnderstandingLevel !== null,
    projectsWithNotesCount,
    unverifiedCount: unverifiedRequirements.length,
    crossRoleMatchCount: crossRoleSuggestions.length,
  });

  const finalDecisionMade = ['selected', 'rejected', 'withdrawn'].includes(row.jc.pipelineStatus);
  const journey = buildJourneySummary({
    pipelineStatus: row.jc.pipelineStatus,
    resumeParsed: row.candidate.parsingStatus === 'parsed',
    resumeMatchScore: row.jc.evidenceMatchScore,
    verifiedQuotesCount,
    assessmentScore: assessmentPct,
    practicalScore,
    codeAnalyzedCount: codeSubs.filter((s) => s.analysisStatus === 'completed').length,
    interviewNotesCount: notes.length,
    finalDecisionMade,
  });

  const strengthsList =
    demonstratedStrengths.length > 0
      ? demonstratedStrengths
      : latestResumeEval?.evaluation?.strengths || [];

  const [saved] = await db
    .insert(talentEvaluations)
    .values({
      workspaceId: params.workspaceId,
      jobId: row.job.id,
      jobCandidateId: row.jc.id,
      overallMatchScore: multi.overallMatchScore,
      evidenceConfidence: multi.evidenceConfidence,
      aiRecommendedTier: multi.recommendedTier,
      effectiveTier,
      dimensionScores: multi.dimensionScores,
      demonstratedStrengths: strengthsList.slice(0, 12),
      skillGaps: skillGaps.slice(0, 10),
      unverifiedRequirements: unverifiedRequirements.slice(0, 12),
      strengthsBeyondJd: hiddenStrengths.slice(0, 8),
      nextAction,
      journeyStages: journey.stages,
      contradictions: journey.contradictions,
      crossRoleSuggestions,
      modelIdentifier: latestResumeEval?.modelIdentifier || 'deterministic-multidimensional-v1',
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: talentEvaluations.jobCandidateId,
      set: {
        overallMatchScore: multi.overallMatchScore,
        evidenceConfidence: multi.evidenceConfidence,
        aiRecommendedTier: multi.recommendedTier,
        effectiveTier,
        dimensionScores: multi.dimensionScores,
        demonstratedStrengths: strengthsList.slice(0, 12),
        skillGaps: skillGaps.slice(0, 10),
        unverifiedRequirements: unverifiedRequirements.slice(0, 12),
        strengthsBeyondJd: hiddenStrengths.slice(0, 8),
        nextAction,
        journeyStages: journey.stages,
        contradictions: journey.contradictions,
        crossRoleSuggestions,
        updatedAt: new Date(),
      },
    })
    .returning();

  await logTalentAudit({
    workspaceId: params.workspaceId,
    jobId: row.job.id,
    jobCandidateId: row.jc.id,
    actorType: 'ai',
    actorId: params.actorId ?? null,
    eventType: 'ai_evaluated',
    newValue: {
      overallMatchScore: multi.overallMatchScore,
      evidenceConfidence: multi.evidenceConfidence,
      aiRecommendedTier: multi.recommendedTier,
      effectiveTier,
      nextAction: nextAction.action,
    },
    reason: 'Multidimensional talent-first evaluation refreshed across all authorized evidence.',
  });

  return saved;
}

// ---------------------------------------------------------------------------
// Generate AI Recruiter Briefing (Evidence-Grounded, Zero Psychology Inference)
// ---------------------------------------------------------------------------

export async function generateRecruiterBriefing(params: {
  workspaceId: string;
  jobCandidateId: string;
  actorId: string;
}): Promise<RecruiterBriefingPayload> {
  let evalRow = (
    await db
      .select()
      .from(talentEvaluations)
      .where(and(eq(talentEvaluations.jobCandidateId, params.jobCandidateId), eq(talentEvaluations.workspaceId, params.workspaceId)))
      .limit(1)
  )[0];

  if (!evalRow) {
    const built = await evaluateTalentForJobCandidate({
      workspaceId: params.workspaceId,
      jobCandidateId: params.jobCandidateId,
      actorId: params.actorId,
    });
    if (!built) throw new Error('Candidate not found.');
    evalRow = built;
  }

  const [row] = await db
    .select({ candidate: candidates, job: jobs, jc: jobCandidates })
    .from(jobCandidates)
    .innerJoin(candidates, eq(jobCandidates.candidateId, candidates.id))
    .innerJoin(jobs, eq(jobCandidates.jobId, jobs.id))
    .where(eq(jobCandidates.id, params.jobCandidateId))
    .limit(1);

  if (!row) throw new Error('Candidate record not found.');

  let briefing: RecruiterBriefingPayload;
  let model = 'deterministic-briefing-v1';

  try {
    const schema = z.object({
      whyDeservesAttention: z.string(),
      whatTheyDoWell: z.array(z.string()),
      whatRemainsUnverified: z.array(z.string()),
      jobRelevantWeaknesses: z.array(z.string()),
      trainableAfterHire: z.array(z.string()),
      interviewQuestions: z.array(z.string()),
      validatingPracticalTask: z.string(),
    });

    const trainableNames = (row.job.criteria || [])
      .filter((c) => getDefaultRequirementClass(c) === 'trainable' || getDefaultRequirementClass(c) === 'preferred')
      .map((c) => c.name);

    const prompt = `Role: ${row.job.title}
Overall Role Match Score: ${evalRow.overallMatchScore}% (Evidence Confidence: ${evalRow.evidenceConfidence}%)
Talent Tier: ${evalRow.effectiveTier}
Demonstrated Strengths: ${evalRow.demonstratedStrengths.join('; ') || 'None recorded yet'}
Skill Gaps: ${evalRow.skillGaps.join('; ') || 'None flagged'}
Unverified Requirements: ${evalRow.unverifiedRequirements.join('; ') || 'None'}
Strengths Beyond JD: ${evalRow.strengthsBeyondJd.join('; ') || 'None identified'}
Trainable/Preferred Job Skills: ${trainableNames.join(', ') || 'None tagged'}
Contradiction Signals: ${(evalRow.contradictions || []).map((c) => `${c.area}: ${c.observation}`).join(' | ') || 'None'}

Candidate Dossier Excerpt (redacted/focused):
${(row.candidate.extractedText || '').slice(0, 6000)}

Produce a concise, evidence-grounded recruiter briefing.`;

    const ai = await runStructuredGemini({
      systemInstruction:
        'You prepare factual, fair recruiter briefings. NEVER fabricate psychological profiles, personality traits, honesty, motivation, emotion, or intelligence inferences from writing style or personal details. Never recommend rejecting a candidate; highlight strengths, uncertainty, trainable gaps, and concrete ways to verify skills.',
      userPrompt: prompt,
      zodSchema: schema,
      jsonSchema: {
        type: 'object',
        properties: {
          whyDeservesAttention: { type: 'string' },
          whatTheyDoWell: { type: 'array', items: { type: 'string' } },
          whatRemainsUnverified: { type: 'array', items: { type: 'string' } },
          jobRelevantWeaknesses: { type: 'array', items: { type: 'string' } },
          trainableAfterHire: { type: 'array', items: { type: 'string' } },
          interviewQuestions: { type: 'array', items: { type: 'string' } },
          validatingPracticalTask: { type: 'string' },
        },
        required: [
          'whyDeservesAttention',
          'whatTheyDoWell',
          'whatRemainsUnverified',
          'jobRelevantWeaknesses',
          'trainableAfterHire',
          'interviewQuestions',
          'validatingPracticalTask',
        ],
      },
    });

    model = ai.model;
    briefing = {
      ...ai.data,
      disclaimer:
        'Evidence-grounded decision support only. Contains no personality, emotion, honesty, or psychological inference. Final hiring decisions are made by humans.',
    };
  } catch {
    briefing = {
      whyDeservesAttention: `${row.candidate.fullName} holds a ${evalRow.overallMatchScore}% role-specific evidence score (${evalRow.evidenceConfidence}% confidence) with ${evalRow.demonstratedStrengths.length} demonstrated strength(s) and should be evaluated on concrete capabilities.`,
      whatTheyDoWell: evalRow.demonstratedStrengths.length
        ? evalRow.demonstratedStrengths
        : ['Profile submitted with project and/or resume evidence awaiting deeper review.'],
      whatRemainsUnverified: evalRow.unverifiedRequirements.length
        ? evalRow.unverifiedRequirements
        : ['Verify practical depth directly during the interview.'],
      jobRelevantWeaknesses: evalRow.skillGaps,
      trainableAfterHire: (row.job.criteria || [])
        .filter((c) => getDefaultRequirementClass(c) === 'trainable' || getDefaultRequirementClass(c) === 'preferred')
        .map((c) => c.name),
      interviewQuestions: [
        'Walk through a previously built project you are proud of and explain one key engineering trade-off you made.',
        'Describe how you debugged or improved reliability in a system under unexpected load or edge cases.',
        'Which unfamiliar tool or concept did you pick up most recently, and how did you verify your solution?',
      ],
      validatingPracticalTask: `Ask the candidate to implement or review a small scoped feature closely reflecting core day-one work for ${row.job.title}, then discuss their design choices.`,
      disclaimer:
        'Evidence-grounded decision support only (deterministic summary). Contains no personality, emotion, honesty, or psychological inference.',
    };
  }

  await db
    .update(talentEvaluations)
    .set({ recruiterBriefing: briefing, modelIdentifier: model, updatedAt: new Date() })
    .where(eq(talentEvaluations.id, evalRow.id));

  await logTalentAudit({
    workspaceId: params.workspaceId,
    jobId: evalRow.jobId,
    jobCandidateId: params.jobCandidateId,
    actorType: 'ai',
    actorId: params.actorId,
    eventType: 'ai_briefing_generated',
    newValue: { model },
    reason: 'Generated evidence-grounded recruiter briefing.',
  });

  return briefing;
}

// ---------------------------------------------------------------------------
// Continuous Recruitment Intelligence (Safeguarded — Never Auto-Retrains)
// ---------------------------------------------------------------------------

export async function computeContinuousIntelligence(workspaceId: string) {
  const [wsJobs, jcRows, tEvals, events, notes, auditRows] = await Promise.all([
    db.select().from(jobs).where(eq(jobs.workspaceId, workspaceId)),
    db.select().from(jobCandidates).where(eq(jobCandidates.workspaceId, workspaceId)),
    db.select().from(talentEvaluations).where(eq(talentEvaluations.workspaceId, workspaceId)),
    db.select().from(pipelineEvents).where(eq(pipelineEvents.workspaceId, workspaceId)),
    db.select().from(candidateNotes).where(eq(candidateNotes.workspaceId, workspaceId)),
    db
      .select()
      .from(talentDecisionAudit)
      .where(eq(talentDecisionAudit.workspaceId, workspaceId))
      .orderBy(desc(talentDecisionAudit.createdAt))
      .limit(50),
  ]);

  const sampleSize = jcRows.length;
  const sufficientData = sampleSize >= 15;

  // Stage counts & drop-off
  const stageCounts: Record<string, number> = {};
  for (const jc of jcRows) {
    stageCounts[jc.pipelineStatus] = (stageCounts[jc.pipelineStatus] || 0) + 1;
  }

  // Late-stage performers missed by low initial resume score
  const lateStages = new Set(['shortlisted', 'interview', 'selected']);
  const missedByResume = jcRows.filter(
    (jc) =>
      lateStages.has(jc.pipelineStatus) &&
      typeof jc.evidenceMatchScore === 'number' &&
      jc.evidenceMatchScore < 60,
  ).length;

  // Restrictive jobs (>60% essential)
  const restrictiveJobs = wsJobs
    .map((j) => {
      const classified = (j.criteria || []).map((c) => ({ ...c, requirementClass: getDefaultRequirementClass(c) }));
      const issues = detectRequirementIssues({
        title: j.title,
        seniority: j.seniority,
        workArrangement: j.workArrangement,
        description: j.description,
        criteria: classified,
      });
      return {
        jobId: j.id,
        title: j.title,
        criteriaCount: classified.length,
        essentialCount: classified.filter((c) => c.requirementClass === 'essential').length,
        issues,
      };
    })
    .filter((j) => j.issues.length > 0);

  // Human override rate
  const overrideCount = tEvals.filter((t) => Boolean(t.humanOverrideTier)).length;

  // Recruiter evaluation activity variance
  const notesByAuthor = new Map<string, number>();
  for (const n of notes) {
    const k = n.authorId || 'unknown';
    notesByAuthor.set(k, (notesByAuthor.get(k) || 0) + 1);
  }

  const insights: Array<{ area: string; observation: string; recommendation: string }> = [];
  if (missedByResume > 0) {
    insights.push({
      area: 'Missed late-stage performers',
      observation: `${missedByResume} candidate(s) with resume scores below 60% reached Shortlisted, Interview, or Selected.`,
      recommendation: 'Review whether resume-only keywords are underweighting practical skills, projects, or transferable capabilities.',
    });
  }
  if (restrictiveJobs.length > 0) {
    insights.push({
      area: 'Potentially restrictive job requirements',
      observation: `${restrictiveJobs.length} job(s) contain requirement classification warnings (e.g. too many essentials or seniority mismatches).`,
      recommendation: 'Inspect JD Requirements & Weights to move learnable tools to Trainable or Transferable before screening more applicants.',
    });
  }
  if (overrideCount > 0) {
    insights.push({
      area: 'Human overrides on AI tiers',
      observation: `Recruiters overrode AI tier recommendations ${overrideCount} time(s) out of ${tEvals.length} evaluated candidate(s).`,
      recommendation: 'Audit override reasons to spot criteria that matter in practice but are underweighted in the job rubric.',
    });
  }
  if (insights.length === 0) {
    insights.push({
      area: 'Baseline observation',
      observation: `Tracking ${sampleSize} candidate(s) across ${wsJobs.length} role(s) and ${events.length} pipeline transitions.`,
      recommendation: 'Continue logging structured interview notes and human tier decisions before adjusting job weights.',
    });
  }

  return {
    sampleSize,
    sufficientData,
    safeguardNotice: sufficientData
      ? 'Historical insights are advisory only. Human review is required before modifying any evaluation criteria or weights.'
      : `Small dataset (${sampleSize} candidates). Scoring weights are NEVER auto-retrained from small or incomplete samples — human review is strictly required.`,
    stageCounts,
    missedByResumeCount: missedByResume,
    humanOverrideCount: overrideCount,
    reviewerActivityCount: notesByAuthor.size,
    restrictiveJobs,
    insights,
    recentAudit: auditRows,
  };
}
