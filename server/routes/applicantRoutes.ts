import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  applicantEducation,
  applicantGithubConnections,
  applicantGithubRepositories,
  applicantNotifications,
  applicantProfiles,
  applicantProjects,
  applicantSkills,
  assessmentResults,
  assessmentSessions,
  companyProfiles,
  jobApplications,
  jobs,
} from '../../src/db/schema.ts';
import {
  calculateApplicantProfileCompletion,
  countProjectsWithNotes,
  MIN_PROJECT_NOTE_LENGTH,
} from '../../src/lib/ecosystem.ts';
import { validateSafeUrl } from '../../src/lib/csv.ts';
import { requireApplicantRole, requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  deletePrivateResumeFile,
  extractResumeText,
  readPrivateResumeFile,
  savePrivateResumeFile,
  validateResumeBuffer,
} from '../services/resumes/resumeStorage.ts';

export const applicantRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});

async function getOrCreateApplicantProfile(user: NonNullable<AuthRequest['appUser']>) {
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
      phone: user.phone || '',
      discipline: 'Software Engineering',
    })
    .returning();
  return created;
}

applicantRouter.get('/applicants/me', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  try {
    const profile = await getOrCreateApplicantProfile(req.appUser!);
    const [education, skills, projects, githubConn, repos, apps, sessions, results, notifications] =
      await Promise.all([
        db.select().from(applicantEducation).where(eq(applicantEducation.applicantId, profile.id)).orderBy(desc(applicantEducation.createdAt)),
        db.select().from(applicantSkills).where(eq(applicantSkills.applicantId, profile.id)).orderBy(applicantSkills.skillName),
        db.select().from(applicantProjects).where(eq(applicantProjects.applicantId, profile.id)).orderBy(desc(applicantProjects.createdAt)),
        db.select().from(applicantGithubConnections).where(eq(applicantGithubConnections.applicantId, profile.id)).limit(1),
        db.select().from(applicantGithubRepositories).where(eq(applicantGithubRepositories.applicantId, profile.id)).orderBy(desc(applicantGithubRepositories.starsCount)),
        db.select().from(jobApplications).where(eq(jobApplications.applicantId, profile.id)),
        db.select().from(assessmentSessions).where(eq(assessmentSessions.applicantId, profile.id)),
        db.select().from(assessmentResults).where(eq(assessmentResults.applicantId, profile.id)),
        db.select().from(applicantNotifications).where(eq(applicantNotifications.applicantId, profile.id)).orderBy(desc(applicantNotifications.createdAt)).limit(30),
      ]);

    const completion = calculateApplicantProfileCompletion({
      fullName: profile.fullName,
      phone: profile.phone,
      summary: profile.summary,
      discipline: profile.discipline,
      college: profile.college,
      resumeFilename: profile.resumeFilename,
      educationCount: education.length,
      skillsCount: skills.length,
      projectsCount: projects.length,
      projectsWithDescriptionCount: countProjectsWithNotes(projects),
      githubConnected: githubConn.length > 0,
    });

    res.json({
      profile,
      education,
      skills,
      projects,
      github: githubConn[0] ?? null,
      githubRepos: repos,
      notifications,
      stats: {
        profileCompletion: completion,
        totalApplications: apps.length,
        assessmentsPending: apps.filter((a) => a.status === 'assessment_pending').length,
        assessmentsCompleted: results.length,
        inProgressSessions: sessions.filter((s) => s.status === 'in_progress').length,
      },
    });
  } catch (err) {
    console.error('Applicant profile load error:', err);
    res.status(500).json({ error: 'Unable to load applicant profile.' });
  }
});

applicantRouter.patch('/applicants/me', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const schema = z.object({
    fullName: z.string().min(2).max(120).optional(),
    phone: z.string().max(30).optional(),
    country: z.string().max(80).optional(),
    city: z.string().max(80).optional(),
    headline: z.string().max(180).optional(),
    summary: z.string().max(2500).optional(),
    educationLevel: z.string().max(80).optional(),
    college: z.string().max(180).optional(),
    discipline: z.string().max(120).optional(),
    graduationYear: z.number().int().min(1980).max(2035).nullable().optional(),
    currentAcademicYear: z.string().max(60).optional(),
    primaryInterests: z.array(z.string()).max(20).optional(),
    linkedinUrl: z.string().max(300).optional(),
    portfolioUrl: z.string().max(300).optional(),
    certifications: z.array(z.object({ name: z.string(), issuer: z.string(), year: z.string().optional(), url: z.string().optional() })).optional(),
    experiences: z.array(z.object({
      company: z.string().nullable(),
      title: z.string().nullable(),
      dates: z.string().nullable(),
      location: z.string().nullable(),
      highlights: z.array(z.string()),
    })).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile update fields.' });
    return;
  }
  const profile = await getOrCreateApplicantProfile(req.appUser!);
  const d = parsed.data;
  const [updated] = await db
    .update(applicantProfiles)
    .set({
      ...(d.fullName !== undefined ? { fullName: d.fullName } : {}),
      ...(d.phone !== undefined ? { phone: d.phone } : {}),
      ...(d.country !== undefined ? { country: d.country } : {}),
      ...(d.city !== undefined ? { city: d.city } : {}),
      ...(d.headline !== undefined ? { headline: d.headline } : {}),
      ...(d.summary !== undefined ? { summary: d.summary } : {}),
      ...(d.educationLevel !== undefined ? { educationLevel: d.educationLevel } : {}),
      ...(d.college !== undefined ? { college: d.college } : {}),
      ...(d.discipline !== undefined ? { discipline: d.discipline } : {}),
      ...(d.graduationYear !== undefined ? { graduationYear: d.graduationYear } : {}),
      ...(d.currentAcademicYear !== undefined ? { currentAcademicYear: d.currentAcademicYear } : {}),
      ...(d.primaryInterests !== undefined ? { primaryInterests: d.primaryInterests } : {}),
      ...(d.linkedinUrl !== undefined ? { linkedinUrl: validateSafeUrl(d.linkedinUrl) } : {}),
      ...(d.portfolioUrl !== undefined ? { portfolioUrl: validateSafeUrl(d.portfolioUrl) } : {}),
      ...(d.certifications !== undefined ? { certifications: d.certifications } : {}),
      ...(d.experiences !== undefined ? { experiences: d.experiences } : {}),
      updatedAt: new Date(),
    })
    .where(eq(applicantProfiles.id, profile.id))
    .returning();

  res.json({ profile: updated });
});

// Education CRUD (self-reported marked verified: false)
applicantRouter.post('/applicants/me/education', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const schema = z.object({
    institution: z.string().min(2).max(180),
    discipline: z.string().min(2).max(120),
    degree: z.string().min(2).max(120),
    yearOfStudy: z.string().max(60).optional(),
    graduationYear: z.number().int().min(1980).max(2035).nullable().optional(),
    overallScore: z.string().max(40).optional(),
    scoreType: z.string().max(40).optional(),
    semesterGrades: z.array(z.object({ semester: z.string(), score: z.string() })).optional(),
    relevantSubjects: z.array(z.string()).max(20).optional(),
    academicProjects: z.string().max(1000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide institution, discipline, and degree.' });
    return;
  }
  const profile = await getOrCreateApplicantProfile(req.appUser!);
  const [row] = await db
    .insert(applicantEducation)
    .values({
      applicantId: profile.id,
      institution: parsed.data.institution,
      discipline: parsed.data.discipline,
      degree: parsed.data.degree,
      yearOfStudy: parsed.data.yearOfStudy || '',
      graduationYear: parsed.data.graduationYear ?? null,
      overallScore: parsed.data.overallScore || '',
      scoreType: parsed.data.scoreType || 'CGPA / 10',
      semesterGrades: parsed.data.semesterGrades || [],
      relevantSubjects: parsed.data.relevantSubjects || [],
      academicProjects: parsed.data.academicProjects || '',
      verified: false,
    })
    .returning();
  res.status(201).json({ education: row });
});

applicantRouter.delete('/applicants/me/education/:id', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const profile = await getOrCreateApplicantProfile(req.appUser!);
  await db
    .delete(applicantEducation)
    .where(and(eq(applicantEducation.id, req.params.id), eq(applicantEducation.applicantId, profile.id)));
  res.json({ ok: true });
});

// Skills CRUD
applicantRouter.post('/applicants/me/skills', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const parsed = z.object({
    skillName: z.string().min(1).max(80),
    proficiency: z.enum(['Beginner', 'Intermediate', 'Advanced']).optional(),
    category: z.string().max(60).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid skill name required.' });
    return;
  }
  const profile = await getOrCreateApplicantProfile(req.appUser!);
  const [skill] = await db
    .insert(applicantSkills)
    .values({
      applicantId: profile.id,
      skillName: parsed.data.skillName.trim(),
      proficiency: parsed.data.proficiency || 'Intermediate',
      category: parsed.data.category || 'Technical',
    })
    .returning();
  res.status(201).json({ skill });
});

applicantRouter.delete('/applicants/me/skills/:id', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const profile = await getOrCreateApplicantProfile(req.appUser!);
  await db
    .delete(applicantSkills)
    .where(and(eq(applicantSkills.id, req.params.id), eq(applicantSkills.applicantId, profile.id)));
  res.json({ ok: true });
});

// Projects CRUD
applicantRouter.post('/applicants/me/projects', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const parsed = z.object({
    title: z.string().min(2).max(160),
    description: z.string().trim().min(MIN_PROJECT_NOTE_LENGTH).max(1500),
    technologies: z.array(z.string()).max(20).optional(),
    repoUrl: z.string().max(300).optional(),
    liveUrl: z.string().max(300).optional(),
    roleSummary: z.string().max(300).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: `Please provide a project title and a brief note (at least ${MIN_PROJECT_NOTE_LENGTH} characters) describing what you worked on.`,
    });
    return;
  }
  const profile = await getOrCreateApplicantProfile(req.appUser!);
  const [project] = await db
    .insert(applicantProjects)
    .values({
      applicantId: profile.id,
      title: parsed.data.title.trim(),
      description: parsed.data.description.trim(),
      technologies: parsed.data.technologies || [],
      repoUrl: validateSafeUrl(parsed.data.repoUrl),
      liveUrl: validateSafeUrl(parsed.data.liveUrl),
      roleSummary: parsed.data.roleSummary?.trim() || null,
    })
    .returning();
  res.status(201).json({ project });
});

applicantRouter.delete('/applicants/me/projects/:id', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const profile = await getOrCreateApplicantProfile(req.appUser!);
  await db
    .delete(applicantProjects)
    .where(and(eq(applicantProjects.id, req.params.id), eq(applicantProjects.applicantId, profile.id)));
  res.json({ ok: true });
});

// Applicant Resume Upload / Download / Delete (reusing private confined resumeStorage.ts)
applicantRouter.post('/applicants/me/resume', requireAuth, requireApplicantRole, upload.single('file'), async (req: AuthRequest, res) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'Please choose a PDF or DOCX resume file.' });
    return;
  }
  const check = validateResumeBuffer(file.buffer, file.originalname, 10);
  if (!check.valid || !check.detectedType) {
    res.status(400).json({ error: check.error });
    return;
  }

  const profile = await getOrCreateApplicantProfile(req.appUser!);
  if (profile.resumeStoragePath) {
    await deletePrivateResumeFile(profile.resumeStoragePath);
  }

  const storagePath = await savePrivateResumeFile({
    workspaceId: 'applicants',
    jobId: 'profiles',
    candidateId: profile.id,
    originalFilename: file.originalname,
    buffer: file.buffer,
  });

  const extracted = await extractResumeText(file.buffer, check.detectedType);

  const [updated] = await db
    .update(applicantProfiles)
    .set({
      resumeStoragePath: storagePath,
      resumeFilename: file.originalname,
      resumeMimeType: check.mimeType,
      resumeSizeBytes: file.size,
      resumeExtractedText: extracted.text,
      updatedAt: new Date(),
    })
    .where(eq(applicantProfiles.id, profile.id))
    .returning();

  res.json({
    profile: updated,
    extraction: {
      pageCount: extracted.pageCount,
      needsManualReview: extracted.needsManualReview,
      error: extracted.error,
    },
  });
});

applicantRouter.get('/applicants/me/resume/download', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const profile = await getOrCreateApplicantProfile(req.appUser!);
  if (!profile.resumeStoragePath) {
    res.status(404).json({ error: 'No resume uploaded yet.' });
    return;
  }
  try {
    const buf = await readPrivateResumeFile(profile.resumeStoragePath);
    res.setHeader('Content-Type', profile.resumeMimeType || 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${(profile.resumeFilename || 'resume.pdf').replace(/[^a-zA-Z0-9._-]/g, '_')}"`);
    res.send(buf);
  } catch {
    res.status(404).json({ error: 'Resume file could not be retrieved.' });
  }
});

applicantRouter.delete('/applicants/me/resume', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const profile = await getOrCreateApplicantProfile(req.appUser!);
  if (profile.resumeStoragePath) {
    await deletePrivateResumeFile(profile.resumeStoragePath);
  }
  const [updated] = await db
    .update(applicantProfiles)
    .set({
      resumeStoragePath: null,
      resumeFilename: null,
      resumeMimeType: null,
      resumeSizeBytes: null,
      resumeExtractedText: null,
      updatedAt: new Date(),
    })
    .where(eq(applicantProfiles.id, profile.id))
    .returning();
  res.json({ profile: updated });
});

// Official GitHub Public API Integration (NO passwords requested; respects rate limits)
applicantRouter.post('/applicants/me/github/connect', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const parsed = z.object({ username: z.string().regex(/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid GitHub username (letters, numbers, hyphens).' });
    return;
  }

  const username = parsed.data.username;
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'EasyHiring-Portfolio-Connector',
  };
  if (process.env['GITHUB_TOKEN']) {
    headers['Authorization'] = `Bearer ${process.env['GITHUB_TOKEN']}`;
  }

  try {
    const [userRes, reposRes] = await Promise.all([
      fetch(`https://api.github.com/users/${encodeURIComponent(username)}`, { headers }),
      fetch(`https://api.github.com/users/${encodeURIComponent(username)}/repos?sort=updated&per_page=18`, { headers }),
    ]);

    if (userRes.status === 403) {
      res.status(429).json({ error: 'GitHub API rate limit reached. Try again later or configure GITHUB_TOKEN on the server.' });
      return;
    }
    if (!userRes.ok) {
      res.status(404).json({ error: `GitHub user "${username}" could not be found.` });
      return;
    }

    const ghUser = (await userRes.json()) as {
      login: string;
      html_url: string;
      avatar_url?: string;
      bio?: string | null;
      public_repos: number;
      followers: number;
    };
    const ghRepos = reposRes.ok
      ? ((await reposRes.json()) as {
          name: string;
          full_name: string;
          description: string | null;
          language: string | null;
          stargazers_count: number;
          forks_count: number;
          topics?: string[];
          html_url: string;
          pushed_at: string | null;
        }[])
      : [];

    const profile = await getOrCreateApplicantProfile(req.appUser!);
    await db.delete(applicantGithubConnections).where(eq(applicantGithubConnections.applicantId, profile.id));

    const [conn] = await db
      .insert(applicantGithubConnections)
      .values({
        applicantId: profile.id,
        githubUsername: ghUser.login,
        profileUrl: ghUser.html_url,
        avatarUrl: ghUser.avatar_url ?? null,
        bio: ghUser.bio ?? null,
        publicReposCount: ghUser.public_repos ?? 0,
        followersCount: ghUser.followers ?? 0,
        connectionMode: 'public_api',
        aiPortfolioSummary: null,
        lastSyncedAt: new Date(),
      })
      .returning();

    const savedRepos =
      ghRepos.length > 0
        ? await db
            .insert(applicantGithubRepositories)
            .values(
              ghRepos.map((r, idx) => ({
                connectionId: conn.id,
                applicantId: profile.id,
                repoName: r.name,
                fullName: r.full_name,
                description: r.description,
                primaryLanguage: r.language,
                starsCount: r.stargazers_count ?? 0,
                forksCount: r.forks_count ?? 0,
                topics: Array.isArray(r.topics) ? r.topics : [],
                repoUrl: r.html_url,
                selectedForPortfolio: idx < 4,
                pushedAt: r.pushed_at ? new Date(r.pushed_at) : null,
              })),
            )
            .returning()
        : [];

    res.json({ github: conn, githubRepos: savedRepos });
  } catch (err) {
    console.error('GitHub API error:', err);
    res.status(502).json({ error: 'Unable to reach GitHub API right now.' });
  }
});

applicantRouter.patch('/applicants/me/github/repos/:repoId', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const parsed = z.object({ selectedForPortfolio: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Boolean selectedForPortfolio required.' });
    return;
  }
  const profile = await getOrCreateApplicantProfile(req.appUser!);
  const [updated] = await db
    .update(applicantGithubRepositories)
    .set({ selectedForPortfolio: parsed.data.selectedForPortfolio })
    .where(and(eq(applicantGithubRepositories.id, req.params.repoId), eq(applicantGithubRepositories.applicantId, profile.id)))
    .returning();
  if (!updated) {
    res.status(404).json({ error: 'Repository not found.' });
    return;
  }
  res.json({ repo: updated });
});

applicantRouter.get('/applicants/me/applications', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const profile = await getOrCreateApplicantProfile(req.appUser!);
  const rows = await db
    .select({
      id: jobApplications.id,
      status: jobApplications.status,
      coverNote: jobApplications.coverNote,
      statusHistory: jobApplications.statusHistory,
      appliedAt: jobApplications.appliedAt,
      updatedAt: jobApplications.updatedAt,
      jobId: jobs.id,
      jobTitle: jobs.title,
      discipline: jobs.discipline,
      location: jobs.location,
      workArrangement: jobs.workArrangement,
      assessmentTemplateId: jobs.assessmentTemplateId,
      practicalChallengeId: jobs.practicalChallengeId,
      companyName: companyProfiles.legalName,
      companyVerified: companyProfiles.verificationStatus,
    })
    .from(jobApplications)
    .innerJoin(jobs, eq(jobApplications.jobId, jobs.id))
    .innerJoin(companyProfiles, eq(jobApplications.workspaceId, companyProfiles.workspaceId))
    .where(eq(jobApplications.applicantId, profile.id))
    .orderBy(desc(jobApplications.appliedAt));

  res.json({ applications: rows });
});

applicantRouter.patch('/applicants/me/notifications/:id/read', requireAuth, requireApplicantRole, async (req: AuthRequest, res) => {
  const profile = await getOrCreateApplicantProfile(req.appUser!);
  await db
    .update(applicantNotifications)
    .set({ read: true })
    .where(and(eq(applicantNotifications.id, req.params.id), eq(applicantNotifications.applicantId, profile.id)));
  res.json({ ok: true });
});
