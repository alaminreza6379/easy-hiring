import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildJourneySummary,
  calculateMultidimensionalRank,
  computeCrossRoleMatches,
  DEFAULT_DIMENSION_WEIGHTS,
  detectRequirementIssues,
  explainRankingDelta,
  getDefaultRequirementClass,
  normalizeDimensionWeights,
  recommendNextAction,
  type ClassifiedCriterion,
} from './talentFirst.ts';

test('getDefaultRequirementClass classifies A-E appropriately', () => {
  assert.equal(
    getDefaultRequirementClass({
      id: '1',
      name: 'Node.js APIs',
      category: 'required_skill',
      description: 'Core backend development',
      weight: 25,
      essential: true,
    }),
    'essential',
  );
  assert.equal(
    getDefaultRequirementClass({
      id: '2',
      name: 'Jira workflows',
      category: 'required_skill',
      description: 'Ticket tracking in Jira',
      weight: 5,
      essential: false,
    }),
    'trainable',
  );
  assert.equal(
    getDefaultRequirementClass({
      id: '3',
      name: 'AWS Certified',
      category: 'certification',
      description: 'Cloud cert',
      weight: 5,
      essential: false,
    }),
    'preferred',
  );
  assert.equal(
    getDefaultRequirementClass({
      id: '4',
      name: 'SQL databases',
      category: 'required_skill',
      description: 'Relational data modeling',
      weight: 10,
      essential: false,
    }),
    'transferable',
  );
});

test('detectRequirementIssues flags overly restrictive, unrealistic, contradictory, and pedigree requirements', () => {
  const criteria: ClassifiedCriterion[] = [
    { id: '1', name: 'A', category: 'required_skill', description: '5+ years experience', weight: 20, essential: true, requirementClass: 'essential' },
    { id: '2', name: 'B', category: 'required_skill', description: 'Core B', weight: 20, essential: true, requirementClass: 'essential' },
    { id: '3', name: 'C', category: 'required_skill', description: 'Core C', weight: 20, essential: true, requirementClass: 'essential' },
    { id: '4', name: 'D', category: 'required_skill', description: 'Core D', weight: 20, essential: true, requirementClass: 'essential' },
    { id: '5', name: 'E', category: 'required_skill', description: 'Core E', weight: 20, essential: true, requirementClass: 'essential' },
  ];
  const issues = detectRequirementIssues({
    title: 'Junior Software Engineer',
    seniority: 'Junior',
    workArrangement: 'Remote',
    description: 'Fully remote role, must be onsite 5 days. No experience required. Must be from a Tier-1 college.',
    criteria,
  });
  const codes = new Set(issues.map((i) => i.code));
  assert.ok(codes.has('overly_restrictive_essentials'));
  assert.ok(codes.has('unrealistic_experience_for_seniority'));
  assert.ok(codes.has('contradictory_experience'));
  assert.ok(codes.has('contradictory_location'));
  assert.ok(codes.has('pedigree_bias_risk'));
});

test('normalizeDimensionWeights always sums to 100', () => {
  const res = normalizeDimensionWeights({
    essentialSkills: 50,
    technicalCapability: 50,
    practicalProblemSolving: 0,
    relevantProjects: 20,
    codeQualityArchitecture: 0,
    professionalExperience: 0,
    learningAdaptability: 0,
    technicalCommunication: 0,
    transferableSkills: 0,
    overallSuitability: 0,
  });
  const total = Object.values(res).reduce((a, b) => a + b, 0);
  assert.equal(total, 100);

  const fallback = normalizeDimensionWeights({
    essentialSkills: 0,
    technicalCapability: 0,
    practicalProblemSolving: 0,
    relevantProjects: 0,
    codeQualityArchitecture: 0,
    professionalExperience: 0,
    learningAdaptability: 0,
    technicalCommunication: 0,
    transferableSkills: 0,
    overallSuitability: 0,
  });
  assert.deepEqual(fallback, DEFAULT_DIMENSION_WEIGHTS);
});

test('calculateMultidimensionalRank keeps missing evidence unverified (null) and assigns tiers fairly', () => {
  const strong = calculateMultidimensionalRank({
    resumeEvidenceScore: 86,
    resumeEvidenceCoverage: 90,
    essentialMatchScore: 88,
    transferableMatchScore: 80,
    assessmentPercentage: 84,
    practicalRubricScore: 90,
    codeQualityScore: 82,
    codeUnderstandingLevel: 'strong_demonstrated',
    projectsCount: 3,
    projectsWithNotesCount: 3,
    relevantExperienceYears: 4,
    hasLearningSignals: true,
    recruiterNoteSignalsCount: 1,
    hiddenStrengthsCount: 2,
  });
  assert.equal(strong.recommendedTier, 'tier_1_strong');
  assert.ok(strong.overallMatchScore >= 75);
  assert.ok(strong.evidenceConfidence >= 60);

  const sparse = calculateMultidimensionalRank({
    resumeEvidenceScore: null,
    resumeEvidenceCoverage: null,
    essentialMatchScore: null,
    transferableMatchScore: null,
    assessmentPercentage: null,
    practicalRubricScore: null,
    codeQualityScore: null,
    codeUnderstandingLevel: null,
    projectsCount: 0,
    projectsWithNotesCount: 0,
    relevantExperienceYears: null,
    hasLearningSignals: false,
    recruiterNoteSignalsCount: 0,
    hiddenStrengthsCount: 0,
  });
  assert.equal(sparse.recommendedTier, 'tier_5_insufficient');
  assert.equal(sparse.dimensionScores.every((d) => d.score === null), true);
  assert.equal(sparse.dimensionScores.every((d) => d.evidenceOrigin === 'unavailable'), true);
});

test('recommendNextAction avoids redundant extra tests when evidence is strong and suggests cross-role for Tier 3', () => {
  const t1 = recommendNextAction({
    tier: 'tier_1_strong',
    evidenceConfidence: 78,
    hasPracticalScore: true,
    hasAssessmentScore: true,
    hasCodeSubmission: true,
    hasCodeUnderstanding: true,
    projectsWithNotesCount: 2,
    unverifiedCount: 0,
    crossRoleMatchCount: 0,
  });
  assert.equal(t1.action, 'advance_interview');
  assert.ok(Boolean(t1.skipExtraAssessmentNote));

  const t3 = recommendNextAction({
    tier: 'tier_3_transferable',
    evidenceConfidence: 55,
    hasPracticalScore: false,
    hasAssessmentScore: false,
    hasCodeSubmission: false,
    hasCodeUnderstanding: false,
    projectsWithNotesCount: 1,
    unverifiedCount: 1,
    crossRoleMatchCount: 2,
  });
  assert.equal(t3.action, 'consider_other_role');
});

test('computeCrossRoleMatches excludes current job and returns evidence-backed alternatives', () => {
  const matches = computeCrossRoleMatches(
    {
      candidateSkills: ['Python', 'SQL', 'FastAPI', 'Docker'],
      candidateText: 'Built Python FastAPI microservices backed by PostgreSQL SQL and Docker.',
      currentJobId: 'job-a',
    },
    [
      { id: 'job-a', title: 'Frontend Engineer', department: 'Eng', requiredSkills: ['React', 'TypeScript'], preferredSkills: [] },
      { id: 'job-b', title: 'Data / Backend Engineer', department: 'Data', requiredSkills: ['Python', 'SQL'], preferredSkills: ['Docker'] },
    ],
  );
  assert.equal(matches.length, 1);
  assert.equal(matches[0].jobId, 'job-b');
  assert.ok(matches[0].fitScore >= 80);
  assert.ok(matches[0].consentNote.toLowerCase().includes('consent'));
});

test('buildJourneySummary builds 9 stages and detects divergent signals', () => {
  const result = buildJourneySummary({
    pipelineStatus: 'screening',
    resumeParsed: true,
    resumeMatchScore: 38,
    verifiedQuotesCount: 2,
    assessmentScore: 86,
    practicalScore: 88,
    codeAnalyzedCount: 1,
    interviewNotesCount: 0,
    finalDecisionMade: false,
  });
  assert.equal(result.stages.length, 9);
  assert.equal(result.contradictions.length, 1);
  assert.ok(result.contradictions[0].area.includes('Resume vs. Verified Performance'));
});

test('explainRankingDelta blocks cross-job comparison and explains same-job deltas', () => {
  const cross = explainRankingDelta(
    { name: 'A', jobId: 'j1', overallMatchScore: 80, evidenceConfidence: 70, dimensionScores: [] },
    { name: 'B', jobId: 'j2', overallMatchScore: 70, evidenceConfidence: 70, dimensionScores: [] },
  );
  assert.equal(cross.comparable, false);

  const same = explainRankingDelta(
    {
      name: 'Maya',
      jobId: 'j1',
      overallMatchScore: 82,
      evidenceConfidence: 78,
      dimensionScores: [
        { key: 'relevantProjects', label: 'Relevant project experience', weight: 14, score: 90, evidenceOrigin: 'observed_evidence', note: '' },
        { key: 'codeQualityArchitecture', label: 'Code quality & architecture', weight: 10, score: null, evidenceOrigin: 'unavailable', note: '' },
      ],
    },
    {
      name: 'Liam',
      jobId: 'j1',
      overallMatchScore: 68,
      evidenceConfidence: 70,
      dimensionScores: [
        { key: 'relevantProjects', label: 'Relevant project experience', weight: 14, score: 65, evidenceOrigin: 'observed_evidence', note: '' },
        { key: 'codeQualityArchitecture', label: 'Code quality & architecture', weight: 10, score: 75, evidenceOrigin: 'observed_evidence', note: '' },
      ],
    },
  );
  assert.equal(same.comparable, true);
  assert.equal(same.advantagesA.length, 1);
  assert.equal(same.unverifiedNotes.length, 1);
  assert.ok(same.summary.includes('Maya ranks 14 pts above Liam'));
});
