import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  applicantEducation,
  applicantGithubConnections,
  applicantGithubRepositories,
  applicantProfiles,
  applicantProjects,
  applicantSkills,
  candidateEvaluations,
  candidates,
  jobApplications,
  jobCandidates,
  jobs,
  pipelineEvents,
  screeningRuns,
  workspaces,
} from '../../src/db/schema.ts';
import { evaluateCandidateAgainstJob } from './ai/aiServices.ts';

export interface ApplicantDossierInput {
  resumeExtractedText?: string | null;
  summary?: string | null;
  headline?: string | null;
  discipline?: string | null;
  college?: string | null;
  coverNote?: string | null;
  skills: Array<{ skillName: string; proficiency?: string | null }>;
  education: Array<{
    institution: string;
    degree: string;
    discipline: string;
    graduationYear?: number | null;
    overallScore?: string | null;
    academicProjects?: string | null;
  }>;
  projects: Array<{
    title: string;
    description: string;
    technologies?: string[];
    roleSummary?: string | null;
    repoUrl?: string | null;
    liveUrl?: string | null;
  }>;
  experiences?: Array<{
    company: string | null;
    title: string | null;
    dates: string | null;
    highlights: string[];
  }>;
  certifications?: Array<{ name: string; issuer: string; year?: string }>;
  github?: { githubUsername: string; profileUrl: string; aiPortfolioSummary?: string | null } | null;
  githubRepos?: Array<{
    repoName: string;
    description?: string | null;
    primaryLanguage?: string | null;
    selectedForPortfolio?: boolean;
  }>;
}

/**
 * Pure helper combining the candidate's FULL extracted resume text with
 * their profile summary, skills, education, previously made projects (with
 * brief notes on what they worked on), certifications, and GitHub context.
 */
export function buildFullApplicantDossierText(input: ApplicantDossierInput): string {
  const sections: string[] = [];

  if (input.headline?.trim() || input.summary?.trim() || input.discipline?.trim()) {
    const lines: string[] = ['APPLICANT PROFILE SUMMARY'];
    if (input.discipline?.trim()) lines.push(`Discipline: ${input.discipline.trim()}`);
    if (input.headline?.trim()) lines.push(`Headline: ${input.headline.trim()}`);
    if (input.summary?.trim()) lines.push(input.summary.trim());
    sections.push(lines.join('\n'));
  }

  if (input.projects.length > 0) {
    const projLines = ['PREVIOUSLY MADE PROJECTS & WORK NOTES'];
    for (const p of input.projects) {
      projLines.push(`Project: ${p.title.trim()}`);
      if (p.roleSummary?.trim()) projLines.push(`Role: ${p.roleSummary.trim()}`);
      if (p.technologies && p.technologies.length > 0) {
        projLines.push(`Technologies: ${p.technologies.join(', ')}`);
      }
      projLines.push(`Brief Note: ${p.description.trim()}`);
      if (p.repoUrl?.trim()) projLines.push(`Repo: ${p.repoUrl.trim()}`);
      if (p.liveUrl?.trim()) projLines.push(`Live URL: ${p.liveUrl.trim()}`);
      projLines.push('');
    }
    sections.push(projLines.join('\n').trim());
  }

  if (input.skills.length > 0) {
    sections.push(
      `DECLARED SKILLS\n${input.skills
        .map((s) => `${s.skillName}${s.proficiency ? ` (${s.proficiency})` : ''}`)
        .join(', ')}`,
    );
  }

  if (input.education.length > 0 || input.college?.trim()) {
    const eduLines = ['EDUCATION'];
    for (const ed of input.education) {
      const yr = ed.graduationYear ? ` (${ed.graduationYear})` : '';
      const score = ed.overallScore?.trim() ? ` - ${ed.overallScore.trim()}` : '';
      eduLines.push(`${ed.degree} in ${ed.discipline}, ${ed.institution}${yr}${score}`);
      if (ed.academicProjects?.trim()) {
        eduLines.push(`Academic Projects: ${ed.academicProjects.trim()}`);
      }
    }
    if (input.education.length === 0 && input.college?.trim()) {
      eduLines.push(input.college.trim());
    }
    sections.push(eduLines.join('\n'));
  }

  if (input.experiences && input.experiences.length > 0) {
    const expLines = ['EXPERIENCE'];
    for (const ex of input.experiences) {
      expLines.push(`${ex.title || 'Role'} at ${ex.company || 'Organization'} (${ex.dates || 'Dates N/A'})`);
      for (const h of ex.highlights || []) {
        expLines.push(`- ${h}`);
      }
    }
    sections.push(expLines.join('\n'));
  }

  if (input.certifications && input.certifications.length > 0) {
    sections.push(
      `CERTIFICATIONS\n${input.certifications
        .map((c) => `${c.name} — ${c.issuer}${c.year ? ` (${c.year})` : ''}`)
        .join('\n')}`,
    );
  }

  const selectedRepos = (input.githubRepos || []).filter((r) => r.selectedForPortfolio);
  if (input.github || selectedRepos.length > 0) {
    const ghLines = ['GITHUB PORTFOLIO'];
    if (input.github) {
      ghLines.push(`GitHub: ${input.github.githubUsername} (${input.github.profileUrl})`);
      if (input.github.aiPortfolioSummary?.trim()) {
        ghLines.push(input.github.aiPortfolioSummary.trim());
      }
    }
    for (const r of selectedRepos) {
      ghLines.push(
        `- ${r.repoName}${r.primaryLanguage ? ` [${r.primaryLanguage}]` : ''}: ${r.description?.trim() || 'No description'}`,
      );
    }
    sections.push(ghLines.join('\n'));
  }

  if (input.coverNote?.trim()) {
    sections.push(`APPLICATION COVER NOTE\n${input.coverNote.trim()}`);
  }

  if (input.resumeExtractedText?.trim()) {
    sections.push(`FULL UPLOADED RESUME TEXT\n${input.resumeExtractedText.trim()}`);
  }

  return sections.join('\n\n').trim();
}

/**
 * Ensures an inbound portal application is linked to a `candidates` + `job_candidates`
 * row inside the employer's workspace with the applicant's FULL resume + project notes.
 * Never sets pipelineStatus to 'rejected'.
 */
export async function syncApplicantToJobCandidate(params: {
  applicationId: string;
}): Promise<{ jobCandidateId: string; candidateId: string; workspaceId: string; jobId: string } | null> {
  const [app] = await db
    .select()
    .from(jobApplications)
    .where(eq(jobApplications.id, params.applicationId))
    .limit(1);
  if (!app) return null;

  const [applicant] = await db
    .select()
    .from(applicantProfiles)
    .where(eq(applicantProfiles.id, app.applicantId))
    .limit(1);
  if (!applicant) return null;

  const [education, skills, projects, githubConn, repos] = await Promise.all([
    db.select().from(applicantEducation).where(eq(applicantEducation.applicantId, applicant.id)),
    db.select().from(applicantSkills).where(eq(applicantSkills.applicantId, applicant.id)),
    db.select().from(applicantProjects).where(eq(applicantProjects.applicantId, applicant.id)),
    db
      .select()
      .from(applicantGithubConnections)
      .where(eq(applicantGithubConnections.applicantId, applicant.id))
      .limit(1),
    db
      .select()
      .from(applicantGithubRepositories)
      .where(eq(applicantGithubRepositories.applicantId, applicant.id)),
  ]);

  const fullText = buildFullApplicantDossierText({
    resumeExtractedText: applicant.resumeExtractedText,
    summary: applicant.summary,
    headline: applicant.headline,
    discipline: applicant.discipline,
    college: applicant.college,
    coverNote: app.coverNote,
    skills,
    education,
    projects,
    experiences: applicant.experiences || [],
    certifications: applicant.certifications || [],
    github: githubConn[0] ?? null,
    githubRepos: repos,
  });

  const resumeHash = crypto
    .createHash('sha256')
    .update(`applicant:${applicant.id}:${app.jobId}:${fullText.slice(0, 4000)}`)
    .digest('hex');

  const parsedProfile = {
    technicalSkills: skills.map((s) => s.skillName),
    otherSkills: applicant.primaryInterests || [],
    experience: applicant.experiences || [],
    education: education.map((ed) => ({
      institution: ed.institution,
      degree: ed.degree,
      field: ed.discipline,
      dates: ed.graduationYear ? String(ed.graduationYear) : ed.yearOfStudy || null,
    })),
    certifications: (applicant.certifications || []).map((c) => c.name),
    projects: projects.map((p) => ({
      name: p.title,
      description: p.description,
      technologies: p.technologies || [],
    })),
    achievements: [],
    totalYearsEstimate: null,
    missingFields: [],
  };

  let candidateId: string | null = null;
  let jobCandidateId: string | null = app.jobCandidateId ?? null;

  if (jobCandidateId) {
    const [existingJc] = await db
      .select()
      .from(jobCandidates)
      .where(eq(jobCandidates.id, jobCandidateId))
      .limit(1);
    if (existingJc) {
      candidateId = existingJc.candidateId;
      await db
        .update(candidates)
        .set({
          fullName: applicant.fullName,
          email: applicant.email,
          phone: applicant.phone,
          location: [applicant.city, applicant.country].filter(Boolean).join(', ') || null,
          professionalSummary: applicant.summary || null,
          parsedProfile,
          extractedText: fullText,
          extractedPages: [{ page: 1, text: fullText }],
          resumeStoragePath: applicant.resumeStoragePath,
          originalFilename: applicant.resumeFilename || 'applicant-profile.pdf',
          resumeMimeType: applicant.resumeMimeType || 'application/pdf',
          resumeSizeBytes: applicant.resumeSizeBytes || Buffer.byteLength(fullText, 'utf8'),
          resumeHash,
          parsingStatus: fullText.length >= 20 ? 'parsed' : 'needs_review',
          updatedAt: new Date(),
        })
        .where(eq(candidates.id, candidateId));

      return {
        jobCandidateId: existingJc.id,
        candidateId,
        workspaceId: app.workspaceId,
        jobId: app.jobId,
      };
    }
  }

  const [newCandidate] = await db
    .insert(candidates)
    .values({
      workspaceId: app.workspaceId,
      fullName: applicant.fullName,
      email: applicant.email,
      phone: applicant.phone,
      location: [applicant.city, applicant.country].filter(Boolean).join(', ') || null,
      professionalSummary: applicant.summary || null,
      parsedProfile,
      resumeStoragePath: applicant.resumeStoragePath,
      originalFilename: applicant.resumeFilename || 'applicant-profile.pdf',
      resumeMimeType: applicant.resumeMimeType || 'application/pdf',
      resumeSizeBytes: applicant.resumeSizeBytes || Buffer.byteLength(fullText, 'utf8'),
      resumeHash,
      pageCount: 1,
      parsingStatus: fullText.length >= 20 ? 'parsed' : 'needs_review',
      extractedText: fullText,
      extractedPages: [{ page: 1, text: fullText }],
      tags: ['portal_applicant'],
      uploadedBy: applicant.userId,
    })
    .returning();

  candidateId = newCandidate.id;

  const [jc] = await db
    .insert(jobCandidates)
    .values({
      workspaceId: app.workspaceId,
      jobId: app.jobId,
      candidateId,
      pipelineStatus: 'applied',
      screeningStatus: 'pending',
    })
    .returning();

  jobCandidateId = jc.id;

  await db
    .update(jobApplications)
    .set({ jobCandidateId, updatedAt: new Date() })
    .where(eq(jobApplications.id, app.id));

  return {
    jobCandidateId,
    candidateId,
    workspaceId: app.workspaceId,
    jobId: app.jobId,
  };
}

/**
 * Evaluates a synced portal applicant against the job's full description and criteria.
 * Policy: NEVER automatically rejects any candidate — keeps everyone visible and ranked.
 */
export async function screenJobApplicationCandidate(params: {
  applicationId: string;
  actorId?: string | null;
}): Promise<{
  status: 'completed' | 'skipped' | 'failed';
  jobCandidateId?: string;
  evidenceMatchScore?: number;
  recommendation?: string;
  error?: string;
}> {
  const synced = await syncApplicantToJobCandidate({ applicationId: params.applicationId });
  if (!synced) {
    return { status: 'skipped', error: 'Application not found.' };
  }

  const [job] = await db.select().from(jobs).where(eq(jobs.id, synced.jobId)).limit(1);
  if (!job || !job.criteria || job.criteria.length === 0) {
    return {
      status: 'skipped',
      jobCandidateId: synced.jobCandidateId,
      error: 'Job has no extracted screening criteria yet.',
    };
  }

  const [candidate] = await db
    .select()
    .from(candidates)
    .where(eq(candidates.id, synced.candidateId))
    .limit(1);
  const [jc] = await db
    .select()
    .from(jobCandidates)
    .where(eq(jobCandidates.id, synced.jobCandidateId))
    .limit(1);
  const [ws] = await db
    .select({ settings: workspaces.settings })
    .from(workspaces)
    .where(eq(workspaces.id, synced.workspaceId))
    .limit(1);

  if (!candidate || !jc || !candidate.extractedText || candidate.extractedText.trim().length < 20) {
    return {
      status: 'skipped',
      jobCandidateId: synced.jobCandidateId,
      error: 'Insufficient readable resume/profile content.',
    };
  }

  await db
    .update(jobCandidates)
    .set({ screeningStatus: 'processing', screeningError: null, updatedAt: new Date() })
    .where(eq(jobCandidates.id, jc.id));

  try {
    const [run] = await db
      .insert(screeningRuns)
      .values({
        workspaceId: synced.workspaceId,
        jobId: synced.jobId,
        status: 'processing',
        totalCandidates: 1,
        startedBy: params.actorId ?? null,
      })
      .returning();

    const { payload, model } = await evaluateCandidateAgainstJob({
      jobTitle: job.title,
      jobDescription: job.description,
      criteria: job.criteria,
      extractedText: candidate.extractedText,
      extractedPages: candidate.extractedPages || [{ page: 1, text: candidate.extractedText }],
      candidateName: candidate.fullName,
      candidateEmail: candidate.email,
      candidatePhone: candidate.phone,
      strongMatchThreshold: ws?.settings?.strongMatchThreshold ?? 75,
      reviewMatchThreshold: ws?.settings?.reviewMatchThreshold ?? 50,
    });

    await db.insert(candidateEvaluations).values({
      workspaceId: synced.workspaceId,
      jobCandidateId: jc.id,
      screeningRunId: run.id,
      modelIdentifier: model,
      evaluation: payload,
      evidenceMatchScore: payload.evidenceMatchScore,
      evidenceCoverage: payload.evidenceCoverage,
      recommendation: payload.recommendation,
    });

    // CRITICAL: Never automatically reject a candidate — move only from 'applied' to 'screening'.
    const nextStage = jc.pipelineStatus === 'applied' ? 'screening' : jc.pipelineStatus;
    await db
      .update(jobCandidates)
      .set({
        screeningStatus: 'completed',
        screeningError: null,
        evidenceMatchScore: payload.evidenceMatchScore,
        evidenceCoverage: payload.evidenceCoverage,
        recommendation: payload.recommendation,
        aiSummary: payload.summary,
        pipelineStatus: nextStage,
        updatedAt: new Date(),
      })
      .where(eq(jobCandidates.id, jc.id));

    await db
      .update(screeningRuns)
      .set({
        status: 'completed',
        completedCandidates: 1,
        completedAt: new Date(),
      })
      .where(eq(screeningRuns.id, run.id));

    if (nextStage !== jc.pipelineStatus) {
      await db.insert(pipelineEvents).values({
        workspaceId: synced.workspaceId,
        jobCandidateId: jc.id,
        previousStatus: jc.pipelineStatus,
        newStatus: nextStage,
        changedBy: params.actorId ?? null,
        reason: 'AI reviewed full resume & projects for recruiter ranking (no auto-rejection).',
      });
    }

    return {
      status: 'completed',
      jobCandidateId: jc.id,
      evidenceMatchScore: payload.evidenceMatchScore,
      recommendation: payload.recommendation,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'AI evaluation temporarily unavailable.';
    await db
      .update(jobCandidates)
      .set({
        screeningStatus: 'failed',
        screeningError: errMsg,
        updatedAt: new Date(),
      })
      .where(and(eq(jobCandidates.id, jc.id), eq(jobCandidates.workspaceId, synced.workspaceId)));
    return {
      status: 'failed',
      jobCandidateId: jc.id,
      error: errMsg,
    };
  }
}
