import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  applicantProfiles,
  assessmentResults,
  assessmentSessions,
  candidateEvaluations,
  candidateNotes,
  candidates,
  codeIntelligenceReports,
  codeSubmissions,
  codeUnderstandingAssessments,
  hiddenStrengthReports,
  jobApplications,
  jobCandidates,
  jobs,
  practicalChallengeReviews,
  practicalChallengeSubmissions,
  practicalChallengeTemplates,
  recruitmentAuditReports,
  talentEvidenceLinks,
  users,
  workspaceMembers,
} from '../../src/db/schema.ts';
import {
  optionalWorkspace,
  requireAuth,
  requireWorkspace,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  CODE_INTEL_LIMITS,
  analyzeSourceFilesStatically,
  type AnalyzedSourceFile,
} from '../services/codeIntel/staticAnalyzer.ts';
import {
  extractFilesFromZipBuffer,
  fetchGithubRepositoryFiles,
  parseGithubRepoUrl,
} from '../services/codeIntel/repoFetcher.ts';
import {
  GITHUB_SESSION_COOKIE,
  getGithubSession,
} from '../services/codeIntel/githubOAuth.ts';
import { buildTalentEvidenceGraph } from '../services/codeIntel/evidenceGraph.ts';
import {
  evaluateCodeUnderstandingAnswers,
  generateCodeIntelligenceReport,
  generateCodeUnderstandingQuestions,
  generateHiddenStrengthsReport,
  generateRecruitmentAuditReport,
} from '../services/codeIntel/aiCodeIntelligence.ts';

export const intelligenceRouter = Router();

const zipUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: CODE_INTEL_LIMITS.maxZipBytes, files: 1 },
});

const uuidSchema = z.string().uuid();

function computeRetentionDate(days = 90): Date {
  return new Date(Date.now() + Math.max(7, Math.min(365, days)) * 24 * 60 * 60 * 1000);
}

// Helper: analyze a saved submission using static analysis + Gemini structured report
async function runAnalysisForSubmission(submissionId: string, jobContext?: string | null) {
  const [sub] = await db
    .select()
    .from(codeSubmissions)
    .where(eq(codeSubmissions.id, submissionId))
    .limit(1);
  if (!sub) {
    throw new Error('Code submission not found.');
  }

  await db
    .update(codeSubmissions)
    .set({ analysisStatus: 'analyzing', errorMessage: null, updatedAt: new Date() })
    .where(eq(codeSubmissions.id, submissionId));

  try {
    const rawFiles = (sub.fileSnapshots || []).map((f) => ({ path: f.path, content: f.content }));
    const staticRes = analyzeSourceFilesStatically(rawFiles, sub.skippedFilesCount);

    const aiRes = await generateCodeIntelligenceReport({
      repoName: sub.repoName,
      files: staticRes.files,
      staticMetrics: staticRes.staticMetrics,
      jobContext,
    });

    await db
      .insert(codeIntelligenceReports)
      .values({
        submissionId: sub.id,
        workspaceId: sub.workspaceId,
        summary: aiRes.summary,
        dimensions: aiRes.dimensions,
        findings: aiRes.findings,
        positiveSignals: aiRes.positiveSignals,
        exposedSecrets: staticRes.exposedSecrets,
        staticMetrics: staticRes.staticMetrics,
        modelIdentifier: aiRes.model,
      })
      .onConflictDoUpdate({
        target: codeIntelligenceReports.submissionId,
        set: {
          summary: aiRes.summary,
          dimensions: aiRes.dimensions,
          findings: aiRes.findings,
          positiveSignals: aiRes.positiveSignals,
          exposedSecrets: staticRes.exposedSecrets,
          staticMetrics: staticRes.staticMetrics,
          modelIdentifier: aiRes.model,
          createdAt: new Date(),
        },
      });

    await db
      .update(codeSubmissions)
      .set({
        primaryLanguage: staticRes.primaryLanguage,
        detectedFrameworks: staticRes.detectedFrameworks,
        secretsRedactedCount: staticRes.secretsRedactedCount,
        analysisStatus: 'completed',
        updatedAt: new Date(),
      })
      .where(eq(codeSubmissions.id, sub.id));

    const [report] = await db
      .select()
      .from(codeIntelligenceReports)
      .where(eq(codeIntelligenceReports.submissionId, sub.id))
      .limit(1);
    return report;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Analysis failed.';
    await db
      .update(codeSubmissions)
      .set({ analysisStatus: 'failed', errorMessage: msg, updatedAt: new Date() })
      .where(eq(codeSubmissions.id, sub.id));
    throw err;
  }
}

// ---------- 1. Code Intelligence Submissions ----------

intelligenceRouter.post(
  '/code-intelligence/submissions/github',
  requireAuth,
  optionalWorkspace,
  async (req: AuthRequest, res) => {
    const schema = z.object({
      repoUrl: z.string().min(10).max(300),
      sourceType: z.enum(['github_oauth', 'github_public_url']).default('github_public_url'),
      jobId: z.string().uuid().optional().nullable(),
      jobCandidateId: z.string().uuid().optional().nullable(),
      consentGranted: z.boolean().refine((v) => v === true, 'Explicit candidate/recruiter consent is required.'),
      retentionDays: z.number().int().min(7).max(365).optional(),
      autoAnalyze: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid GitHub submission details.' });
      return;
    }

    const repoRef = parseGithubRepoUrl(parsed.data.repoUrl);
    if (!repoRef) {
      res.status(400).json({ error: 'Only valid https://github.com/<owner>/<repo> URLs are accepted.' });
      return;
    }

    const ghSessionId = typeof req.cookies?.[GITHUB_SESSION_COOKIE] === 'string' ? req.cookies[GITHUB_SESSION_COOKIE] : undefined;
    const ghSession = getGithubSession(ghSessionId);
    const useOAuth = parsed.data.sourceType === 'github_oauth' && Boolean(ghSession);

    try {
      const fetched = await fetchGithubRepositoryFiles({
        owner: repoRef.owner,
        repo: repoRef.repo,
        accessToken: useOAuth ? ghSession!.accessToken : null,
        requirePublicOnly: !useOAuth || !ghSession?.includePrivate,
      });

      if (fetched.files.length === 0) {
        res.status(400).json({ error: 'No analyzable source files found after excluding binaries, lockfiles, and dependencies.' });
        return;
      }

      const staticPreview = analyzeSourceFilesStatically(fetched.files, fetched.skippedCount);

      // Link applicantId if submitting from applicant portal
      let applicantId: string | null = null;
      if (req.appUser?.primaryRole === 'APPLICANT') {
        const [ap] = await db
          .select({ id: applicantProfiles.id })
          .from(applicantProfiles)
          .where(eq(applicantProfiles.userId, req.appUser.id))
          .limit(1);
        applicantId = ap?.id ?? null;
      }

      const [sub] = await db
        .insert(codeSubmissions)
        .values({
          workspaceId: req.workspace?.workspaceId ?? null,
          jobId: parsed.data.jobId ?? null,
          jobCandidateId: parsed.data.jobCandidateId ?? null,
          applicantId,
          submittedByUserId: req.appUser!.id,
          sourceType: useOAuth ? 'github_oauth' : 'github_public_url',
          repoName: fetched.repoName,
          repoUrl: fetched.repoUrl,
          defaultBranch: fetched.defaultBranch,
          primaryLanguage: staticPreview.primaryLanguage,
          detectedFrameworks: staticPreview.detectedFrameworks,
          isPrivateAuthorized: fetched.isPrivate && useOAuth,
          consentGranted: true,
          retentionUntil: computeRetentionDate(parsed.data.retentionDays ?? 90),
          fileCount: staticPreview.files.length,
          skippedFilesCount: staticPreview.staticMetrics.skippedFileCount,
          totalBytes: staticPreview.staticMetrics.totalAnalyzedBytes,
          secretsRedactedCount: staticPreview.secretsRedactedCount,
          analysisStatus: 'pending',
          fileSnapshots: staticPreview.files.map((f) => ({
            path: f.path,
            language: f.language,
            content: f.content.slice(0, 14000),
          })),
        })
        .returning();

      let report = null;
      if (parsed.data.autoAnalyze !== false) {
        let jobContext: string | null = null;
        if (parsed.data.jobId && req.workspace) {
          const [j] = await db
            .select({ title: jobs.title, description: jobs.description })
            .from(jobs)
            .where(and(eq(jobs.id, parsed.data.jobId), eq(jobs.workspaceId, req.workspace.workspaceId)))
            .limit(1);
          if (j) jobContext = `${j.title}\n${j.description}`;
        }
        report = await runAnalysisForSubmission(sub.id, jobContext);
      }

      const [refreshed] = await db.select().from(codeSubmissions).where(eq(codeSubmissions.id, sub.id)).limit(1);
      res.status(201).json({
        submission: { ...refreshed, fileSnapshots: undefined },
        report,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to fetch GitHub repository.' });
    }
  },
);

intelligenceRouter.post(
  '/code-intelligence/submissions/upload',
  requireAuth,
  optionalWorkspace,
  zipUpload.single('file'),
  async (req: AuthRequest, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please upload a ZIP archive of your code project (max 10 MB).' });
      return;
    }
    if (req.body?.consentGranted !== 'true' && req.body?.consentGranted !== true) {
      res.status(400).json({ error: 'Explicit consent is required before analyzing uploaded source code.' });
      return;
    }

    const repoName = (typeof req.body?.repoName === 'string' && req.body.repoName.trim())
      ? req.body.repoName.trim().slice(0, 120)
      : file.originalname.replace(/\.zip$/i, '').slice(0, 120) || 'uploaded-project';
    const jobId = uuidSchema.safeParse(req.body?.jobId).success ? req.body.jobId : null;
    const jobCandidateId = uuidSchema.safeParse(req.body?.jobCandidateId).success ? req.body.jobCandidateId : null;

    try {
      const extracted = extractFilesFromZipBuffer(file.buffer);
      if (extracted.files.length === 0) {
        res.status(400).json({ error: 'No analyzable source files found inside the uploaded ZIP archive.' });
        return;
      }

      const staticPreview = analyzeSourceFilesStatically(extracted.files, extracted.skippedCount);
      let applicantId: string | null = null;
      if (req.appUser?.primaryRole === 'APPLICANT') {
        const [ap] = await db
          .select({ id: applicantProfiles.id })
          .from(applicantProfiles)
          .where(eq(applicantProfiles.userId, req.appUser.id))
          .limit(1);
        applicantId = ap?.id ?? null;
      }

      const [sub] = await db
        .insert(codeSubmissions)
        .values({
          workspaceId: req.workspace?.workspaceId ?? null,
          jobId,
          jobCandidateId,
          applicantId,
          submittedByUserId: req.appUser!.id,
          sourceType: 'zip_upload',
          repoName,
          primaryLanguage: staticPreview.primaryLanguage,
          detectedFrameworks: staticPreview.detectedFrameworks,
          consentGranted: true,
          retentionUntil: computeRetentionDate(90),
          fileCount: staticPreview.files.length,
          skippedFilesCount: staticPreview.staticMetrics.skippedFileCount,
          totalBytes: staticPreview.staticMetrics.totalAnalyzedBytes,
          secretsRedactedCount: staticPreview.secretsRedactedCount,
          analysisStatus: 'pending',
          fileSnapshots: staticPreview.files.map((f) => ({
            path: f.path,
            language: f.language,
            content: f.content.slice(0, 14000),
          })),
        })
        .returning();

      const report = await runAnalysisForSubmission(sub.id);
      const [refreshed] = await db.select().from(codeSubmissions).where(eq(codeSubmissions.id, sub.id)).limit(1);
      res.status(201).json({
        submission: { ...refreshed, fileSnapshots: undefined },
        report,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to process ZIP upload.' });
    }
  },
);

intelligenceRouter.post(
  '/code-intelligence/submissions/from-practical/:submissionId',
  requireAuth,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.submissionId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid practical submission ID.' });
      return;
    }

    const [prac] = await db
      .select({
        sub: practicalChallengeSubmissions,
        tplTitle: practicalChallengeTemplates.title,
      })
      .from(practicalChallengeSubmissions)
      .innerJoin(
        practicalChallengeTemplates,
        eq(practicalChallengeSubmissions.challengeTemplateId, practicalChallengeTemplates.id),
      )
      .where(
        and(
          eq(practicalChallengeSubmissions.id, idCheck.data),
          eq(practicalChallengeSubmissions.workspaceId, req.workspace!.workspaceId),
        ),
      )
      .limit(1);

    if (!prac) {
      res.status(404).json({ error: 'Practical challenge submission not found in this workspace.' });
      return;
    }

    const files = (prac.sub.files || []).map((f) => ({ path: f.path, content: f.content }));
    if (files.length === 0) {
      res.status(400).json({ error: 'No code files found inside this practical submission.' });
      return;
    }

    const staticPreview = analyzeSourceFilesStatically(files);
    const [sub] = await db
      .insert(codeSubmissions)
      .values({
        workspaceId: req.workspace!.workspaceId,
        jobId: prac.sub.jobId,
        jobCandidateId: uuidSchema.safeParse(req.body?.jobCandidateId).success ? req.body.jobCandidateId : null,
        applicantId: prac.sub.applicantId,
        submittedByUserId: req.appUser!.id,
        sourceType: 'practical_challenge',
        repoName: `Practical: ${prac.tplTitle}`,
        repoUrl: prac.sub.gitRepoUrl ?? null,
        primaryLanguage: staticPreview.primaryLanguage,
        detectedFrameworks: staticPreview.detectedFrameworks,
        consentGranted: true,
        retentionUntil: computeRetentionDate(90),
        fileCount: staticPreview.files.length,
        skippedFilesCount: staticPreview.staticMetrics.skippedFileCount,
        totalBytes: staticPreview.staticMetrics.totalAnalyzedBytes,
        secretsRedactedCount: staticPreview.secretsRedactedCount,
        analysisStatus: 'pending',
        fileSnapshots: staticPreview.files.map((f) => ({
          path: f.path,
          language: f.language,
          content: f.content.slice(0, 14000),
        })),
      })
      .returning();

    try {
      const report = await runAnalysisForSubmission(sub.id);
      const [refreshed] = await db.select().from(codeSubmissions).where(eq(codeSubmissions.id, sub.id)).limit(1);
      res.status(201).json({ submission: { ...refreshed, fileSnapshots: undefined }, report });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Analysis failed.' });
    }
  },
);

intelligenceRouter.get('/code-intelligence/submissions', requireAuth, optionalWorkspace, async (req: AuthRequest, res) => {
  const jcFilter = typeof req.query.jobCandidateId === 'string' && uuidSchema.safeParse(req.query.jobCandidateId).success
    ? req.query.jobCandidateId
    : null;

  let rows;
  if (req.workspace) {
    rows = await db
      .select()
      .from(codeSubmissions)
      .where(
        jcFilter
          ? and(eq(codeSubmissions.workspaceId, req.workspace.workspaceId), eq(codeSubmissions.jobCandidateId, jcFilter))
          : eq(codeSubmissions.workspaceId, req.workspace.workspaceId),
      )
      .orderBy(desc(codeSubmissions.createdAt));
  } else {
    rows = await db
      .select()
      .from(codeSubmissions)
      .where(eq(codeSubmissions.submittedByUserId, req.appUser!.id))
      .orderBy(desc(codeSubmissions.createdAt));
  }

  const subIds = rows.map((r) => r.id);
  const reports =
    subIds.length > 0
      ? await db
          .select({
            submissionId: codeIntelligenceReports.submissionId,
            summary: codeIntelligenceReports.summary,
            findingsCount: codeIntelligenceReports.findings,
            positiveSignals: codeIntelligenceReports.positiveSignals,
          })
          .from(codeIntelligenceReports)
          .where(inArray(codeIntelligenceReports.submissionId, subIds))
      : [];
  const reportMap = new Map(reports.map((r) => [r.submissionId, r]));

  res.json({
    submissions: rows.map(({ fileSnapshots: _snap, ...rest }) => {
      const rep = reportMap.get(rest.id);
      return {
        ...rest,
        hasReport: Boolean(rep),
        summaryPreview: rep?.summary?.slice(0, 200) ?? null,
        findingsCount: rep?.findingsCount?.length ?? 0,
        strengthsCount: rep?.findingsCount?.filter((f) => f.kind === 'strength').length ?? 0,
      };
    }),
  });
});

intelligenceRouter.get('/code-intelligence/submissions/:id', requireAuth, optionalWorkspace, async (req: AuthRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid submission ID.' });
    return;
  }

  const [sub] = await db
    .select()
    .from(codeSubmissions)
    .where(eq(codeSubmissions.id, idCheck.data))
    .limit(1);
  if (!sub) {
    res.status(404).json({ error: 'Code submission not found.' });
    return;
  }
  const allowed =
    (req.workspace && sub.workspaceId === req.workspace.workspaceId) ||
    sub.submittedByUserId === req.appUser!.id;
  if (!allowed) {
    res.status(403).json({ error: 'You do not have access to this code submission.' });
    return;
  }

  const [report] = await db
    .select()
    .from(codeIntelligenceReports)
    .where(eq(codeIntelligenceReports.submissionId, sub.id))
    .limit(1);

  const understandings = await db
    .select()
    .from(codeUnderstandingAssessments)
    .where(eq(codeUnderstandingAssessments.submissionId, sub.id))
    .orderBy(desc(codeUnderstandingAssessments.createdAt));

  res.json({
    submission: {
      ...sub,
      fileSnapshots: (sub.fileSnapshots || []).map((f) => ({ path: f.path, language: f.language, content: f.content.slice(0, 14000) })),
    },
    report: report ?? null,
    understandings,
  });
});

intelligenceRouter.post('/code-intelligence/submissions/:id/analyze', requireAuth, optionalWorkspace, async (req: AuthRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid submission ID.' });
    return;
  }
  const [sub] = await db.select().from(codeSubmissions).where(eq(codeSubmissions.id, idCheck.data)).limit(1);
  if (!sub || !((req.workspace && sub.workspaceId === req.workspace.workspaceId) || sub.submittedByUserId === req.appUser!.id)) {
    res.status(404).json({ error: 'Submission not found.' });
    return;
  }

  try {
    const report = await runAnalysisForSubmission(sub.id);
    res.json({ report });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to analyze repository.' });
  }
});

intelligenceRouter.delete('/code-intelligence/submissions/:id', requireAuth, optionalWorkspace, async (req: AuthRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid submission ID.' });
    return;
  }
  const [sub] = await db.select().from(codeSubmissions).where(eq(codeSubmissions.id, idCheck.data)).limit(1);
  if (!sub || !((req.workspace && sub.workspaceId === req.workspace.workspaceId) || sub.submittedByUserId === req.appUser!.id)) {
    res.status(404).json({ error: 'Submission not found.' });
    return;
  }

  await db.delete(codeSubmissions).where(eq(codeSubmissions.id, sub.id));
  res.json({ deletedId: sub.id });
});

// ---------- 2. Talent Evidence Graph ----------

async function rebuildEvidenceGraphForCandidate(wsId: string, jobCandidateId: string) {
  const [jcRow] = await db
    .select({
      jc: jobCandidates,
      job: jobs,
      candidate: candidates,
    })
    .from(jobCandidates)
    .innerJoin(jobs, eq(jobCandidates.jobId, jobs.id))
    .innerJoin(candidates, eq(jobCandidates.candidateId, candidates.id))
    .where(and(eq(jobCandidates.id, jobCandidateId), eq(jobCandidates.workspaceId, wsId)))
    .limit(1);
  if (!jcRow) return null;

  // Resolve the candidate's exact applicantId (if linked via jobApplications or exact email match)
  const [linkedApp] = await db
    .select({ applicantId: jobApplications.applicantId })
    .from(jobApplications)
    .where(and(eq(jobApplications.jobCandidateId, jobCandidateId), eq(jobApplications.workspaceId, wsId)))
    .limit(1);

  let matchedApplicantId: string | null = linkedApp?.applicantId ?? null;
  if (!matchedApplicantId && jcRow.candidate.email) {
    const [apByEmail] = await db
      .select({ id: applicantProfiles.id })
      .from(applicantProfiles)
      .where(eq(applicantProfiles.email, jcRow.candidate.email.toLowerCase()))
      .limit(1);
    matchedApplicantId = apByEmail?.id ?? null;
  }

  const [evals, subs, notes, cuRows, pracRows, assessRows] = await Promise.all([
    db
      .select()
      .from(candidateEvaluations)
      .where(and(eq(candidateEvaluations.jobCandidateId, jobCandidateId), eq(candidateEvaluations.workspaceId, wsId)))
      .orderBy(desc(candidateEvaluations.createdAt))
      .limit(1),
    db
      .select()
      .from(codeSubmissions)
      .where(and(eq(codeSubmissions.jobCandidateId, jobCandidateId), eq(codeSubmissions.workspaceId, wsId))),
    db
      .select({
        id: candidateNotes.id,
        content: candidateNotes.content,
        authorName: users.fullName,
      })
      .from(candidateNotes)
      .leftJoin(users, eq(candidateNotes.authorId, users.id))
      .where(and(eq(candidateNotes.jobCandidateId, jobCandidateId), eq(candidateNotes.workspaceId, wsId))),
    db
      .select()
      .from(codeUnderstandingAssessments)
      .where(and(eq(codeUnderstandingAssessments.jobCandidateId, jobCandidateId), eq(codeUnderstandingAssessments.workspaceId, wsId))),
    matchedApplicantId
      ? db
          .select({
            id: practicalChallengeSubmissions.id,
            title: practicalChallengeTemplates.title,
            selectedLanguage: practicalChallengeSubmissions.selectedLanguage,
            status: practicalChallengeSubmissions.status,
            designExplanation: practicalChallengeSubmissions.designExplanation,
          })
          .from(practicalChallengeSubmissions)
          .innerJoin(
            practicalChallengeTemplates,
            eq(practicalChallengeSubmissions.challengeTemplateId, practicalChallengeTemplates.id),
          )
          .where(
            and(
              eq(practicalChallengeSubmissions.workspaceId, wsId),
              eq(practicalChallengeSubmissions.applicantId, matchedApplicantId),
            ),
          )
          .limit(10)
      : Promise.resolve([]),
    matchedApplicantId
      ? db
          .select({
            id: assessmentResults.id,
            percentage: assessmentResults.percentage,
            evaluatedAt: assessmentResults.evaluatedAt,
          })
          .from(assessmentResults)
          .where(
            and(
              eq(assessmentResults.workspaceId, wsId),
              eq(assessmentResults.applicantId, matchedApplicantId),
            ),
          )
          .limit(10)
      : Promise.resolve([]),
  ]);

  const subIds = subs.map((s) => s.id);
  const reports =
    subIds.length > 0
      ? await db
          .select()
          .from(codeIntelligenceReports)
          .where(inArray(codeIntelligenceReports.submissionId, subIds))
      : [];
  const repMap = new Map(reports.map((r) => [r.submissionId, r]));

  const links = buildTalentEvidenceGraph({
    criteria: jcRow.job.criteria || [],
    resumeEvaluation: evals[0]?.evaluation ?? null,
    resumeTechnicalSkills: jcRow.candidate.parsedProfile?.technicalSkills || [],
    codeSubmissions: subs.map((s) => ({
      id: s.id,
      repoName: s.repoName,
      repoUrl: s.repoUrl,
      primaryLanguage: s.primaryLanguage,
      detectedFrameworks: s.detectedFrameworks || [],
      findings: repMap.get(s.id)?.findings || [],
    })),
    practicalSubmissions: pracRows.map((p) => ({
      ...p,
      reviewScore: null,
    })),
    assessmentResults: assessRows.map((a) => ({
      id: a.id,
      title: 'Workspace Assessment',
      percentage: a.percentage,
      evaluatedAt: a.evaluatedAt.toISOString(),
    })),
    codeUnderstandings: cuRows.map((c) => ({
      id: c.id,
      title: c.title,
      evaluation: c.evaluation ?? null,
    })),
    recruiterNotes: notes,
    jobCandidateId,
  });

  await db
    .delete(talentEvidenceLinks)
    .where(and(eq(talentEvidenceLinks.jobCandidateId, jobCandidateId), eq(talentEvidenceLinks.workspaceId, wsId)));

  if (links.length > 0) {
    await db.insert(talentEvidenceLinks).values(
      links.map((l) => ({
        workspaceId: wsId,
        jobId: jcRow.job.id,
        jobCandidateId,
        criterionId: l.criterionId,
        skillName: l.skillName,
        jobRequirement: l.jobRequirement,
        resumeClaim: l.resumeClaim,
        submittedWorkEvidence: l.submittedWorkEvidence,
        assessmentVerification: l.assessmentVerification,
        unverifiedGap: l.unverifiedGap,
        evidenceLevel: l.evidenceLevel,
        sources: l.sources,
      })),
    );
  }

  return db
    .select()
    .from(talentEvidenceLinks)
    .where(and(eq(talentEvidenceLinks.jobCandidateId, jobCandidateId), eq(talentEvidenceLinks.workspaceId, wsId)));
}

intelligenceRouter.get('/talent-evidence/:jobCandidateId', requireAuth, requireWorkspace, async (req: AuthRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.jobCandidateId);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid candidate ID.' });
    return;
  }

  let links = await db
    .select()
    .from(talentEvidenceLinks)
    .where(
      and(
        eq(talentEvidenceLinks.jobCandidateId, idCheck.data),
        eq(talentEvidenceLinks.workspaceId, req.workspace!.workspaceId),
      ),
    );

  if (links.length === 0) {
    links = (await rebuildEvidenceGraphForCandidate(req.workspace!.workspaceId, idCheck.data)) || [];
  }

  res.json({ links });
});

intelligenceRouter.post('/talent-evidence/:jobCandidateId/rebuild', requireAuth, requireWorkspace, async (req: AuthRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.jobCandidateId);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid candidate ID.' });
    return;
  }
  const links = await rebuildEvidenceGraphForCandidate(req.workspace!.workspaceId, idCheck.data);
  if (links === null) {
    res.status(404).json({ error: 'Candidate not found in this workspace.' });
    return;
  }
  res.json({ links });
});

// ---------- 3. Code Understanding Verification ----------

intelligenceRouter.get('/code-understanding', requireAuth, optionalWorkspace, async (req: AuthRequest, res) => {
  let rows;
  if (req.workspace) {
    rows = await db
      .select({
        assessment: codeUnderstandingAssessments,
        repoName: codeSubmissions.repoName,
      })
      .from(codeUnderstandingAssessments)
      .innerJoin(codeSubmissions, eq(codeUnderstandingAssessments.submissionId, codeSubmissions.id))
      .where(eq(codeUnderstandingAssessments.workspaceId, req.workspace.workspaceId))
      .orderBy(desc(codeUnderstandingAssessments.createdAt));
  } else {
    rows = await db
      .select({
        assessment: codeUnderstandingAssessments,
        repoName: codeSubmissions.repoName,
      })
      .from(codeUnderstandingAssessments)
      .innerJoin(codeSubmissions, eq(codeUnderstandingAssessments.submissionId, codeSubmissions.id))
      .where(eq(codeSubmissions.submittedByUserId, req.appUser!.id))
      .orderBy(desc(codeUnderstandingAssessments.createdAt));
  }
  res.json({
    assessments: rows.map((r) => ({ ...r.assessment, repoName: r.repoName })),
  });
});

intelligenceRouter.get('/code-understanding/:id', requireAuth, optionalWorkspace, async (req: AuthRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid assessment ID.' });
    return;
  }
  const [row] = await db
    .select({
      assessment: codeUnderstandingAssessments,
      repoName: codeSubmissions.repoName,
      repoUrl: codeSubmissions.repoUrl,
      submittedByUserId: codeSubmissions.submittedByUserId,
    })
    .from(codeUnderstandingAssessments)
    .innerJoin(codeSubmissions, eq(codeUnderstandingAssessments.submissionId, codeSubmissions.id))
    .where(eq(codeUnderstandingAssessments.id, idCheck.data))
    .limit(1);

  if (!row || !((req.workspace && row.assessment.workspaceId === req.workspace.workspaceId) || row.submittedByUserId === req.appUser!.id)) {
    res.status(404).json({ error: 'Code understanding assessment not found.' });
    return;
  }
  res.json({ assessment: { ...row.assessment, repoName: row.repoName, repoUrl: row.repoUrl } });
});

intelligenceRouter.post('/code-understanding/:submissionId/generate', requireAuth, optionalWorkspace, async (req: AuthRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.submissionId);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid submission ID.' });
    return;
  }

  const [sub] = await db.select().from(codeSubmissions).where(eq(codeSubmissions.id, idCheck.data)).limit(1);
  if (!sub || !((req.workspace && sub.workspaceId === req.workspace.workspaceId) || sub.submittedByUserId === req.appUser!.id)) {
    res.status(404).json({ error: 'Code submission not found.' });
    return;
  }

  const [rep] = await db
    .select()
    .from(codeIntelligenceReports)
    .where(eq(codeIntelligenceReports.submissionId, sub.id))
    .limit(1);

  const files: AnalyzedSourceFile[] = (sub.fileSnapshots || []).map((f) => ({
    path: f.path,
    language: f.language,
    content: f.content,
    lineCount: f.content.split(/\r?\n/).length,
    isTest: f.path.toLowerCase().includes('test'),
  }));

  try {
    const generated = await generateCodeUnderstandingQuestions({
      repoName: sub.repoName,
      files,
      findings: rep?.findings || [],
    });

    const [created] = await db
      .insert(codeUnderstandingAssessments)
      .values({
        submissionId: sub.id,
        workspaceId: sub.workspaceId,
        jobCandidateId: sub.jobCandidateId,
        applicantId: sub.applicantId,
        title: generated.title,
        questions: generated.questions,
        status: 'assigned',
        modelIdentifier: generated.model,
      })
      .returning();

    res.status(201).json({ assessment: created });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to generate code understanding questions.' });
  }
});

intelligenceRouter.post('/code-understanding/:id/evaluate', requireAuth, optionalWorkspace, async (req: AuthRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  const bodyCheck = z.object({ answers: z.record(z.string(), z.string()) }).safeParse(req.body);
  if (!idCheck.success || !bodyCheck.success) {
    res.status(400).json({ error: 'Valid assessment ID and answers object required.' });
    return;
  }

  const [row] = await db
    .select({
      assessment: codeUnderstandingAssessments,
      submittedByUserId: codeSubmissions.submittedByUserId,
    })
    .from(codeUnderstandingAssessments)
    .innerJoin(codeSubmissions, eq(codeUnderstandingAssessments.submissionId, codeSubmissions.id))
    .where(eq(codeUnderstandingAssessments.id, idCheck.data))
    .limit(1);

  if (!row || !((req.workspace && row.assessment.workspaceId === req.workspace.workspaceId) || row.submittedByUserId === req.appUser!.id)) {
    res.status(404).json({ error: 'Assessment not found.' });
    return;
  }

  try {
    const evalRes = await evaluateCodeUnderstandingAnswers({
      questions: row.assessment.questions || [],
      answers: bodyCheck.data.answers,
    });

    const [updated] = await db
      .update(codeUnderstandingAssessments)
      .set({
        candidateAnswers: bodyCheck.data.answers,
        evaluation: evalRes.evaluation,
        status: 'evaluated',
        evaluatedAt: new Date(),
      })
      .where(eq(codeUnderstandingAssessments.id, idCheck.data))
      .returning();

    res.json({ assessment: updated });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to evaluate answers.' });
  }
});

// ---------- 4. Hidden Strength Discovery ----------

intelligenceRouter.get('/hidden-strengths/:jobCandidateId', requireAuth, requireWorkspace, async (req: AuthRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.jobCandidateId);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid candidate ID.' });
    return;
  }

  const [report] = await db
    .select()
    .from(hiddenStrengthReports)
    .where(
      and(
        eq(hiddenStrengthReports.jobCandidateId, idCheck.data),
        eq(hiddenStrengthReports.workspaceId, req.workspace!.workspaceId),
      ),
    )
    .orderBy(desc(hiddenStrengthReports.createdAt))
    .limit(1);

  res.json({ report: report ?? null });
});

intelligenceRouter.post('/hidden-strengths/:jobCandidateId/discover', requireAuth, requireWorkspace, async (req: AuthRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.jobCandidateId);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid candidate ID.' });
    return;
  }

  const wsId = req.workspace!.workspaceId;
  const [jcRow] = await db
    .select({ jc: jobCandidates, job: jobs, candidate: candidates })
    .from(jobCandidates)
    .innerJoin(jobs, eq(jobCandidates.jobId, jobs.id))
    .innerJoin(candidates, eq(jobCandidates.candidateId, candidates.id))
    .where(and(eq(jobCandidates.id, idCheck.data), eq(jobCandidates.workspaceId, wsId)))
    .limit(1);
  if (!jcRow) {
    res.status(404).json({ error: 'Candidate not found.' });
    return;
  }

  const subs = await db
    .select()
    .from(codeSubmissions)
    .where(and(eq(codeSubmissions.jobCandidateId, idCheck.data), eq(codeSubmissions.workspaceId, wsId)));
  const subIds = subs.map((s) => s.id);
  const reports =
    subIds.length > 0
      ? await db.select().from(codeIntelligenceReports).where(inArray(codeIntelligenceReports.submissionId, subIds))
      : [];

  const allFindings = reports.flatMap((r) => r.findings || []);
  const staticList = reports.map((r) => r.staticMetrics);
  // Scope practical challenge reviews strictly to this candidate's linked applicantId within the workspace
  const [linkedApp] = await db
    .select({ applicantId: jobApplications.applicantId })
    .from(jobApplications)
    .where(and(eq(jobApplications.jobCandidateId, idCheck.data), eq(jobApplications.workspaceId, wsId)))
    .limit(1);

  const pracReviews = linkedApp?.applicantId
    ? await db
        .select({ feedback: practicalChallengeReviews.feedback })
        .from(practicalChallengeReviews)
        .innerJoin(
          practicalChallengeSubmissions,
          eq(practicalChallengeReviews.submissionId, practicalChallengeSubmissions.id),
        )
        .where(
          and(
            eq(practicalChallengeSubmissions.workspaceId, wsId),
            eq(practicalChallengeSubmissions.applicantId, linkedApp.applicantId),
          ),
        )
        .limit(5)
    : [];

  try {
    const discovered = await generateHiddenStrengthsReport({
      jobTitle: jcRow.job.title,
      jobDescription: jcRow.job.description || '',
      resumeSummary: jcRow.candidate.professionalSummary || JSON.stringify(jcRow.candidate.parsedProfile?.projects || []),
      codeFindings: allFindings,
      staticMetricsList: staticList,
      practicalNotes: pracReviews.map((p) => p.feedback),
    });

    const [created] = await db
      .insert(hiddenStrengthReports)
      .values({
        workspaceId: wsId,
        jobId: jcRow.job.id,
        jobCandidateId: idCheck.data,
        title: 'Potential Strengths Beyond the Resume',
        summary: discovered.summary,
        strengths: discovered.strengths,
        modelIdentifier: discovered.model,
      })
      .returning();

    res.status(201).json({ report: created });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Hidden strength discovery failed.' });
  }
});

// ---------- 5. Recruitment Intelligence Auditor ----------

intelligenceRouter.get('/recruitment-audit/reports', requireAuth, requireWorkspace, async (req: AuthRequest, res) => {
  const reports = await db
    .select()
    .from(recruitmentAuditReports)
    .where(eq(recruitmentAuditReports.workspaceId, req.workspace!.workspaceId))
    .orderBy(desc(recruitmentAuditReports.createdAt))
    .limit(10);
  res.json({ reports });
});

intelligenceRouter.post('/recruitment-audit/run', requireAuth, requireWorkspace, async (req: AuthRequest, res) => {
  const wsId = req.workspace!.workspaceId;
  const [jobRows, jcRows, notes, members, pracSubs, assessSess] = await Promise.all([
    db.select().from(jobs).where(eq(jobs.workspaceId, wsId)),
    db.select().from(jobCandidates).where(eq(jobCandidates.workspaceId, wsId)),
    db.select({ id: candidateNotes.id, content: candidateNotes.content }).from(candidateNotes).where(eq(candidateNotes.workspaceId, wsId)),
    db.select({ id: workspaceMembers.id }).from(workspaceMembers).where(eq(workspaceMembers.workspaceId, wsId)),
    db.select({ status: practicalChallengeSubmissions.status }).from(practicalChallengeSubmissions).where(eq(practicalChallengeSubmissions.workspaceId, wsId)),
    db.select({ status: assessmentSessions.status }).from(assessmentSessions).where(eq(assessmentSessions.workspaceId, wsId)),
  ]);

  const stageCounts: Record<string, number> = {};
  let totalAgeDays = 0;
  let stalledCount = 0;
  const now = Date.now();
  for (const jc of jcRows) {
    stageCounts[jc.pipelineStatus] = (stageCounts[jc.pipelineStatus] ?? 0) + 1;
    const ageDays = (now - new Date(jc.createdAt).getTime()) / (1000 * 60 * 60 * 24);
    totalAgeDays += ageDays;
    if (ageDays > 14 && ['applied', 'screening', 'under_review'].includes(jc.pipelineStatus)) {
      stalledCount += 1;
    }
  }

  const totalCandidates = jcRows.length;
  const screenedCandidates = jcRows.filter((c) => c.screeningStatus === 'completed').length;
  const shortlistedCandidates = jcRows.filter((c) => c.pipelineStatus === 'shortlisted').length;
  const interviewCandidates = jcRows.filter((c) => ['interview', 'selected'].includes(c.pipelineStatus)).length;
  const rejectedCandidates = jcRows.filter((c) => c.pipelineStatus === 'rejected').length;

  const metrics = {
    totalJobs: jobRows.length,
    totalCandidates,
    screenedCandidates,
    shortlistedCandidates,
    interviewCandidates,
    rejectedCandidates,
    screeningToInterviewRate: screenedCandidates > 0 ? Math.round((interviewCandidates / screenedCandidates) * 100) : 0,
    dropOffRate: totalCandidates > 0 ? Math.round((rejectedCandidates / totalCandidates) * 100) : 0,
    avgDaysInPipeline: totalCandidates > 0 ? Math.round((totalAgeDays / totalCandidates) * 10) / 10 : 0,
    practicalTestsStarted: pracSubs.length,
    practicalTestsSubmitted: pracSubs.filter((p) => ['submitted', 'reviewed'].includes(p.status)).length,
    assessmentSessionsTotal: assessSess.length,
    assessmentSessionsCompleted: assessSess.filter((a) => a.status === 'submitted').length,
    reviewerCount: members.length,
    noteCount: notes.length,
    stageCounts,
    stalledCandidatesCount: stalledCount,
  };

  try {
    const audit = await generateRecruitmentAuditReport({
      metrics,
      jobsSummary: jobRows.map((j) => ({
        title: j.title,
        description: (j.description || '').slice(0, 1000),
        requiredSkills: j.requiredSkills || [],
        preferredSkills: j.preferredSkills || [],
        criteriaCount: (j.criteria || []).length,
      })),
      notesSample: notes.slice(0, 8).map((n) => n.content),
    });

    const [created] = await db
      .insert(recruitmentAuditReports)
      .values({
        workspaceId: wsId,
        generatedBy: req.appUser!.id,
        report: audit.report,
        modelIdentifier: audit.model,
      })
      .returning();

    res.status(201).json({ report: created });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to generate recruitment audit.' });
  }
});

// ---------- 6. Multi-Source Candidate Comparison Summary ----------

intelligenceRouter.get('/intelligence/compare/:jobId', requireAuth, requireWorkspace, async (req: AuthRequest, res) => {
  const jobIdCheck = uuidSchema.safeParse(req.params.jobId);
  if (!jobIdCheck.success) {
    res.status(400).json({ error: 'Invalid job ID.' });
    return;
  }
  const wsId = req.workspace!.workspaceId;

  const [jcRows, subs, links, hidden] = await Promise.all([
    db.select({ id: jobCandidates.id }).from(jobCandidates).where(and(eq(jobCandidates.jobId, jobIdCheck.data), eq(jobCandidates.workspaceId, wsId))),
    db.select().from(codeSubmissions).where(and(eq(codeSubmissions.jobId, jobIdCheck.data), eq(codeSubmissions.workspaceId, wsId))),
    db.select().from(talentEvidenceLinks).where(and(eq(talentEvidenceLinks.jobId, jobIdCheck.data), eq(talentEvidenceLinks.workspaceId, wsId))),
    db.select().from(hiddenStrengthReports).where(and(eq(hiddenStrengthReports.jobId, jobIdCheck.data), eq(hiddenStrengthReports.workspaceId, wsId))),
  ]);

  const byCandidate: Record<string, {
    codeReposCount: number;
    codeAnalyzedCount: number;
    evidenceStrongCount: number;
    evidenceModerateCount: number;
    evidenceTotalCount: number;
    hiddenStrengthsCount: number;
  }> = {};

  for (const jc of jcRows) {
    const cSubs = subs.filter((s) => s.jobCandidateId === jc.id);
    const cLinks = links.filter((l) => l.jobCandidateId === jc.id);
    const cHidden = hidden.filter((h) => h.jobCandidateId === jc.id)[0];
    byCandidate[jc.id] = {
      codeReposCount: cSubs.length,
      codeAnalyzedCount: cSubs.filter((s) => s.analysisStatus === 'completed').length,
      evidenceStrongCount: cLinks.filter((l) => l.evidenceLevel === 'strong').length,
      evidenceModerateCount: cLinks.filter((l) => l.evidenceLevel === 'moderate').length,
      evidenceTotalCount: cLinks.length,
      hiddenStrengthsCount: cHidden?.strengths?.length ?? 0,
    };
  }

  res.json({ byCandidate });
});
