import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  applicantNotifications,
  applicantProfiles,
  assessmentAnswers,
  assessmentIntegrityEvents,
  assessmentQuestions,
  assessmentResults,
  assessmentSessions,
  assessmentTemplates,
  companyNotifications,
  jobApplications,
  jobs,
  practicalChallengeSubmissions,
  practicalChallengeTemplates,
} from '../../src/db/schema.ts';
import { requireApplicantRole, requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { runInSandbox } from '../services/sandbox/codeExecutor.ts';
import { validateSafeUrl } from '../../src/lib/csv.ts';

export const assessmentRouter = Router();

async function ensureApplicant(user: NonNullable<AuthRequest['appUser']>) {
  const [existing] = await db
    .select()
    .from(applicantProfiles)
    .where(eq(applicantProfiles.userId, user.id))
    .limit(1);
  if (existing) return existing;
  const [created] = await db
    .insert(applicantProfiles)
    .values({
      userId: user.id,
      fullName: user.fullName || user.email.split('@')[0],
      email: user.email,
      discipline: 'Software Engineering',
    })
    .returning();
  return created;
}

// List available screening assessments & practical challenges for the applicant
assessmentRouter.get('/assessments/available', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const profile = await ensureApplicant(req.appUser!);
  const [templates, challenges, sessions, results, submissions] = await Promise.all([
    db.select().from(assessmentTemplates).where(eq(assessmentTemplates.active, true)).orderBy(assessmentTemplates.discipline),
    db.select().from(practicalChallengeTemplates).where(eq(practicalChallengeTemplates.active, true)).orderBy(practicalChallengeTemplates.discipline),
    db.select().from(assessmentSessions).where(eq(assessmentSessions.applicantId, profile.id)).orderBy(desc(assessmentSessions.startedAt)),
    db.select().from(assessmentResults).where(eq(assessmentResults.applicantId, profile.id)).orderBy(desc(assessmentResults.evaluatedAt)),
    db.select().from(practicalChallengeSubmissions).where(eq(practicalChallengeSubmissions.applicantId, profile.id)).orderBy(desc(practicalChallengeSubmissions.startedAt)),
  ]);

  res.json({ templates, challenges, sessions, results, submissions });
});

// Start a 30-minute dynamic assessment session (NEVER mixes disciplines!)
assessmentRouter.post('/assessments/:id/start', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const templateId = req.params.id;
  if (!/^[0-9a-f-]{36}$/i.test(templateId)) {
    res.status(400).json({ error: 'Invalid assessment template ID.' });
    return;
  }

  const parsed = z.object({
    jobId: z.string().uuid().optional().nullable(),
    applicationId: z.string().uuid().optional().nullable(),
    cameraConsentAccepted: z.boolean().optional(),
    rulesAccepted: z.boolean().refine((v) => v === true, 'You must accept the assessment rules before starting.'),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please accept the assessment rules before starting.' });
    return;
  }

  const [tpl] = await db
    .select()
    .from(assessmentTemplates)
    .where(eq(assessmentTemplates.id, templateId))
    .limit(1);
  if (!tpl) {
    res.status(404).json({ error: 'Assessment template not found.' });
    return;
  }

  const profile = await ensureApplicant(req.appUser!);

  // Pick questions strictly from the matching discipline (never mixing disciplines)
  const disciplinePool = await db
    .select()
    .from(assessmentQuestions)
    .where(and(eq(assessmentQuestions.discipline, tpl.discipline), eq(assessmentQuestions.active, true)));

  if (disciplinePool.length === 0) {
    res.status(400).json({
      error: `No active questions are available yet for ${tpl.discipline}. This track uses an extensible starter template.`,
    });
    return;
  }

  const chosenIds: string[] = [];
  const used = new Set<string>();
  const rules = tpl.questionSelectionRules || [];

  for (const rule of rules) {
    let candidates = disciplinePool.filter(
      (q) =>
        !used.has(q.id) &&
        (rule.subjects.length === 0 || rule.subjects.includes(q.subject)) &&
        (rule.difficulties.length === 0 || rule.difficulties.includes(q.difficulty)) &&
        (rule.questionTypes.length === 0 || rule.questionTypes.includes(q.questionType)),
    );
    if (candidates.length === 0) {
      candidates = disciplinePool.filter((q) => !used.has(q.id) && (rule.subjects.length === 0 || rule.subjects.includes(q.subject)));
    }
    if (candidates.length === 0) {
      candidates = disciplinePool.filter((q) => !used.has(q.id));
    }
    if (candidates.length > 0) {
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      chosenIds.push(pick.id);
      used.add(pick.id);
    }
  }

  // Fallback fill up to tpl.questionCount within SAME discipline
  const targetCount = Math.min(tpl.questionCount || 3, disciplinePool.length);
  while (chosenIds.length < targetCount) {
    const remaining = disciplinePool.filter((q) => !used.has(q.id));
    if (remaining.length === 0) break;
    const pick = remaining[Math.floor(Math.random() * remaining.length)];
    chosenIds.push(pick.id);
    used.add(pick.id);
  }

  let workspaceId: string | null = null;
  if (parsed.data.jobId) {
    const [jobRow] = await db.select({ workspaceId: jobs.workspaceId }).from(jobs).where(eq(jobs.id, parsed.data.jobId)).limit(1);
    workspaceId = jobRow?.workspaceId ?? null;
  }

  const startedAt = new Date();
  const expiresAt = new Date(startedAt.getTime() + tpl.durationSeconds * 1000);

  const [session] = await db
    .insert(assessmentSessions)
    .values({
      workspaceId,
      applicantId: profile.id,
      jobId: parsed.data.jobId ?? null,
      applicationId: parsed.data.applicationId ?? null,
      templateId: tpl.id,
      selectedQuestionIds: chosenIds,
      status: 'in_progress',
      cameraConsentAccepted: Boolean(parsed.data.cameraConsentAccepted),
      rulesAccepted: true,
      startedAt,
      expiresAt,
    })
    .returning();

  await db.insert(assessmentIntegrityEvents).values({
    assessmentSessionId: session.id,
    eventType: 'assessment_started',
    metadata: { cameraConsent: Boolean(parsed.data.cameraConsentAccepted) },
  });

  if (parsed.data.applicationId) {
    await db
      .update(jobApplications)
      .set({ status: 'assessment_in_progress', updatedAt: new Date() })
      .where(and(eq(jobApplications.id, parsed.data.applicationId), eq(jobApplications.applicantId, profile.id)));
  }

  res.status(201).json({ session });
});

// Load an active/submitted assessment session (STRIPS correctAnswer & hiddenTestCases!)
assessmentRouter.get('/assessments/sessions/:id', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const sessionId = req.params.id;
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) {
    res.status(400).json({ error: 'Invalid session ID.' });
    return;
  }

  const profile = await ensureApplicant(req.appUser!);
  const [session] = await db
    .select()
    .from(assessmentSessions)
    .where(and(eq(assessmentSessions.id, sessionId), eq(assessmentSessions.applicantId, profile.id)))
    .limit(1);
  if (!session) {
    res.status(404).json({ error: 'Assessment session not found.' });
    return;
  }

  const [tpl] = await db.select().from(assessmentTemplates).where(eq(assessmentTemplates.id, session.templateId)).limit(1);
  const rawQuestions =
    session.selectedQuestionIds.length > 0
      ? await db.select().from(assessmentQuestions).where(inArray(assessmentQuestions.id, session.selectedQuestionIds))
      : [];

  // Preserve exact selected order and STRIP sensitive grading fields
  const orderMap = new Map(session.selectedQuestionIds.map((id, i) => [id, i]));
  const safeQuestions = rawQuestions
    .sort((a, b) => (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0))
    .map((q) => ({
      id: q.id,
      discipline: q.discipline,
      subject: q.subject,
      questionType: q.questionType,
      difficulty: q.difficulty,
      questionTitle: q.questionTitle,
      questionText: q.questionText,
      inputFormat: q.inputFormat,
      expectedOutput: q.expectedOutput,
      options: q.options,
      starterCode: q.starterCode,
      timeLimitSeconds: q.timeLimitSeconds,
      points: q.points,
      publicTestCases: q.publicTestCases,
      programmingLanguage: q.programmingLanguage,
      // Explicitly omit correctAnswer, hiddenTestCases, and explanation during active exam!
    }));

  const answers = await db.select().from(assessmentAnswers).where(eq(assessmentAnswers.sessionId, session.id));
  const [result] = await db.select().from(assessmentResults).where(eq(assessmentResults.sessionId, session.id)).limit(1);
  const remainingSeconds = Math.max(0, Math.floor((new Date(session.expiresAt).getTime() - Date.now()) / 1000));

  res.json({
    session,
    template: tpl ?? null,
    questions: safeQuestions,
    answers,
    result: result ?? null,
    serverRemainingSeconds: remainingSeconds,
    serverTime: new Date().toISOString(),
  });
});

// Autosave answer (server enforces ownership & non-expired session)
assessmentRouter.post('/assessments/:id/answer', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const sessionId = req.params.id;
  const parsed = z.object({
    questionId: z.string().uuid(),
    answerValue: z.unknown(),
    language: z.string().max(40).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid questionId and answerValue required.' });
    return;
  }

  const profile = await ensureApplicant(req.appUser!);
  const [session] = await db
    .select()
    .from(assessmentSessions)
    .where(and(eq(assessmentSessions.id, sessionId), eq(assessmentSessions.applicantId, profile.id)))
    .limit(1);
  if (!session) {
    res.status(404).json({ error: 'Assessment session not found.' });
    return;
  }
  if (session.status !== 'in_progress') {
    res.status(400).json({ error: 'This assessment has already been submitted.' });
    return;
  }
  if (Date.now() > new Date(session.expiresAt).getTime() + 15000) {
    res.status(400).json({ error: 'Assessment time has expired.' });
    return;
  }
  if (!session.selectedQuestionIds.includes(parsed.data.questionId)) {
    res.status(400).json({ error: 'Question does not belong to this assessment session.' });
    return;
  }

  const [existing] = await db
    .select()
    .from(assessmentAnswers)
    .where(and(eq(assessmentAnswers.sessionId, session.id), eq(assessmentAnswers.questionId, parsed.data.questionId)))
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(assessmentAnswers)
      .set({
        answerValue: parsed.data.answerValue ?? null,
        language: parsed.data.language ?? existing.language,
        savedAt: new Date(),
      })
      .where(eq(assessmentAnswers.id, existing.id))
      .returning();
    res.json({ answer: updated });
    return;
  }

  const [created] = await db
    .insert(assessmentAnswers)
    .values({
      sessionId: session.id,
      questionId: parsed.data.questionId,
      answerValue: parsed.data.answerValue ?? null,
      language: parsed.data.language ?? null,
    })
    .returning();
  res.json({ answer: created });
});

// Log consent-based assessment integrity metadata (no secret video, no auto-reject)
assessmentRouter.post('/assessments/sessions/:id/integrity-event', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const parsed = z.object({
    eventType: z.enum([
      'fullscreen_entered',
      'fullscreen_exited',
      'tab_hidden',
      'tab_visible',
      'camera_interrupted',
      'camera_restored',
    ]),
    metadata: z.record(z.string(), z.unknown()).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid integrity event type.' });
    return;
  }
  const profile = await ensureApplicant(req.appUser!);
  const [session] = await db
    .select()
    .from(assessmentSessions)
    .where(and(eq(assessmentSessions.id, req.params.id), eq(assessmentSessions.applicantId, profile.id)))
    .limit(1);
  if (!session) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }

  await db.insert(assessmentIntegrityEvents).values({
    assessmentSessionId: session.id,
    eventType: parsed.data.eventType,
    metadata: parsed.data.metadata ?? {},
  });
  res.json({ ok: true });
});

// Server-authoritative assessment submission & grading
assessmentRouter.post('/assessments/sessions/:id/submit', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const profile = await ensureApplicant(req.appUser!);
  const [session] = await db
    .select()
    .from(assessmentSessions)
    .where(and(eq(assessmentSessions.id, req.params.id), eq(assessmentSessions.applicantId, profile.id)))
    .limit(1);
  if (!session) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  if (session.status === 'submitted') {
    const [existingResult] = await db
      .select()
      .from(assessmentResults)
      .where(eq(assessmentResults.sessionId, session.id))
      .limit(1);
    res.json({ session, result: existingResult ?? null });
    return;
  }

  const questions =
    session.selectedQuestionIds.length > 0
      ? await db.select().from(assessmentQuestions).where(inArray(assessmentQuestions.id, session.selectedQuestionIds))
      : [];
  const answers = await db.select().from(assessmentAnswers).where(eq(assessmentAnswers.sessionId, session.id));
  const answerMap = new Map(answers.map((a) => [a.questionId, a.answerValue]));

  let totalScore = 0;
  let maxScore = 0;
  let needsHumanReview = false;
  const breakdown = questions.map((q) => {
    const submitted = answerMap.get(q.id);
    maxScore += q.points;

    if (q.questionType === 'mcq') {
      const correct = typeof submitted === 'string' && submitted === String(q.correctAnswer);
      const awarded = correct ? q.points : 0;
      totalScore += awarded;
      return {
        questionId: q.id,
        title: q.questionTitle,
        questionType: q.questionType,
        subject: q.subject,
        awardedPoints: awarded,
        maxPoints: q.points,
        status: correct ? 'correct' : submitted ? 'incorrect' : 'unanswered',
        explanation: q.explanation,
        needsHumanReview: false,
      };
    }

    if (q.questionType === 'multi_select') {
      const expectedSet = new Set(Array.isArray(q.correctAnswer) ? q.correctAnswer.map(String) : []);
      const gotSet = new Set(Array.isArray(submitted) ? submitted.map(String) : []);
      const exactMatch =
        expectedSet.size > 0 &&
        expectedSet.size === gotSet.size &&
        [...expectedSet].every((v) => gotSet.has(v));
      const awarded = exactMatch ? q.points : 0;
      totalScore += awarded;
      return {
        questionId: q.id,
        title: q.questionTitle,
        questionType: q.questionType,
        subject: q.subject,
        awardedPoints: awarded,
        maxPoints: q.points,
        status: exactMatch ? 'correct' : submitted ? 'incorrect' : 'unanswered',
        explanation: q.explanation,
        needsHumanReview: false,
      };
    }

    // Coding / debugging / technical reasoning / engineering calculation => human review required
    needsHumanReview = true;
    const hasResponse = typeof submitted === 'string' ? submitted.trim().length > 10 : Boolean(submitted);
    return {
      questionId: q.id,
      title: q.questionTitle,
      questionType: q.questionType,
      subject: q.subject,
      awardedPoints: 0,
      maxPoints: q.points,
      status: hasResponse ? 'submitted_for_review' : 'unanswered',
      explanation: q.explanation,
      needsHumanReview: true,
    };
  });

  const percentage = maxScore > 0 ? Math.round((totalScore / maxScore) * 1000) / 10 : 0;

  const [updatedSession] = await db
    .update(assessmentSessions)
    .set({ status: 'submitted', submittedAt: new Date() })
    .where(eq(assessmentSessions.id, session.id))
    .returning();

  await db.insert(assessmentIntegrityEvents).values({
    assessmentSessionId: session.id,
    eventType: 'assessment_submitted',
    metadata: { totalScore, maxScore, needsHumanReview },
  });

  const [result] = await db
    .insert(assessmentResults)
    .values({
      sessionId: session.id,
      applicantId: profile.id,
      workspaceId: session.workspaceId,
      totalScore,
      maxScore,
      percentage,
      questionBreakdown: breakdown,
      needsHumanReview,
    })
    .returning();

  if (session.applicationId) {
    await db
      .update(jobApplications)
      .set({ status: 'assessment_completed', updatedAt: new Date() })
      .where(eq(jobApplications.id, session.applicationId));
  }

  await db.insert(applicantNotifications).values({
    applicantId: profile.id,
    type: 'assessment_completed',
    title: 'Screening assessment submitted',
    message: needsHumanReview
      ? `Your auto-graded items scored ${totalScore}/${maxScore}. Coding/reasoning items are queued for human reviewer scoring.`
      : `Your screening assessment scored ${totalScore}/${maxScore} (${percentage}%).`,
    linkUrl: '/applicant/dashboard',
  });

  if (session.workspaceId) {
    await db.insert(companyNotifications).values({
      workspaceId: session.workspaceId,
      type: 'assessment_completed',
      title: `Assessment completed: ${profile.fullName}`,
      message: `${profile.fullName} submitted their technical screening (${percentage}% auto-graded).`,
      linkUrl: '/company/dashboard',
    });
  }

  res.json({ session: updatedSession, result });
});

// =========================================================================
// PRACTICAL ENGINEERING CHALLENGES (90-min Monaco Workspace + Judge0 Adapter)
// =========================================================================

assessmentRouter.post('/challenges/:id/start', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const challengeId = req.params.id;
  if (!/^[0-9a-f-]{36}$/i.test(challengeId)) {
    res.status(400).json({ error: 'Invalid challenge ID.' });
    return;
  }

  const [tpl] = await db
    .select()
    .from(practicalChallengeTemplates)
    .where(eq(practicalChallengeTemplates.id, challengeId))
    .limit(1);
  if (!tpl) {
    res.status(404).json({ error: 'Practical challenge template not found.' });
    return;
  }

  const profile = await ensureApplicant(req.appUser!);
  const parsed = z.object({
    jobId: z.string().uuid().optional().nullable(),
    applicationId: z.string().uuid().optional().nullable(),
  }).safeParse(req.body || {});

  let workspaceId: string | null = null;
  if (parsed.success && parsed.data.jobId) {
    const [j] = await db.select({ workspaceId: jobs.workspaceId }).from(jobs).where(eq(jobs.id, parsed.data.jobId)).limit(1);
    workspaceId = j?.workspaceId ?? null;
  }

  const startedAt = new Date();
  const expiresAt = new Date(startedAt.getTime() + tpl.durationSeconds * 1000);

  const [submission] = await db
    .insert(practicalChallengeSubmissions)
    .values({
      workspaceId,
      applicantId: profile.id,
      jobId: parsed.success ? (parsed.data.jobId ?? null) : null,
      applicationId: parsed.success ? (parsed.data.applicationId ?? null) : null,
      challengeTemplateId: tpl.id,
      selectedLanguage: tpl.defaultLanguage,
      files: tpl.starterFiles,
      readmeContent: tpl.starterFiles.find((f) => f.path.toLowerCase().includes('readme'))?.content || '',
      designExplanation: '',
      status: 'in_progress',
      startedAt,
      expiresAt,
    })
    .returning();

  res.status(201).json({ submission, template: tpl });
});

assessmentRouter.get('/challenges/submissions/:id', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const profile = await ensureApplicant(req.appUser!);
  const [sub] = await db
    .select()
    .from(practicalChallengeSubmissions)
    .where(and(eq(practicalChallengeSubmissions.id, req.params.id), eq(practicalChallengeSubmissions.applicantId, profile.id)))
    .limit(1);
  if (!sub) {
    res.status(404).json({ error: 'Challenge submission not found.' });
    return;
  }
  const [tpl] = await db
    .select()
    .from(practicalChallengeTemplates)
    .where(eq(practicalChallengeTemplates.id, sub.challengeTemplateId))
    .limit(1);

  const remainingSeconds = Math.max(0, Math.floor((new Date(sub.expiresAt).getTime() - Date.now()) / 1000));
  res.json({
    submission: sub,
    template: tpl ?? null,
    serverRemainingSeconds: remainingSeconds,
    sandboxConfigured: Boolean(process.env['JUDGE0_API_URL']),
  });
});

assessmentRouter.patch('/challenges/submissions/:id', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const parsed = z.object({
    selectedLanguage: z.string().max(40).optional(),
    files: z.array(z.object({ path: z.string().max(180), language: z.string().max(40), content: z.string().max(50000) })).max(30).optional(),
    readmeContent: z.string().max(20000).optional(),
    designExplanation: z.string().max(20000).optional(),
    gitRepoUrl: z.string().max(300).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid submission update payload.' });
    return;
  }
  const profile = await ensureApplicant(req.appUser!);
  const [existing] = await db
    .select()
    .from(practicalChallengeSubmissions)
    .where(and(eq(practicalChallengeSubmissions.id, req.params.id), eq(practicalChallengeSubmissions.applicantId, profile.id)))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: 'Submission not found.' });
    return;
  }
  if (existing.status !== 'in_progress') {
    res.status(400).json({ error: 'Cannot edit a submitted challenge.' });
    return;
  }

  const [updated] = await db
    .update(practicalChallengeSubmissions)
    .set({
      ...(parsed.data.selectedLanguage !== undefined ? { selectedLanguage: parsed.data.selectedLanguage } : {}),
      ...(parsed.data.files !== undefined ? { files: parsed.data.files } : {}),
      ...(parsed.data.readmeContent !== undefined ? { readmeContent: parsed.data.readmeContent } : {}),
      ...(parsed.data.designExplanation !== undefined ? { designExplanation: parsed.data.designExplanation } : {}),
      ...(parsed.data.gitRepoUrl !== undefined ? { gitRepoUrl: validateSafeUrl(parsed.data.gitRepoUrl) } : {}),
      updatedAt: new Date(),
    })
    .where(eq(practicalChallengeSubmissions.id, existing.id))
    .returning();
  res.json({ submission: updated });
});

assessmentRouter.post('/challenges/submissions/:id/run', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const parsed = z.object({
    sourceCode: z.string().min(1).max(50000),
    language: z.string().max(40),
    stdin: z.string().max(5000).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Source code and language are required.' });
    return;
  }

  const profile = await ensureApplicant(req.appUser!);
  const [sub] = await db
    .select()
    .from(practicalChallengeSubmissions)
    .where(and(eq(practicalChallengeSubmissions.id, req.params.id), eq(practicalChallengeSubmissions.applicantId, profile.id)))
    .limit(1);
  if (!sub) {
    res.status(404).json({ error: 'Submission not found.' });
    return;
  }

  const result = await runInSandbox(parsed.data);
  await db
    .update(practicalChallengeSubmissions)
    .set({
      lastExecutionOutput: `[${result.status}] ${result.message}\n${result.stdout}${result.stderr}${result.compileOutput}`.trim(),
      updatedAt: new Date(),
    })
    .where(eq(practicalChallengeSubmissions.id, sub.id));

  res.json(result);
});

assessmentRouter.post('/challenges/submissions/:id/submit', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const profile = await ensureApplicant(req.appUser!);
  const [sub] = await db
    .select()
    .from(practicalChallengeSubmissions)
    .where(and(eq(practicalChallengeSubmissions.id, req.params.id), eq(practicalChallengeSubmissions.applicantId, profile.id)))
    .limit(1);
  if (!sub) {
    res.status(404).json({ error: 'Submission not found.' });
    return;
  }

  const [updated] = await db
    .update(practicalChallengeSubmissions)
    .set({ status: 'submitted', submittedAt: new Date(), updatedAt: new Date() })
    .where(eq(practicalChallengeSubmissions.id, sub.id))
    .returning();

  await db.insert(applicantNotifications).values({
    applicantId: profile.id,
    type: 'challenge_submitted',
    title: 'Practical engineering challenge submitted',
    message: 'Your multi-file solution and design explanation are saved for human reviewer evaluation.',
    linkUrl: '/applicant/dashboard',
  });

  if (sub.workspaceId) {
    await db.insert(companyNotifications).values({
      workspaceId: sub.workspaceId,
      type: 'challenge_submitted',
      title: `Practical challenge submitted: ${profile.fullName}`,
      message: `${profile.fullName} submitted a practical engineering challenge for review.`,
      linkUrl: '/company/dashboard',
    });
  }

  res.json({ submission: updated });
});
