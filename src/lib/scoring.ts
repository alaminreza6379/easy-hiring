export type EvidenceStatus = 'strong_evidence' | 'partial_evidence' | 'not_evidenced' | 'unclear';
export type RecommendationTier =
  | 'strong_potential_match'
  | 'potential_match_review'
  | 'insufficient_evidence'
  | 'low_evidence_alignment';

export interface ScoringCriterionInput {
  criterionId: string;
  criterionName: string;
  weight: number;
  essential: boolean;
  status: EvidenceStatus;
  evidenceExcerpt: string | null;
}

export interface DeterministicScoreResult {
  evidenceMatchScore: number; // 0-100 rounded to 1 decimal
  evidenceCoverage: number; // 0-100 percentage of weight confidently assessable
  scoredWeightTotal: number;
  unclearWeightTotal: number;
  totalWeight: number;
  essentialMissingCount: number;
  recommendation: RecommendationTier;
}

export interface ScoringThresholds {
  strongMatchThreshold?: number;
  reviewMatchThreshold?: number;
}

const STATUS_VALUE: Record<Exclude<EvidenceStatus, 'unclear'>, number> = {
  strong_evidence: 1.0,
  partial_evidence: 0.5,
  not_evidenced: 0.0,
};

/**
 * Deterministic backend calculation for Resume Evidence Match.
 * Never lets the LLM invent an arbitrary overall score.
 * Unclear items are separated out and tracked via Evidence Coverage.
 */
export function calculateEvidenceMatch(
  items: ScoringCriterionInput[],
  thresholds: ScoringThresholds = {},
): DeterministicScoreResult {
  const strongThreshold = thresholds.strongMatchThreshold ?? 75;
  const reviewThreshold = thresholds.reviewMatchThreshold ?? 50;

  let totalWeight = 0;
  let scoredWeightTotal = 0;
  let unclearWeightTotal = 0;
  let earnedWeightedPoints = 0;
  let essentialMissingCount = 0;

  for (const item of items) {
    const w = Math.max(0, Number.isFinite(item.weight) ? item.weight : 0);
    totalWeight += w;
    if (item.status === 'unclear') {
      unclearWeightTotal += w;
    } else {
      scoredWeightTotal += w;
      earnedWeightedPoints += w * STATUS_VALUE[item.status];
      if (item.essential && item.status === 'not_evidenced') {
        essentialMissingCount += 1;
      }
    }
  }

  if (totalWeight <= 0) {
    return {
      evidenceMatchScore: 0,
      evidenceCoverage: 0,
      scoredWeightTotal: 0,
      unclearWeightTotal: 0,
      totalWeight: 0,
      essentialMissingCount: 0,
      recommendation: 'insufficient_evidence',
    };
  }

  const evidenceCoverage = roundOneDecimal((scoredWeightTotal / totalWeight) * 100);
  // Normalize over total weight so missing/unclear evidence doesn't artificially inflate score,
  // while exposing evidenceCoverage separately so recruiters see why a score is low.
  const rawMatch = (earnedWeightedPoints / totalWeight) * 100;
  const evidenceMatchScore = roundOneDecimal(Math.min(100, Math.max(0, rawMatch)));

  let recommendation: RecommendationTier;
  if (evidenceCoverage < 40 || (scoredWeightTotal > 0 && evidenceMatchScore < 20 && unclearWeightTotal >= totalWeight * 0.4)) {
    recommendation = 'insufficient_evidence';
  } else if (evidenceMatchScore >= strongThreshold && essentialMissingCount === 0) {
    recommendation = 'strong_potential_match';
  } else if (evidenceMatchScore >= reviewThreshold) {
    recommendation = 'potential_match_review';
  } else if (unclearWeightTotal >= totalWeight * 0.35) {
    recommendation = 'insufficient_evidence';
  } else {
    recommendation = 'low_evidence_alignment';
  }

  return {
    evidenceMatchScore,
    evidenceCoverage,
    scoredWeightTotal: roundOneDecimal(scoredWeightTotal),
    unclearWeightTotal: roundOneDecimal(unclearWeightTotal),
    totalWeight: roundOneDecimal(totalWeight),
    essentialMissingCount,
    recommendation,
  };
}

export interface CategoryMatchBreakdown {
  requiredMatchScore: number | null;
  requiredCount: number;
  preferredMatchScore: number | null;
  preferredCount: number;
  missingEssentialNames: string[];
}

/**
 * Deterministic Required (essential) vs Preferred match breakdown for explainable candidate reports.
 */
export function calculateCategoryMatchBreakdown(
  items: (Pick<ScoringCriterionInput, 'criterionName' | 'weight' | 'essential' | 'status'>)[],
): CategoryMatchBreakdown {
  let reqTotal = 0;
  let reqEarned = 0;
  let reqCount = 0;

  let prefTotal = 0;
  let prefEarned = 0;
  let prefCount = 0;

  const missingEssentialNames: string[] = [];

  for (const item of items) {
    const w = Math.max(0, Number.isFinite(item.weight) ? item.weight : 0);
    const earned = item.status === 'unclear' ? 0 : w * STATUS_VALUE[item.status];
    if (item.essential) {
      reqCount += 1;
      reqTotal += w;
      reqEarned += earned;
      if (item.status === 'not_evidenced') {
        missingEssentialNames.push(item.criterionName);
      }
    } else {
      prefCount += 1;
      prefTotal += w;
      prefEarned += earned;
    }
  }

  return {
    requiredMatchScore: reqTotal > 0 ? roundOneDecimal((reqEarned / reqTotal) * 100) : null,
    requiredCount: reqCount,
    preferredMatchScore: prefTotal > 0 ? roundOneDecimal((prefEarned / prefTotal) * 100) : null,
    preferredCount: prefCount,
    missingEssentialNames,
  };
}

export function normalizeTextForQuoteCheck(input: string): string {
  return input
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^a-z0-9+#.%/\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Verifies that a quoted verbatim excerpt returned by the AI actually
 * exists in the extracted resume text (defends against hallucinated quotes).
 */
export function verifyVerbatimExcerpt(excerpt: string | null | undefined, resumeText: string): boolean {
  if (!excerpt || excerpt.trim().length < 6) {
    return false;
  }
  const normalizedResume = normalizeTextForQuoteCheck(resumeText);
  const normalizedExcerpt = normalizeTextForQuoteCheck(excerpt);
  if (!normalizedExcerpt) return false;
  if (normalizedResume.includes(normalizedExcerpt)) {
    return true;
  }
  // Check relaxed token-window containment for excerpts separated by PDF line wraps or ellipses
  const segments = normalizedExcerpt
    .split(/\.{2,}/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8);
  if (segments.length > 1) {
    return segments.every((seg) => normalizedResume.includes(seg));
  }
  const tokens = normalizedExcerpt.split(' ').filter((t) => t.length > 2);
  if (tokens.length >= 4) {
    let matched = 0;
    for (const token of tokens) {
      if (normalizedResume.includes(token)) matched += 1;
    }
    return matched / tokens.length >= 0.85;
  }
  return false;
}

export function normalizeWeightsTo100<T extends { weight: number }>(criteria: T[]): T[] {
  if (criteria.length === 0) return [];
  const total = criteria.reduce((sum, c) => sum + Math.max(0, c.weight), 0);
  if (total === 0) {
    const base = Math.floor(100 / criteria.length);
    const rem = 100 - base * criteria.length;
    return criteria.map((c, idx) => ({
      ...c,
      weight: base + (idx === 0 ? rem : 0),
    }));
  }
  const scaled = criteria.map((c) => Math.max(1, Math.round((Math.max(0, c.weight) / total) * 100)));
  let diff = 100 - scaled.reduce((s, v) => s + v, 0);
  let i = 0;
  while (diff !== 0 && i < scaled.length * 4) {
    const idx = i % scaled.length;
    if (diff > 0) {
      scaled[idx] += 1;
      diff -= 1;
    } else if (scaled[idx] > 1) {
      scaled[idx] -= 1;
      diff += 1;
    }
    i += 1;
  }
  return criteria.map((c, idx) => ({ ...c, weight: scaled[idx] }));
}

export function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export const RECOMMENDATION_LABELS: Record<RecommendationTier, string> = {
  strong_potential_match: 'Strong potential match',
  potential_match_review: 'Potential match — further review',
  insufficient_evidence: 'Insufficient evidence',
  low_evidence_alignment: 'Low resume evidence alignment',
};

export const EVIDENCE_STATUS_LABELS: Record<EvidenceStatus, string> = {
  strong_evidence: 'Strong evidence',
  partial_evidence: 'Partial evidence',
  not_evidenced: 'Not evidenced',
  unclear: 'Unclear',
};
