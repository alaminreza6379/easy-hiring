import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, isNull, or } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  applicantNotifications,
  applicantProfiles,
  applicantProjects,
  assessmentIntegrityEvents,
  assessmentQuestions,
  assessmentResults,
  assessmentSessions,
  assessmentTemplates,
  companyNotifications,
  companyProfiles,
  companyVerificationRecords,
  jobApplications,
  jobCandidates,
  jobs,
  practicalChallengeReviews,
  practicalChallengeSubmissions,
  practicalChallengeTemplates,
} from '../../src/db/schema.ts';
import {
  requireAuth,
  requireCompanyPortal,
  requirePermission,
  requireWorkspace,
  type AuthRequest,
} from '../middleware/auth.ts';
import { APPLICATION_STATUS_ORDER } from '../../src/lib/ecosystem.ts';
import { runStructuredGemini } from '../services/ai/geminiClient.ts';
import {
  screenJobApplicationCandidate,
  syncApplicantToJobCandidate,
} from '../services/applicantScreeningBridge.ts';

export const companyPortalRouter = Router();

// Company Portal Dashboard (preserves existing /api/dashboard completely)
companyPortalRouter.get(
  '/company/dashboard',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    const workspaceId = req.workspace!.workspaceId;
    const [companyRows, verificationLogs, wsJobs, applications, results, submissions, notifications] =
      await Promise.all([
        db.select().from(companyProfiles).where(eq(companyProfiles.workspaceId, workspaceId)).limit(1),
        db.select().from(companyProfiles).where(eq(companyProfiles.workspaceId, workspaceId)).limit(1).then(async (cp) =>
          cp[0]
            ? db.select().from(companyVerificationRecords).where(eq(companyVerificationRecords.companyProfileId, cp[0].id)).orderBy(desc(companyVerificationRecords.checkedAt))
            : [],
        ),
        db.select().from(jobs).where(eq(jobs.workspaceId, workspaceId)).orderBy(desc(jobs.createdAt)),
        db.select().from(jobApplications).where(eq(jobApplications.workspaceId, workspaceId)),
        db.select().from(assessmentResults).where(eq(assessmentResults.workspaceId, workspaceId)),
        db.select().from(practicalChallengeSubmissions).where(eq(practicalChallengeSubmissions.workspaceId, workspaceId)),
        db.select().from(companyNotifications).where(eq(companyNotifications.workspaceId, workspaceId)).orderBy(desc(companyNotifications.createdAt)).limit(20),
      ]);

    res.json({
      companyProfile: companyRows[0] ?? null,
      verificationHistory: verificationLogs,
      jobs: wsJobs,
      notifications,
      kpis: {
        activeJobs: wsJobs.filter((j) => j.status === 'active').length,
        publicJobs: wsJobs.filter((j) => j.isPublic && j.status === 'active').length,
        totalApplications: applications.length,
        assessmentsPending: applications.filter((a) => a.status === 'assessment_pending').length,
        assessmentsCompleted: results.length,
        practicalChallengesPending: submissions.filter((s) => s.status === 'submitted').length,
        shortlisted: applications.filter((a) => a.status === 'shortlisted').length,
        interviewsScheduled: applications.filter((a) => a.status === 'interview').length,
      },
    });
  },
);

// Publish/unpublish job to public portal (STRICTLY requires verified company!)
companyPortalRouter.patch(
  '/company/jobs/:jobId/publish',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  requirePermission('canManageJobs'),
  async (req: AuthRequest, res) => {
    const parsed = z.object({
      isPublic: z.boolean(),
      discipline: z.string().optional(),
      assessmentTemplateId: z.string().uuid().nullable().optional(),
      practicalChallengeId: z.string().uuid().nullable().optional(),
      applicationDeadline: z.string().nullable().optional(),
      eligibilityNotes: z.string().max(1000).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid publish settings.' });
      return;
    }

    const workspaceId = req.workspace!.workspaceId;
    if (parsed.data.isPublic) {
      const [cp] = await db.select().from(companyProfiles).where(eq(companyProfiles.workspaceId, workspaceId)).limit(1);
      if (!cp || cp.verificationStatus !== 'verified') {
        res.status(403).json({
          error:
            'Only verified company accounts may publish public vacancies. Complete domain verification or await review first.',
        });
        return;
      }
    }

    const [updated] = await db
      .update(jobs)
      .set({
        isPublic: parsed.data.isPublic,
        ...(parsed.data.discipline !== undefined ? { discipline: parsed.data.discipline } : {}),
        ...(parsed.data.assessmentTemplateId !== undefined ? { assessmentTemplateId: parsed.data.assessmentTemplateId } : {}),
        ...(parsed.data.practicalChallengeId !== undefined ? { practicalChallengeId: parsed.data.practicalChallengeId } : {}),
        ...(parsed.data.applicationDeadline !== undefined
          ? { applicationDeadline: parsed.data.applicationDeadline ? new Date(parsed.data.applicationDeadline) : null }
          : {}),
        ...(parsed.data.eligibilityNotes !== undefined ? { eligibilityNotes: parsed.data.eligibilityNotes } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(jobs.id, req.params.jobId), eq(jobs.workspaceId, workspaceId)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Job not found in this workspace.' });
      return;
    }

    res.json({ job: updated });
  },
);

// Company Applications listing — ALWAYS returns ALL applicants, ranked best-fit first (never auto-rejects)
companyPortalRouter.get(
  '/company/applications',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    const workspaceId = req.workspace!.workspaceId;
    const rows = await db
      .select({
        id: jobApplications.id,
        status: jobApplications.status,
        coverNote: jobApplications.coverNote,
        appliedAt: jobApplications.appliedAt,
        updatedAt: jobApplications.updatedAt,
        jobCandidateId: jobApplications.jobCandidateId,
        jobId: jobs.id,
        jobTitle: jobs.title,
        discipline: jobs.discipline,
        applicantId: applicantProfiles.id,
        applicantName: applicantProfiles.fullName,
        applicantEmail: applicantProfiles.email,
        applicantCollege: applicantProfiles.college,
        applicantDiscipline: applicantProfiles.discipline,
        academicYear: applicantProfiles.currentAcademicYear,
        resumeFilename: applicantProfiles.resumeFilename,
        evidenceMatchScore: jobCandidates.evidenceMatchScore,
        evidenceCoverage: jobCandidates.evidenceCoverage,
        recommendation: jobCandidates.recommendation,
        screeningStatus: jobCandidates.screeningStatus,
        screeningError: jobCandidates.screeningError,
        aiSummary: jobCandidates.aiSummary,
        pipelineStatus: jobCandidates.pipelineStatus,
      })
      .from(jobApplications)
      .innerJoin(jobs, eq(jobApplications.jobId, jobs.id))
      .innerJoin(applicantProfiles, eq(jobApplications.applicantId, applicantProfiles.id))
      .leftJoin(jobCandidates, eq(jobApplications.jobCandidateId, jobCandidates.id))
      .where(eq(jobApplications.workspaceId, workspaceId))
      .orderBy(desc(jobApplications.appliedAt));

    // Attach submitted project notes for each applicant
    const projectsByApplicant = new Map<
      string,
      Array<{ id: string; title: string; description: string; technologies: string[]; repoUrl: string | null }>
    >();
    const uniqueApplicantIds = Array.from(new Set(rows.map((r) => r.applicantId)));
    for (const applicantId of uniqueApplicantIds) {
      const projs = await db
        .select({
          id: applicantProjects.id,
          title: applicantProjects.title,
          description: applicantProjects.description,
          technologies: applicantProjects.technologies,
          repoUrl: applicantProjects.repoUrl,
        })
        .from(applicantProjects)
        .where(eq(applicantProjects.applicantId, applicantId));
      projectsByApplicant.set(applicantId, projs);
    }

    // Rank best-fit first (highest AI evidenceMatchScore first; unscreened last; NEVER hide or reject anyone)
    const enriched = rows
      .map((r) => ({
        ...r,
        projects: projectsByApplicant.get(r.applicantId) || [],
      }))
      .sort((a, b) => {
        const aHas = typeof a.evidenceMatchScore === 'number';
        const bHas = typeof b.evidenceMatchScore === 'number';
        if (aHas && bHas) return (b.evidenceMatchScore as number) - (a.evidenceMatchScore as number);
        if (aHas) return -1;
        if (bHas) return 1;
        return new Date(b.appliedAt).getTime() - new Date(a.appliedAt).getTime();
      });

    res.json({ applications: enriched });
  },
);

// Sync and AI-rank ALL inbound applications across the full resume + projects/notes (NEVER auto-rejects)
companyPortalRouter.post(
  '/company/applications/sync-and-rank',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  requirePermission('canChangePipeline'),
  async (req: AuthRequest, res) => {
    const parsed = z.object({ jobId: z.string().uuid().optional() }).safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid sync request.' });
      return;
    }

    const workspaceId = req.workspace!.workspaceId;
    const apps = await db
      .select({ id: jobApplications.id, jobId: jobApplications.jobId })
      .from(jobApplications)
      .where(
        parsed.data.jobId
          ? and(eq(jobApplications.workspaceId, workspaceId), eq(jobApplications.jobId, parsed.data.jobId))
          : eq(jobApplications.workspaceId, workspaceId),
      );

    let synced = 0;
    let screened = 0;
    let skipped = 0;
    let failed = 0;

    for (const app of apps) {
      const link = await syncApplicantToJobCandidate({ applicationId: app.id });
      if (link) synced += 1;
      const result = await screenJobApplicationCandidate({
        applicationId: app.id,
        actorId: req.appUser!.id,
      });
      if (result.status === 'completed') screened += 1;
      else if (result.status === 'failed') failed += 1;
      else skipped += 1;
    }

    res.json({
      total: apps.length,
      synced,
      screened,
      skipped,
      failed,
      note: 'All applicants remain visible and ranked best-fit first. No applicant is automatically rejected.',
    });
  },
);

companyPortalRouter.patch(
  '/company/applications/:id/status',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  requirePermission('canChangePipeline'),
  async (req: AuthRequest, res) => {
    const parsed = z.object({
      status: z.enum(APPLICATION_STATUS_ORDER),
      note: z.string().max(400).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid application status.' });
      return;
    }

    const workspaceId = req.workspace!.workspaceId;
    const [existing] = await db
      .select()
      .from(jobApplications)
      .where(and(eq(jobApplications.id, req.params.id), eq(jobApplications.workspaceId, workspaceId)))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }

    const history = [
      ...(existing.statusHistory || []),
      { status: parsed.data.status, at: new Date().toISOString(), note: parsed.data.note },
    ];
    const [updated] = await db
      .update(jobApplications)
      .set({ status: parsed.data.status, statusHistory: history, updatedAt: new Date() })
      .where(eq(jobApplications.id, existing.id))
      .returning();

    await db.insert(applicantNotifications).values({
      applicantId: existing.applicantId,
      type: 'status_updated',
      title: 'Application status updated',
      message: `Your application status moved to "${parsed.data.status.replace(/_/g, ' ')}".`,
      linkUrl: '/applicant/dashboard',
    });

    res.json({ application: updated });
  },
);

// Company Candidate Assessments & Practical Submissions
companyPortalRouter.get(
  '/company/assessments',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    const workspaceId = req.workspace!.workspaceId;
    const [results, submissions, templates, challenges] = await Promise.all([
      db
        .select({
          id: assessmentResults.id,
          sessionId: assessmentResults.sessionId,
          totalScore: assessmentResults.totalScore,
          maxScore: assessmentResults.maxScore,
          percentage: assessmentResults.percentage,
          needsHumanReview: assessmentResults.needsHumanReview,
          questionBreakdown: assessmentResults.questionBreakdown,
          evaluatedAt: assessmentResults.evaluatedAt,
          applicantName: applicantProfiles.fullName,
          applicantDiscipline: applicantProfiles.discipline,
        })
        .from(assessmentResults)
        .innerJoin(applicantProfiles, eq(assessmentResults.applicantId, applicantProfiles.id))
        .where(eq(assessmentResults.workspaceId, workspaceId))
        .orderBy(desc(assessmentResults.evaluatedAt)),
      db
        .select({
          id: practicalChallengeSubmissions.id,
          status: practicalChallengeSubmissions.status,
          selectedLanguage: practicalChallengeSubmissions.selectedLanguage,
          files: practicalChallengeSubmissions.files,
          readmeContent: practicalChallengeSubmissions.readmeContent,
          designExplanation: practicalChallengeSubmissions.designExplanation,
          gitRepoUrl: practicalChallengeSubmissions.gitRepoUrl,
          lastExecutionOutput: practicalChallengeSubmissions.lastExecutionOutput,
          submittedAt: practicalChallengeSubmissions.submittedAt,
          applicantName: applicantProfiles.fullName,
          challengeTitle: practicalChallengeTemplates.title,
        })
        .from(practicalChallengeSubmissions)
        .innerJoin(applicantProfiles, eq(practicalChallengeSubmissions.applicantId, applicantProfiles.id))
        .innerJoin(practicalChallengeTemplates, eq(practicalChallengeSubmissions.challengeTemplateId, practicalChallengeTemplates.id))
        .where(eq(practicalChallengeSubmissions.workspaceId, workspaceId))
        .orderBy(desc(practicalChallengeSubmissions.updatedAt)),
      db
        .select()
        .from(assessmentTemplates)
        .where(or(eq(assessmentTemplates.isSystem, true), eq(assessmentTemplates.workspaceId, workspaceId))),
      db
        .select()
        .from(practicalChallengeTemplates)
        .where(or(eq(practicalChallengeTemplates.isSystem, true), eq(practicalChallengeTemplates.workspaceId, workspaceId))),
    ]);

    // Fetch integrity event counts for completed sessions (informational only — never auto-reject!)
    const integrityBySession: Record<string, Record<string, number>> = {};
    for (const r of results) {
      const evs = await db
        .select({ eventType: assessmentIntegrityEvents.eventType })
        .from(assessmentIntegrityEvents)
        .where(eq(assessmentIntegrityEvents.assessmentSessionId, r.sessionId));
      const counts: Record<string, number> = {};
      for (const e of evs) counts[e.eventType] = (counts[e.eventType] || 0) + 1;
      integrityBySession[r.sessionId] = counts;
    }

    res.json({ results, submissions, templates, challenges, integrityBySession });
  },
);

// Practical Challenge Review (100-point rubric + optional AI code summary)
companyPortalRouter.post(
  '/company/challenges/:submissionId/review',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    const schema = z.object({
      rubricScores: z.object({
        correctness: z.number().min(0).max(25),
        designAndArchitecture: z.number().min(0).max(20),
        codeQuality: z.number().min(0).max(15),
        problemSolving: z.number().min(0).max(15),
        testing: z.number().min(0).max(10),
        edgeCases: z.number().min(0).max(10),
        explanationClarity: z.number().min(0).max(5),
      }),
      feedback: z.string().min(5).max(3000),
      generateAiSummary: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter valid rubric scores and review feedback.' });
      return;
    }

    const workspaceId = req.workspace!.workspaceId;
    const [sub] = await db
      .select()
      .from(practicalChallengeSubmissions)
      .where(and(eq(practicalChallengeSubmissions.id, req.params.submissionId), eq(practicalChallengeSubmissions.workspaceId, workspaceId)))
      .limit(1);
    if (!sub) {
      res.status(404).json({ error: 'Submission not found in your workspace.' });
      return;
    }

    const s = parsed.data.rubricScores;
    const totalScore =
      s.correctness + s.designAndArchitecture + s.codeQuality + s.problemSolving + s.testing + s.edgeCases + s.explanationClarity;

    let aiSummary: string | null = null;
    if (parsed.data.generateAiSummary) {
      try {
        const snippet = (sub.files || []).map((f) => `--- ${f.path} ---\n${f.content.slice(0, 1200)}`).join('\n\n').slice(0, 5000);
        const ai = await runStructuredGemini({
          systemInstruction:
            'You are a careful senior engineering reviewer assisting a human hiring team. Summarize code structure, strengths, and potential issues factually. Never issue a hire/reject verdict.',
          userPrompt: `Submission README:\n${(sub.readmeContent || '').slice(0, 1200)}\n\nFiles:\n${snippet}`,
          jsonSchema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
            },
            required: ['summary'],
          },
          zodSchema: z.object({ summary: z.string() }),
        });
        aiSummary = ai.data.summary;
      } catch {
        aiSummary = null;
      }
    }

    const [review] = await db
      .insert(practicalChallengeReviews)
      .values({
        submissionId: sub.id,
        reviewerId: req.appUser!.id,
        rubricScores: s,
        totalScore,
        feedback: parsed.data.feedback,
        aiSummary,
      })
      .returning();

    await db
      .update(practicalChallengeSubmissions)
      .set({ status: 'reviewed', updatedAt: new Date() })
      .where(eq(practicalChallengeSubmissions.id, sub.id));

    res.status(201).json({ review });
  },
);

// =========================================================================
// QUESTION BANK MANAGEMENT (System questions protected from edits!)
// =========================================================================

companyPortalRouter.get(
  '/question-bank',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    const workspaceId = req.workspace!.workspaceId;
    const discipline = String(req.query.discipline || '').trim();
    const subject = String(req.query.subject || '').trim();
    const difficulty = String(req.query.difficulty || '').trim();

    const rows = await db
      .select()
      .from(assessmentQuestions)
      .where(or(isNull(assessmentQuestions.workspaceId), eq(assessmentQuestions.workspaceId, workspaceId)))
      .orderBy(assessmentQuestions.discipline, assessmentQuestions.subject);

    const filtered = rows.filter((q) => {
      if (discipline && q.discipline !== discipline) return false;
      if (subject && q.subject !== subject) return false;
      if (difficulty && q.difficulty !== difficulty) return false;
      return true;
    });

    res.json({ questions: filtered });
  },
);

companyPortalRouter.post(
  '/question-bank',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  requirePermission('canManageJobs'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      discipline: z.string().min(2).max(120),
      subject: z.string().min(2).max(120),
      role: z.string().min(2).max(100),
      seniorityLevel: z.string().min(2).max(60),
      questionType: z.enum(['mcq', 'multi_select', 'coding', 'debugging', 'technical_reasoning', 'engineering_calculation']),
      difficulty: z.enum(['Beginner', 'Intermediate', 'Advanced']),
      questionTitle: z.string().min(4).max(180),
      questionText: z.string().min(10).max(5000),
      options: z.array(z.object({ id: z.string(), label: z.string() })).optional(),
      correctAnswer: z.unknown().optional(),
      explanation: z.string().min(5).max(3000),
      points: z.number().int().min(5).max(200).optional(),
      timeLimitSeconds: z.number().int().min(60).max(3600).optional(),
      tags: z.array(z.string()).max(15).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all required question fields.' });
      return;
    }

    const [created] = await db
      .insert(assessmentQuestions)
      .values({
        workspaceId: req.workspace!.workspaceId,
        isSystem: false,
        discipline: parsed.data.discipline,
        subject: parsed.data.subject,
        role: parsed.data.role,
        seniorityLevel: parsed.data.seniorityLevel,
        questionType: parsed.data.questionType,
        difficulty: parsed.data.difficulty,
        questionTitle: parsed.data.questionTitle,
        questionText: parsed.data.questionText,
        options: parsed.data.options || [],
        correctAnswer: parsed.data.correctAnswer ?? null,
        explanation: parsed.data.explanation,
        points: parsed.data.points ?? 35,
        timeLimitSeconds: parsed.data.timeLimitSeconds ?? 300,
        tags: parsed.data.tags || [],
        active: true,
      })
      .returning();

    res.status(201).json({ question: created });
  },
);

companyPortalRouter.patch(
  '/question-bank/:id',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  requirePermission('canManageJobs'),
  async (req: AuthRequest, res) => {
    const workspaceId = req.workspace!.workspaceId;
    const [existing] = await db
      .select()
      .from(assessmentQuestions)
      .where(eq(assessmentQuestions.id, req.params.id))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    if (existing.isSystem || existing.workspaceId !== workspaceId) {
      res.status(403).json({
        error: 'System questions are protected from modification. Create a custom workspace question instead.',
      });
      return;
    }

    const parsed = z.object({
      questionTitle: z.string().min(4).max(180).optional(),
      questionText: z.string().min(10).max(5000).optional(),
      explanation: z.string().min(5).max(3000).optional(),
      active: z.boolean().optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid question update payload.' });
      return;
    }

    const [updated] = await db
      .update(assessmentQuestions)
      .set({
        ...(parsed.data.questionTitle !== undefined ? { questionTitle: parsed.data.questionTitle } : {}),
        ...(parsed.data.questionText !== undefined ? { questionText: parsed.data.questionText } : {}),
        ...(parsed.data.explanation !== undefined ? { explanation: parsed.data.explanation } : {}),
        ...(parsed.data.active !== undefined ? { active: parsed.data.active } : {}),
        updatedAt: new Date(),
      })
      .where(eq(assessmentQuestions.id, existing.id))
      .returning();
    res.json({ question: updated });
  },
);

// Export list of templates for Job Creation Assessment Configuration
companyPortalRouter.get(
  '/company/assessment-templates',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    const workspaceId = req.workspace!.workspaceId;
    const [templates, challenges] = await Promise.all([
      db
        .select()
        .from(assessmentTemplates)
        .where(or(eq(assessmentTemplates.isSystem, true), eq(assessmentTemplates.workspaceId, workspaceId))),
      db
        .select()
        .from(practicalChallengeTemplates)
        .where(or(eq(practicalChallengeTemplates.isSystem, true), eq(practicalChallengeTemplates.workspaceId, workspaceId))),
    ]);
    res.json({ templates, challenges });
  },
);
