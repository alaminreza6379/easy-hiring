import type { JobCriterion } from '../db/schema.ts';

// ---------------------------------------------------------------------------
// 1. Fundamental Philosophy & Safeguards
// ---------------------------------------------------------------------------

export const TALENT_FIRST_POLICY_NOTICE =
  'AI recommends and prioritizes using available evidence; it never rejects candidates or makes final hiring decisions. Missing evidence is marked unverified, never assumed as lack of ability.';

// ---------------------------------------------------------------------------
// 2. Intelligent Requirement Classification (A–E)
// ---------------------------------------------------------------------------

export type RequirementClass =
  | 'essential'
  | 'important'
  | 'trainable'
  | 'preferred'
  | 'transferable';

export const REQUIREMENT_CLASS_META: Record<
  RequirementClass,
  { code: string; label: string; description: string; exclusionAllowed: boolean }
> = {
  essential: {
    code: 'A',
    label: 'Essential',
    description: 'Objectively necessary to perform core responsibilities from day one.',
    exclusionAllowed: false,
  },
  important: {
    code: 'B',
    label: 'Important',
    description: 'Significantly beneficial for rapid impact, though not strictly mandatory.',
    exclusionAllowed: false,
  },
  trainable: {
    code: 'C',
    label: 'Trainable',
    description: 'Skills or tools that can reasonably be learned after joining.',
    exclusionAllowed: false,
  },
  preferred: {
    code: 'D',
    label: 'Preferred',
    description: 'Additional advantages; lacking them never disqualifies a candidate.',
    exclusionAllowed: false,
  },
  transferable: {
    code: 'E',
    label: 'Transferable',
    description: 'Capabilities demonstrable through equivalent experience or related technologies.',
    exclusionAllowed: false,
  },
};

export interface ClassifiedCriterion extends JobCriterion {
  requirementClass: RequirementClass;
  rationale?: string;
}

const TRAINABLE_PATTERNS =
  /\b(jira|confluence|notion|slack|linear|github actions|gitlab ci|jenkins|terraform|ansible|datadog|grafana|prometheus|docker compose|postman|swagger|openapi|tailwind|prisma|drizzle|redis|graphql|grpc|rabbitmq|kafka)\b/i;

const TRANSFERABLE_PATTERNS =
  /\b(object[- ]oriented|rest api|sql|database|cloud|distributed|microservices|testing|ci\/cd|agile|scrum|system design|communication|leadership|debugging|problem[- ]solving|java|python|javascript|typescript|go|c\+\+|react|node)\b/i;

export function getDefaultRequirementClass(criterion: JobCriterion & { requirementClass?: RequirementClass }): RequirementClass {
  if (criterion.requirementClass) return criterion.requirementClass;
  if (criterion.category === 'preferred_skill' || criterion.category === 'certification') {
    return 'preferred';
  }
  const text = `${criterion.name} ${criterion.description}`;
  if (TRAINABLE_PATTERNS.test(text) && !criterion.essential) {
    return 'trainable';
  }
  if (criterion.essential) {
    return 'essential';
  }
  if (TRANSFERABLE_PATTERNS.test(text)) {
    return 'transferable';
  }
  return 'important';
}

export interface RequirementIssue {
  severity: 'warning' | 'info';
  code: string;
  message: string;
  suggestion: string;
}

export function detectRequirementIssues(params: {
  title: string;
  seniority?: string | null;
  workArrangement?: string | null;
  description: string;
  criteria: ClassifiedCriterion[];
}): RequirementIssue[] {
  const issues: RequirementIssue[] = [];
  const total = params.criteria.length;

  if (total === 0) {
    issues.push({
      severity: 'warning',
      code: 'no_criteria',
      message: 'No job requirements have been classified yet.',
      suggestion: 'Run requirement classification so candidates are evaluated consistently across Essential, Important, Trainable, Preferred, and Transferable criteria.',
    });
    return issues;
  }

  const essentialCount = params.criteria.filter((c) => c.requirementClass === 'essential').length;
  const essentialRatio = essentialCount / total;
  if (total >= 4 && essentialRatio > 0.6) {
    issues.push({
      severity: 'warning',
      code: 'overly_restrictive_essentials',
      message: `${essentialCount} of ${total} requirements (${Math.round(essentialRatio * 100)}%) are marked Essential.`,
      suggestion: 'Reclassify secondary tools or learnable stacks to Important, Trainable, or Transferable to avoid overlooking capable candidates.',
    });
  }

  const lowerText = `${params.title} ${params.description} ${params.criteria.map((c) => `${c.name} ${c.description}`).join(' ')}`.toLowerCase();
  const seniority = (params.seniority || params.title).toLowerCase();

  // Check unrealistic experience years for entry/junior/intern roles
  const yearsMatches = Array.from(lowerText.matchAll(/(\d{1,2})\s*\+?\s*years?\s+(?:of\s+)?(?:experience|exp)/g)).map((m) => Number(m[1]));
  const maxYears = yearsMatches.length > 0 ? Math.max(...yearsMatches) : 0;

  if (/\b(intern|internship|graduate|fresher|entry[- ]level|junior)\b/.test(seniority) && maxYears >= 3) {
    issues.push({
      severity: 'warning',
      code: 'unrealistic_experience_for_seniority',
      message: `Role appears entry-level/junior ("${params.seniority || params.title}") but mentions ${maxYears}+ years of experience.`,
      suggestion: 'Adjust the experience requirement or allow project/academic evidence to demonstrate readiness.',
    });
  }

  // Contradiction: "no experience required" + years >= 3
  if (/(no prior experience|no experience required|freshers welcome)/.test(lowerText) && maxYears >= 3) {
    issues.push({
      severity: 'warning',
      code: 'contradictory_experience',
      message: 'Description welcomes candidates with no prior experience while also requesting 3+ years of experience.',
      suggestion: 'Clarify whether experience is genuinely required or strictly preferred.',
    });
  }

  // Contradiction: Remote-only vs onsite-mandatory
  if (/(fully remote|100% remote|remote[- ]only)/.test(lowerText) && /(must be onsite|on-site mandatory|in-office 5 days)/.test(lowerText)) {
    issues.push({
      severity: 'warning',
      code: 'contradictory_location',
      message: 'Job mentions both fully remote and mandatory onsite attendance.',
      suggestion: 'Align work arrangement wording to hybrid, remote, or onsite.',
    });
  }

  // College pedigree warning
  if (/\b(tier[- ]?1 college|ivy league|iit only|nit only|prestigious university)\b/.test(lowerText)) {
    issues.push({
      severity: 'warning',
      code: 'pedigree_bias_risk',
      message: 'Job description emphasizes university prestige rather than demonstrated capability.',
      suggestion: 'Replace institution filters with observable technical, project, or practical evidence requirements.',
    });
  }

  // Zero-weight or missing trainable/transferable consideration
  const trainableCount = params.criteria.filter((c) => c.requirementClass === 'trainable' || c.requirementClass === 'transferable').length;
  if (total >= 5 && trainableCount === 0) {
    issues.push({
      severity: 'info',
      code: 'no_trainable_or_transferable',
      message: 'No requirements are currently marked Trainable or Transferable.',
      suggestion: 'Consider identifying learnable tools or adjacent skills so promising career-switchers and students are fairly recognized.',
    });
  }

  return issues;
}

// ---------------------------------------------------------------------------
// 3. Multidimensional Evidence Source Typing
// ---------------------------------------------------------------------------

export type EvidenceOrigin =
  | 'candidate_claim'
  | 'observed_evidence'
  | 'assessment_verified'
  | 'recruiter_observation'
  | 'unavailable';

export const EVIDENCE_ORIGIN_LABELS: Record<EvidenceOrigin, string> = {
  candidate_claim: 'Candidate claim',
  observed_evidence: 'Independently observed',
  assessment_verified: 'Assessment-verified',
  recruiter_observation: 'Recruiter observation',
  unavailable: 'Unavailable / unverified',
};

// ---------------------------------------------------------------------------
// 4. 10-Dimension Configurable Evaluation Weights & Scoring
// ---------------------------------------------------------------------------

export interface EvaluationDimensionWeights {
  essentialSkills: number;
  technicalCapability: number;
  practicalProblemSolving: number;
  relevantProjects: number;
  codeQualityArchitecture: number;
  professionalExperience: number;
  learningAdaptability: number;
  technicalCommunication: number;
  transferableSkills: number;
  overallSuitability: number;
}

export const DIMENSION_META: {
  key: keyof EvaluationDimensionWeights;
  label: string;
  description: string;
}[] = [
  { key: 'essentialSkills', label: 'Essential skill evidence', description: 'Evidence supporting core day-one requirements.' },
  { key: 'technicalCapability', label: 'Technical capability', description: 'Depth across relevant engineering fundamentals and assessments.' },
  { key: 'practicalProblemSolving', label: 'Practical problem-solving', description: 'Real-world debugging, algorithmic thinking, and practical challenges.' },
  { key: 'relevantProjects', label: 'Relevant project experience', description: 'Previously built projects, architecture choices, and work notes.' },
  { key: 'codeQualityArchitecture', label: 'Code quality & architecture', description: 'Structure, modularity, testing, reliability, and security in submitted code.' },
  { key: 'professionalExperience', label: 'Professional experience', description: 'Role-relevant production or internship work (never penalizes newcomers alone).' },
  { key: 'learningAdaptability', label: 'Learning & adaptability', description: 'Evidence of picking up new domains, tools, or solving unfamiliar problems.' },
  { key: 'technicalCommunication', label: 'Technical communication', description: 'Clarity when explaining code, design trade-offs, and decisions (when assessed).' },
  { key: 'transferableSkills', label: 'Transferable skills', description: 'Equivalent concepts or adjacent technologies applicable to the role.' },
  { key: 'overallSuitability', label: 'Overall role suitability', description: 'Holistic evidence alignment to this specific role.' },
];

export const DEFAULT_DIMENSION_WEIGHTS: EvaluationDimensionWeights = {
  essentialSkills: 20,
  technicalCapability: 15,
  practicalProblemSolving: 12,
  relevantProjects: 14,
  codeQualityArchitecture: 10,
  professionalExperience: 8,
  learningAdaptability: 6,
  technicalCommunication: 5,
  transferableSkills: 5,
  overallSuitability: 5,
};

export function normalizeDimensionWeights(
  weights: Partial<EvaluationDimensionWeights>,
): EvaluationDimensionWeights {
  const keys = Object.keys(DEFAULT_DIMENSION_WEIGHTS) as (keyof EvaluationDimensionWeights)[];
  const raw: Record<keyof EvaluationDimensionWeights, number> = {} as EvaluationDimensionWeights;
  let sum = 0;
  for (const k of keys) {
    const val = weights[k];
    const clean = typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : DEFAULT_DIMENSION_WEIGHTS[k];
    raw[k] = clean;
    sum += clean;
  }
  if (sum <= 0) return { ...DEFAULT_DIMENSION_WEIGHTS };
  const exact = keys.map((k) => {
    const val = (raw[k] / sum) * 100;
    return { key: k, floor: Math.floor(val), rem: val - Math.floor(val) };
  });
  let remaining = 100 - exact.reduce((acc, e) => acc + e.floor, 0);
  const byRem = [...exact].sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < remaining; i += 1) {
    byRem[i % byRem.length].floor += 1;
  }
  const normalized = {} as EvaluationDimensionWeights;
  for (const item of exact) {
    normalized[item.key] = item.floor;
  }
  return normalized;
}

// ---------------------------------------------------------------------------
// 5. 5-Tier Talent Taxonomy (Replaces Binary Rejections)
// ---------------------------------------------------------------------------

export type TalentTierKey =
  | 'tier_1_strong'
  | 'tier_2_promising'
  | 'tier_3_transferable'
  | 'tier_4_developing'
  | 'tier_5_insufficient';

export const TALENT_TIER_ORDER: TalentTierKey[] = [
  'tier_1_strong',
  'tier_2_promising',
  'tier_3_transferable',
  'tier_4_developing',
  'tier_5_insufficient',
];

export const TALENT_TIER_META: Record<
  TalentTierKey,
  { shortLabel: string; label: string; description: string; tone: 'success' | 'info' | 'warning' | 'neutral' }
> = {
  tier_1_strong: {
    shortLabel: 'Tier 1',
    label: 'Tier 1 — Strong Match',
    description: 'Significant evidence of meeting core role requirements.',
    tone: 'success',
  },
  tier_2_promising: {
    shortLabel: 'Tier 2',
    label: 'Tier 2 — Promising Match',
    description: 'Good relevant capabilities with a few identifiable or trainable gaps.',
    tone: 'info',
  },
  tier_3_transferable: {
    shortLabel: 'Tier 3',
    label: 'Tier 3 — Transferable Potential',
    description: 'May not match every listed requirement, but demonstrates valuable related capabilities.',
    tone: 'info',
  },
  tier_4_developing: {
    shortLabel: 'Tier 4',
    label: 'Tier 4 — Developing Potential',
    description: 'Limited professional experience, with relevant projects, practical ability, or learning evidence.',
    tone: 'warning',
  },
  tier_5_insufficient: {
    shortLabel: 'Tier 5',
    label: 'Tier 5 — Insufficient Evidence',
    description: 'Not enough verified information yet to confidently assess suitability — never an automatic rejection.',
    tone: 'neutral',
  },
};

// ---------------------------------------------------------------------------
// 6. Multidimensional Ranking Calculation
// ---------------------------------------------------------------------------

export interface DimensionScoreItem {
  key: keyof EvaluationDimensionWeights;
  label: string;
  weight: number;
  score: number | null; // null = unverified / unavailable (never treated as 0 talent)
  evidenceOrigin: EvidenceOrigin;
  note: string;
}

export interface MultidimensionalInput {
  resumeEvidenceScore: number | null;
  resumeEvidenceCoverage: number | null;
  essentialMatchScore: number | null;
  transferableMatchScore: number | null;
  assessmentPercentage: number | null;
  practicalRubricScore: number | null; // 0-100
  codeQualityScore: number | null; // 0-100 derived from strong/moderate dimension ratios
  codeUnderstandingLevel: 'strong_demonstrated' | 'developing_understanding' | 'partial_evidence' | 'needs_followup' | null;
  projectsCount: number;
  projectsWithNotesCount: number;
  relevantExperienceYears: number | null;
  hasLearningSignals: boolean;
  recruiterNoteSignalsCount: number;
  hiddenStrengthsCount: number;
  weights?: Partial<EvaluationDimensionWeights>;
}

export interface MultidimensionalResult {
  overallMatchScore: number; // 0-100 normalized over *assessed* weights so missing evidence isn't silently zeroed
  evidenceConfidence: number; // 0-100 fraction of weight backed by observed/verified evidence
  recommendedTier: TalentTierKey;
  dimensionScores: DimensionScoreItem[];
  caveat: string;
}

function clamp100(n: number): number {
  return Math.round(Math.min(100, Math.max(0, n)) * 10) / 10;
}

export function calculateMultidimensionalRank(input: MultidimensionalInput): MultidimensionalResult {
  const weights = normalizeDimensionWeights(input.weights || DEFAULT_DIMENSION_WEIGHTS);

  const understandingMap = {
    strong_demonstrated: 90,
    developing_understanding: 68,
    partial_evidence: 50,
    needs_followup: 35,
  } as const;

  const commScore =
    input.codeUnderstandingLevel !== null
      ? understandingMap[input.codeUnderstandingLevel]
      : input.projectsWithNotesCount > 0
      ? 68
      : null;

  const projectsScore =
    input.projectsCount === 0
      ? null
      : clamp100(
          Math.min(100, 45 + input.projectsWithNotesCount * 20 + Math.max(0, input.projectsCount - input.projectsWithNotesCount) * 8),
        );

  const expScore =
    input.relevantExperienceYears === null
      ? null
      : clamp100(Math.min(100, 35 + input.relevantExperienceYears * 14));

  const practicalCandidates = [input.practicalRubricScore, input.assessmentPercentage].filter(
    (v): v is number => typeof v === 'number',
  );
  const practicalScore =
    practicalCandidates.length > 0
      ? clamp100(practicalCandidates.reduce((a, b) => a + b, 0) / practicalCandidates.length)
      : null;

  const techCandidates = [input.resumeEvidenceScore, input.assessmentPercentage, input.codeQualityScore].filter(
    (v): v is number => typeof v === 'number',
  );
  const techScore =
    techCandidates.length > 0
      ? clamp100(techCandidates.reduce((a, b) => a + b, 0) / techCandidates.length)
      : null;

  const learningScore = input.hasLearningSignals || input.projectsCount >= 2 || input.hiddenStrengthsCount > 0
    ? clamp100(65 + Math.min(25, input.hiddenStrengthsCount * 10 + input.projectsWithNotesCount * 5))
    : null;

  const transferableScore =
    input.transferableMatchScore !== null
      ? clamp100(input.transferableMatchScore)
      : input.hiddenStrengthsCount > 0 && input.resumeEvidenceScore !== null
      ? clamp100(Math.max(input.resumeEvidenceScore, 62))
      : null;

  const dimensionScores: DimensionScoreItem[] = [
    {
      key: 'essentialSkills',
      label: 'Essential skill evidence',
      weight: weights.essentialSkills,
      score: input.essentialMatchScore !== null ? clamp100(input.essentialMatchScore) : null,
      evidenceOrigin: input.essentialMatchScore !== null ? 'candidate_claim' : 'unavailable',
      note:
        input.essentialMatchScore !== null
          ? 'Derived from essential job criteria verified against submitted dossier.'
          : 'Not yet evaluated against essential requirements.',
    },
    {
      key: 'technicalCapability',
      label: 'Technical capability',
      weight: weights.technicalCapability,
      score: techScore,
      evidenceOrigin:
        input.assessmentPercentage !== null
          ? 'assessment_verified'
          : input.codeQualityScore !== null
          ? 'observed_evidence'
          : input.resumeEvidenceScore !== null
          ? 'candidate_claim'
          : 'unavailable',
      note:
        techScore !== null
          ? 'Combined signal across resume evidence, assessments, and submitted code.'
          : 'Awaiting resume screening, assessment, or code submission.',
    },
    {
      key: 'practicalProblemSolving',
      label: 'Practical problem-solving',
      weight: weights.practicalProblemSolving,
      score: practicalScore,
      evidenceOrigin: practicalScore !== null ? 'assessment_verified' : 'unavailable',
      note:
        practicalScore !== null
          ? 'Based on completed practical challenges and/or technical screening tests.'
          : 'No practical challenge or technical test submitted yet.',
    },
    {
      key: 'relevantProjects',
      label: 'Relevant project experience',
      weight: weights.relevantProjects,
      score: projectsScore,
      evidenceOrigin: projectsScore !== null ? 'observed_evidence' : 'unavailable',
      note:
        input.projectsCount > 0
          ? `${input.projectsCount} project(s) submitted (${input.projectsWithNotesCount} with detailed work notes).`
          : 'No project entries recorded yet.',
    },
    {
      key: 'codeQualityArchitecture',
      label: 'Code quality & architecture',
      weight: weights.codeQualityArchitecture,
      score: input.codeQualityScore !== null ? clamp100(input.codeQualityScore) : null,
      evidenceOrigin: input.codeQualityScore !== null ? 'observed_evidence' : 'unavailable',
      note:
        input.codeQualityScore !== null
          ? 'Observed via static analysis + structured code intelligence report.'
          : 'Optional — no code repository analyzed yet.',
    },
    {
      key: 'professionalExperience',
      label: 'Professional experience',
      weight: weights.professionalExperience,
      score: expScore,
      evidenceOrigin: expScore !== null ? 'candidate_claim' : 'unavailable',
      note:
        input.relevantExperienceYears !== null
          ? `${input.relevantExperienceYears} year(s) estimated relevant experience. Lack of years never disqualifies strong project talent.`
          : 'Experience duration not specified or entry-level applicant.',
    },
    {
      key: 'learningAdaptability',
      label: 'Learning & adaptability',
      weight: weights.learningAdaptability,
      score: learningScore,
      evidenceOrigin: learningScore !== null ? 'observed_evidence' : 'unavailable',
      note:
        learningScore !== null
          ? 'Observed from breadth of projects, cross-domain signals, and strengths beyond the JD.'
          : 'Insufficient work artifacts yet to observe learning trajectory.',
    },
    {
      key: 'technicalCommunication',
      label: 'Technical communication',
      weight: weights.technicalCommunication,
      score: commScore,
      evidenceOrigin:
        input.codeUnderstandingLevel !== null
          ? 'assessment_verified'
          : input.projectsWithNotesCount > 0
          ? 'candidate_claim'
          : 'unavailable',
      note:
        input.codeUnderstandingLevel !== null
          ? 'Assessed via Code Understanding responses.'
          : input.projectsWithNotesCount > 0
          ? 'Inferred lightly from project notes — best confirmed in interview.'
          : 'Not yet assessed.',
    },
    {
      key: 'transferableSkills',
      label: 'Transferable skills',
      weight: weights.transferableSkills,
      score: transferableScore,
      evidenceOrigin: transferableScore !== null ? 'observed_evidence' : 'unavailable',
      note:
        transferableScore !== null
          ? 'Related capabilities or adjacent stack evidence applicable to this role.'
          : 'Run screening to identify transferable skills.',
    },
    {
      key: 'overallSuitability',
      label: 'Overall role suitability',
      weight: weights.overallSuitability,
      score:
        input.resumeEvidenceScore !== null
          ? clamp100(
              input.recruiterNoteSignalsCount > 0
                ? input.resumeEvidenceScore * 0.85 + 75 * 0.15
                : input.resumeEvidenceScore,
            )
          : null,
      evidenceOrigin:
        input.recruiterNoteSignalsCount > 0
          ? 'recruiter_observation'
          : input.resumeEvidenceScore !== null
          ? 'candidate_claim'
          : 'unavailable',
      note: 'Holistic role-specific alignment across all authorized evidence.',
    },
  ];

  // Normalize match score over *available* weights so missing optional data isn't falsely treated as 0 ability.
  let availableWeight = 0;
  let weightedSum = 0;
  let strongVerifiedWeight = 0;

  for (const d of dimensionScores) {
    if (d.score !== null) {
      availableWeight += d.weight;
      weightedSum += d.score * d.weight;
      if (d.evidenceOrigin === 'assessment_verified' || d.evidenceOrigin === 'observed_evidence' || d.evidenceOrigin === 'recruiter_observation') {
        strongVerifiedWeight += d.weight;
      } else {
        strongVerifiedWeight += d.weight * 0.65;
      }
    }
  }

  const overallMatchScore = availableWeight > 0 ? clamp100(weightedSum / availableWeight) : 0;
  const rawConfidence = strongVerifiedWeight; // out of 100
  const coverageFactor = input.resumeEvidenceCoverage !== null ? input.resumeEvidenceCoverage / 100 : 1;
  const evidenceConfidence = clamp100(Math.min(100, rawConfidence * (0.65 + 0.35 * coverageFactor)));

  // Determine 5-Tier Talent Category (NEVER a rejection)
  let recommendedTier: TalentTierKey;
  if (availableWeight < 25 || (input.resumeEvidenceCoverage !== null && input.resumeEvidenceCoverage < 35 && practicalScore === null && input.codeQualityScore === null)) {
    recommendedTier = 'tier_5_insufficient';
  } else if (overallMatchScore >= 75 && (input.essentialMatchScore === null || input.essentialMatchScore >= 65) && evidenceConfidence >= 45) {
    recommendedTier = 'tier_1_strong';
  } else if (overallMatchScore >= 60) {
    recommendedTier = 'tier_2_promising';
  } else if ((transferableScore !== null && transferableScore >= 55) || input.hiddenStrengthsCount >= 2) {
    recommendedTier = 'tier_3_transferable';
  } else if (input.projectsCount > 0 || (practicalScore !== null && practicalScore >= 50) || input.hasLearningSignals) {
    recommendedTier = 'tier_4_developing';
  } else {
    recommendedTier = 'tier_5_insufficient';
  }

  return {
    overallMatchScore,
    evidenceConfidence,
    recommendedTier,
    dimensionScores,
    caveat: 'Scores reflect available role-specific evidence only — never a measure of personal worth or guaranteed future performance.',
  };
}

// ---------------------------------------------------------------------------
// 7. Intelligent Next-Action Recommendations
// ---------------------------------------------------------------------------

export type NextActionKey =
  | 'advance_interview'
  | 'invite_practical'
  | 'ask_focused_question'
  | 'request_project_explanation'
  | 'code_understanding_check'
  | 'consider_other_role'
  | 'keep_under_review'
  | 'revisit_with_evidence';

export interface NextActionRecommendation {
  action: NextActionKey;
  label: string;
  rationale: string;
  skipExtraAssessmentNote?: string;
}

export function recommendNextAction(params: {
  tier: TalentTierKey;
  evidenceConfidence: number;
  hasPracticalScore: boolean;
  hasAssessmentScore: boolean;
  hasCodeSubmission: boolean;
  hasCodeUnderstanding: boolean;
  projectsWithNotesCount: number;
  unverifiedCount: number;
  crossRoleMatchCount: number;
}): NextActionRecommendation {
  if (params.tier === 'tier_1_strong') {
    if (params.evidenceConfidence >= 65 || params.hasPracticalScore || params.hasCodeSubmission) {
      return {
        action: 'advance_interview',
        label: 'Advance to technical interview',
        rationale: 'Strong role-specific evidence is already demonstrated across multiple signals.',
        skipExtraAssessmentNote: 'Existing evidence is sufficient — avoid adding unnecessary screening tests.',
      };
    }
    return {
      action: 'ask_focused_question',
      label: 'Ask a focused question on unverified skills',
      rationale: 'Strong overall fit, with a small number of criteria best confirmed directly in conversation.',
    };
  }

  if (params.tier === 'tier_2_promising') {
    if (params.hasCodeSubmission && !params.hasCodeUnderstanding) {
      return {
        action: 'code_understanding_check',
        label: 'Conduct code understanding verification',
        rationale: 'Candidate submitted code; verifying design rationale confirms depth before investing interview time.',
      };
    }
    if (!params.hasPracticalScore && !params.hasAssessmentScore) {
      return {
        action: 'invite_practical',
        label: 'Invite to practical assessment',
        rationale: 'Good alignment with a few gaps that a short, relevant practical task can clarify fairly.',
      };
    }
    return {
      action: 'advance_interview',
      label: 'Advance to technical interview',
      rationale: 'Relevant capabilities plus verified assessment signals warrant a structured recruiter conversation.',
    };
  }

  if (params.tier === 'tier_3_transferable') {
    if (params.crossRoleMatchCount > 0) {
      return {
        action: 'consider_other_role',
        label: 'Consider for a different role',
        rationale: 'Demonstrates transferable capabilities that align strongly with another open opportunity in your workspace.',
      };
    }
    return {
      action: 'ask_focused_question',
      label: 'Ask about transferable experience',
      rationale: 'Equivalent skills may transfer well; a focused check helps evaluate adaptability fairly.',
    };
  }

  if (params.tier === 'tier_4_developing') {
    if (params.projectsWithNotesCount === 0) {
      return {
        action: 'request_project_explanation',
        label: 'Request project or portfolio explanation',
        rationale: 'Developing profile where concrete project reasoning provides far better signal than years of experience.',
      };
    }
    return {
      action: 'invite_practical',
      label: 'Invite to practical assessment',
      rationale: 'Limited formal experience, but active project work justifies a fair hands-on evaluation.',
    };
  }

  if (params.unverifiedCount > 0) {
    return {
      action: 'revisit_with_evidence',
      label: 'Revisit after gathering additional evidence',
      rationale: 'Several role requirements are currently unverified due to missing evidence — keep accessible rather than rejecting.',
    };
  }

  return {
    action: 'keep_under_review',
    label: 'Keep under recruiter review',
    rationale: 'Maintain visibility for human review and context before making any stage decision.',
  };
}

// ---------------------------------------------------------------------------
// 8. Cross-Role Talent Discovery Engine (Workspace-Scoped)
// ---------------------------------------------------------------------------

export interface CrossRoleCandidateSignal {
  candidateSkills: string[];
  candidateText: string;
  currentJobId: string;
}

export interface CrossRoleJobTarget {
  id: string;
  title: string;
  department: string;
  requiredSkills: string[];
  preferredSkills: string[];
  discipline?: string;
}

export interface CrossRoleSuggestion {
  jobId: string;
  jobTitle: string;
  department: string;
  fitScore: number;
  matchedEvidence: string[];
  rationale: string;
  consentNote: string;
}

export function computeCrossRoleMatches(
  candidate: CrossRoleCandidateSignal,
  jobs: CrossRoleJobTarget[],
): CrossRoleSuggestion[] {
  const skillSet = new Set(candidate.candidateSkills.map((s) => s.toLowerCase().trim()).filter(Boolean));
  const hay = candidate.candidateText.toLowerCase();
  const suggestions: CrossRoleSuggestion[] = [];

  for (const job of jobs) {
    if (job.id === candidate.currentJobId) continue;
    const reqs = (job.requiredSkills || []).map((s) => s.trim()).filter(Boolean);
    const prefs = (job.preferredSkills || []).map((s) => s.trim()).filter(Boolean);
    const targetSkills = [...reqs, ...prefs];
    if (targetSkills.length === 0) continue;

    const matched: string[] = [];
    for (const sk of targetSkills) {
      const low = sk.toLowerCase();
      if (skillSet.has(low) || (low.length >= 2 && hay.includes(low))) {
        matched.push(sk);
      }
    }

    const reqMatched = reqs.filter((r) => matched.includes(r)).length;
    const score =
      reqs.length > 0
        ? Math.round(((reqMatched / reqs.length) * 0.75 + (matched.length / targetSkills.length) * 0.25) * 100)
        : Math.round((matched.length / targetSkills.length) * 100);

    if (matched.length >= 2 && score >= 45) {
      suggestions.push({
        jobId: job.id,
        jobTitle: job.title,
        department: job.department,
        fitScore: Math.min(100, score),
        matchedEvidence: matched.slice(0, 8),
        rationale: `Observed evidence aligns with ${matched.length} of ${targetSkills.length} listed skill(s) for ${job.title}.`,
        consentNote: 'Suggested separately from the original application. Confirm applicant consent before moving to another role.',
      });
    }
  }

  return suggestions.sort((a, b) => b.fitScore - a.fitScore).slice(0, 3);
}

// ---------------------------------------------------------------------------
// 9. Complete 9-Stage Journey Synthesis & Contradiction Detection
// ---------------------------------------------------------------------------

export const JOURNEY_STAGES = [
  { key: 'application', label: 'Application' },
  { key: 'resume_analysis', label: 'Resume analysis' },
  { key: 'evidence_verification', label: 'Evidence verification' },
  { key: 'initial_screening', label: 'Initial screening' },
  { key: 'technical_assessment', label: 'Technical assessment' },
  { key: 'practical_challenge', label: 'Practical challenge' },
  { key: 'interview', label: 'Interview' },
  { key: 'recruiter_evaluation', label: 'Recruiter evaluation' },
  { key: 'final_decision', label: 'Final human decision' },
] as const;

export interface JourneyStageSnapshot {
  key: string;
  label: string;
  status: 'completed' | 'in_progress' | 'pending';
  summary: string;
}

export interface ContradictionSignal {
  area: string;
  observation: string;
  guidance: string;
}

export function buildJourneySummary(params: {
  pipelineStatus: string;
  resumeParsed: boolean;
  resumeMatchScore: number | null;
  verifiedQuotesCount: number;
  assessmentScore: number | null;
  practicalScore: number | null;
  codeAnalyzedCount: number;
  interviewNotesCount: number;
  finalDecisionMade: boolean;
}): {
  stages: JourneyStageSnapshot[];
  contradictions: ContradictionSignal[];
} {
  const contradictions: ContradictionSignal[] = [];
  if (
    params.resumeMatchScore !== null &&
    params.resumeMatchScore < 50 &&
    ((params.assessmentScore !== null && params.assessmentScore >= 75) ||
      (params.practicalScore !== null && params.practicalScore >= 75))
  ) {
    contradictions.push({
      area: 'Resume vs. Verified Performance',
      observation: `Resume match is ${params.resumeMatchScore}%, while verified assessment/practical score is ${params.practicalScore ?? params.assessmentScore}%.`,
      guidance: 'Candidate demonstrates stronger hands-on ability than their resume alone conveys. Prioritize demonstrated work over keyword match.',
    });
  }
  if (
    params.resumeMatchScore !== null &&
    params.resumeMatchScore >= 80 &&
    params.assessmentScore !== null &&
    params.assessmentScore < 45
  ) {
    contradictions.push({
      area: 'Strong Resume vs. Low Assessment Score',
      observation: `Resume match is ${params.resumeMatchScore}%, while assessment score is ${params.assessmentScore}%.`,
      guidance: 'Do not automatically reject — verify via a focused interview question or practical walkthrough (test anxiety or mismatch is possible).',
    });
  }

  const stages: JourneyStageSnapshot[] = [
    {
      key: 'application',
      label: 'Application',
      status: 'completed',
      summary: 'Candidate application recorded and preserved for human review.',
    },
    {
      key: 'resume_analysis',
      label: 'Resume analysis',
      status: params.resumeParsed ? 'completed' : 'pending',
      summary: params.resumeParsed
        ? 'Full resume & submitted profile dossier extracted.'
        : 'Awaiting readable resume extraction.',
    },
    {
      key: 'evidence_verification',
      label: 'Evidence verification',
      status: params.verifiedQuotesCount > 0 || params.codeAnalyzedCount > 0 ? 'completed' : 'pending',
      summary:
        params.verifiedQuotesCount > 0 || params.codeAnalyzedCount > 0
          ? `${params.verifiedQuotesCount} verbatim resume quote(s) & ${params.codeAnalyzedCount} code repo(s) checked.`
          : 'No verified excerpts or code submissions yet.',
    },
    {
      key: 'initial_screening',
      label: 'Initial screening',
      status: params.resumeMatchScore !== null ? 'completed' : 'pending',
      summary:
        params.resumeMatchScore !== null
          ? `Role-specific resume evidence score: ${params.resumeMatchScore}%.`
          : 'Not yet screened against job criteria.',
    },
    {
      key: 'technical_assessment',
      label: 'Technical assessment',
      status: params.assessmentScore !== null ? 'completed' : 'pending',
      summary:
        params.assessmentScore !== null
          ? `Completed with ${Math.round(params.assessmentScore)}%.`
          : 'Not started or not assigned.',
    },
    {
      key: 'practical_challenge',
      label: 'Practical challenge',
      status: params.practicalScore !== null ? 'completed' : 'pending',
      summary:
        params.practicalScore !== null
          ? `Rubric reviewed: ${Math.round(params.practicalScore)}/100.`
          : 'No practical challenge review recorded yet.',
    },
    {
      key: 'interview',
      label: 'Interview',
      status: params.pipelineStatus === 'interview' ? 'in_progress' : params.interviewNotesCount > 0 ? 'completed' : 'pending',
      summary:
        params.interviewNotesCount > 0
          ? `${params.interviewNotesCount} interview/reviewer note(s) recorded.`
          : 'Awaiting interview stage.',
    },
    {
      key: 'recruiter_evaluation',
      label: 'Recruiter evaluation',
      status: params.interviewNotesCount > 0 || params.pipelineStatus === 'shortlisted' ? 'completed' : 'pending',
      summary: `Current pipeline stage: ${params.pipelineStatus.replace(/_/g, ' ')}.`,
    },
    {
      key: 'final_decision',
      label: 'Final human decision',
      status: params.finalDecisionMade ? 'completed' : 'pending',
      summary: params.finalDecisionMade
        ? `Human decision recorded (${params.pipelineStatus.replace(/_/g, ' ')}).`
        : 'Awaiting human hiring decision (AI never decides).',
    },
  ];

  return { stages, contradictions };
}

// ---------------------------------------------------------------------------
// 10. Side-by-Side Same-Rubric Ranking Explanation
// ---------------------------------------------------------------------------

export interface ComparableCandidateSummary {
  name: string;
  jobId: string;
  overallMatchScore: number;
  evidenceConfidence: number;
  dimensionScores: DimensionScoreItem[];
}

export function explainRankingDelta(
  a: ComparableCandidateSummary,
  b: ComparableCandidateSummary,
): {
  comparable: boolean;
  summary: string;
  advantagesA: string[];
  advantagesB: string[];
  unverifiedNotes: string[];
} {
  if (a.jobId !== b.jobId) {
    return {
      comparable: false,
      summary: 'Candidates applying for different roles cannot be compared on one universal ranking.',
      advantagesA: [],
      advantagesB: [],
      unverifiedNotes: [],
    };
  }

  const advantagesA: string[] = [];
  const advantagesB: string[] = [];
  const unverifiedNotes: string[] = [];

  for (const dimA of a.dimensionScores) {
    const dimB = b.dimensionScores.find((d) => d.key === dimA.key);
    if (!dimB) continue;
    if (dimA.score === null || dimB.score === null) {
      if (dimA.score === null && dimB.score === null) continue;
      unverifiedNotes.push(
        `${dimA.label}: ${dimA.score === null ? a.name : b.name} has unverified evidence (not treated as zero ability).`,
      );
      continue;
    }
    const diff = Math.round((dimA.score - dimB.score) * 10) / 10;
    if (diff >= 8) {
      advantagesA.push(`${dimA.label}: +${diff} pts (${dimA.score} vs ${dimB.score})`);
    } else if (diff <= -8) {
      advantagesB.push(`${dimA.label}: +${Math.abs(diff)} pts (${dimB.score} vs ${dimA.score})`);
    }
  }

  const leader = a.overallMatchScore >= b.overallMatchScore ? a : b;
  const trailer = a.overallMatchScore >= b.overallMatchScore ? b : a;
  const gap = Math.abs(Math.round((a.overallMatchScore - b.overallMatchScore) * 10) / 10);

  return {
    comparable: true,
    summary:
      gap === 0
        ? `${a.name} and ${b.name} hold an equal role-specific match score (${a.overallMatchScore}%).`
        : `${leader.name} ranks ${gap} pts above ${trailer.name} on the same role rubric (${leader.overallMatchScore}% vs ${trailer.overallMatchScore}%, confidence ${leader.evidenceConfidence}% vs ${trailer.evidenceConfidence}%).`,
    advantagesA,
    advantagesB,
    unverifiedNotes,
  };
}
