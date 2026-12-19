import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../src/db/index.ts';
import {
  auditLogs,
  candidateEvaluations,
  candidates,
  jobAdvertisements,
  jobCandidates,
  jobs,
  pipelineEvents,
  platformCatalog,
  screeningRuns,
  users,
  workspaceInvitations,
  workspaceMembers,
  workspaces,
} from '../../src/db/schema.ts';
import {
  requireAuth,
  requirePermission,
  requireWorkspace,
  ensureDefaultWorkspaceForUser,
  type AuthRequest,
} from '../middleware/auth.ts';
import { recordAuditLog } from '../services/audit.ts';
import {
  analyzeJobDescription,
  generateJobAdvertisement,
  refineJobAdvertisement,
} from '../services/ai/aiServices.ts';
import { getGeminiModel } from '../services/ai/geminiClient.ts';
import { deletePrivateResumeFile } from '../services/resumes/resumeStorage.ts';
import { recommendPlatforms, type PlatformRecord } from '../../src/lib/platforms.ts';
import { buildCsv } from '../../src/lib/csv.ts';
import { normalizeWeightsTo100 } from '../../src/lib/scoring.ts';
import { WORKSPACE_ROLES } from '../../src/lib/constants.ts';

export const workspaceRouter = Router();

const uuidSchema = z.string().uuid();

// Health check (public, no internals)
workspaceRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'EasyHiring' });
});

// Current user & memberships
workspaceRouter.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.appUser!;
    await ensureDefaultWorkspaceForUser(user);

    const memberships = await db
      .select({
        workspaceId: workspaces.id,
        name: workspaces.name,
        slug: workspaces.slug,
        organizationType: workspaces.organizationType,
        country: workspaces.country,
        website: workspaces.website,
        industry: workspaces.industry,
        contactEmail: workspaces.contactEmail,
        description: workspaces.description,
        teamSize: workspaces.teamSize,
        accentColor: workspaces.accentColor,
        logoUrl: workspaces.logoUrl,
        settings: workspaces.settings,
        role: workspaceMembers.role,
        status: workspaceMembers.status,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(and(eq(workspaceMembers.userId, user.id), eq(workspaceMembers.status, 'active')))
      .orderBy(workspaceMembers.joinedAt);

    res.json({
      user,
      workspaces: memberships,
      activeWorkspace: memberships[0] ?? null,
    });
  } catch (error) {
    console.error('Error in /auth/me:', error);
    res.status(500).json({ error: 'Unable to load your profile.' });
  }
});

// Create workspace
const createWorkspaceSchema = z.object({
  name: z.string().min(2).max(100),
  organizationType: z.string().min(2).max(60).default('Company'),
  country: z.string().min(2).max(80).default('United States'),
  website: z.string().max(200).optional().nullable(),
  industry: z.string().max(80).optional().nullable(),
  teamSize: z.string().max(40).optional().nullable(),
  description: z.string().max(500).optional().nullable(),
});

workspaceRouter.post('/workspaces', requireAuth, async (req: AuthRequest, res) => {
  const parsed = createWorkspaceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid workspace details.', details: parsed.error.flatten() });
    return;
  }

  try {
    const slugBase = parsed.data.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36);
    const slug = `${slugBase || 'workspace'}-${crypto.randomBytes(3).toString('hex')}`;

    const [ws] = await db
      .insert(workspaces)
      .values({
        name: parsed.data.name,
        slug,
        organizationType: parsed.data.organizationType,
        country: parsed.data.country,
        website: parsed.data.website || null,
        industry: parsed.data.industry || null,
        teamSize: parsed.data.teamSize || null,
        description: parsed.data.description || null,
        contactEmail: req.appUser!.email,
        createdBy: req.appUser!.id,
      })
      .returning();

    await db.insert(workspaceMembers).values({
      workspaceId: ws.id,
      userId: req.appUser!.id,
      role: 'OWNER',
      status: 'active',
    });

    await recordAuditLog({
      workspaceId: ws.id,
      actorId: req.appUser!.id,
      eventType: 'workspace.created',
      resourceType: 'workspace',
      resourceId: ws.id,
      metadata: { name: ws.name },
    });

    res.status(201).json({ workspace: { ...ws, role: 'OWNER' } });
  } catch (error) {
    console.error('Create workspace failed:', error);
    res.status(500).json({ error: 'Failed to create workspace.' });
  }
});

// Update workspace settings
const updateWorkspaceSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  organizationType: z.string().min(2).max(60).optional(),
  country: z.string().min(2).max(80).optional(),
  website: z.string().max(200).optional().nullable(),
  industry: z.string().max(80).optional().nullable(),
  contactEmail: z.string().email().optional().nullable(),
  description: z.string().max(800).optional().nullable(),
  teamSize: z.string().max(40).optional().nullable(),
  accentColor: z.enum(['#4169E1', '#14B8A6', '#101828', '#2563EB', '#0F766E']).optional(),
  settings: z
    .object({
      retentionDays: z.number().int().min(7).max(3650).optional(),
      maxBatchSize: z.number().int().min(1).max(50).optional(),
      maxFileSizeMb: z.number().int().min(1).max(25).optional(),
      maxConcurrency: z.number().int().min(1).max(4).optional(),
      interviewQuestionCount: z.number().int().min(3).max(12).optional(),
      strongMatchThreshold: z.number().int().min(50).max(95).optional(),
      reviewMatchThreshold: z.number().int().min(20).max(80).optional(),
      preferredWorkflow: z.string().max(60).optional(),
      defaultCriteriaWeights: z
        .object({
          requiredSkills: z.number().int().min(0).max(100),
          experience: z.number().int().min(0).max(100),
          responsibilities: z.number().int().min(0).max(100),
          preferredSkills: z.number().int().min(0).max(100),
          qualifications: z.number().int().min(0).max(100),
        })
        .optional(),
    })
    .optional(),
});

workspaceRouter.patch(
  '/workspaces/:workspaceId',
  requireAuth,
  requireWorkspace,
  requirePermission('canManageWorkspace'),
  async (req: AuthRequest, res) => {
    const parsed = updateWorkspaceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid workspace settings.', details: parsed.error.flatten() });
      return;
    }

    try {
      const wsId = req.workspace!.workspaceId;
      const [current] = await db.select().from(workspaces).where(eq(workspaces.id, wsId)).limit(1);
      if (!current) {
        res.status(404).json({ error: 'Workspace not found.' });
        return;
      }

      const mergedSettings = parsed.data.settings
        ? {
            ...current.settings,
            ...parsed.data.settings,
            defaultCriteriaWeights:
              parsed.data.settings.defaultCriteriaWeights ?? current.settings.defaultCriteriaWeights,
          }
        : current.settings;

      const [updated] = await db
        .update(workspaces)
        .set({
          name: parsed.data.name ?? current.name,
          organizationType: parsed.data.organizationType ?? current.organizationType,
          country: parsed.data.country ?? current.country,
          website: parsed.data.website !== undefined ? parsed.data.website : current.website,
          industry: parsed.data.industry !== undefined ? parsed.data.industry : current.industry,
          contactEmail:
            parsed.data.contactEmail !== undefined ? parsed.data.contactEmail : current.contactEmail,
          description:
            parsed.data.description !== undefined ? parsed.data.description : current.description,
          teamSize: parsed.data.teamSize !== undefined ? parsed.data.teamSize : current.teamSize,
          accentColor: parsed.data.accentColor ?? current.accentColor,
          settings: mergedSettings,
          updatedAt: new Date(),
        })
        .where(eq(workspaces.id, wsId))
        .returning();

      await recordAuditLog({
        workspaceId: wsId,
        actorId: req.appUser!.id,
        eventType: 'workspace.updated',
        resourceType: 'workspace',
        resourceId: wsId,
        metadata: { changedFields: Object.keys(parsed.data) },
      });

      res.json({ workspace: updated });
    } catch (error) {
      console.error('Update workspace failed:', error);
      res.status(500).json({ error: 'Failed to update workspace settings.' });
    }
  },
);

// Dashboard overview
workspaceRouter.get('/dashboard', requireAuth, requireWorkspace, async (req: AuthRequest, res) => {
  try {
    const wsId = req.workspace!.workspaceId;

    const [jobRows, jcRows, candidateCountRows, recentLogs] = await Promise.all([
      db
        .select({
          id: jobs.id,
          title: jobs.title,
          department: jobs.department,
          location: jobs.location,
          seniority: jobs.seniority,
          status: jobs.status,
          isDemo: jobs.isDemo,
          createdAt: jobs.createdAt,
          hiringManagerName: users.fullName,
        })
        .from(jobs)
        .leftJoin(users, eq(jobs.hiringManagerId, users.id))
        .where(eq(jobs.workspaceId, wsId))
        .orderBy(desc(jobs.createdAt)),
      db
        .select({
          id: jobCandidates.id,
          jobId: jobCandidates.jobId,
          pipelineStatus: jobCandidates.pipelineStatus,
          screeningStatus: jobCandidates.screeningStatus,
          recommendation: jobCandidates.recommendation,
          createdAt: jobCandidates.createdAt,
          updatedAt: jobCandidates.updatedAt,
        })
        .from(jobCandidates)
        .where(eq(jobCandidates.workspaceId, wsId)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(candidates)
        .where(eq(candidates.workspaceId, wsId)),
      db
        .select({
          id: auditLogs.id,
          eventType: auditLogs.eventType,
          resourceType: auditLogs.resourceType,
          resourceId: auditLogs.resourceId,
          metadata: auditLogs.metadata,
          createdAt: auditLogs.createdAt,
          actorName: users.fullName,
          actorEmail: users.email,
        })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.actorId, users.id))
        .where(eq(auditLogs.workspaceId, wsId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(12),
    ]);

    const activeJobs = jobRows.filter((j) => j.status === 'active').length;
    const totalCandidates = candidateCountRows[0]?.count ?? 0;
    const screenedCandidates = jcRows.filter((r) => r.screeningStatus === 'completed').length;
    const shortlistedCandidates = jcRows.filter((r) => r.pipelineStatus === 'shortlisted').length;
    const interviewsInProgress = jcRows.filter((r) => r.pipelineStatus === 'interview').length;
    const positionsFilled = jcRows.filter((r) => r.pipelineStatus === 'selected').length;

    const pipelineCounts: Record<string, number> = {
      applied: 0,
      screening: 0,
      under_review: 0,
      shortlisted: 0,
      interview: 0,
      selected: 0,
      rejected: 0,
      on_hold: 0,
    };
    for (const row of jcRows) {
      if (row.pipelineStatus in pipelineCounts) {
        pipelineCounts[row.pipelineStatus] += 1;
      }
    }

    // Build daily activity series from actual jobCandidates timestamps (last 14 days)
    const days: { date: string; uploaded: number; screened: number; shortlisted: number }[] = [];
    const now = new Date();
    const byDate = new Map<string, { uploaded: number; screened: number; shortlisted: number }>();
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      byDate.set(key, { uploaded: 0, screened: 0, shortlisted: 0 });
    }
    for (const row of jcRows) {
      const cKey = new Date(row.createdAt).toISOString().slice(0, 10);
      const uKey = new Date(row.updatedAt).toISOString().slice(0, 10);
      if (byDate.has(cKey)) {
        byDate.get(cKey)!.uploaded += 1;
      }
      if (row.screeningStatus === 'completed' && byDate.has(uKey)) {
        byDate.get(uKey)!.screened += 1;
      }
      if (row.pipelineStatus === 'shortlisted' && byDate.has(uKey)) {
        byDate.get(uKey)!.shortlisted += 1;
      }
    }
    for (const [date, stats] of byDate.entries()) {
      days.push({ date: date.slice(5), ...stats });
    }

    const jobsWithCounts = jobRows.map((job) => {
      const matches = jcRows.filter((r) => r.jobId === job.id);
      const screened = matches.filter((r) => r.screeningStatus === 'completed').length;
      const shortlisted = matches.filter((r) => r.pipelineStatus === 'shortlisted').length;
      return {
        ...job,
        candidateCount: matches.length,
        screenedCount: screened,
        shortlistedCount: shortlisted,
      };
    });

    res.json({
      stats: {
        activeJobs,
        totalCandidates,
        screenedCandidates,
        shortlistedCandidates,
        interviewsInProgress,
        positionsFilled,
      },
      pipelineCounts,
      activitySeries: days,
      activeProjects: jobsWithCounts.slice(0, 10),
      recentActivity: recentLogs,
    });
  } catch (error) {
    console.error('Dashboard fetch failed:', error);
    res.status(500).json({ error: 'Unable to load dashboard overview.' });
  }
});

// Analyze Job Description with Gemini (reusable in Create Wizard and Job Detail)
const analyzeJdSchema = z.object({
  title: z.string().min(2).max(160),
  department: z.string().max(80).optional(),
  seniority: z.string().max(60).optional(),
  description: z.string().min(30).max(20000),
  responsibilities: z.string().max(8000).optional(),
  requiredSkills: z.array(z.string()).optional(),
  preferredSkills: z.array(z.string()).optional(),
  jobId: z.string().uuid().optional(),
});

workspaceRouter.post(
  '/jobs/analyze-description',
  requireAuth,
  requireWorkspace,
  requirePermission('canManageJobs'),
  async (req: AuthRequest, res) => {
    const parsed = analyzeJdSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Please enter a job title and at least 30 characters of job description.',
      });
      return;
    }

    try {
      const result = await analyzeJobDescription(parsed.data);

      if (parsed.data.jobId) {
        await db
          .update(jobs)
          .set({
            criteria: result.criteria,
            requiredSkills: result.requiredSkills,
            preferredSkills: result.preferredSkills,
            experienceRange: result.experienceRange ?? undefined,
            updatedAt: new Date(),
          })
          .where(and(eq(jobs.id, parsed.data.jobId), eq(jobs.workspaceId, req.workspace!.workspaceId)));
      }

      await recordAuditLog({
        workspaceId: req.workspace!.workspaceId,
        actorId: req.appUser!.id,
        eventType: 'job.criteria_extracted',
        resourceType: 'job',
        resourceId: parsed.data.jobId ?? null,
        metadata: { title: parsed.data.title, criteriaCount: result.criteria.length },
      });

      res.json(result);
    } catch (error) {
      console.error('JD analysis failed:', error);
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Unable to analyze job description.',
      });
    }
  },
);

// Jobs CRUD
const criterionSchema = z.object({
  id: z.string().min(1).max(60),
  name: z.string().min(1).max(160),
  category: z.enum([
    'required_skill',
    'preferred_skill',
    'experience',
    'responsibility',
    'certification',
    'other',
  ]),
  description: z.string().max(600).default(''),
  essential: z.boolean().default(false),
  weight: z.number().min(0).max(100),
});

const jobBodySchema = z.object({
  title: z.string().min(2).max(160),
  department: z.string().min(1).max(80).default('Engineering'),
  employmentType: z.string().min(1).max(60).default('Full-time'),
  workArrangement: z.string().min(1).max(60).default('Hybrid'),
  location: z.string().min(1).max(120).default('Remote'),
  seniority: z.string().min(1).max(60).default('Senior'),
  description: z.string().min(10).max(25000),
  responsibilities: z.string().max(10000).default(''),
  requiredSkills: z.array(z.string()).default([]),
  preferredSkills: z.array(z.string()).default([]),
  experienceRange: z.string().max(80).optional().default(''),
  salaryRange: z.string().max(120).optional().default(''),
  benefits: z.string().max(4000).optional().default(''),
  criteria: z.array(criterionSchema).default([]),
  status: z.enum(['draft', 'active', 'paused', 'closed', 'archived']).default('active'),
  isDemo: z.boolean().optional().default(false),
});

workspaceRouter.get('/jobs', requireAuth, requireWorkspace, async (req: AuthRequest, res) => {
  try {
    const wsId = req.workspace!.workspaceId;
    const [jobList, jcRows] = await Promise.all([
      db
        .select({
          id: jobs.id,
          workspaceId: jobs.workspaceId,
          title: jobs.title,
          department: jobs.department,
          employmentType: jobs.employmentType,
          workArrangement: jobs.workArrangement,
          location: jobs.location,
          seniority: jobs.seniority,
          description: jobs.description,
          responsibilities: jobs.responsibilities,
          requiredSkills: jobs.requiredSkills,
          preferredSkills: jobs.preferredSkills,
          experienceRange: jobs.experienceRange,
          salaryRange: jobs.salaryRange,
          benefits: jobs.benefits,
          criteria: jobs.criteria,
          status: jobs.status,
          isDemo: jobs.isDemo,
          createdAt: jobs.createdAt,
          updatedAt: jobs.updatedAt,
          hiringManagerName: users.fullName,
        })
        .from(jobs)
        .leftJoin(users, eq(jobs.hiringManagerId, users.id))
        .where(eq(jobs.workspaceId, wsId))
        .orderBy(desc(jobs.updatedAt)),
      db
        .select({
          jobId: jobCandidates.jobId,
          pipelineStatus: jobCandidates.pipelineStatus,
          screeningStatus: jobCandidates.screeningStatus,
        })
        .from(jobCandidates)
        .where(eq(jobCandidates.workspaceId, wsId)),
    ]);

    const enriched = jobList.map((job) => {
      const related = jcRows.filter((r) => r.jobId === job.id);
      return {
        ...job,
        candidateCount: related.length,
        screenedCount: related.filter((r) => r.screeningStatus === 'completed').length,
        shortlistedCount: related.filter((r) => r.pipelineStatus === 'shortlisted').length,
      };
    });

    res.json({ jobs: enriched });
  } catch (error) {
    console.error('List jobs failed:', error);
    res.status(500).json({ error: 'Unable to load jobs.' });
  }
});

workspaceRouter.post(
  '/jobs',
  requireAuth,
  requireWorkspace,
  requirePermission('canManageJobs'),
  async (req: AuthRequest, res) => {
    const parsed = jobBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid job details.', details: parsed.error.flatten() });
      return;
    }

    try {
      const normalizedCriteria =
        parsed.data.criteria.length > 0 ? normalizeWeightsTo100(parsed.data.criteria) : [];

      const [created] = await db
        .insert(jobs)
        .values({
          workspaceId: req.workspace!.workspaceId,
          title: parsed.data.title,
          department: parsed.data.department,
          employmentType: parsed.data.employmentType,
          workArrangement: parsed.data.workArrangement,
          location: parsed.data.location,
          seniority: parsed.data.seniority,
          description: parsed.data.description,
          responsibilities: parsed.data.responsibilities,
          requiredSkills: parsed.data.requiredSkills,
          preferredSkills: parsed.data.preferredSkills,
          experienceRange: parsed.data.experienceRange,
          salaryRange: parsed.data.salaryRange,
          benefits: parsed.data.benefits,
          criteria: normalizedCriteria,
          status: parsed.data.status,
          isDemo: parsed.data.isDemo,
          hiringManagerId: req.appUser!.id,
          createdBy: req.appUser!.id,
        })
        .returning();

      await recordAuditLog({
        workspaceId: req.workspace!.workspaceId,
        actorId: req.appUser!.id,
        eventType: 'job.created',
        resourceType: 'job',
        resourceId: created.id,
        metadata: { title: created.title, department: created.department },
      });

      res.status(201).json({ job: created });
    } catch (error) {
      console.error('Create job failed:', error);
      res.status(500).json({ error: 'Unable to create job.' });
    }
  },
);

workspaceRouter.get('/jobs/:jobId', requireAuth, requireWorkspace, async (req: AuthRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.jobId);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid job identifier.' });
    return;
  }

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

    const jcRows = await db
      .select({
        pipelineStatus: jobCandidates.pipelineStatus,
        screeningStatus: jobCandidates.screeningStatus,
        recommendation: jobCandidates.recommendation,
      })
      .from(jobCandidates)
      .where(and(eq(jobCandidates.jobId, job.id), eq(jobCandidates.workspaceId, wsId)));

    res.json({
      job,
      counts: {
        total: jcRows.length,
        screened: jcRows.filter((r) => r.screeningStatus === 'completed').length,
        failed: jcRows.filter((r) => r.screeningStatus === 'failed').length,
        shortlisted: jcRows.filter((r) => r.pipelineStatus === 'shortlisted').length,
        strongMatch: jcRows.filter((r) => r.recommendation === 'strong_potential_match').length,
        review: jcRows.filter((r) => r.recommendation === 'potential_match_review').length,
        insufficient: jcRows.filter((r) => r.recommendation === 'insufficient_evidence').length,
      },
    });
  } catch (error) {
    console.error('Get job failed:', error);
    res.status(500).json({ error: 'Unable to load job details.' });
  }
});

workspaceRouter.patch(
  '/jobs/:jobId',
  requireAuth,
  requireWorkspace,
  requirePermission('canManageJobs'),
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.jobId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid job identifier.' });
      return;
    }
    const parsed = jobBodySchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid job update payload.', details: parsed.error.flatten() });
      return;
    }

    try {
      const wsId = req.workspace!.workspaceId;
      const updates: Record<string, unknown> = { ...parsed.data, updatedAt: new Date() };
      if (parsed.data.criteria && parsed.data.criteria.length > 0) {
        const sum = parsed.data.criteria.reduce((s, c) => s + c.weight, 0);
        if (Math.round(sum) !== 100) {
          res.status(400).json({ error: `Criterion weights must equal 100% (currently ${Math.round(sum)}%).` });
          return;
        }
      }

      const [updated] = await db
        .update(jobs)
        .set(updates)
        .where(and(eq(jobs.id, idCheck.data), eq(jobs.workspaceId, wsId)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Job not found.' });
        return;
      }

      await recordAuditLog({
        workspaceId: wsId,
        actorId: req.appUser!.id,
        eventType: 'job.updated',
        resourceType: 'job',
        resourceId: updated.id,
        metadata: { title: updated.title, fields: Object.keys(parsed.data) },
      });

      res.json({ job: updated });
    } catch (error) {
      console.error('Update job failed:', error);
      res.status(500).json({ error: 'Unable to update job.' });
    }
  },
);

workspaceRouter.post(
  '/jobs/:jobId/duplicate',
  requireAuth,
  requireWorkspace,
  requirePermission('canManageJobs'),
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.jobId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid job identifier.' });
      return;
    }
    try {
      const wsId = req.workspace!.workspaceId;
      const [source] = await db
        .select()
        .from(jobs)
        .where(and(eq(jobs.id, idCheck.data), eq(jobs.workspaceId, wsId)))
        .limit(1);
      if (!source) {
        res.status(404).json({ error: 'Job not found.' });
        return;
      }
      const [copy] = await db
        .insert(jobs)
        .values({
          workspaceId: wsId,
          title: `${source.title} (Copy)`,
          department: source.department,
          employmentType: source.employmentType,
          workArrangement: source.workArrangement,
          location: source.location,
          seniority: source.seniority,
          description: source.description,
          responsibilities: source.responsibilities,
          requiredSkills: source.requiredSkills,
          preferredSkills: source.preferredSkills,
          experienceRange: source.experienceRange,
          salaryRange: source.salaryRange,
          benefits: source.benefits,
          criteria: source.criteria,
          status: 'draft',
          hiringManagerId: req.appUser!.id,
          createdBy: req.appUser!.id,
        })
        .returning();

      res.status(201).json({ job: copy });
    } catch (error) {
      console.error('Duplicate job failed:', error);
      res.status(500).json({ error: 'Unable to duplicate job.' });
    }
  },
);

workspaceRouter.delete(
  '/jobs/:jobId',
  requireAuth,
  requireWorkspace,
  requirePermission('canManageJobs'),
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.jobId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid job identifier.' });
      return;
    }
    try {
      const wsId = req.workspace!.workspaceId;
      const [deleted] = await db
        .delete(jobs)
        .where(and(eq(jobs.id, idCheck.data), eq(jobs.workspaceId, wsId)))
        .returning({ id: jobs.id, title: jobs.title });

      if (!deleted) {
        res.status(404).json({ error: 'Job not found.' });
        return;
      }

      await recordAuditLog({
        workspaceId: wsId,
        actorId: req.appUser!.id,
        eventType: 'job.deleted',
        resourceType: 'job',
        resourceId: deleted.id,
        metadata: { title: deleted.title },
      });

      res.json({ deletedId: deleted.id });
    } catch (error) {
      console.error('Delete job failed:', error);
      res.status(500).json({ error: 'Unable to delete job.' });
    }
  },
);

// Job Advertisements & AI Generator
workspaceRouter.get('/job-ads', requireAuth, requireWorkspace, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(jobAdvertisements)
      .where(eq(jobAdvertisements.workspaceId, req.workspace!.workspaceId))
      .orderBy(desc(jobAdvertisements.updatedAt));
    res.json({ ads: rows });
  } catch (error) {
    console.error('List job ads failed:', error);
    res.status(500).json({ error: 'Unable to load job advertisements.' });
  }
});

const generateAdSchema = z.object({
  jobId: z.string().uuid().optional().nullable(),
  jobTitle: z.string().min(2).max(160),
  companyName: z.string().max(120).optional(),
  department: z.string().max(80).optional(),
  description: z.string().max(12000).optional(),
  location: z.string().max(120).optional(),
  employmentType: z.string().max(60).optional(),
  workArrangement: z.string().max(60).optional(),
  experience: z.string().max(120).optional(),
  skills: z.string().max(2000).optional(),
  responsibilities: z.string().max(4000).optional(),
  salary: z.string().max(120).optional(),
  benefits: z.string().max(2000).optional(),
  applicationProcess: z.string().max(1000).optional(),
  style: z.enum(['corporate', 'startup', 'concise', 'technical']).default('corporate'),
  instructionOverride: z.string().max(400).optional(),
});

workspaceRouter.post(
  '/job-generator/generate',
  requireAuth,
  requireWorkspace,
  requirePermission('canGenerateAds'),
  async (req: AuthRequest, res) => {
    const parsed = generateAdSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide at least a valid job title.' });
      return;
    }

    try {
      const generated = await generateJobAdvertisement(parsed.data);
      const [saved] = await db
        .insert(jobAdvertisements)
        .values({
          workspaceId: req.workspace!.workspaceId,
          jobId: parsed.data.jobId || null,
          title: generated.title,
          content: generated.content,
          structuredAd: generated.structuredAd,
          style: parsed.data.style,
          status: 'draft',
          missingInfoWarnings: generated.missingInfoWarnings,
          generatedBy: req.appUser!.id,
        })
        .returning();

      await recordAuditLog({
        workspaceId: req.workspace!.workspaceId,
        actorId: req.appUser!.id,
        eventType: 'job_ad.generated',
        resourceType: 'job_advertisement',
        resourceId: saved.id,
        metadata: { title: saved.title, style: saved.style },
      });

      res.status(201).json({ ad: saved, model: generated.model });
    } catch (error) {
      console.error('Job ad generation failed:', error);
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Unable to generate job advertisement.',
      });
    }
  },
);

const refineAdSchema = z.object({
  content: z.string().min(20).max(20000),
  action: z.enum([
    'improve',
    'shorten',
    'tone_corporate',
    'tone_startup',
    'tone_concise',
    'tone_technical',
  ]),
});

workspaceRouter.post(
  '/job-generator/refine',
  requireAuth,
  requireWorkspace,
  requirePermission('canGenerateAds'),
  async (req: AuthRequest, res) => {
    const parsed = refineAdSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide advertisement content to refine.' });
      return;
    }
    try {
      const refined = await refineJobAdvertisement(parsed.data);
      res.json(refined);
    } catch (error) {
      console.error('Job ad refine failed:', error);
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Unable to refine advertisement.',
      });
    }
  },
);

workspaceRouter.patch(
  '/job-ads/:id',
  requireAuth,
  requireWorkspace,
  requirePermission('canGenerateAds'),
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid advertisement ID.' });
      return;
    }
    const schema = z.object({
      title: z.string().min(2).max(200).optional(),
      content: z.string().min(10).max(25000).optional(),
      status: z.enum(['draft', 'approved', 'archived']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid update payload.' });
      return;
    }
    try {
      const [updated] = await db
        .update(jobAdvertisements)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(
          and(
            eq(jobAdvertisements.id, idCheck.data),
            eq(jobAdvertisements.workspaceId, req.workspace!.workspaceId),
          ),
        )
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Advertisement not found.' });
        return;
      }
      res.json({ ad: updated });
    } catch (error) {
      console.error('Update job ad failed:', error);
      res.status(500).json({ error: 'Unable to save advertisement.' });
    }
  },
);

workspaceRouter.delete(
  '/job-ads/:id',
  requireAuth,
  requireWorkspace,
  requirePermission('canGenerateAds'),
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid advertisement ID.' });
      return;
    }
    await db
      .delete(jobAdvertisements)
      .where(
        and(
          eq(jobAdvertisements.id, idCheck.data),
          eq(jobAdvertisements.workspaceId, req.workspace!.workspaceId),
        ),
      );
    res.json({ deletedId: idCheck.data });
  },
);

// Platform catalog & Recommendations
workspaceRouter.get('/platforms', requireAuth, requireWorkspace, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(platformCatalog)
      .where(or(isNull(platformCatalog.workspaceId), eq(platformCatalog.workspaceId, req.workspace!.workspaceId)))
      .orderBy(platformCatalog.name);
    res.json({ platforms: rows });
  } catch (error) {
    console.error('List platforms failed:', error);
    res.status(500).json({ error: 'Unable to load platform catalog.' });
  }
});

const platformSchema = z.object({
  name: z.string().min(2).max(120),
  officialUrl: z.string().url(),
  description: z.string().max(500).default(''),
  supportedMarkets: z.array(z.string()).default(['Global']),
  supportedCategories: z.array(z.string()).default(['Engineering']),
  seniorityLevels: z.array(z.string()).default(['Mid-level', 'Senior']),
  companyTypes: z.array(z.string()).default(['Startup', 'SMB', 'Enterprise']),
  suggestedFormat: z.string().max(300).default('Full structured job post'),
  audienceDescription: z.string().max(300).default(''),
  active: z.boolean().default(true),
});

workspaceRouter.post(
  '/platforms',
  requireAuth,
  requireWorkspace,
  requirePermission('canManageWorkspace'),
  async (req: AuthRequest, res) => {
    const parsed = platformSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid platform details.' });
      return;
    }
    try {
      const [created] = await db
        .insert(platformCatalog)
        .values({
          ...parsed.data,
          workspaceId: req.workspace!.workspaceId,
          integrationStatus: 'recommendation_only',
        })
        .returning();
      res.status(201).json({ platform: created });
    } catch (error) {
      console.error('Create platform failed:', error);
      res.status(500).json({ error: 'Unable to add platform.' });
    }
  },
);

workspaceRouter.delete(
  '/platforms/:id',
  requireAuth,
  requireWorkspace,
  requirePermission('canManageWorkspace'),
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid platform ID.' });
      return;
    }
    await db
      .delete(platformCatalog)
      .where(
        and(
          eq(platformCatalog.id, idCheck.data),
          eq(platformCatalog.workspaceId, req.workspace!.workspaceId),
        ),
      );
    res.json({ deletedId: idCheck.data });
  },
);

workspaceRouter.post(
  '/job-generator/recommend-platforms',
  requireAuth,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    const schema = z.object({
      country: z.string().default('United States'),
      department: z.string().default('Engineering'),
      seniority: z.string().default('Senior'),
      workArrangement: z.string().optional(),
      companyType: z.string().optional(),
      isTechnical: z.boolean().optional(),
      employmentType: z.string().optional(),
      budget: z.enum(['any', 'free_low', 'standard']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid recommendation parameters.' });
      return;
    }
    try {
      const rows = await db
        .select()
        .from(platformCatalog)
        .where(or(isNull(platformCatalog.workspaceId), eq(platformCatalog.workspaceId, req.workspace!.workspaceId)));

      const recs = recommendPlatforms(rows as PlatformRecord[], parsed.data);
      res.json({ recommendations: recs });
    } catch (error) {
      console.error('Platform recommendations failed:', error);
      res.status(500).json({ error: 'Unable to compute platform recommendations.' });
    }
  },
);

// Analytics
workspaceRouter.get('/analytics', requireAuth, requireWorkspace, async (req: AuthRequest, res) => {
  try {
    const wsId = req.workspace!.workspaceId;
    const jobFilter = typeof req.query.jobId === 'string' && uuidSchema.safeParse(req.query.jobId).success
      ? req.query.jobId
      : null;

    const [jobRows, jcRows, runs, failedParsing] = await Promise.all([
      db.select().from(jobs).where(eq(jobs.workspaceId, wsId)),
      db
        .select()
        .from(jobCandidates)
        .where(
          jobFilter
            ? and(eq(jobCandidates.workspaceId, wsId), eq(jobCandidates.jobId, jobFilter))
            : eq(jobCandidates.workspaceId, wsId),
        ),
      db.select().from(screeningRuns).where(eq(screeningRuns.workspaceId, wsId)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(candidates)
        .where(and(eq(candidates.workspaceId, wsId), eq(candidates.parsingStatus, 'failed'))),
    ]);

    const byJob = jobRows.map((job) => {
      const rows = jcRows.filter((jc) => jc.jobId === job.id);
      const screened = rows.filter((r) => r.screeningStatus === 'completed').length;
      const shortlisted = rows.filter((r) => r.pipelineStatus === 'shortlisted').length;
      const scores = rows
        .map((r) => r.evidenceMatchScore)
        .filter((s): s is number => typeof s === 'number');
      const avgMatch = scores.length > 0 ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null;
      return {
        jobId: job.id,
        title: job.title,
        department: job.department,
        total: rows.length,
        screened,
        shortlisted,
        avgMatch,
      };
    });

    const stageLabels = ['applied', 'screening', 'under_review', 'shortlisted', 'interview', 'selected', 'rejected', 'on_hold'];
    const pipelineDistribution = stageLabels.map((stage) => ({
      stage,
      count: jcRows.filter((r) => r.pipelineStatus === stage).length,
    }));

    const recommendationDistribution = [
      { label: 'Strong potential match', count: jcRows.filter((r) => r.recommendation === 'strong_potential_match').length },
      { label: 'Further review', count: jcRows.filter((r) => r.recommendation === 'potential_match_review').length },
      { label: 'Insufficient evidence', count: jcRows.filter((r) => r.recommendation === 'insufficient_evidence').length },
      { label: 'Low alignment', count: jcRows.filter((r) => r.recommendation === 'low_evidence_alignment').length },
    ];

    const total = jcRows.length;
    const screened = jcRows.filter((r) => r.screeningStatus === 'completed').length;
    const shortlisted = jcRows.filter((r) => r.pipelineStatus === 'shortlisted').length;

    res.json({
      summary: {
        totalCandidates: total,
        screenedCandidates: screened,
        screeningCompletionRate: total > 0 ? Math.round((screened / total) * 100) : 0,
        shortlistRate: total > 0 ? Math.round((shortlisted / total) * 100) : 0,
        screeningRuns: runs.length,
        failedAnalyses: jcRows.filter((r) => r.screeningStatus === 'failed').length + (failedParsing[0]?.count ?? 0),
      },
      byJob,
      pipelineDistribution,
      recommendationDistribution,
    });
  } catch (error) {
    console.error('Analytics fetch failed:', error);
    res.status(500).json({ error: 'Unable to load analytics.' });
  }
});

// CSV Reports Export
workspaceRouter.get(
  '/reports/export',
  requireAuth,
  requireWorkspace,
  requirePermission('canExportReports'),
  async (req: AuthRequest, res) => {
    const type = String(req.query.type || 'shortlist');
    const jobId = typeof req.query.jobId === 'string' && uuidSchema.safeParse(req.query.jobId).success
      ? req.query.jobId
      : null;
    const includeContact = req.query.includeContact === 'true';

    try {
      const wsId = req.workspace!.workspaceId;

      if (type === 'activity') {
        const logs = await db
          .select({
            createdAt: auditLogs.createdAt,
            eventType: auditLogs.eventType,
            resourceType: auditLogs.resourceType,
            resourceId: auditLogs.resourceId,
            actorName: users.fullName,
          })
          .from(auditLogs)
          .leftJoin(users, eq(auditLogs.actorId, users.id))
          .where(eq(auditLogs.workspaceId, wsId))
          .orderBy(desc(auditLogs.createdAt))
          .limit(500);

        const csv = buildCsv(
          ['Timestamp', 'Event', 'Resource Type', 'Resource ID', 'Actor'],
          logs.map((l) => [l.createdAt.toISOString(), l.eventType, l.resourceType, l.resourceId ?? '', l.actorName ?? 'User']),
        );
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="easyhiring-activity-report.csv"');
        res.send(csv);
        return;
      }

      const conditions = [eq(jobCandidates.workspaceId, wsId)];
      if (jobId) conditions.push(eq(jobCandidates.jobId, jobId));
      if (type === 'shortlist') conditions.push(eq(jobCandidates.pipelineStatus, 'shortlisted'));

      const rows = await db
        .select({
          candidateName: candidates.fullName,
          email: candidates.email,
          location: candidates.location,
          jobTitle: jobs.title,
          pipelineStatus: jobCandidates.pipelineStatus,
          screeningStatus: jobCandidates.screeningStatus,
          evidenceMatchScore: jobCandidates.evidenceMatchScore,
          evidenceCoverage: jobCandidates.evidenceCoverage,
          recommendation: jobCandidates.recommendation,
          updatedAt: jobCandidates.updatedAt,
        })
        .from(jobCandidates)
        .innerJoin(candidates, eq(jobCandidates.candidateId, candidates.id))
        .innerJoin(jobs, eq(jobCandidates.jobId, jobs.id))
        .where(and(...conditions))
        .orderBy(desc(jobCandidates.evidenceMatchScore));

      const headers = [
        'Candidate',
        ...(includeContact ? ['Email'] : []),
        'Location',
        'Job Title',
        'Stage',
        'Screening Status',
        'Resume Evidence Match (%)',
        'Evidence Coverage (%)',
        'Recommendation',
        'Updated At',
      ];
      const csvRows = rows.map((r) => [
        r.candidateName,
        ...(includeContact ? [r.email ?? ''] : []),
        r.location ?? '',
        r.jobTitle,
        r.pipelineStatus,
        r.screeningStatus,
        r.evidenceMatchScore ?? '',
        r.evidenceCoverage ?? '',
        r.recommendation ?? '',
        r.updatedAt.toISOString(),
      ]);

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="easyhiring-${type}-report.csv"`);
      res.send(buildCsv(headers, csvRows));
    } catch (error) {
      console.error('Report export failed:', error);
      res.status(500).json({ error: 'Unable to export report.' });
    }
  },
);

// Admin: Team members
workspaceRouter.get(
  '/admin/members',
  requireAuth,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    try {
      const members = await db
        .select({
          id: workspaceMembers.id,
          userId: users.id,
          fullName: users.fullName,
          email: users.email,
          avatarUrl: users.avatarUrl,
          role: workspaceMembers.role,
          status: workspaceMembers.status,
          lastActiveAt: workspaceMembers.lastActiveAt,
          joinedAt: workspaceMembers.joinedAt,
        })
        .from(workspaceMembers)
        .innerJoin(users, eq(workspaceMembers.userId, users.id))
        .where(eq(workspaceMembers.workspaceId, req.workspace!.workspaceId))
        .orderBy(workspaceMembers.joinedAt);
      res.json({ members });
    } catch (error) {
      console.error('List members failed:', error);
      res.status(500).json({ error: 'Unable to load team members.' });
    }
  },
);

workspaceRouter.patch(
  '/admin/members/:memberId',
  requireAuth,
  requireWorkspace,
  requirePermission('canManageTeam'),
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.memberId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid member ID.' });
      return;
    }
    const schema = z.object({
      role: z.enum(WORKSPACE_ROLES).optional(),
      status: z.enum(['active', 'suspended']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid member update.' });
      return;
    }

    try {
      const wsId = req.workspace!.workspaceId;
      const [target] = await db
        .select()
        .from(workspaceMembers)
        .where(and(eq(workspaceMembers.id, idCheck.data), eq(workspaceMembers.workspaceId, wsId)))
        .limit(1);
      if (!target) {
        res.status(404).json({ error: 'Team member not found.' });
        return;
      }

      // Protect last OWNER
      if (target.role === 'OWNER' && (parsed.data.role && parsed.data.role !== 'OWNER' || parsed.data.status === 'suspended')) {
        const owners = await db
          .select({ id: workspaceMembers.id })
          .from(workspaceMembers)
          .where(
            and(
              eq(workspaceMembers.workspaceId, wsId),
              eq(workspaceMembers.role, 'OWNER'),
              eq(workspaceMembers.status, 'active'),
            ),
          );
        if (owners.length <= 1) {
          res.status(400).json({ error: 'Cannot remove or demote the last active Workspace Owner.' });
          return;
        }
      }

      // Only OWNER can promote to OWNER
      if (parsed.data.role === 'OWNER' && req.workspace!.role !== 'OWNER') {
        res.status(403).json({ error: 'Only a Workspace Owner can grant Owner access.' });
        return;
      }

      const [updated] = await db
        .update(workspaceMembers)
        .set({
          role: parsed.data.role ?? target.role,
          status: parsed.data.status ?? target.status,
        })
        .where(eq(workspaceMembers.id, target.id))
        .returning();

      await recordAuditLog({
        workspaceId: wsId,
        actorId: req.appUser!.id,
        eventType: 'member.updated',
        resourceType: 'workspace_member',
        resourceId: target.id,
        metadata: { role: updated.role, status: updated.status },
      });

      res.json({ member: updated });
    } catch (error) {
      console.error('Update member failed:', error);
      res.status(500).json({ error: 'Unable to update team member.' });
    }
  },
);

workspaceRouter.delete(
  '/admin/members/:memberId',
  requireAuth,
  requireWorkspace,
  requirePermission('canManageTeam'),
  async (req: AuthRequest, res) => {
    const idCheck = uuidSchema.safeParse(req.params.memberId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid member ID.' });
      return;
    }
    try {
      const wsId = req.workspace!.workspaceId;
      const [target] = await db
        .select()
        .from(workspaceMembers)
        .where(and(eq(workspaceMembers.id, idCheck.data), eq(workspaceMembers.workspaceId, wsId)))
        .limit(1);
      if (!target) {
        res.status(404).json({ error: 'Team member not found.' });
        return;
      }
      if (target.role === 'OWNER') {
        const owners = await db
          .select({ id: workspaceMembers.id })
          .from(workspaceMembers)
          .where(and(eq(workspaceMembers.workspaceId, wsId), eq(workspaceMembers.role, 'OWNER')));
        if (owners.length <= 1) {
          res.status(400).json({ error: 'Cannot remove the last Workspace Owner.' });
          return;
        }
      }
      await db.delete(workspaceMembers).where(eq(workspaceMembers.id, target.id));
      await recordAuditLog({
        workspaceId: wsId,
        actorId: req.appUser!.id,
        eventType: 'member.removed',
        resourceType: 'workspace_member',
        resourceId: target.id,
      });
      res.json({ deletedId: target.id });
    } catch (error) {
      console.error('Remove member failed:', error);
      res.status(500).json({ error: 'Unable to remove member.' });
    }
  },
);

// Admin: Invitations (hashed single-use expiring tokens, copyable URL)
workspaceRouter.get(
  '/admin/invitations',
  requireAuth,
  requireWorkspace,
  requirePermission('canManageTeam'),
  async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select({
          id: workspaceInvitations.id,
          invitedEmail: workspaceInvitations.invitedEmail,
          role: workspaceInvitations.role,
          expiresAt: workspaceInvitations.expiresAt,
          acceptedAt: workspaceInvitations.acceptedAt,
          createdAt: workspaceInvitations.createdAt,
        })
        .from(workspaceInvitations)
        .where(eq(workspaceInvitations.workspaceId, req.workspace!.workspaceId))
        .orderBy(desc(workspaceInvitations.createdAt));
      res.json({ invitations: rows });
    } catch (error) {
      console.error('List invitations failed:', error);
      res.status(500).json({ error: 'Unable to load invitations.' });
    }
  },
);

workspaceRouter.post(
  '/admin/invitations',
  requireAuth,
  requireWorkspace,
  requirePermission('canManageTeam'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      email: z.string().email(),
      role: z.enum(['ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'REVIEWER']).default('RECRUITER'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid email address and permitted role.' });
      return;
    }

    try {
      const rawToken = crypto.randomBytes(24).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      const [inv] = await db
        .insert(workspaceInvitations)
        .values({
          workspaceId: req.workspace!.workspaceId,
          invitedEmail: parsed.data.email.toLowerCase(),
          role: parsed.data.role,
          tokenHash,
          expiresAt,
          createdBy: req.appUser!.id,
        })
        .returning({
          id: workspaceInvitations.id,
          invitedEmail: workspaceInvitations.invitedEmail,
          role: workspaceInvitations.role,
          expiresAt: workspaceInvitations.expiresAt,
          createdAt: workspaceInvitations.createdAt,
        });

      await recordAuditLog({
        workspaceId: req.workspace!.workspaceId,
        actorId: req.appUser!.id,
        eventType: 'invitation.created',
        resourceType: 'workspace_invitation',
        resourceId: inv.id,
        metadata: { invitedEmail: inv.invitedEmail, role: inv.role },
      });

      const baseUrl = process.env['APP_URL'] || `${req.protocol}://${req.get('host')}`;
      res.status(201).json({
        invitation: inv,
        inviteUrl: `${baseUrl.replace(/\/$/, '')}/accept-invite?token=${rawToken}`,
        note: 'Email delivery is not configured. Share this single-use invitation link directly with the invited user.',
      });
    } catch (error) {
      console.error('Create invitation failed:', error);
      res.status(500).json({ error: 'Unable to create invitation.' });
    }
  },
);

workspaceRouter.post('/invitations/accept', requireAuth, async (req: AuthRequest, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!token || token.length < 16) {
    res.status(400).json({ error: 'Invalid invitation token.' });
    return;
  }

  try {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const [inv] = await db
      .select()
      .from(workspaceInvitations)
      .where(eq(workspaceInvitations.tokenHash, tokenHash))
      .limit(1);

    if (!inv) {
      res.status(404).json({ error: 'Invitation not found or already invalidated.' });
      return;
    }
    if (inv.acceptedAt) {
      res.status(400).json({ error: 'This invitation has already been used.' });
      return;
    }
    if (new Date(inv.expiresAt).getTime() < Date.now()) {
      res.status(400).json({ error: 'This invitation has expired.' });
      return;
    }
    if (inv.invitedEmail.toLowerCase() !== req.appUser!.email.toLowerCase()) {
      res.status(403).json({ error: 'This invitation is bound to a different email address.' });
      return;
    }

    await db
      .insert(workspaceMembers)
      .values({
        workspaceId: inv.workspaceId,
        userId: req.appUser!.id,
        role: inv.role,
        status: 'active',
      })
      .onConflictDoNothing();

    await db
      .update(workspaceInvitations)
      .set({ acceptedAt: new Date(), acceptedBy: req.appUser!.id })
      .where(eq(workspaceInvitations.id, inv.id));

    await recordAuditLog({
      workspaceId: inv.workspaceId,
      actorId: req.appUser!.id,
      eventType: 'invitation.accepted',
      resourceType: 'workspace_invitation',
      resourceId: inv.id,
      metadata: { role: inv.role },
    });

    res.json({ workspaceId: inv.workspaceId, role: inv.role });
  } catch (error) {
    console.error('Accept invitation failed:', error);
    res.status(500).json({ error: 'Unable to accept invitation.' });
  }
});

// Admin: Audit Logs & Usage
workspaceRouter.get(
  '/admin/audit-logs',
  requireAuth,
  requireWorkspace,
  requirePermission('canViewAuditLogs'),
  async (req: AuthRequest, res) => {
    try {
      const logs = await db
        .select({
          id: auditLogs.id,
          eventType: auditLogs.eventType,
          resourceType: auditLogs.resourceType,
          resourceId: auditLogs.resourceId,
          metadata: auditLogs.metadata,
          createdAt: auditLogs.createdAt,
          actorName: users.fullName,
          actorEmail: users.email,
        })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.actorId, users.id))
        .where(eq(auditLogs.workspaceId, req.workspace!.workspaceId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(100);
      res.json({ logs });
    } catch (error) {
      console.error('Load audit logs failed:', error);
      res.status(500).json({ error: 'Unable to load audit logs.' });
    }
  },
);

workspaceRouter.get(
  '/admin/usage',
  requireAuth,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    try {
      const wsId = req.workspace!.workspaceId;
      const [runs, evals, ads, failedResumes, totalResumes] = await Promise.all([
        db.select({ count: sql<number>`count(*)::int` }).from(screeningRuns).where(eq(screeningRuns.workspaceId, wsId)),
        db.select({ count: sql<number>`count(*)::int` }).from(candidateEvaluations).where(eq(candidateEvaluations.workspaceId, wsId)),
        db.select({ count: sql<number>`count(*)::int` }).from(jobAdvertisements).where(eq(jobAdvertisements.workspaceId, wsId)),
        db.select({ count: sql<number>`count(*)::int` }).from(jobCandidates).where(and(eq(jobCandidates.workspaceId, wsId), eq(jobCandidates.screeningStatus, 'failed'))),
        db.select({ count: sql<number>`count(*)::int`, bytes: sql<number>`coalesce(sum(${candidates.resumeSizeBytes}), 0)::int` }).from(candidates).where(eq(candidates.workspaceId, wsId)),
      ]);
      res.json({
        modelConfigured: getGeminiModel(),
        screeningRuns: runs[0]?.count ?? 0,
        evaluationsCompleted: evals[0]?.count ?? 0,
        jobAdsGenerated: ads[0]?.count ?? 0,
        failedAnalyses: failedResumes[0]?.count ?? 0,
        storedResumes: totalResumes[0]?.count ?? 0,
        storedBytes: totalResumes[0]?.bytes ?? 0,
      });
    } catch (error) {
      console.error('Load usage failed:', error);
      res.status(500).json({ error: 'Unable to load usage statistics.' });
    }
  },
);

// Reset demo records only
workspaceRouter.post(
  '/admin/reset-demo',
  requireAuth,
  requireWorkspace,
  requirePermission('canDeleteCandidates'),
  async (req: AuthRequest, res) => {
    try {
      const wsId = req.workspace!.workspaceId;
      const demoCandidates = await db
        .select({ id: candidates.id, path: candidates.resumeStoragePath })
        .from(candidates)
        .where(and(eq(candidates.workspaceId, wsId), eq(candidates.isDemo, true)));

      for (const c of demoCandidates) {
        await deletePrivateResumeFile(c.path);
      }

      if (demoCandidates.length > 0) {
        await db
          .delete(candidates)
          .where(inArray(candidates.id, demoCandidates.map((c) => c.id)));
      }
      await db.delete(jobs).where(and(eq(jobs.workspaceId, wsId), eq(jobs.isDemo, true)));

      await recordAuditLog({
        workspaceId: wsId,
        actorId: req.appUser!.id,
        eventType: 'demo.reset',
        resourceType: 'workspace',
        resourceId: wsId,
        metadata: { removedCandidates: demoCandidates.length },
      });

      res.json({ removedCandidates: demoCandidates.length });
    } catch (error) {
      console.error('Reset demo failed:', error);
      res.status(500).json({ error: 'Unable to reset demo records.' });
    }
  },
);
