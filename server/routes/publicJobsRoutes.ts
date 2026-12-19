import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  applicantEducation,
  applicantGithubConnections,
  applicantNotifications,
  applicantProfiles,
  applicantProjects,
  applicantSkills,
  assessmentTemplates,
  companyNotifications,
  companyProfiles,
  jobApplications,
  jobs,
  practicalChallengeTemplates,
} from '../../src/db/schema.ts';
import { countProjectsWithNotes, getApplicantProfileMissingFields } from '../../src/lib/ecosystem.ts';
import { requireApplicantRole, requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  screenJobApplicationCandidate,
  syncApplicantToJobCandidate,
} from '../services/applicantScreeningBridge.ts';

export const publicJobsRouter = Router();

// Public job discovery — strictly ONLY verified companies' active public vacancies
publicJobsRouter.get('/public/jobs', async (req, res) => {
  try {
    const search = String(req.query.q || '').trim().toLowerCase();
    const discipline = String(req.query.discipline || '').trim();
    const workArrangement = String(req.query.workArrangement || '').trim();
    const employmentType = String(req.query.employmentType || '').trim();
    const location = String(req.query.location || '').trim().toLowerCase();

    const rows = await db
      .select({
        id: jobs.id,
        workspaceId: jobs.workspaceId,
        title: jobs.title,
        department: jobs.department,
        discipline: jobs.discipline,
        employmentType: jobs.employmentType,
        workArrangement: jobs.workArrangement,
        location: jobs.location,
        seniority: jobs.seniority,
        description: jobs.description,
        requiredSkills: jobs.requiredSkills,
        preferredSkills: jobs.preferredSkills,
        experienceRange: jobs.experienceRange,
        salaryRange: jobs.salaryRange,
        applicationDeadline: jobs.applicationDeadline,
        assessmentTemplateId: jobs.assessmentTemplateId,
        practicalChallengeId: jobs.practicalChallengeId,
        minEducation: jobs.minEducation,
        eligibilityNotes: jobs.eligibilityNotes,
        isDemo: jobs.isDemo,
        createdAt: jobs.createdAt,
        companyName: companyProfiles.legalName,
        companyWebsite: companyProfiles.website,
        companyIndustry: companyProfiles.industry,
        companyVerificationStatus: companyProfiles.verificationStatus,
        companyLogoUrl: companyProfiles.logoUrl,
      })
      .from(jobs)
      .innerJoin(companyProfiles, eq(jobs.workspaceId, companyProfiles.workspaceId))
      .where(
        and(
          eq(jobs.isPublic, true),
          eq(jobs.status, 'active'),
          eq(companyProfiles.verificationStatus, 'verified'),
        ),
      )
      .orderBy(desc(jobs.createdAt));

    const filtered = rows.filter((j) => {
      if (discipline && j.discipline !== discipline) return false;
      if (workArrangement && j.workArrangement.toLowerCase() !== workArrangement.toLowerCase()) return false;
      if (employmentType && j.employmentType.toLowerCase() !== employmentType.toLowerCase()) return false;
      if (location && !j.location.toLowerCase().includes(location)) return false;
      if (search) {
        const hay = [
          j.title,
          j.companyName,
          j.discipline,
          j.location,
          ...(j.requiredSkills || []),
          j.description,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    res.json({ jobs: filtered });
  } catch (err) {
    console.error('Public jobs fetch error:', err);
    res.status(500).json({ error: 'Unable to load public opportunities.' });
  }
});

publicJobsRouter.get('/public/jobs/:id', async (req, res) => {
  const id = req.params.id;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    res.status(400).json({ error: 'Invalid job ID.' });
    return;
  }

  const [job] = await db
    .select({
      id: jobs.id,
      workspaceId: jobs.workspaceId,
      title: jobs.title,
      department: jobs.department,
      discipline: jobs.discipline,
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
      applicationDeadline: jobs.applicationDeadline,
      assessmentTemplateId: jobs.assessmentTemplateId,
      practicalChallengeId: jobs.practicalChallengeId,
      minEducation: jobs.minEducation,
      eligibilityNotes: jobs.eligibilityNotes,
      isDemo: jobs.isDemo,
      createdAt: jobs.createdAt,
      companyName: companyProfiles.legalName,
      companyWebsite: companyProfiles.website,
      companyIndustry: companyProfiles.industry,
      companySize: companyProfiles.companySize,
      companyCountry: companyProfiles.country,
      companyVerificationStatus: companyProfiles.verificationStatus,
    })
    .from(jobs)
    .innerJoin(companyProfiles, eq(jobs.workspaceId, companyProfiles.workspaceId))
    .where(
      and(
        eq(jobs.id, id),
        eq(jobs.isPublic, true),
        eq(jobs.status, 'active'),
        eq(companyProfiles.verificationStatus, 'verified'),
      ),
    )
    .limit(1);

  if (!job) {
    res.status(404).json({ error: 'Public vacancy not found or company is not yet verified.' });
    return;
  }

  let assessment = null;
  if (job.assessmentTemplateId) {
    const [tpl] = await db
      .select({
        id: assessmentTemplates.id,
        assessmentName: assessmentTemplates.assessmentName,
        durationSeconds: assessmentTemplates.durationSeconds,
        questionCount: assessmentTemplates.questionCount,
        difficulty: assessmentTemplates.difficulty,
        maturityStatus: assessmentTemplates.maturityStatus,
      })
      .from(assessmentTemplates)
      .where(eq(assessmentTemplates.id, job.assessmentTemplateId))
      .limit(1);
    assessment = tpl ?? null;
  }

  let practicalChallenge = null;
  if (job.practicalChallengeId) {
    const [pc] = await db
      .select({
        id: practicalChallengeTemplates.id,
        title: practicalChallengeTemplates.title,
        durationSeconds: practicalChallengeTemplates.durationSeconds,
        submissionFormat: practicalChallengeTemplates.submissionFormat,
      })
      .from(practicalChallengeTemplates)
      .where(eq(practicalChallengeTemplates.id, job.practicalChallengeId))
      .limit(1);
    practicalChallenge = pc ?? null;
  }

  res.json({ job, assessment, practicalChallenge });
});

// Apply to a public verified job
publicJobsRouter.post('/jobs/:id/apply', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const jobId = req.params.id;
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) {
    res.status(400).json({ error: 'Invalid job ID.' });
    return;
  }

  const parsed = z
    .object({
      coverNote: z.string().max(2000).optional(),
      eligibilityConfirmed: z.boolean().refine((v) => v === true, 'Please confirm eligibility details.'),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please confirm eligibility before submitting your application.' });
    return;
  }

  const user = req.appUser!;
  let [applicant] = await db
    .select()
    .from(applicantProfiles)
    .where(eq(applicantProfiles.userId, user.id))
    .limit(1);

  if (!applicant) {
    [applicant] = await db
      .insert(applicantProfiles)
      .values({
        userId: user.id,
        fullName: user.fullName || user.email.split('@')[0],
        email: user.email,
        discipline: 'Software Engineering',
      })
      .returning();
  }

  // Enforce completed applicant profile before permitting job application
  const [education, skills, projects, githubConn] = await Promise.all([
    db.select({ id: applicantEducation.id }).from(applicantEducation).where(eq(applicantEducation.applicantId, applicant.id)),
    db.select({ id: applicantSkills.id }).from(applicantSkills).where(eq(applicantSkills.applicantId, applicant.id)),
    db.select({ id: applicantProjects.id, description: applicantProjects.description }).from(applicantProjects).where(eq(applicantProjects.applicantId, applicant.id)),
    db.select({ id: applicantGithubConnections.id }).from(applicantGithubConnections).where(eq(applicantGithubConnections.applicantId, applicant.id)).limit(1),
  ]);

  const completionCheck = getApplicantProfileMissingFields({
    fullName: applicant.fullName,
    phone: applicant.phone,
    summary: applicant.summary,
    discipline: applicant.discipline,
    college: applicant.college,
    resumeFilename: applicant.resumeFilename,
    educationCount: education.length,
    skillsCount: skills.length,
    projectsCount: projects.length,
    projectsWithDescriptionCount: countProjectsWithNotes(projects),
    githubConnected: githubConn.length > 0,
  });

  if (!completionCheck.isComplete) {
    res.status(400).json({
      error: `Please complete your profile (${completionCheck.completion}% complete) before applying. Missing: ${completionCheck.missingFields.join(', ')}.`,
      profileCompletion: completionCheck.completion,
      missingFields: completionCheck.missingFields,
    });
    return;
  }

  const [jobRow] = await db
    .select({
      id: jobs.id,
      workspaceId: jobs.workspaceId,
      title: jobs.title,
      applicationDeadline: jobs.applicationDeadline,
      assessmentTemplateId: jobs.assessmentTemplateId,
      companyStatus: companyProfiles.verificationStatus,
      companyName: companyProfiles.legalName,
    })
    .from(jobs)
    .innerJoin(companyProfiles, eq(jobs.workspaceId, companyProfiles.workspaceId))
    .where(and(eq(jobs.id, jobId), eq(jobs.isPublic, true), eq(jobs.status, 'active')))
    .limit(1);

  if (!jobRow || jobRow.companyStatus !== 'verified') {
    res.status(404).json({ error: 'This vacancy is no longer open for public applications.' });
    return;
  }

  if (jobRow.applicationDeadline && new Date(jobRow.applicationDeadline).getTime() < Date.now()) {
    res.status(400).json({ error: 'The application deadline for this role has passed.' });
    return;
  }

  const [existing] = await db
    .select()
    .from(jobApplications)
    .where(and(eq(jobApplications.jobId, jobId), eq(jobApplications.applicantId, applicant.id)))
    .limit(1);
  if (existing) {
    res.status(409).json({ error: 'You have already applied to this position.' });
    return;
  }

  const initialStatus = jobRow.assessmentTemplateId ? 'assessment_pending' : 'submitted';
  const [application] = await db
    .insert(jobApplications)
    .values({
      workspaceId: jobRow.workspaceId,
      jobId: jobRow.id,
      applicantId: applicant.id,
      status: initialStatus,
      coverNote: parsed.data.coverNote?.trim() || '',
      eligibilityConfirmed: true,
      statusHistory: [
        { status: 'submitted', at: new Date().toISOString(), note: 'Application submitted by applicant.' },
        ...(initialStatus === 'assessment_pending'
          ? [{ status: 'assessment_pending', at: new Date().toISOString(), note: 'Technical screening assessment assigned.' }]
          : []),
      ],
    })
    .returning();

  await db.insert(applicantNotifications).values({
    applicantId: applicant.id,
    type: 'application_confirmed',
    title: `Application received: ${jobRow.title}`,
    message:
      initialStatus === 'assessment_pending'
        ? `Your application to ${jobRow.companyName} was received. Complete the 30-minute technical screening when ready.`
        : `Your application to ${jobRow.companyName} has been submitted for review.`,
    linkUrl: '/applicant/dashboard',
  });

  await db.insert(companyNotifications).values({
    workspaceId: jobRow.workspaceId,
    type: 'new_application',
    title: `New application: ${applicant.fullName}`,
    message: `${applicant.fullName} applied to ${jobRow.title}.`,
    linkUrl: '/company/dashboard',
  });

  // Immediately link applicant dossier (full resume + projects & notes) into HR ranking view
  // and kick off background AI screening without ever auto-rejecting.
  try {
    await syncApplicantToJobCandidate({ applicationId: application.id });
    void screenJobApplicationCandidate({ applicationId: application.id, actorId: user.id }).catch((err) => {
      console.error('Background applicant AI screening failed:', err);
    });
  } catch (err) {
    console.error('Applicant candidate sync error:', err);
  }

  res.status(201).json({ application });
});
