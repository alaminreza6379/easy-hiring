import type {
  CandidateEvaluationPayload,
  CodeEvidenceFinding,
  CodeUnderstandingEvaluation,
  JobCriterion,
  TalentEvidenceSource,
} from '../../../src/db/schema.ts';

export type EvidenceGraphLevel = 'strong' | 'moderate' | 'limited' | 'none';

export interface BuiltEvidenceLink {
  criterionId: string;
  skillName: string;
  jobRequirement: string;
  resumeClaim: string;
  submittedWorkEvidence: string;
  assessmentVerification: string;
  unverifiedGap: string;
  evidenceLevel: EvidenceGraphLevel;
  sources: TalentEvidenceSource[];
}

export interface EvidenceGraphInput {
  criteria: JobCriterion[];
  resumeEvaluation: CandidateEvaluationPayload | null;
  resumeTechnicalSkills: string[];
  codeSubmissions: {
    id: string;
    repoName: string;
    repoUrl: string | null;
    primaryLanguage: string | null;
    detectedFrameworks: string[];
    findings: CodeEvidenceFinding[];
  }[];
  practicalSubmissions: {
    id: string;
    title: string;
    selectedLanguage: string;
    status: string;
    designExplanation: string | null;
    reviewScore: number | null;
  }[];
  assessmentResults: {
    id: string;
    title: string;
    percentage: number;
    evaluatedAt: string;
  }[];
  codeUnderstandings: {
    id: string;
    title: string;
    evaluation: CodeUnderstandingEvaluation | null;
  }[];
  recruiterNotes: {
    id: string;
    content: string;
    authorName: string | null;
  }[];
  jobCandidateId: string;
}

function tokenizeSkill(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !['and', 'the', 'with', 'for', 'experience', 'knowledge', 'skills', 'years'].includes(t));
}

function textMatchesSkill(haystack: string, tokens: string[]): boolean {
  if (!haystack || tokens.length === 0) return false;
  const lower = haystack.toLowerCase();
  return tokens.some((t) => lower.includes(t));
}

/**
 * Deterministically constructs the Talent Evidence Graph (A/B/C/D/E) connecting
 * job requirements, resume claims, code repository evidence, practical assessments,
 * code understanding evaluations, and recruiter observations.
 * Never equates missing evidence with lack of ability.
 */
export function buildTalentEvidenceGraph(input: EvidenceGraphInput): BuiltEvidenceLink[] {
  const results: BuiltEvidenceLink[] = [];

  for (const crit of input.criteria) {
    const tokens = tokenizeSkill(crit.name);
    const sources: TalentEvidenceSource[] = [];

    // A. Job Requirement
    const jobRequirement = `${crit.name} (${crit.essential ? 'Required / essential' : 'Preferred'}, ${crit.weight}% weight)${crit.description ? `: ${crit.description}` : ''}`;
    sources.push({
      type: 'job_requirement',
      label: `Job criterion: ${crit.name}`,
      refId: crit.id,
      excerpt: crit.description || crit.name,
    });

    // B. Resume Claim
    const resumeEvalItem = input.resumeEvaluation?.criterionEvaluations.find(
      (ce) => ce.criterionId === crit.id || ce.criterionName.toLowerCase() === crit.name.toLowerCase(),
    );
    const matchedResumeSkill = input.resumeTechnicalSkills.find((s) => textMatchesSkill(s, tokens));
    let resumeClaim = 'No explicit claim documented in the uploaded resume (missing evidence does not prove lack of ability).';
    let hasResumeEvidence = false;
    if (resumeEvalItem && resumeEvalItem.status !== 'not_evidenced' && resumeEvalItem.status !== 'unclear') {
      hasResumeEvidence = true;
      resumeClaim = resumeEvalItem.evidenceExcerpt
        ? `${resumeEvalItem.status === 'strong_evidence' ? 'Strong' : 'Partial'} resume claim: “${resumeEvalItem.evidenceExcerpt.slice(0, 220)}”`
        : resumeEvalItem.explanation;
      sources.push({
        type: 'resume',
        label: resumeEvalItem.evidenceSource || 'Candidate resume',
        refId: input.jobCandidateId,
        excerpt: resumeEvalItem.evidenceExcerpt || resumeEvalItem.explanation,
        route: `/app/candidates/${input.jobCandidateId}`,
      });
    } else if (matchedResumeSkill) {
      hasResumeEvidence = true;
      resumeClaim = `Listed "${matchedResumeSkill}" in resume skills section.`;
      sources.push({
        type: 'resume',
        label: 'Resume skills list',
        refId: input.jobCandidateId,
        excerpt: matchedResumeSkill,
        route: `/app/candidates/${input.jobCandidateId}`,
      });
    }

    // C. Submitted Code / Practical Work Evidence
    const matchingCodeFindings: { repoName: string; finding: CodeEvidenceFinding; subId: string }[] = [];
    let matchingRepoStack = '';
    for (const sub of input.codeSubmissions) {
      const stackText = [sub.primaryLanguage || '', ...sub.detectedFrameworks].join(' ');
      if (!matchingRepoStack && textMatchesSkill(stackText, tokens)) {
        matchingRepoStack = `${sub.repoName} (${stackText.trim()})`;
      }
      for (const f of sub.findings) {
        const hay = `${f.filePath} ${f.observedImplementation} ${f.engineeringPrinciple} ${f.snippet}`;
        if (textMatchesSkill(hay, tokens)) {
          matchingCodeFindings.push({ repoName: sub.repoName, finding: f, subId: sub.id });
        }
      }
    }

    let submittedWorkEvidence = 'No linked repository or code submission yet (cannot verify from code alone).';
    let hasStrongCode = false;
    let hasAnyCode = false;
    if (matchingCodeFindings.length > 0) {
      hasAnyCode = true;
      const top = matchingCodeFindings[0];
      hasStrongCode = matchingCodeFindings.some((m) => m.finding.kind === 'strength');
      submittedWorkEvidence = `Observed in ${top.repoName} (${top.finding.filePath}:${top.finding.lineRange}) — ${top.finding.observedImplementation}`;
      sources.push({
        type: 'code_repo',
        label: `${top.repoName} · ${top.finding.filePath}`,
        refId: top.subId,
        excerpt: top.finding.snippet.slice(0, 220) || top.finding.observedImplementation,
        route: `/app/code-intelligence?submissionId=${top.subId}`,
      });
    } else if (matchingRepoStack) {
      hasAnyCode = true;
      submittedWorkEvidence = `Repository stack match detected in ${matchingRepoStack}. Further deep review recommended.`;
    } else if (input.practicalSubmissions.length > 0) {
      const prac = input.practicalSubmissions.find((p) =>
        textMatchesSkill(`${p.title} ${p.selectedLanguage} ${p.designExplanation || ''}`, tokens),
      );
      if (prac) {
        hasAnyCode = true;
        submittedWorkEvidence = `Submitted practical challenge "${prac.title}" (${prac.selectedLanguage}, status: ${prac.status}).`;
        sources.push({
          type: 'practical_challenge',
          label: prac.title,
          refId: prac.id,
          excerpt: (prac.designExplanation || prac.selectedLanguage).slice(0, 200),
        });
      }
    }

    // D. Assessment / Code Understanding / Recruiter Observation Verification
    const verifications: string[] = [];
    let hasAssessmentVerification = false;
    for (const a of input.assessmentResults) {
      if (textMatchesSkill(a.title, tokens) || a.percentage >= 0) {
        if (textMatchesSkill(a.title, tokens)) {
          hasAssessmentVerification = true;
          verifications.push(`Assessment "${a.title}": ${Math.round(a.percentage)}%`);
          sources.push({
            type: 'assessment',
            label: a.title,
            refId: a.id,
            excerpt: `Scored ${Math.round(a.percentage)}%`,
          });
        }
      }
    }
    for (const cu of input.codeUnderstandings) {
      if (cu.evaluation) {
        hasAssessmentVerification = true;
        verifications.push(
          `Code Understanding "${cu.title}": ${cu.evaluation.overallUnderstanding.replace(/_/g, ' ')}`,
        );
        sources.push({
          type: 'code_understanding',
          label: cu.title,
          refId: cu.id,
          excerpt: cu.evaluation.summary.slice(0, 200),
          route: `/app/code-understanding?id=${cu.id}`,
        });
      }
    }
    for (const note of input.recruiterNotes) {
      if (textMatchesSkill(note.content, tokens)) {
        verifications.push(`Recruiter note (${note.authorName || 'Reviewer'}): "${note.content.slice(0, 140)}"`);
        sources.push({
          type: 'recruiter_note',
          label: `Note by ${note.authorName || 'Reviewer'}`,
          refId: note.id,
          excerpt: note.content.slice(0, 200),
        });
      }
    }
    const assessmentVerification =
      verifications.length > 0
        ? verifications.join(' · ')
        : 'Not yet tested via a role-specific assessment or code understanding session.';

    // E. What remains unverified + honest evidence level
    const missingPieces: string[] = [];
    if (!hasResumeEvidence) missingPieces.push('resume documentation');
    if (!hasAnyCode) missingPieces.push('submitted code evidence');
    if (!hasAssessmentVerification) missingPieces.push('interactive assessment verification');

    const unverifiedGap =
      missingPieces.length === 0
        ? 'Multi-source evidence available; confirm production context during live human interview.'
        : `Unverified via ${missingPieces.join(', ')}. Absence of evidence should be clarified directly, not assumed as lack of ability.`;

    let evidenceLevel: EvidenceGraphLevel = 'none';
    const signalCount = (hasResumeEvidence ? 1 : 0) + (hasAnyCode ? 1 : 0) + (hasAssessmentVerification ? 1 : 0);
    if (signalCount >= 3 || (hasStrongCode && hasAssessmentVerification) || (hasResumeEvidence && hasStrongCode)) {
      evidenceLevel = 'strong';
    } else if (signalCount === 2 || hasStrongCode || hasAssessmentVerification) {
      evidenceLevel = 'moderate';
    } else if (signalCount === 1) {
      evidenceLevel = 'limited';
    }

    results.push({
      criterionId: crit.id,
      skillName: crit.name,
      jobRequirement,
      resumeClaim,
      submittedWorkEvidence,
      assessmentVerification,
      unverifiedGap,
      evidenceLevel,
      sources,
    });
  }

  return results;
}
