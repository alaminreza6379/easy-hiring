import { Router } from 'express';
import multer from 'multer';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../src/db/index.ts';
import {
  candidateEvaluations,
  candidateNotes,
  candidates,
  jobCandidates,
  jobs,
  pipelineEvents,
  screeningRuns,
  users,
  workspaces,
} from '../../src/db/schema.ts';
import {
  requireAuth,
  requirePermission,
  requireWorkspace,
  type AuthRequest,
} from '../middleware/auth.ts';
import { recordAuditLog } from '../services/audit.ts';
import {
  computeSha256,
  deletePrivateResumeFile,
  extractResumeText,
  readPrivateResumeFile,
  sanitizeFilename,
  savePrivateResumeFile,
  validateResumeBuffer,
} from '../services/resumes/resumeStorage.ts';
import {
  generateSyntheticResumePdf,
  SYNTHETIC_BACKEND_JOB,
  SYNTHETIC_BACKEND_RESUMES,
} from '../services/resumes/syntheticResumes.ts';
import {
  evaluateCandidateAgainstJob,
  extractResumeProfile,
  generateInterviewQuestions,
} from '../services/ai/aiServices.ts';
import { getGeminiModel } from '../services/ai/geminiClient.ts';
import { PIPELINE_STAGES } from '../../src/lib/constants.ts';

export const candidateRouter = Router();

const uuidSchema = z.string().uuid();
const pipelineStageEnum = z.enum(PIPELINE_STAGES.map((s) => s.id) as [string, ...string[]]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // enforced more tightly per workspace setting
    files: 20,
  },
});

async function ingestSingleResumeBuffer(params: {
  workspaceId: string;
  jobId: string;
  uploadedBy: string;
  originalFilename: string;
  buffer: Buffer;
  maxFileSizeMb: number;
  isDemo?: boolean;
}) {
  const validation = validateResumeBuffer(params.buffer, params.originalFilename, params.maxFileSizeMb);
  if (!validation.valid || !validation.detectedType) {
    return {
      filename: params.originalFilename,
      status: 'rejected' as const,
      error: validation.error || 'Invalid file.',
    };
  }

  const hash = computeSha256(params.buffer);
  const [existingDup] = await db
    .select({ id: candidates.id, fullName: candidates.fullName })
    .from(candidates)
    .where(and(eq(candidates.workspaceId, params.workspaceId), eq(candidates.resumeHash, hash)))
    .limit(1);

  if (existingDup) {
    // Check if already attached to this job
    const [existingLink] = await db
      .select({ id: jobCandidates.id })
      .from(jobCandidates)
      .where(and(eq(jobCandidates.jobId, params.jobId), eq(jobCandidates.candidateId, existingDup.id)))
      .limit(1);

    if (existingLink) {
      return {
        filename: params.originalFilename,
        status: 'duplicate' as const,
        candidateId: existingDup.id,
        jobCandidateId: existingLink.id,
        error: `Duplicate of "${existingDup.fullName}" already uploaded for this job.`,
      };
    }
  }

  // Extract raw text from real PDF or DOCX
  const extracted = await extractResumeText(params.buffer, validation.detectedType);

  let fullName = params.originalFilename.replace(/\.(pdf|docx)$/i, '').replace(/[_-]+/g, ' ');
  let email: string | null = null;
  let phone: string | null = null;
  let location: string | null = null;
  let professionalSummary: string | null = null;
  let parsedProfile = {
    technicalSkills: [] as string[],
    otherSkills: [] as string[],
    experience: [] as { company: string | null; title: string | null; dates: string | null; location: string | null; highlights: string[] }[],
    education: [] as { institution: string | null; degree: string | null; field: string | null; dates: string | null }[],
    certifications: [] as string[],
    projects: [] as { name: string; description: string; technologies: string[] }[],
    achievements: [] as string[],
    totalYearsEstimate: null as number | null,
    missingFields: [] as string[],
  };
  let parsingStatus: 'parsed' | 'needs_review' | 'failed' = extracted.needsManualReview
    ? 'needs_review'
    : 'parsed';
  let parsingError: string | null = extracted.error ?? null;

  if (!extracted.needsManualReview && extracted.text.length >= 30) {
    try {
      const aiProfile = await extractResumeProfile({
        extractedText: extracted.text,
        originalFilename: params.originalFilename,
      });
      fullName = aiProfile.fullName || fullName;
      email = aiProfile.email;
      phone = aiProfile.phone;
      location = aiProfile.location;
      professionalSummary = aiProfile.professionalSummary;
      parsedProfile = aiProfile.parsedProfile;
    } catch (aiErr) {
      // Keep raw extracted text intact; mark needs_review so user sees extraction status honestly
      parsingStatus = 'needs_review';
      parsingError =
        aiErr instanceof Error
          ? `Text extracted, but structured profile extraction failed: ${aiErr.message}`
          : 'Structured profile extraction requires retry.';
    }
  }

  const [createdCandidate] = await db
    .insert(candidates)
    .values({
      workspaceId: params.workspaceId,
      fullName,
      email,
      phone,
      location,
      professionalSummary,
      parsedProfile,
      originalFilename: sanitizeFilename(params.originalFilename),
      resumeMimeType: validation.mimeType,
      resumeSizeBytes: params.buffer.length,
      resumeHash: hash,
      pageCount: extracted.pageCount,
      parsingStatus,
      parsingError,
      extractedText: extracted.text || null,
      extractedPages: extracted.pages,
      isDemo: params.isDemo ?? false,
      uploadedBy: params.uploadedBy,
    })
    .returning();

  const relPath = await savePrivateResumeFile({
    workspaceId: params.workspaceId,
    jobId: params.jobId,
    candidateId: createdCandidate.id,
    originalFilename: params.originalFilename,
    buffer: params.buffer,
  });

  await db
    .update(candidates)
    .set({ resumeStoragePath: relPath })
    .where(eq(candidates.id, createdCandidate.id));

  const [jc] = await db
    .insert(jobCandidates)
    .values({
      workspaceId: params.workspaceId,
      jobId: params.jobId,
      candidateId: createdCandidate.id,
      pipelineStatus: 'applied',
      screeningStatus: parsingStatus === 'needs_review' && !extracted.text ? 'failed' : 'pending',
      relevantExperienceYears: parsedProfile.totalYearsEstimate,
      assignedRecruiterId: params.uploadedBy,
      isDemo: params.isDemo ?? false,
    })
    .returning();

  await db.insert(pipelineEvents).values({
    workspaceId: params.workspaceId,
    jobCandidateId: jc.id,
    previousStatus: null,
    newStatus: 'applied',
    changedBy: params.uploadedBy,
    reason: 'Resume uploaded',
  });

  await recordAuditLog({
    workspaceId: params.workspaceId,
    actorId: params.uploadedBy,
    eventType: 'resume.uploaded',
    resourceType: 'candidate',
    resourceId: createdCandidate.id,
    metadata: {
      jobId: params.jobId,
      filename: createdCandidate.originalFilename,
      sizeBytes: params.buffer.length,
      parsingStatus,
      isDemo: params.isDemo ?? false,
    },
  });

  return {
    filename: params.originalFilename,
    status: 'uploaded' as const,
    candidateId: createdCandidate.id,
    jobCandidateId: jc.id,
    fullName: createdCandidate.fullName,
    parsingStatus,
    parsingError,
    duplicateWarning: existingDup ? `Matches file hash of existing candidate "${existingDup.fullName}"` : null,
  };
}

// Synthetic demo job template & downloadable real PDFs
candidateRouter.get('/synthetic-job-template', requireAuth, (_req, res) => {
  res.json({ template: SYNTHETIC_BACKEND_JOB });
});

candidateRouter.get('/synthetic-resumes', requireAuth, (_req, res) => {
  res.json({
    resumes: SYNTHETIC_BACKEND_RESUMES.map((r) => ({
      id: r.id,
      filename: r.filename,
      name: r.name,
      profileLabel: r.profileLabel,
      location: r.location,
    })),
  });
});

candidateRouter.get('/synthetic-resumes/:id/pdf', async (req, res) => {
  const spec = SYNTHETIC_BACKEND_RESUMES.find((r) => r.id === req.params.id);
  if (!spec) {
    res.status(404).json({ error: 'Sample resume not found.' });
    return;
  }
  try {
    const buffer = await generateSyntheticResumePdf(spec);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${spec.filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  } catch (error) {
    console.error('Synthetic PDF generation failed:', error);
    res.status(500).json({ error: 'Unable to generate sample PDF.' });
  }
});

// Upload actual PDF / DOCX batch
candidateRouter.post(
  '/jobs/:jobId/resumes/upload',
  requireAuth,
  requireWorkspace,
  requirePermission('canUploadResumes'),
  upload.array('files', 20),
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.jobId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid job identifier.' });
      return;
    }

    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      res.status(400).json({ error: 'Please select at least one PDF or DOCX resume.' });
      return;
    }

    try {
      const wsId = req.workspace!.workspaceId;
      const [ws] = await db.select({ settings: workspaces.settings }).from(workspaces).where(eq(workspaces.id, wsId)).limit(1);
      const [job] = await db
        .select({ id: jobs.id })
        .from(jobs)
        .where(and(eq(jobs.id, idCheck.data), eq(jobs.workspaceId, wsId)))
        .limit(1);

      if (!job) {
        res.status(404).json({ error: 'Job not found.' });
        return;
      }

      const maxBatch = ws?.settings?.maxBatchSize ?? 20;
      const maxSizeMb = ws?.settings?.maxFileSizeMb ?? 10;
      if (files.length > maxBatch) {
        res.status(400).json({ error: `Batch exceeds the workspace limit of ${maxBatch} resumes.` });
        return;
      }

      const results = [];
      for (const file of files) {
        const result = await ingestSingleResumeBuffer({
          workspaceId: wsId,
          jobId: job.id,
          uploadedBy: req.appUser!.id,
          originalFilename: file.originalname,
          buffer: file.buffer,
          maxFileSizeMb: maxSizeMb,
          isDemo: false,
        });
        results.push(result);
      }

      res.status(201).json({ results });
    } catch (error) {
      console.error('Resume batch upload failed:', error);
      res.status(500).json({ error: 'Failed to process uploaded resumes.' });
    }
  },
);

// Generate & ingest the 5 real synthetic Backend Engineer PDFs through the REAL pipeline
candidateRouter.post(
  '/jobs/:jobId/resumes/load-synthetic',
  requireAuth,
  requireWorkspace,
  requirePermission('canUploadResumes'),
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.jobId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid job identifier.' });
      return;
    }

    try {
      const wsId = req.workspace!.workspaceId;
      const [job] = await db
        .select({ id: jobs.id })
        .from(jobs)
        .where(and(eq(jobs.id, idCheck.data), eq(jobs.workspaceId, wsId)))
        .limit(1);

      if (!job) {
        res.status(404).json({ error: 'Job not found.' });
        return;
      }

      const results = [];
      for (const spec of SYNTHETIC_BACKEND_RESUMES) {
        const pdfBuffer = await generateSyntheticResumePdf(spec);
        const result = await ingestSingleResumeBuffer({
          workspaceId: wsId,
          jobId: job.id,
          uploadedBy: req.appUser!.id,
          originalFilename: spec.filename,
          buffer: pdfBuffer,
          maxFileSizeMb: 10,
          isDemo: true,
        });
        results.push(result);
      }

      res.status(201).json({ results });
    } catch (error) {
      console.error('Load synthetic resumes failed:', error);
      res.status(500).json({ error: 'Unable to load synthetic resumes.' });
    }
  },
);

// Authorized private resume download (never public URLs)
candidateRouter.get(
  '/resumes/:candidateId/download',
  requireAuth,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.candidateId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid candidate ID.' });
      return;
    }

    try {
      const [candidate] = await db
        .select()
        .from(candidates)
        .where(
          and(
            eq(candidates.id, idCheck.data),
            eq(candidates.workspaceId, req.workspace!.workspaceId),
          ),
        )
        .limit(1);

      if (!candidate || !candidate.resumeStoragePath) {
        res.status(404).json({ error: 'Resume file not found.' });
        return;
      }

      const buffer = await readPrivateResumeFile(candidate.resumeStoragePath);
      res.setHeader('Content-Type', candidate.resumeMimeType || 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${sanitizeFilename(candidate.originalFilename)}"`,
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(buffer);
    } catch (error) {
      console.error('Resume download failed:', error);
      res.status(404).json({ error: 'Resume file is unavailable.' });
    }
  },
);

// Screening Runs
candidateRouter.get(
  '/screening-runs',
  requireAuth,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select({
          id: screeningRuns.id,
          jobId: screeningRuns.jobId,
          jobTitle: jobs.title,
          status: screeningRuns.status,
          totalCandidates: screeningRuns.totalCandidates,
          completedCandidates: screeningRuns.completedCandidates,
          failedCandidates: screeningRuns.failedCandidates,
          modelIdentifier: screeningRuns.modelIdentifier,
          startedAt: screeningRuns.startedAt,
          completedAt: screeningRuns.completedAt,
        })
        .from(screeningRuns)
        .innerJoin(jobs, eq(screeningRuns.jobId, jobs.id))
        .where(eq(screeningRuns.workspaceId, req.workspace!.workspaceId))
        .orderBy(desc(screeningRuns.startedAt))
        .limit(50);

      res.json({ runs: rows });
    } catch (error) {
      console.error('List screening runs failed:', error);
      res.status(500).json({ error: 'Unable to load screening runs.' });
    }
  },
);

candidateRouter.post(
  '/jobs/:jobId/screening-runs',
  requireAuth,
  requireWorkspace,
  requirePermission('canRunScreening'),
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.jobId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }

    const rescreenAll = Boolean(req.body?.rescreenAll);

    try {
      const wsId = req.workspace!.workspaceId;
      const [job] = await db
        .select()
        .from(jobs)
        .where(and(eq(jobs.id, idCheck.data), eq(jobs.workspaceId, wsId)))
        .limit(1);

      if (!job) {
        res.status(404).json({ error: 'Job not found.' });
        return;
      }
      if (!job.criteria || job.criteria.length === 0) {
        res.status(400).json({
          error: 'Please extract and approve job criteria before running AI screening.',
        });
        return;
      }

      const jcRows = await db
        .select()
        .from(jobCandidates)
        .where(and(eq(jobCandidates.jobId, job.id), eq(jobCandidates.workspaceId, wsId)));

      if (jcRows.length === 0) {
        res.status(400).json({ error: 'Upload at least one resume before starting screening.' });
        return;
      }

      const targetIds = jcRows
        .filter((r) => rescreenAll || r.screeningStatus === 'pending' || r.screeningStatus === 'failed')
        .map((r) => r.id);

      const finalTargets = targetIds.length > 0 ? targetIds : jcRows.map((r) => r.id);

      await db
        .update(jobCandidates)
        .set({ screeningStatus: 'pending', screeningError: null, updatedAt: new Date() })
        .where(inArray(jobCandidates.id, finalTargets));

      const [run] = await db
        .insert(screeningRuns)
        .values({
          workspaceId: wsId,
          jobId: job.id,
          status: 'running',
          totalCandidates: finalTargets.length,
          completedCandidates: 0,
          failedCandidates: 0,
          modelIdentifier: getGeminiModel(),
          startedBy: req.appUser!.id,
        })
        .returning();

      await recordAuditLog({
        workspaceId: wsId,
        actorId: req.appUser!.id,
        eventType: 'screening.started',
        resourceType: 'screening_run',
        resourceId: run.id,
        metadata: { jobId: job.id, totalCandidates: finalTargets.length },
      });

      res.status(201).json({ run, pendingJobCandidateIds: finalTargets });
    } catch (error) {
      console.error('Create screening run failed:', error);
      res.status(500).json({ error: 'Unable to start screening run.' });
    }
  },
);

async function evaluateOneJobCandidate(params: {
  workspaceId: string;
  runId: string;
  jobCandidateId: string;
  actorId: string;
}) {
  const [ws] = await db.select({ settings: workspaces.settings }).from(workspaces).where(eq(workspaces.id, params.workspaceId)).limit(1);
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

  if (!row) {
    throw new Error('Candidate record not found.');
  }

  await db
    .update(jobCandidates)
    .set({ screeningStatus: 'processing', screeningError: null, updatedAt: new Date() })
    .where(eq(jobCandidates.id, row.jc.id));

  if (!row.candidate.extractedText || row.candidate.extractedText.trim().length < 20) {
    const errMsg = row.candidate.parsingError || 'No readable text could be extracted from this resume.';
    await db
      .update(jobCandidates)
      .set({ screeningStatus: 'failed', screeningError: errMsg, updatedAt: new Date() })
      .where(eq(jobCandidates.id, row.jc.id));
    return { status: 'failed' as const, error: errMsg, jobCandidateId: row.jc.id };
  }

  try {
    const { payload, model } = await evaluateCandidateAgainstJob({
      jobTitle: row.job.title,
      jobDescription: row.job.description,
      criteria: row.job.criteria,
      extractedText: row.candidate.extractedText,
      extractedPages: row.candidate.extractedPages || [],
      candidateName: row.candidate.fullName,
      candidateEmail: row.candidate.email,
      candidatePhone: row.candidate.phone,
      strongMatchThreshold: ws?.settings?.strongMatchThreshold ?? 75,
      reviewMatchThreshold: ws?.settings?.reviewMatchThreshold ?? 50,
    });

    await db.insert(candidateEvaluations).values({
      workspaceId: params.workspaceId,
      jobCandidateId: row.jc.id,
      screeningRunId: params.runId,
      modelIdentifier: model,
      evaluation: payload,
      evidenceMatchScore: payload.evidenceMatchScore,
      evidenceCoverage: payload.evidenceCoverage,
      recommendation: payload.recommendation,
    });

    const nextStage = row.jc.pipelineStatus === 'applied' ? 'screening' : row.jc.pipelineStatus;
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
      .where(eq(jobCandidates.id, row.jc.id));

    if (nextStage !== row.jc.pipelineStatus) {
      await db.insert(pipelineEvents).values({
        workspaceId: params.workspaceId,
        jobCandidateId: row.jc.id,
        previousStatus: row.jc.pipelineStatus,
        newStatus: nextStage,
        changedBy: params.actorId,
        reason: 'AI screening completed',
      });
    }

    return {
      status: 'completed' as const,
      jobCandidateId: row.jc.id,
      candidateName: row.candidate.fullName,
      evidenceMatchScore: payload.evidenceMatchScore,
      evidenceCoverage: payload.evidenceCoverage,
      recommendation: payload.recommendation,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'AI screening failed.';
    await db
      .update(jobCandidates)
      .set({ screeningStatus: 'failed', screeningError: errMsg, updatedAt: new Date() })
      .where(eq(jobCandidates.id, row.jc.id));
    return { status: 'failed' as const, error: errMsg, jobCandidateId: row.jc.id };
  }
}

candidateRouter.post(
  '/screening-runs/:runId/process-next',
  requireAuth,
  requireWorkspace,
  requirePermission('canRunScreening'),
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.runId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid screening run ID.' });
      return;
    }

    try {
      const wsId = req.workspace!.workspaceId;
      const [run] = await db
        .select()
        .from(screeningRuns)
        .where(and(eq(screeningRuns.id, idCheck.data), eq(screeningRuns.workspaceId, wsId)))
        .limit(1);

      if (!run) {
        res.status(404).json({ error: 'Screening run not found.' });
        return;
      }

      const [nextPending] = await db
        .select({ id: jobCandidates.id })
        .from(jobCandidates)
        .where(
          and(
            eq(jobCandidates.jobId, run.jobId),
            eq(jobCandidates.workspaceId, wsId),
            eq(jobCandidates.screeningStatus, 'pending'),
          ),
        )
        .limit(1);

      if (!nextPending) {
        const finalStatus = run.failedCandidates > 0 ? 'completed_with_errors' : 'completed';
        const [updatedRun] = await db
          .update(screeningRuns)
          .set({ status: finalStatus, completedAt: new Date() })
          .where(eq(screeningRuns.id, run.id))
          .returning();

        await recordAuditLog({
          workspaceId: wsId,
          actorId: req.appUser!.id,
          eventType: 'screening.completed',
          resourceType: 'screening_run',
          resourceId: run.id,
          metadata: {
            completedCandidates: updatedRun.completedCandidates,
            failedCandidates: updatedRun.failedCandidates,
          },
        });

        res.json({ done: true, run: updatedRun });
        return;
      }

      const result = await evaluateOneJobCandidate({
        workspaceId: wsId,
        runId: run.id,
        jobCandidateId: nextPending.id,
        actorId: req.appUser!.id,
      });

      const nextCompleted = run.completedCandidates + (result.status === 'completed' ? 1 : 0);
      const nextFailed = run.failedCandidates + (result.status === 'failed' ? 1 : 0);

      const remaining = await db
        .select({ id: jobCandidates.id })
        .from(jobCandidates)
        .where(
          and(
            eq(jobCandidates.jobId, run.jobId),
            eq(jobCandidates.workspaceId, wsId),
            eq(jobCandidates.screeningStatus, 'pending'),
          ),
        )
        .limit(1);

      const isDone = remaining.length === 0;
      const [updatedRun] = await db
        .update(screeningRuns)
        .set({
          completedCandidates: nextCompleted,
          failedCandidates: nextFailed,
          status: isDone ? (nextFailed > 0 ? 'completed_with_errors' : 'completed') : 'running',
          completedAt: isDone ? new Date() : null,
        })
        .where(eq(screeningRuns.id, run.id))
        .returning();

      if (isDone) {
        await recordAuditLog({
          workspaceId: wsId,
          actorId: req.appUser!.id,
          eventType: 'screening.completed',
          resourceType: 'screening_run',
          resourceId: run.id,
          metadata: { completedCandidates: nextCompleted, failedCandidates: nextFailed },
        });
      }

      res.json({ done: isDone, result, run: updatedRun });
    } catch (error) {
      console.error('Process next failed:', error);
      res.status(500).json({ error: 'Unable to process next candidate.' });
    }
  },
);

candidateRouter.post(
  '/screening-runs/:runId/retry/:jobCandidateId',
  requireAuth,
  requireWorkspace,
  requirePermission('canRunScreening'),
  async (req: AuthRequest, res) => {
    const runIdCheck = uuidSchema.safeParse(req.params.runId);
    const jcIdCheck = uuidSchema.safeParse(req.params.jobCandidateId);
    if (!runIdCheck.success || !jcIdCheck.success) {
      res.status(400).json({ error: 'Invalid identifier.' });
      return;
    }

    try {
      const result = await evaluateOneJobCandidate({
        workspaceId: req.workspace!.workspaceId,
        runId: runIdCheck.data,
        jobCandidateId: jcIdCheck.data,
        actorId: req.appUser!.id,
      });
      res.json({ result });
    } catch (error) {
      console.error('Retry screening failed:', error);
      res.status(500).json({ error: 'Retry failed.' });
    }
  },
);

// Job Candidates List (with evaluation details for table & comparison matrix)
candidateRouter.get(
  '/jobs/:jobId/candidates',
  requireAuth,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.jobId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }

    try {
      const wsId = req.workspace!.workspaceId;
      const rows = await db
        .select({
          jobCandidateId: jobCandidates.id,
          candidateId: candidates.id,
          fullName: candidates.fullName,
          email: candidates.email,
          location: candidates.location,
          originalFilename: candidates.originalFilename,
          parsingStatus: candidates.parsingStatus,
          parsingError: candidates.parsingError,
          parsedProfile: candidates.parsedProfile,
          isDemo: jobCandidates.isDemo,
          pipelineStatus: jobCandidates.pipelineStatus,
          screeningStatus: jobCandidates.screeningStatus,
          screeningError: jobCandidates.screeningError,
          evidenceMatchScore: jobCandidates.evidenceMatchScore,
          evidenceCoverage: jobCandidates.evidenceCoverage,
          recommendation: jobCandidates.recommendation,
          aiSummary: jobCandidates.aiSummary,
          relevantExperienceYears: jobCandidates.relevantExperienceYears,
          createdAt: jobCandidates.createdAt,
          updatedAt: jobCandidates.updatedAt,
        })
        .from(jobCandidates)
        .innerJoin(candidates, eq(jobCandidates.candidateId, candidates.id))
        .where(and(eq(jobCandidates.jobId, idCheck.data), eq(jobCandidates.workspaceId, wsId)))
        .orderBy(desc(jobCandidates.evidenceMatchScore), desc(jobCandidates.createdAt));

      const jcIds = rows.map((r) => r.jobCandidateId);
      const evals =
        jcIds.length > 0
          ? await db
              .select()
              .from(candidateEvaluations)
              .where(inArray(candidateEvaluations.jobCandidateId, jcIds))
              .orderBy(desc(candidateEvaluations.createdAt))
          : [];

      const latestEvalMap = new Map<string, (typeof evals)[number]>();
      for (const ev of evals) {
        if (!latestEvalMap.has(ev.jobCandidateId)) {
          latestEvalMap.set(ev.jobCandidateId, ev);
        }
      }

      const enriched = rows.map((r) => ({
        ...r,
        latestEvaluation: latestEvalMap.get(r.jobCandidateId)?.evaluation ?? null,
      }));

      res.json({ candidates: enriched });
    } catch (error) {
      console.error('List job candidates failed:', error);
      res.status(500).json({ error: 'Unable to load candidates for this job.' });
    }
  },
);

// Talent Pool (all workspace candidates)
candidateRouter.get('/candidates', requireAuth, requireWorkspace, async (req: AuthRequest, res) => {
  try {
    const wsId = req.workspace!.workspaceId;
    const allCandidates = await db
      .select({
        id: candidates.id,
        fullName: candidates.fullName,
        email: candidates.email,
        phone: candidates.phone,
        location: candidates.location,
        professionalSummary: candidates.professionalSummary,
        parsedProfile: candidates.parsedProfile,
        originalFilename: candidates.originalFilename,
        parsingStatus: candidates.parsingStatus,
        tags: candidates.tags,
        isDemo: candidates.isDemo,
        createdAt: candidates.createdAt,
      })
      .from(candidates)
      .where(eq(candidates.workspaceId, wsId))
      .orderBy(desc(candidates.createdAt))
      .limit(200);

    const links = await db
      .select({
        jobCandidateId: jobCandidates.id,
        candidateId: jobCandidates.candidateId,
        jobId: jobCandidates.jobId,
        jobTitle: jobs.title,
        pipelineStatus: jobCandidates.pipelineStatus,
        screeningStatus: jobCandidates.screeningStatus,
        evidenceMatchScore: jobCandidates.evidenceMatchScore,
        recommendation: jobCandidates.recommendation,
      })
      .from(jobCandidates)
      .innerJoin(jobs, eq(jobCandidates.jobId, jobs.id))
      .where(eq(jobCandidates.workspaceId, wsId));

    const enriched = allCandidates.map((c) => ({
      ...c,
      applications: links.filter((l) => l.candidateId === c.id),
    }));

    res.json({ candidates: enriched });
  } catch (error) {
    console.error('Talent pool fetch failed:', error);
    res.status(500).json({ error: 'Unable to load talent pool.' });
  }
});

// Candidate Profile Detail (supports jobCandidateId or candidateId)
candidateRouter.get(
  '/candidates/:id',
  requireAuth,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid candidate identifier.' });
      return;
    }

    try {
      const wsId = req.workspace!.workspaceId;

      let [jcRow] = await db
        .select({
          jc: jobCandidates,
          candidate: candidates,
          job: jobs,
        })
        .from(jobCandidates)
        .innerJoin(candidates, eq(jobCandidates.candidateId, candidates.id))
        .innerJoin(jobs, eq(jobCandidates.jobId, jobs.id))
        .where(and(eq(jobCandidates.id, idCheck.data), eq(jobCandidates.workspaceId, wsId)))
        .limit(1);

      if (!jcRow) {
        [jcRow] = await db
          .select({
            jc: jobCandidates,
            candidate: candidates,
            job: jobs,
          })
          .from(jobCandidates)
          .innerJoin(candidates, eq(jobCandidates.candidateId, candidates.id))
          .innerJoin(jobs, eq(jobCandidates.jobId, jobs.id))
          .where(and(eq(candidates.id, idCheck.data), eq(candidates.workspaceId, wsId)))
          .orderBy(desc(jobCandidates.updatedAt))
          .limit(1);
      }

      if (!jcRow) {
        res.status(404).json({ error: 'Candidate not found.' });
        return;
      }

      const [evals, notes, events] = await Promise.all([
        db
          .select()
          .from(candidateEvaluations)
          .where(
            and(
              eq(candidateEvaluations.jobCandidateId, jcRow.jc.id),
              eq(candidateEvaluations.workspaceId, wsId),
            ),
          )
          .orderBy(desc(candidateEvaluations.createdAt)),
        db
          .select({
            id: candidateNotes.id,
            noteType: candidateNotes.noteType,
            content: candidateNotes.content,
            createdAt: candidateNotes.createdAt,
            authorName: users.fullName,
            authorEmail: users.email,
          })
          .from(candidateNotes)
          .leftJoin(users, eq(candidateNotes.authorId, users.id))
          .where(and(eq(candidateNotes.jobCandidateId, jcRow.jc.id), eq(candidateNotes.workspaceId, wsId)))
          .orderBy(desc(candidateNotes.createdAt)),
        db
          .select({
            id: pipelineEvents.id,
            previousStatus: pipelineEvents.previousStatus,
            newStatus: pipelineEvents.newStatus,
            reason: pipelineEvents.reason,
            createdAt: pipelineEvents.createdAt,
            changedByName: users.fullName,
          })
          .from(pipelineEvents)
          .leftJoin(users, eq(pipelineEvents.changedBy, users.id))
          .where(and(eq(pipelineEvents.jobCandidateId, jcRow.jc.id), eq(pipelineEvents.workspaceId, wsId)))
          .orderBy(desc(pipelineEvents.createdAt)),
      ]);

      // Expose safely bounded resume text for side-by-side explainable review; keep storage path private
      const { extractedText, extractedPages, resumeStoragePath: _hiddenPath, ...safeCandidate } = jcRow.candidate;

      res.json({
        jobCandidate: jcRow.jc,
        candidate: {
          ...safeCandidate,
          extractedText: extractedText ? extractedText.slice(0, 25000) : null,
          extractedPages: Array.isArray(extractedPages) ? extractedPages.slice(0, 20) : [],
        },
        job: {
          id: jcRow.job.id,
          title: jcRow.job.title,
          department: jcRow.job.department,
          location: jcRow.job.location,
          criteria: jcRow.job.criteria,
        },
        latestEvaluation: evals[0] ?? null,
        notes,
        events,
      });
    } catch (error) {
      console.error('Candidate detail fetch failed:', error);
      res.status(500).json({ error: 'Unable to load candidate profile.' });
    }
  },
);

// Assign existing Talent Pool candidate to another job
candidateRouter.post(
  '/candidates/:candidateId/assign-job',
  requireAuth,
  requireWorkspace,
  requirePermission('canChangePipeline'),
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.candidateId);
    const jobIdCheck = uuidSchema.safeParse(req.body?.jobId);
    if (!idCheck.success || !jobIdCheck.success) {
      res.status(400).json({ error: 'Valid candidate and job IDs are required.' });
      return;
    }

    try {
      const wsId = req.workspace!.workspaceId;
      const [cand] = await db
        .select({ id: candidates.id, parsedProfile: candidates.parsedProfile })
        .from(candidates)
        .where(and(eq(candidates.id, idCheck.data), eq(candidates.workspaceId, wsId)))
        .limit(1);
      const [job] = await db
        .select({ id: jobs.id })
        .from(jobs)
        .where(and(eq(jobs.id, jobIdCheck.data), eq(jobs.workspaceId, wsId)))
        .limit(1);

      if (!cand || !job) {
        res.status(404).json({ error: 'Candidate or job not found.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(jobCandidates)
        .where(and(eq(jobCandidates.jobId, job.id), eq(jobCandidates.candidateId, cand.id)))
        .limit(1);
      if (existing) {
        res.json({ jobCandidate: existing, alreadyAssigned: true });
        return;
      }

      const [created] = await db
        .insert(jobCandidates)
        .values({
          workspaceId: wsId,
          jobId: job.id,
          candidateId: cand.id,
          pipelineStatus: 'applied',
          screeningStatus: 'pending',
          relevantExperienceYears: cand.parsedProfile?.totalYearsEstimate ?? null,
          assignedRecruiterId: req.appUser!.id,
        })
        .returning();

      res.status(201).json({ jobCandidate: created });
    } catch (error) {
      console.error('Assign candidate failed:', error);
      res.status(500).json({ error: 'Unable to assign candidate to job.' });
    }
  },
);

// Delete candidate and private stored file
candidateRouter.delete(
  '/candidates/:candidateId',
  requireAuth,
  requireWorkspace,
  requirePermission('canDeleteCandidates'),
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.candidateId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid candidate ID.' });
      return;
    }

    try {
      const wsId = req.workspace!.workspaceId;
      const [cand] = await db
        .select({ id: candidates.id, fullName: candidates.fullName, path: candidates.resumeStoragePath })
        .from(candidates)
        .where(and(eq(candidates.id, idCheck.data), eq(candidates.workspaceId, wsId)))
        .limit(1);

      if (!cand) {
        res.status(404).json({ error: 'Candidate not found.' });
        return;
      }

      await deletePrivateResumeFile(cand.path);
      await db.delete(candidates).where(eq(candidates.id, cand.id));

      await recordAuditLog({
        workspaceId: wsId,
        actorId: req.appUser!.id,
        eventType: 'candidate.deleted',
        resourceType: 'candidate',
        resourceId: cand.id,
        metadata: { candidateName: cand.fullName },
      });

      res.json({ deletedId: cand.id });
    } catch (error) {
      console.error('Delete candidate failed:', error);
      res.status(500).json({ error: 'Unable to delete candidate.' });
    }
  },
);

// Pipeline status update + history
candidateRouter.patch(
  '/job-candidates/:id/status',
  requireAuth,
  requireWorkspace,
  requirePermission('canChangePipeline'),
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    const parsed = z
      .object({
        status: pipelineStageEnum,
        reason: z.string().max(400).optional(),
      })
      .safeParse(req.body);

    if (!idCheck.success || !parsed.success) {
      res.status(400).json({ error: 'Valid candidate ID and pipeline stage are required.' });
      return;
    }

    try {
      const wsId = req.workspace!.workspaceId;
      const [current] = await db
        .select()
        .from(jobCandidates)
        .where(and(eq(jobCandidates.id, idCheck.data), eq(jobCandidates.workspaceId, wsId)))
        .limit(1);

      if (!current) {
        res.status(404).json({ error: 'Candidate application not found.' });
        return;
      }

      const [updated] = await db
        .update(jobCandidates)
        .set({ pipelineStatus: parsed.data.status, updatedAt: new Date() })
        .where(eq(jobCandidates.id, current.id))
        .returning();

      await db.insert(pipelineEvents).values({
        workspaceId: wsId,
        jobCandidateId: current.id,
        previousStatus: current.pipelineStatus,
        newStatus: parsed.data.status,
        changedBy: req.appUser!.id,
        reason: parsed.data.reason || null,
      });

      await recordAuditLog({
        workspaceId: wsId,
        actorId: req.appUser!.id,
        eventType: 'candidate.status_changed',
        resourceType: 'job_candidate',
        resourceId: current.id,
        metadata: { from: current.pipelineStatus, to: parsed.data.status },
      });

      res.json({ jobCandidate: updated });
    } catch (error) {
      console.error('Status update failed:', error);
      res.status(500).json({ error: 'Unable to update candidate stage.' });
    }
  },
);

candidateRouter.post(
  '/job-candidates/bulk-status',
  requireAuth,
  requireWorkspace,
  requirePermission('canChangePipeline'),
  async (req: AuthRequest, res) => {
    const parsed = z
      .object({
        ids: z.array(z.string().uuid()).min(1).max(50),
        status: pipelineStageEnum,
        reason: z.string().max(300).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: 'Provide candidate IDs and target stage.' });
      return;
    }

    try {
      const wsId = req.workspace!.workspaceId;
      const rows = await db
        .select()
        .from(jobCandidates)
        .where(and(eq(jobCandidates.workspaceId, wsId), inArray(jobCandidates.id, parsed.data.ids)));

      for (const row of rows) {
        await db
          .update(jobCandidates)
          .set({ pipelineStatus: parsed.data.status, updatedAt: new Date() })
          .where(eq(jobCandidates.id, row.id));
        await db.insert(pipelineEvents).values({
          workspaceId: wsId,
          jobCandidateId: row.id,
          previousStatus: row.pipelineStatus,
          newStatus: parsed.data.status,
          changedBy: req.appUser!.id,
          reason: parsed.data.reason || 'Bulk status update',
        });
      }

      res.json({ updatedCount: rows.length });
    } catch (error) {
      console.error('Bulk status update failed:', error);
      res.status(500).json({ error: 'Unable to update candidates.' });
    }
  },
);

// Notes & Interview Feedback
candidateRouter.post(
  '/job-candidates/:id/notes',
  requireAuth,
  requireWorkspace,
  requirePermission('canAddNotes'),
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    const parsed = z
      .object({
        content: z.string().min(2).max(4000),
        noteType: z.enum(['note', 'feedback', 'interview_decision']).default('note'),
      })
      .safeParse(req.body);

    if (!idCheck.success || !parsed.success) {
      res.status(400).json({ error: 'Enter a valid note.' });
      return;
    }

    try {
      const wsId = req.workspace!.workspaceId;
      const [jc] = await db
        .select({ id: jobCandidates.id })
        .from(jobCandidates)
        .where(and(eq(jobCandidates.id, idCheck.data), eq(jobCandidates.workspaceId, wsId)))
        .limit(1);
      if (!jc) {
        res.status(404).json({ error: 'Candidate application not found.' });
        return;
      }

      const [note] = await db
        .insert(candidateNotes)
        .values({
          workspaceId: wsId,
          jobCandidateId: jc.id,
          authorId: req.appUser!.id,
          noteType: parsed.data.noteType,
          content: parsed.data.content,
        })
        .returning();

      await recordAuditLog({
        workspaceId: wsId,
        actorId: req.appUser!.id,
        eventType: 'candidate.note_added',
        resourceType: 'job_candidate',
        resourceId: jc.id,
        metadata: { noteType: parsed.data.noteType },
      });

      res.status(201).json({
        note: {
          ...note,
          authorName: req.appUser!.fullName,
          authorEmail: req.appUser!.email,
        },
      });
    } catch (error) {
      console.error('Add note failed:', error);
      res.status(500).json({ error: 'Unable to save note.' });
    }
  },
);

// Interview Questions Generator
candidateRouter.post(
  '/job-candidates/:id/interview-questions',
  requireAuth,
  requireWorkspace,
  requirePermission('canAddNotes'),
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid candidate application ID.' });
      return;
    }

    try {
      const wsId = req.workspace!.workspaceId;
      const [ws] = await db.select({ settings: workspaces.settings }).from(workspaces).where(eq(workspaces.id, wsId)).limit(1);
      const [row] = await db
        .select({ jc: jobCandidates, job: jobs, candidate: candidates })
        .from(jobCandidates)
        .innerJoin(jobs, eq(jobCandidates.jobId, jobs.id))
        .innerJoin(candidates, eq(jobCandidates.candidateId, candidates.id))
        .where(and(eq(jobCandidates.id, idCheck.data), eq(jobCandidates.workspaceId, wsId)))
        .limit(1);

      if (!row) {
        res.status(404).json({ error: 'Candidate application not found.' });
        return;
      }

      const [latestEval] = await db
        .select()
        .from(candidateEvaluations)
        .where(eq(candidateEvaluations.jobCandidateId, row.jc.id))
        .orderBy(desc(candidateEvaluations.createdAt))
        .limit(1);

      const { questions } = await generateInterviewQuestions({
        jobTitle: row.job.title,
        criteria: row.job.criteria,
        evaluation: latestEval?.evaluation ?? null,
        candidateSummary: row.jc.aiSummary || row.candidate.professionalSummary || 'Summary not yet available.',
        questionCount: ws?.settings?.interviewQuestionCount ?? 6,
      });

      await db
        .update(jobCandidates)
        .set({ interviewQuestions: questions, updatedAt: new Date() })
        .where(eq(jobCandidates.id, row.jc.id));

      res.json({ questions });
    } catch (error) {
      console.error('Interview questions generation failed:', error);
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Unable to generate interview questions.',
      });
    }
  },
);

// Pipeline Kanban/List across workspace or single job
candidateRouter.get('/pipeline', requireAuth, requireWorkspace, async (req: AuthRequest, res) => {
  try {
    const wsId = req.workspace!.workspaceId;
    const jobIdFilter =
      typeof req.query.jobId === 'string' && uuidSchema.safeParse(req.query.jobId).success
        ? req.query.jobId
        : null;

    const conditions = [eq(jobCandidates.workspaceId, wsId)];
    if (jobIdFilter) conditions.push(eq(jobCandidates.jobId, jobIdFilter));

    const items = await db
      .select({
        jobCandidateId: jobCandidates.id,
        candidateId: candidates.id,
        candidateName: candidates.fullName,
        location: candidates.location,
        jobId: jobs.id,
        jobTitle: jobs.title,
        department: jobs.department,
        pipelineStatus: jobCandidates.pipelineStatus,
        screeningStatus: jobCandidates.screeningStatus,
        evidenceMatchScore: jobCandidates.evidenceMatchScore,
        evidenceCoverage: jobCandidates.evidenceCoverage,
        recommendation: jobCandidates.recommendation,
        updatedAt: jobCandidates.updatedAt,
        recruiterName: users.fullName,
      })
      .from(jobCandidates)
      .innerJoin(candidates, eq(jobCandidates.candidateId, candidates.id))
      .innerJoin(jobs, eq(jobCandidates.jobId, jobs.id))
      .leftJoin(users, eq(jobCandidates.assignedRecruiterId, users.id))
      .where(and(...conditions))
      .orderBy(desc(jobCandidates.updatedAt));

    res.json({ items });
  } catch (error) {
    console.error('Pipeline fetch failed:', error);
    res.status(500).json({ error: 'Unable to load recruitment pipeline.' });
  }
});
