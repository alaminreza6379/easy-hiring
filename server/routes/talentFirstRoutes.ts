import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  applicantProfiles,
  candidateEvaluations,
  candidates,
  jobApplications,
  jobCandidates,
  jobDimensionWeights,
  jobs,
  pipelineEvents,
  screeningRuns,
  talentDecisionAudit,
  talentEvaluations,
  users,
  workspaces,
  type JobCriterion,
} from '../../src/db/schema.ts';
import {
  requireAuth,
  requireCompanyPortal,
  requirePermission,
  requireWorkspace,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  detectRequirementIssues,
  explainRankingDelta,
  normalizeDimensionWeights,
  TALENT_FIRST_POLICY_NOTICE,
  TALENT_TIER_ORDER,
  type ClassifiedCriterion,
  type DimensionScoreItem,
  type EvaluationDimensionWeights,
  type TalentTierKey,
} from '../../src/lib/talentFirst.ts';
import {
  classifyJobRequirements,
  computeContinuousIntelligence,
  evaluateTalentForJobCandidate,
  generateRecruiterBriefing,
  getJobRequirementsBundle,
  logTalentAudit,
} from '../services/talentFirst/talentFirstService.ts';
import { syncApplicantToJobCandidate } from '../services/applicantScreeningBridge.ts';
import { evaluateCandidateAgainstJob } from '../services/ai/aiServices.ts';

export const talentFirstRouter = Router();

const uuidSchema = z.string().uuid();

// ---------- 1. Job Requirements Classification & Dimension Weights ----------

talentFirstRouter.get(
  '/talent-first/jobs/:jobId/requirements',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    if (!uuidSchema.safeParse(req.params.jobId).success) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const bundle = await getJobRequirementsBundle(req.workspace!.workspaceId, req.params.jobId);
    if (!bundle) {
      res.status(404).json({ error: 'Job not found in this workspace.' });
      return;
    }
    res.json({
      jobId: bundle.job.id,
      jobTitle: bundle.job.title,
      seniority: bundle.job.seniority,
      workArrangement: bundle.job.workArrangement,
      criteria: bundle.criteria,
      weights: bundle.weights,
      issues: bundle.issues,
      policyNotice: TALENT_FIRST_POLICY_NOTICE,
    });
  },
);

talentFirstRouter.post(
  '/talent-first/jobs/:jobId/requirements/classify',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  requirePermission('canManageJobs'),
  async (req: AuthRequest, res) => {
    if (!uuidSchema.safeParse(req.params.jobId).success) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    try {
      const result = await classifyJobRequirements({
        workspaceId: req.workspace!.workspaceId,
        jobId: req.params.jobId,
        actorId: req.appUser!.id,
      });
      res.json(result);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Unable to classify requirements.' });
    }
  },
);

talentFirstRouter.patch(
  '/talent-first/jobs/:jobId/requirements',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  requirePermission('canManageJobs'),
  async (req: AuthRequest, res) => {
    if (!uuidSchema.safeParse(req.params.jobId).success) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const schema = z.object({
      updates: z.array(
        z.object({
          id: z.string(),
          requirementClass: z.enum(['essential', 'important', 'trainable', 'preferred', 'transferable']),
          rationale: z.string().max(400).optional(),
        }),
      ),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid requirement classification updates.' });
      return;
    }

    const bundle = await getJobRequirementsBundle(req.workspace!.workspaceId, req.params.jobId);
    if (!bundle) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }

    const updateMap = new Map(parsed.data.updates.map((u) => [u.id, u]));
    const nextCriteria: ClassifiedCriterion[] = bundle.criteria.map((c) => {
      const u = updateMap.get(c.id);
      if (!u) return c;
      return {
        ...c,
        requirementClass: u.requirementClass,
        essential: u.requirementClass === 'essential',
        rationale: u.rationale ?? c.rationale,
      };
    });

    const issues = detectRequirementIssues({
      title: bundle.job.title,
      seniority: bundle.job.seniority,
      workArrangement: bundle.job.workArrangement,
      description: bundle.job.description,
      criteria: nextCriteria,
    });

    await db
      .update(jobs)
      .set({ criteria: nextCriteria as JobCriterion[], updatedAt: new Date() })
      .where(and(eq(jobs.id, bundle.job.id), eq(jobs.workspaceId, req.workspace!.workspaceId)));

    await db
      .insert(jobDimensionWeights)
      .values({
        workspaceId: req.workspace!.workspaceId,
        jobId: bundle.job.id,
        weights: bundle.weights as unknown as Record<string, number>,
        requirementIssues: issues,
        updatedBy: req.appUser!.id,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: jobDimensionWeights.jobId,
        set: { requirementIssues: issues, updatedBy: req.appUser!.id, updatedAt: new Date() },
      });

    await logTalentAudit({
      workspaceId: req.workspace!.workspaceId,
      jobId: bundle.job.id,
      actorType: 'human',
      actorId: req.appUser!.id,
      eventType: 'human_requirements_updated',
      newValue: { updates: parsed.data.updates },
      reason: 'Recruiter reviewed and updated requirement classifications.',
    });

    res.json({ criteria: nextCriteria, issues });
  },
);

talentFirstRouter.patch(
  '/talent-first/jobs/:jobId/weights',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  requirePermission('canManageJobs'),
  async (req: AuthRequest, res) => {
    if (!uuidSchema.safeParse(req.params.jobId).success) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const schema = z.object({
      weights: z.record(z.string(), z.number().min(0).max(100)),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid evaluation weights.' });
      return;
    }

    const bundle = await getJobRequirementsBundle(req.workspace!.workspaceId, req.params.jobId);
    if (!bundle) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }

    const normalized = normalizeDimensionWeights(parsed.data.weights as Partial<EvaluationDimensionWeights>);

    await db
      .insert(jobDimensionWeights)
      .values({
        workspaceId: req.workspace!.workspaceId,
        jobId: bundle.job.id,
        weights: normalized as unknown as Record<string, number>,
        requirementIssues: bundle.issues,
        updatedBy: req.appUser!.id,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: jobDimensionWeights.jobId,
        set: {
          weights: normalized as unknown as Record<string, number>,
          updatedBy: req.appUser!.id,
          updatedAt: new Date(),
        },
      });

    await logTalentAudit({
      workspaceId: req.workspace!.workspaceId,
      jobId: bundle.job.id,
      actorType: 'human',
      actorId: req.appUser!.id,
      eventType: 'human_weights_updated',
      previousValue: bundle.weights as unknown as Record<string, unknown>,
      newValue: normalized as unknown as Record<string, unknown>,
      reason: 'Recruiter updated job-specific multidimensional evaluation weights.',
    });

    res.json({ weights: normalized });
  },
);

// ---------- 2. Job-Specific 5-Tier Rankings (NEVER Universal Cross-Role) ----------

talentFirstRouter.get(
  '/talent-first/jobs/:jobId/rankings',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    if (!uuidSchema.safeParse(req.params.jobId).success) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const workspaceId = req.workspace!.workspaceId;
    const jobId = req.params.jobId;

    const [job] = await db
      .select({
        id: jobs.id,
        title: jobs.title,
        department: jobs.department,
        status: jobs.status,
        isPublic: jobs.isPublic,
      })
      .from(jobs)
      .where(and(eq(jobs.id, jobId), eq(jobs.workspaceId, workspaceId)))
      .limit(1);
    if (!job) {
      res.status(404).json({ error: 'Job not found in this workspace.' });
      return;
    }

    // Automatically link any newly submitted portal applications for this job into the unified candidate pool
    const appRows = await db
      .select({
        id: jobApplications.id,
        jobCandidateId: jobApplications.jobCandidateId,
        status: jobApplications.status,
        appliedAt: jobApplications.appliedAt,
      })
      .from(jobApplications)
      .where(and(eq(jobApplications.jobId, jobId), eq(jobApplications.workspaceId, workspaceId)));

    for (const app of appRows) {
      if (!app.jobCandidateId) {
        try {
          await syncApplicantToJobCandidate({ applicationId: app.id });
        } catch (err) {
          console.error('Lazy applicant sync warning:', err);
        }
      }
    }

    // Refresh linked applications map after any lazy sync
    const syncedApps = await db
      .select({
        id: jobApplications.id,
        jobCandidateId: jobApplications.jobCandidateId,
      })
      .from(jobApplications)
      .where(and(eq(jobApplications.jobId, jobId), eq(jobApplications.workspaceId, workspaceId)));
    const appByJcId = new Map<string, string>();
    for (const sa of syncedApps) {
      if (sa.jobCandidateId) appByJcId.set(sa.jobCandidateId, sa.id);
    }

    const jcRows = await db
      .select({
        jc: jobCandidates,
        candidate: candidates,
      })
      .from(jobCandidates)
      .innerJoin(candidates, eq(jobCandidates.candidateId, candidates.id))
      .where(and(eq(jobCandidates.jobId, jobId), eq(jobCandidates.workspaceId, workspaceId)));

    // Lazily ensure every applicant has a persisted talent evaluation (never hiding anyone!)
    const evalRows = await db
      .select()
      .from(talentEvaluations)
      .where(and(eq(talentEvaluations.jobId, jobId), eq(talentEvaluations.workspaceId, workspaceId)));
    const evalMap = new Map(evalRows.map((e) => [e.jobCandidateId, e]));

    const ranked = [];
    let recruiterUploads = 0;
    let applicantPortal = 0;
    let pendingScreening = 0;

    for (const r of jcRows) {
      let ev = evalMap.get(r.jc.id);
      if (!ev) {
        ev = (await evaluateTalentForJobCandidate({
          workspaceId,
          jobCandidateId: r.jc.id,
          actorId: req.appUser!.id,
        })) ?? undefined;
      }
      const applicationId = appByJcId.get(r.jc.id) ?? null;
      const isPortal =
        Boolean(applicationId) ||
        (Array.isArray(r.candidate.tags) && r.candidate.tags.includes('portal_applicant'));
      if (isPortal) applicantPortal += 1;
      else recruiterUploads += 1;
      if (r.jc.screeningStatus !== 'completed') pendingScreening += 1;

      const projectsCount = Array.isArray(r.candidate.parsedProfile?.projects)
        ? r.candidate.parsedProfile.projects.length
        : 0;

      ranked.push({
        jobCandidateId: r.jc.id,
        candidateId: r.candidate.id,
        applicationId,
        source: isPortal ? ('applicant_portal' as const) : ('recruiter_upload' as const),
        originalFilename: r.candidate.originalFilename,
        projectsCount,
        fullName: r.candidate.fullName,
        email: r.candidate.email,
        pipelineStatus: r.jc.pipelineStatus,
        screeningStatus: r.jc.screeningStatus,
        resumeMatchScore: r.jc.evidenceMatchScore,
        overallMatchScore: ev?.overallMatchScore ?? 0,
        evidenceConfidence: ev?.evidenceConfidence ?? 0,
        aiRecommendedTier: (ev?.aiRecommendedTier ?? 'tier_5_insufficient') as TalentTierKey,
        effectiveTier: (ev?.effectiveTier ?? 'tier_5_insufficient') as TalentTierKey,
        humanOverrideTier: ev?.humanOverrideTier ?? null,
        humanOverrideReason: ev?.humanOverrideReason ?? null,
        demonstratedStrengths: ev?.demonstratedStrengths ?? [],
        skillGaps: ev?.skillGaps ?? [],
        unverifiedRequirements: ev?.unverifiedRequirements ?? [],
        strengthsBeyondJd: ev?.strengthsBeyondJd ?? [],
        nextAction: ev?.nextAction ?? {
          action: 'keep_under_review',
          label: 'Keep under recruiter review',
          rationale: 'All applicants stay visible for human evaluation.',
        },
        crossRoleCount: (ev?.crossRoleSuggestions || []).length,
        contradictionsCount: (ev?.contradictions || []).length,
        dimensionScores: ev?.dimensionScores ?? [],
        updatedAt: ev?.updatedAt ?? r.jc.updatedAt,
      });
    }

    // Sort by effective tier then overall match score (ALL applicants preserved!)
    ranked.sort((a, b) => {
      const ta = TALENT_TIER_ORDER.indexOf(a.effectiveTier);
      const tb = TALENT_TIER_ORDER.indexOf(b.effectiveTier);
      if (ta !== tb) return ta - tb;
      if (b.overallMatchScore !== a.overallMatchScore) return b.overallMatchScore - a.overallMatchScore;
      return b.evidenceConfidence - a.evidenceConfidence;
    });

    const withRank = ranked.map((item, idx) => ({ ...item, rank: idx + 1 }));
    const tierCounts = TALENT_TIER_ORDER.reduce<Record<string, number>>((acc, t) => {
      acc[t] = withRank.filter((x) => x.effectiveTier === t).length;
      return acc;
    }, {});

    res.json({
      job: {
        ...job,
        publicApplyPath: `/jobs/${job.id}`,
      },
      policyNotice: TALENT_FIRST_POLICY_NOTICE,
      totalApplicants: withRank.length,
      sourceCounts: {
        recruiterUploads,
        applicantPortal,
        pendingScreening,
      },
      tierCounts,
      candidates: withRank,
    });
  },
);

// Unified intake summary for a job (recruiter uploads + applicant portal submissions)
talentFirstRouter.get(
  '/talent-first/jobs/:jobId/intake-summary',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    if (!uuidSchema.safeParse(req.params.jobId).success) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const workspaceId = req.workspace!.workspaceId;
    const jobId = req.params.jobId;

    const [job] = await db
      .select({
        id: jobs.id,
        title: jobs.title,
        status: jobs.status,
        isPublic: jobs.isPublic,
        criteria: jobs.criteria,
      })
      .from(jobs)
      .where(and(eq(jobs.id, jobId), eq(jobs.workspaceId, workspaceId)))
      .limit(1);
    if (!job) {
      res.status(404).json({ error: 'Job not found in this workspace.' });
      return;
    }

    const [jcRows, appRows] = await Promise.all([
      db
        .select({
          id: jobCandidates.id,
          screeningStatus: jobCandidates.screeningStatus,
          tags: candidates.tags,
        })
        .from(jobCandidates)
        .innerJoin(candidates, eq(jobCandidates.candidateId, candidates.id))
        .where(and(eq(jobCandidates.jobId, jobId), eq(jobCandidates.workspaceId, workspaceId))),
      db
        .select({
          id: jobApplications.id,
          status: jobApplications.status,
          appliedAt: jobApplications.appliedAt,
          jobCandidateId: jobApplications.jobCandidateId,
          applicantName: applicantProfiles.fullName,
          applicantEmail: applicantProfiles.email,
          resumeFilename: applicantProfiles.resumeFilename,
        })
        .from(jobApplications)
        .innerJoin(applicantProfiles, eq(jobApplications.applicantId, applicantProfiles.id))
        .where(and(eq(jobApplications.jobId, jobId), eq(jobApplications.workspaceId, workspaceId)))
        .orderBy(desc(jobApplications.appliedAt)),
    ]);

    const appJcIds = new Set(appRows.map((a) => a.jobCandidateId).filter(Boolean));
    let recruiterUploads = 0;
    let applicantPortal = 0;
    let pendingScreening = 0;

    for (const row of jcRows) {
      const isPortal = appJcIds.has(row.id) || (Array.isArray(row.tags) && row.tags.includes('portal_applicant'));
      if (isPortal) applicantPortal += 1;
      else recruiterUploads += 1;
      if (row.screeningStatus !== 'completed') pendingScreening += 1;
    }

    const unsyncedCount = appRows.filter((a) => !a.jobCandidateId).length;
    pendingScreening += unsyncedCount;

    res.json({
      job: {
        id: job.id,
        title: job.title,
        status: job.status,
        isPublic: job.isPublic,
        publicApplyPath: `/jobs/${job.id}`,
        hasCriteria: Array.isArray(job.criteria) && job.criteria.length > 0,
      },
      counts: {
        total: recruiterUploads + applicantPortal + unsyncedCount,
        recruiterUploads,
        applicantPortal: applicantPortal + unsyncedCount,
        pendingScreening,
        unsyncedApplications: unsyncedCount,
      },
      recentApplicants: appRows.slice(0, 8),
    });
  },
);

// Unified one-click check: sync portal applicants + screen ALL pending uploads & applicants + refresh Talent-First rankings
talentFirstRouter.post(
  '/talent-first/jobs/:jobId/sync-and-check',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    if (!uuidSchema.safeParse(req.params.jobId).success) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const workspaceId = req.workspace!.workspaceId;
    const jobId = req.params.jobId;
    const rescreenAll = Boolean(req.body?.rescreenAll);

    const [job] = await db
      .select()
      .from(jobs)
      .where(and(eq(jobs.id, jobId), eq(jobs.workspaceId, workspaceId)))
      .limit(1);
    if (!job) {
      res.status(404).json({ error: 'Job not found in this workspace.' });
      return;
    }

    const [ws] = await db
      .select({ settings: workspaces.settings })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1);

    // 1. Sync all applicant portal submissions for this job into job_candidates (full resume + project notes)
    const apps = await db
      .select({ id: jobApplications.id })
      .from(jobApplications)
      .where(and(eq(jobApplications.jobId, jobId), eq(jobApplications.workspaceId, workspaceId)));

    let syncedApplications = 0;
    for (const app of apps) {
      const link = await syncApplicantToJobCandidate({ applicationId: app.id });
      if (link) syncedApplications += 1;
    }

    // 2. Load ALL candidates for this job (recruiter uploads + synced portal applicants)
    const jcRows = await db
      .select({ jc: jobCandidates, candidate: candidates })
      .from(jobCandidates)
      .innerJoin(candidates, eq(jobCandidates.candidateId, candidates.id))
      .where(and(eq(jobCandidates.jobId, jobId), eq(jobCandidates.workspaceId, workspaceId)));

    const toScreen = jcRows.filter((r) => {
      if (rescreenAll) return true;
      return r.jc.screeningStatus !== 'completed';
    });

    let screenedCandidates = 0;
    let skipped = 0;
    let failed = 0;

    if (toScreen.length > 0 && Array.isArray(job.criteria) && job.criteria.length > 0) {
      const [run] = await db
        .insert(screeningRuns)
        .values({
          workspaceId,
          jobId,
          status: 'processing',
          totalCandidates: toScreen.length,
          startedBy: req.appUser!.id,
        })
        .returning();

      for (const row of toScreen) {
        const text = row.candidate.extractedText || '';
        if (text.trim().length < 20) {
          skipped += 1;
          continue;
        }
        try {
          await db
            .update(jobCandidates)
            .set({ screeningStatus: 'processing', screeningError: null, updatedAt: new Date() })
            .where(eq(jobCandidates.id, row.jc.id));

          const { payload, model } = await evaluateCandidateAgainstJob({
            jobTitle: job.title,
            jobDescription: job.description,
            criteria: job.criteria,
            extractedText: text,
            extractedPages: row.candidate.extractedPages || [{ page: 1, text }],
            candidateName: row.candidate.fullName,
            candidateEmail: row.candidate.email,
            candidatePhone: row.candidate.phone,
            strongMatchThreshold: ws?.settings?.strongMatchThreshold ?? 75,
            reviewMatchThreshold: ws?.settings?.reviewMatchThreshold ?? 50,
          });

          await db.insert(candidateEvaluations).values({
            workspaceId,
            jobCandidateId: row.jc.id,
            screeningRunId: run.id,
            modelIdentifier: model,
            evaluation: payload,
            evidenceMatchScore: payload.evidenceMatchScore,
            evidenceCoverage: payload.evidenceCoverage,
            recommendation: payload.recommendation,
          });

          // Talent-first policy: NEVER auto-reject any candidate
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
              workspaceId,
              jobCandidateId: row.jc.id,
              previousStatus: row.jc.pipelineStatus,
              newStatus: nextStage,
              changedBy: req.appUser!.id,
              reason: 'Unified check reviewed full resume & projects (no auto-rejection).',
            });
          }
          screenedCandidates += 1;
        } catch (err) {
          failed += 1;
          await db
            .update(jobCandidates)
            .set({
              screeningStatus: 'failed',
              screeningError: err instanceof Error ? err.message : 'AI screening failed.',
              updatedAt: new Date(),
            })
            .where(eq(jobCandidates.id, row.jc.id));
        }
      }

      await db
        .update(screeningRuns)
        .set({
          status: 'completed',
          completedCandidates: screenedCandidates,
          failedCandidates: failed,
          completedAt: new Date(),
        })
        .where(eq(screeningRuns.id, run.id));
    } else if (toScreen.length > 0) {
      skipped += toScreen.length;
    }

    // 3. Recompute 10-dimension Talent-First evaluations across ALL candidates
    let evaluatedCount = 0;
    for (const row of jcRows) {
      const out = await evaluateTalentForJobCandidate({
        workspaceId,
        jobCandidateId: row.jc.id,
        actorId: req.appUser!.id,
      });
      if (out) evaluatedCount += 1;
    }

    res.json({
      syncedApplications,
      screenedCandidates,
      evaluatedCount,
      total: jcRows.length,
      skipped,
      failed,
      hasCriteria: Array.isArray(job.criteria) && job.criteria.length > 0,
    });
  },
);

talentFirstRouter.post(
  '/talent-first/jobs/:jobId/evaluate-all',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    if (!uuidSchema.safeParse(req.params.jobId).success) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const jcRows = await db
      .select({ id: jobCandidates.id })
      .from(jobCandidates)
      .where(and(eq(jobCandidates.jobId, req.params.jobId), eq(jobCandidates.workspaceId, req.workspace!.workspaceId)));

    let updated = 0;
    for (const jc of jcRows) {
      const out = await evaluateTalentForJobCandidate({
        workspaceId: req.workspace!.workspaceId,
        jobCandidateId: jc.id,
        actorId: req.appUser!.id,
      });
      if (out) updated += 1;
    }
    res.json({ evaluatedCount: updated, total: jcRows.length });
  },
);

// ---------- 3. Candidate Briefing, Journey, Overrides & Audit ----------

talentFirstRouter.get(
  '/talent-first/candidates/:jobCandidateId',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    if (!uuidSchema.safeParse(req.params.jobCandidateId).success) {
      res.status(400).json({ error: 'Invalid candidate ID.' });
      return;
    }
    const workspaceId = req.workspace!.workspaceId;
    const jcId = req.params.jobCandidateId;

    let [ev] = await db
      .select()
      .from(talentEvaluations)
      .where(and(eq(talentEvaluations.jobCandidateId, jcId), eq(talentEvaluations.workspaceId, workspaceId)))
      .limit(1);

    if (!ev) {
      const created = await evaluateTalentForJobCandidate({
        workspaceId,
        jobCandidateId: jcId,
        actorId: req.appUser!.id,
      });
      if (!created) {
        res.status(404).json({ error: 'Candidate not found.' });
        return;
      }
      ev = created;
    }

    const audit = await db
      .select({
        id: talentDecisionAudit.id,
        actorType: talentDecisionAudit.actorType,
        eventType: talentDecisionAudit.eventType,
        previousValue: talentDecisionAudit.previousValue,
        newValue: talentDecisionAudit.newValue,
        reason: talentDecisionAudit.reason,
        createdAt: talentDecisionAudit.createdAt,
        actorName: users.fullName,
        actorEmail: users.email,
      })
      .from(talentDecisionAudit)
      .leftJoin(users, eq(talentDecisionAudit.actorId, users.id))
      .where(and(eq(talentDecisionAudit.jobCandidateId, jcId), eq(talentDecisionAudit.workspaceId, workspaceId)))
      .orderBy(desc(talentDecisionAudit.createdAt))
      .limit(30);

    res.json({ evaluation: ev, audit, policyNotice: TALENT_FIRST_POLICY_NOTICE });
  },
);

talentFirstRouter.post(
  '/talent-first/candidates/:jobCandidateId/evaluate',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    if (!uuidSchema.safeParse(req.params.jobCandidateId).success) {
      res.status(400).json({ error: 'Invalid candidate ID.' });
      return;
    }
    const ev = await evaluateTalentForJobCandidate({
      workspaceId: req.workspace!.workspaceId,
      jobCandidateId: req.params.jobCandidateId,
      actorId: req.appUser!.id,
    });
    if (!ev) {
      res.status(404).json({ error: 'Candidate not found.' });
      return;
    }
    res.json({ evaluation: ev });
  },
);

talentFirstRouter.post(
  '/talent-first/candidates/:jobCandidateId/briefing',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    if (!uuidSchema.safeParse(req.params.jobCandidateId).success) {
      res.status(400).json({ error: 'Invalid candidate ID.' });
      return;
    }
    try {
      const briefing = await generateRecruiterBriefing({
        workspaceId: req.workspace!.workspaceId,
        jobCandidateId: req.params.jobCandidateId,
        actorId: req.appUser!.id,
      });
      res.json({ briefing });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Unable to generate briefing.' });
    }
  },
);

talentFirstRouter.patch(
  '/talent-first/candidates/:jobCandidateId/override',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  requirePermission('canChangePipeline'),
  async (req: AuthRequest, res) => {
    if (!uuidSchema.safeParse(req.params.jobCandidateId).success) {
      res.status(400).json({ error: 'Invalid candidate ID.' });
      return;
    }
    const schema = z.object({
      tier: z
        .enum(['tier_1_strong', 'tier_2_promising', 'tier_3_transferable', 'tier_4_developing', 'tier_5_insufficient'])
        .optional(),
      clearOverride: z.boolean().optional(),
      reason: z.string().min(3).max(600),
      nextActionLabel: z.string().min(3).max(160).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please select a talent tier and provide a brief reason.' });
      return;
    }

    const workspaceId = req.workspace!.workspaceId;
    const jcId = req.params.jobCandidateId;

    let [ev] = await db
      .select()
      .from(talentEvaluations)
      .where(and(eq(talentEvaluations.jobCandidateId, jcId), eq(talentEvaluations.workspaceId, workspaceId)))
      .limit(1);

    if (!ev) {
      ev = (await evaluateTalentForJobCandidate({
        workspaceId,
        jobCandidateId: jcId,
        actorId: req.appUser!.id,
      }))!;
    }
    if (!ev) {
      res.status(404).json({ error: 'Candidate not found.' });
      return;
    }

    const prevTier = ev.effectiveTier;
    const nextTier = parsed.data.clearOverride
      ? ev.aiRecommendedTier
      : parsed.data.tier || ev.effectiveTier;

    const nextAction = parsed.data.nextActionLabel
      ? {
          action: 'keep_under_review',
          label: parsed.data.nextActionLabel,
          rationale: `Human override: ${parsed.data.reason}`,
        }
      : ev.nextAction;

    const [updated] = await db
      .update(talentEvaluations)
      .set({
        humanOverrideTier: parsed.data.clearOverride ? null : parsed.data.tier ?? ev.humanOverrideTier,
        humanOverrideReason: parsed.data.clearOverride ? null : parsed.data.reason,
        humanOverrideBy: req.appUser!.id,
        humanOverrideAt: new Date(),
        effectiveTier: nextTier,
        nextAction,
        updatedAt: new Date(),
      })
      .where(eq(talentEvaluations.id, ev.id))
      .returning();

    await logTalentAudit({
      workspaceId,
      jobId: ev.jobId,
      jobCandidateId: jcId,
      actorType: 'human',
      actorId: req.appUser!.id,
      eventType: parsed.data.nextActionLabel ? 'human_next_action_override' : 'human_tier_override',
      previousValue: { effectiveTier: prevTier, aiRecommendedTier: ev.aiRecommendedTier },
      newValue: {
        effectiveTier: nextTier,
        clearedOverride: Boolean(parsed.data.clearOverride),
        nextAction: nextAction.label,
      },
      reason: parsed.data.reason,
    });

    res.json({ evaluation: updated });
  },
);

// ---------- 4. Same-Rubric Ranking Explanation ----------

talentFirstRouter.post(
  '/talent-first/compare',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    const schema = z.object({
      candidateAId: z.string().uuid(),
      candidateBId: z.string().uuid(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select two valid candidates to compare.' });
      return;
    }

    const loadOne = async (jcId: string) => {
      const [row] = await db
        .select({ ev: talentEvaluations, name: candidates.fullName })
        .from(talentEvaluations)
        .innerJoin(jobCandidates, eq(talentEvaluations.jobCandidateId, jobCandidates.id))
        .innerJoin(candidates, eq(jobCandidates.candidateId, candidates.id))
        .where(and(eq(talentEvaluations.jobCandidateId, jcId), eq(talentEvaluations.workspaceId, req.workspace!.workspaceId)))
        .limit(1);
      return row ?? null;
    };

    const [a, b] = await Promise.all([loadOne(parsed.data.candidateAId), loadOne(parsed.data.candidateBId)]);
    if (!a || !b) {
      res.status(404).json({ error: 'Both candidates must be evaluated before comparison.' });
      return;
    }

    const delta = explainRankingDelta(
      {
        name: a.name,
        jobId: a.ev.jobId,
        overallMatchScore: a.ev.overallMatchScore,
        evidenceConfidence: a.ev.evidenceConfidence,
        dimensionScores: a.ev.dimensionScores as DimensionScoreItem[],
      },
      {
        name: b.name,
        jobId: b.ev.jobId,
        overallMatchScore: b.ev.overallMatchScore,
        evidenceConfidence: b.ev.evidenceConfidence,
        dimensionScores: b.ev.dimensionScores as DimensionScoreItem[],
      },
    );

    res.json(delta);
  },
);

// ---------- 5. Cross-Role Talent Discovery (Workspace-Scoped) ----------

talentFirstRouter.get(
  '/talent-first/cross-role',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    const workspaceId = req.workspace!.workspaceId;
    const rows = await db
      .select({
        ev: talentEvaluations,
        candidateName: candidates.fullName,
        candidateEmail: candidates.email,
        originalJobTitle: jobs.title,
      })
      .from(talentEvaluations)
      .innerJoin(jobCandidates, eq(talentEvaluations.jobCandidateId, jobCandidates.id))
      .innerJoin(candidates, eq(jobCandidates.candidateId, candidates.id))
      .innerJoin(jobs, eq(talentEvaluations.jobId, jobs.id))
      .where(eq(talentEvaluations.workspaceId, workspaceId))
      .orderBy(desc(talentEvaluations.updatedAt));

    const suggestions = rows
      .filter((r) => (r.ev.crossRoleSuggestions || []).length > 0)
      .map((r) => ({
        jobCandidateId: r.ev.jobCandidateId,
        candidateName: r.candidateName,
        candidateEmail: r.candidateEmail,
        originalJobId: r.ev.jobId,
        originalJobTitle: r.originalJobTitle,
        effectiveTier: r.ev.effectiveTier,
        alternatives: r.ev.crossRoleSuggestions,
      }));

    res.json({
      suggestions,
      notice:
        'Cross-role recommendations are kept strictly separate from original applications and scoped to this authorized workspace. Confirm applicant consent before transferring.',
    });
  },
);

// ---------- 6. Continuous Recruitment Intelligence & Audit ----------

talentFirstRouter.get(
  '/talent-first/continuous-intelligence',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    const data = await computeContinuousIntelligence(req.workspace!.workspaceId);
    res.json(data);
  },
);

talentFirstRouter.get(
  '/talent-first/audit',
  requireAuth,
  requireCompanyPortal,
  requireWorkspace,
  async (req: AuthRequest, res) => {
    const rows = await db
      .select({
        id: talentDecisionAudit.id,
        jobId: talentDecisionAudit.jobId,
        jobCandidateId: talentDecisionAudit.jobCandidateId,
        actorType: talentDecisionAudit.actorType,
        eventType: talentDecisionAudit.eventType,
        previousValue: talentDecisionAudit.previousValue,
        newValue: talentDecisionAudit.newValue,
        reason: talentDecisionAudit.reason,
        createdAt: talentDecisionAudit.createdAt,
        actorName: users.fullName,
        actorEmail: users.email,
      })
      .from(talentDecisionAudit)
      .leftJoin(users, eq(talentDecisionAudit.actorId, users.id))
      .where(eq(talentDecisionAudit.workspaceId, req.workspace!.workspaceId))
      .orderBy(desc(talentDecisionAudit.createdAt))
      .limit(100);

    res.json({ audit: rows });
  },
);
