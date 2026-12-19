import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateCategoryMatchBreakdown,
  calculateEvidenceMatch,
  normalizeTextForQuoteCheck,
  normalizeWeightsTo100,
  verifyVerbatimExcerpt,
  type ScoringCriterionInput,
} from './scoring.ts';

describe('calculateEvidenceMatch', () => {
  it('returns zero scores and insufficient evidence when total weight is zero', () => {
    const result = calculateEvidenceMatch([]);
    assert.equal(result.evidenceMatchScore, 0);
    assert.equal(result.evidenceCoverage, 0);
    assert.equal(result.recommendation, 'insufficient_evidence');
  });

  it('computes exact weighted evidence score for a strong match with all essentials evidenced', () => {
    const items: ScoringCriterionInput[] = [
      {
        criterionId: 'c1',
        criterionName: 'TypeScript & Node.js',
        weight: 40,
        essential: true,
        status: 'strong_evidence',
        evidenceExcerpt: 'Built distributed APIs in Node.js and TypeScript for 6 years.',
      },
      {
        criterionId: 'c2',
        criterionName: 'PostgreSQL',
        weight: 30,
        essential: true,
        status: 'strong_evidence',
        evidenceExcerpt: 'Designed multi-tenant PostgreSQL schemas and query optimizations.',
      },
      {
        criterionId: 'c3',
        criterionName: 'Cloud Infrastructure',
        weight: 30,
        essential: false,
        status: 'partial_evidence',
        evidenceExcerpt: 'Deployed services to Docker containers.',
      },
    ];

    const result = calculateEvidenceMatch(items);
    assert.equal(result.evidenceMatchScore, 85);
    assert.equal(result.evidenceCoverage, 100);
    assert.equal(result.essentialMissingCount, 0);
    assert.equal(result.recommendation, 'strong_potential_match');
  });

  it('downgrades high score from strong match to review when an essential requirement is missing', () => {
    const items: ScoringCriterionInput[] = [
      {
        criterionId: 'c1',
        criterionName: 'Distributed Systems',
        weight: 80,
        essential: false,
        status: 'strong_evidence',
        evidenceExcerpt: 'Led high-throughput backend platform.',
      },
      {
        criterionId: 'c2',
        criterionName: 'Go Language',
        weight: 20,
        essential: true,
        status: 'not_evidenced',
        evidenceExcerpt: null,
      },
    ];

    const result = calculateEvidenceMatch(items);
    assert.equal(result.evidenceMatchScore, 80);
    assert.equal(result.essentialMissingCount, 1);
    assert.equal(result.recommendation, 'potential_match_review');
  });

  it('separates unclear items into evidenceCoverage and marks insufficient evidence when coverage is low', () => {
    const items: ScoringCriterionInput[] = [
      {
        criterionId: 'c1',
        criterionName: 'Backend APIs',
        weight: 30,
        essential: true,
        status: 'strong_evidence',
        evidenceExcerpt: 'Developed REST APIs.',
      },
      {
        criterionId: 'c2',
        criterionName: 'SQL Performance',
        weight: 35,
        essential: true,
        status: 'unclear',
        evidenceExcerpt: null,
      },
      {
        criterionId: 'c3',
        criterionName: 'Observability',
        weight: 35,
        essential: false,
        status: 'unclear',
        evidenceExcerpt: null,
      },
    ];

    const result = calculateEvidenceMatch(items);
    assert.equal(result.evidenceCoverage, 30);
    assert.equal(result.unclearWeightTotal, 70);
    assert.equal(result.scoredWeightTotal, 30);
    assert.equal(result.evidenceMatchScore, 30);
    assert.equal(result.recommendation, 'insufficient_evidence');
  });

  it('respects custom workspace thresholds', () => {
    const items: ScoringCriterionInput[] = [
      {
        criterionId: 'c1',
        criterionName: 'API Design',
        weight: 100,
        essential: true,
        status: 'partial_evidence',
        evidenceExcerpt: 'Built simple endpoints.',
      },
    ];
    const strict = calculateEvidenceMatch(items, { strongMatchThreshold: 80, reviewMatchThreshold: 60 });
    assert.equal(strict.evidenceMatchScore, 50);
    assert.equal(strict.recommendation, 'low_evidence_alignment');

    const lenient = calculateEvidenceMatch(items, { strongMatchThreshold: 50, reviewMatchThreshold: 30 });
    assert.equal(lenient.recommendation, 'strong_potential_match');
  });
});

describe('verifyVerbatimExcerpt', () => {
  const sampleResume =
    'Senior Backend Engineer at Northstar Cloud (2021–2025). Designed multi-tenant PostgreSQL schemas handling 12,000 requests/sec. Led migration from monolith to Node.js and TypeScript microservices.';

  it('accepts exact and smart-punctuation normalized quotes', () => {
    assert.equal(
      verifyVerbatimExcerpt('Designed multi-tenant PostgreSQL schemas handling 12,000 requests/sec', sampleResume),
      true,
    );
    assert.equal(
      verifyVerbatimExcerpt('(2021-2025). Designed multi-tenant PostgreSQL schemas', sampleResume),
      true,
    );
  });

  it('accepts ellipsis-separated segments present in the resume', () => {
    assert.equal(
      verifyVerbatimExcerpt('Senior Backend Engineer... Node.js and TypeScript microservices', sampleResume),
      true,
    );
  });

  it('rejects fabricated or overly short quotes', () => {
    assert.equal(verifyVerbatimExcerpt('Architected Kubernetes clusters in Rust for 10M users', sampleResume), false);
    assert.equal(verifyVerbatimExcerpt('Java', sampleResume), false);
    assert.equal(verifyVerbatimExcerpt(null, sampleResume), false);
  });

  it('normalizes curly quotes and dashes consistently', () => {
    assert.equal(normalizeTextForQuoteCheck('“Node.js” — 2021–2025'), 'node.js - 2021-2025');
  });
});

describe('normalizeWeightsTo100', () => {
  it('normalizes uneven positive weights to sum exactly to 100', () => {
    const normalized = normalizeWeightsTo100([
      { name: 'A', weight: 10 },
      { name: 'B', weight: 10 },
      { name: 'C', weight: 10 },
    ]);
    const total = normalized.reduce((acc, c) => acc + c.weight, 0);
    assert.equal(total, 100);
    assert.ok(normalized.every((c) => c.weight >= 1));
  });

  it('distributes evenly when all incoming weights are zero', () => {
    const normalized = normalizeWeightsTo100([
      { name: 'A', weight: 0 },
      { name: 'B', weight: 0 },
      { name: 'C', weight: 0 },
      { name: 'D', weight: 0 },
    ]);
    assert.deepEqual(
      normalized.map((c) => c.weight),
      [25, 25, 25, 25],
    );
  });

  it('returns an empty array for empty input', () => {
    assert.deepEqual(normalizeWeightsTo100([]), []);
  });
});

describe('calculateCategoryMatchBreakdown', () => {
  it('separates required (essential) and preferred criteria scores accurately', () => {
    const breakdown = calculateCategoryMatchBreakdown([
      { criterionName: 'TypeScript', weight: 40, essential: true, status: 'strong_evidence' },
      { criterionName: 'PostgreSQL', weight: 20, essential: true, status: 'not_evidenced' },
      { criterionName: 'Kubernetes', weight: 20, essential: false, status: 'partial_evidence' },
      { criterionName: 'Redis', weight: 20, essential: false, status: 'strong_evidence' },
    ]);
    assert.equal(breakdown.requiredCount, 2);
    assert.equal(breakdown.requiredMatchScore, 66.7);
    assert.equal(breakdown.preferredCount, 2);
    assert.equal(breakdown.preferredMatchScore, 75);
    assert.deepEqual(breakdown.missingEssentialNames, ['PostgreSQL']);
  });

  it('returns null scores when a category has no criteria', () => {
    const breakdown = calculateCategoryMatchBreakdown([
      { criterionName: 'Communication', weight: 50, essential: false, status: 'unclear' },
    ]);
    assert.equal(breakdown.requiredMatchScore, null);
    assert.equal(breakdown.requiredCount, 0);
    assert.equal(breakdown.preferredMatchScore, 0);
    assert.equal(breakdown.preferredCount, 1);
    assert.deepEqual(breakdown.missingEssentialNames, []);
  });
});
