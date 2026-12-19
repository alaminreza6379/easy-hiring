import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  applicantProfiles,
  companyProfiles,
  companyVerificationRecords,
  users,
  workspaces,
  workspaceMembers,
} from '../../src/db/schema.ts';
import {
  checkDomainMatchesWebsite,
  validateCorporateEmail,
} from '../../src/lib/ecosystem.ts';
import {
  generateDnsTxtToken,
  hashPassword,
  signSessionToken,
  verifyPassword,
} from '../services/security/cryptoAuth.ts';
import { consumeOtp, isDemoOtpModeEnabled, issueOtp } from '../services/notifications/otpService.ts';
import { requireAuth, requireCompanyPortal, type AuthRequest } from '../middleware/auth.ts';
import { recordAuditLog } from '../services/audit.ts';

export const ecosystemAuthRouter = Router();

function asyncHandler<T extends Request = Request>(
  fn: (req: T, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: T, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
}

function getExtraBlocklist(): string[] {
  const raw = process.env['CORPORATE_EMAIL_BLOCKLIST_EXTRA'] || '';
  return raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

function slugify(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  return `${base || 'company'}-${Math.random().toString(36).slice(2, 8)}`;
}

// Config info (public, non-secret feature availability)
ecosystemAuthRouter.get('/auth/config', (_req, res) => {
  res.json({
    demoOtpMode: isDemoOtpModeEnabled(),
    emailProviderConfigured: Boolean(process.env['RESEND_API_KEY']),
    smsProviderConfigured: Boolean(
      process.env['TWILIO_ACCOUNT_SID'] &&
        process.env['TWILIO_AUTH_TOKEN'] &&
        process.env['TWILIO_FROM_NUMBER'],
    ),
    sandboxConfigured: Boolean(process.env['JUDGE0_API_URL']),
    githubTokenConfigured: Boolean(process.env['GITHUB_TOKEN']),
  });
});

// =========================================================================
// CORPORATE EMAIL OTP + REGISTRATION + LOGIN (No Google Login allowed here)
// =========================================================================

ecosystemAuthRouter.post('/auth/company/send-otp', asyncHandler(async (req, res) => {
  const schema = z.object({
    email: z.string().email(),
    website: z.string().min(3),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid corporate email and company website.' });
    return;
  }

  const emailCheck = validateCorporateEmail(parsed.data.email, getExtraBlocklist());
  if (!emailCheck.valid) {
    res.status(400).json({ error: emailCheck.reason });
    return;
  }

  const domainMatches = checkDomainMatchesWebsite(emailCheck.domain, parsed.data.website);
  const result = await issueOtp({
    target: parsed.data.email,
    channel: 'email',
    purpose: 'company_register',
  });

  if (!result.ok) {
    res.status(429).json({ error: result.error });
    return;
  }

  res.json({
    ok: true,
    domain: emailCheck.domain,
    domainMatchesWebsite: domainMatches,
    deliveryMode: result.deliveryMode,
    expiresInSeconds: result.expiresInSeconds,
    ...(result.demoOtpCode ? { demoOtpCode: result.demoOtpCode } : {}),
  });
}));

ecosystemAuthRouter.post('/auth/company/register', asyncHandler(async (req, res) => {
  const schema = z.object({
    legalName: z.string().min(2).max(160),
    website: z.string().min(4).max(200),
    corporateEmail: z.string().email(),
    password: z.string().min(8).max(128),
    confirmPassword: z.string().min(8).max(128),
    otpCode: z.string().regex(/^\d{6}$/).optional(),
    contactName: z.string().min(2).max(120),
    designation: z.string().min(2).max(120),
    country: z.string().min(2).max(100),
    industry: z.string().min(2).max(120),
    companySize: z.string().min(1).max(60),
    contactPhone: z.string().min(6).max(40),
    businessRegInfo: z.string().max(300).optional(),
    logoUrl: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all required company registration fields (password min 8 chars).' });
    return;
  }
  const d = parsed.data;
  if (d.password !== d.confirmPassword) {
    res.status(400).json({ error: 'Password and confirm password do not match.' });
    return;
  }

  const emailCheck = validateCorporateEmail(d.corporateEmail, getExtraBlocklist());
  if (!emailCheck.valid) {
    res.status(400).json({ error: emailCheck.reason });
    return;
  }

  const normalizedEmail = d.corporateEmail.trim().toLowerCase();
  const [existing] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
  if (existing) {
    res.status(409).json({ error: 'An account with this corporate email already exists. Please sign in.' });
    return;
  }

  // OTP verification is deferred for now; if a code is supplied, still validate it.
  let emailVerified = false;
  if (d.otpCode) {
    const otpCheck = await consumeOtp({
      target: normalizedEmail,
      purpose: 'company_register',
      code: d.otpCode,
    });
    if (!otpCheck.ok) {
      res.status(400).json({ error: otpCheck.error });
      return;
    }
    emailVerified = true;
  }

  const domainMatches = checkDomainMatchesWebsite(emailCheck.domain, d.website);
  const dnsTxtToken = generateDnsTxtToken();
  const normalizedWebsite = /^https?:\/\//i.test(d.website.trim()) ? d.website.trim() : `https://${d.website.trim()}`;

  const [newUser] = await db
    .insert(users)
    .values({
      uid: `corp:${normalizedEmail}`,
      email: normalizedEmail,
      fullName: d.contactName.trim(),
      phone: d.contactPhone.trim(),
      passwordHash: hashPassword(d.password),
      emailVerified,
      primaryRole: 'COMPANY_OWNER',
      authProvider: 'corporate_password',
    })
    .returning();

  const [ws] = await db
    .insert(workspaces)
    .values({
      name: d.legalName.trim(),
      slug: slugify(d.legalName),
      organizationType: 'Company',
      country: d.country.trim(),
      website: normalizedWebsite,
      industry: d.industry.trim(),
      contactEmail: normalizedEmail,
      teamSize: d.companySize.trim(),
      logoUrl: d.logoUrl?.trim() || null,
      createdBy: newUser.id,
    })
    .returning();

  await db.insert(workspaceMembers).values({
    workspaceId: ws.id,
    userId: newUser.id,
    role: 'OWNER',
    status: 'active',
  });

  // Note: Email OTP proves inbox control ONLY, NOT legal company legitimacy.
  // Status stays pending_domain_verification or pending_review until verified.
  const initialStatus = domainMatches ? 'pending_review' : 'pending_domain_verification';

  const [cp] = await db
    .insert(companyProfiles)
    .values({
      workspaceId: ws.id,
      legalName: d.legalName.trim(),
      website: normalizedWebsite,
      corporateEmail: normalizedEmail,
      emailDomain: emailCheck.domain,
      domainMatchesWebsite: domainMatches,
      contactName: d.contactName.trim(),
      designation: d.designation.trim(),
      country: d.country.trim(),
      industry: d.industry.trim(),
      companySize: d.companySize.trim(),
      contactPhone: d.contactPhone.trim(),
      logoUrl: d.logoUrl?.trim() || null,
      businessRegInfo: d.businessRegInfo?.trim() || null,
      verificationStatus: initialStatus,
      emailVerifiedAt: emailVerified ? new Date() : null,
      dnsTxtToken,
    })
    .returning();

  await db.insert(companyVerificationRecords).values({
    companyProfileId: cp.id,
    method: emailVerified ? 'email_otp' : 'domain_check',
    status: emailVerified ? 'passed' : 'pending',
    details: emailVerified
      ? domainMatches
        ? `Corporate email (${emailCheck.domain}) verified via OTP and matches submitted website. Legal company review pending.`
        : `Corporate email (${emailCheck.domain}) verified via OTP, but domain does not match website host. DNS TXT verification required.`
      : domainMatches
        ? `Corporate email (${emailCheck.domain}) accepted with OTP verification paused for now. Matches submitted website; legal/domain review still required before publishing public jobs.`
        : `Corporate email (${emailCheck.domain}) accepted with OTP verification paused for now. Domain does not match website host; DNS TXT verification required.`,
  });

  await recordAuditLog({
    workspaceId: ws.id,
    actorId: newUser.id,
    eventType: 'company.registered',
    resourceType: 'company_profile',
    resourceId: cp.id,
    metadata: { emailDomain: emailCheck.domain, status: initialStatus, emailVerified },
  });

  const token = signSessionToken(
    {
      sub: newUser.id,
      email: newUser.email,
      portal: 'company',
      primaryRole: newUser.primaryRole,
    },
    24,
  );

  res.status(201).json({
    token,
    user: {
      id: newUser.id,
      uid: newUser.uid,
      email: newUser.email,
      fullName: newUser.fullName,
      avatarUrl: newUser.avatarUrl,
      primaryRole: newUser.primaryRole,
      emailVerified,
    },
    companyProfile: cp,
    workspaceId: ws.id,
    notice:
      'Company workspace created. Email OTP is currently paused; domain verification or review is still required before publishing public vacancies.',
  });
}));

ecosystemAuthRouter.post('/auth/company/login', asyncHandler(async (req, res) => {
  const schema = z.object({
    email: z.string().email(),
    password: z.string().min(1),
    rememberMe: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter your corporate email and password.' });
    return;
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const [user] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
  if (!user || !user.passwordHash) {
    res.status(401).json({ error: 'Invalid corporate email or password.' });
    return;
  }
  if (user.primaryRole === 'APPLICANT') {
    res.status(403).json({ error: 'This is an applicant account. Please sign in through the Applicant Portal.' });
    return;
  }
  if (!verifyPassword(parsed.data.password, user.passwordHash)) {
    res.status(401).json({ error: 'Invalid corporate email or password.' });
    return;
  }

  const ttlHours = parsed.data.rememberMe ? 24 * 7 : 24;
  const token = signSessionToken(
    {
      sub: user.id,
      email: user.email,
      portal: 'company',
      primaryRole: user.primaryRole,
    },
    ttlHours,
  );

  res.json({
    token,
    user: {
      id: user.id,
      uid: user.uid,
      email: user.email,
      fullName: user.fullName,
      avatarUrl: user.avatarUrl,
      primaryRole: user.primaryRole,
      emailVerified: user.emailVerified,
    },
  });
}));

ecosystemAuthRouter.post('/auth/company/forgot-password', asyncHandler(async (req, res) => {
  const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email is required.' });
    return;
  }
  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const result = await issueOtp({
    target: normalizedEmail,
    channel: 'email',
    purpose: 'password_reset',
  });
  if (!result.ok) {
    res.status(429).json({ error: result.error });
    return;
  }
  res.json({
    ok: true,
    deliveryMode: result.deliveryMode,
    message: 'If an eligible company account matches that email, a reset verification code has been issued.',
    ...(result.demoOtpCode ? { demoOtpCode: result.demoOtpCode } : {}),
  });
}));

ecosystemAuthRouter.post('/auth/company/reset-password', asyncHandler(async (req, res) => {
  const schema = z.object({
    email: z.string().email(),
    otpCode: z.string().regex(/^\d{6}$/),
    newPassword: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email, 6-digit code, and 8+ character password are required.' });
    return;
  }
  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const otpCheck = await consumeOtp({
    target: normalizedEmail,
    purpose: 'password_reset',
    code: parsed.data.otpCode,
  });
  if (!otpCheck.ok) {
    res.status(400).json({ error: otpCheck.error });
    return;
  }
  const [user] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
  if (!user || user.primaryRole === 'APPLICANT') {
    res.status(404).json({ error: 'Company account not found.' });
    return;
  }
  await db
    .update(users)
    .set({ passwordHash: hashPassword(parsed.data.newPassword), updatedAt: new Date() })
    .where(eq(users.id, user.id));
  res.json({ ok: true, message: 'Password updated. You can now sign in.' });
}));

ecosystemAuthRouter.post('/auth/company/verify-domain', requireAuth, requireCompanyPortal, asyncHandler<AuthRequest>(async (req, res) => {
  const workspaceId = (req.headers['x-workspace-id'] as string | undefined) || '';
  if (!workspaceId) {
    res.status(400).json({ error: 'Workspace ID header is required.' });
    return;
  }
  const [cp] = await db
    .select()
    .from(companyProfiles)
    .where(eq(companyProfiles.workspaceId, workspaceId))
    .limit(1);
  if (!cp) {
    res.status(404).json({ error: 'Company profile not found.' });
    return;
  }

  // Real DNS TXT lookup when DNS records are resolvable
  let txtMatched = false;
  let details = '';
  try {
    const dns = await import('node:dns/promises');
    const records = await dns.resolveTxt(cp.emailDomain);
    const flat = records.map((r) => r.join(''));
    txtMatched = Boolean(cp.dnsTxtToken && flat.some((val) => val.includes(cp.dnsTxtToken!)));
    details = txtMatched
      ? `Verified DNS TXT record matching token on ${cp.emailDomain}.`
      : `TXT record containing "${cp.dnsTxtToken}" was not yet found on ${cp.emailDomain}.`;
  } catch {
    details = `DNS TXT record lookup could not locate "${cp.dnsTxtToken}" on ${cp.emailDomain}. Ensure DNS propagation is complete.`;
  }

  await db.insert(companyVerificationRecords).values({
    companyProfileId: cp.id,
    method: 'dns_txt',
    status: txtMatched ? 'passed' : 'pending',
    details,
  });

  if (txtMatched) {
    const [updated] = await db
      .update(companyProfiles)
      .set({
        domainVerifiedAt: new Date(),
        verificationStatus: 'verified',
        verifiedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(companyProfiles.id, cp.id))
      .returning();
    res.json({ verified: true, details, companyProfile: updated });
    return;
  }

  res.json({ verified: false, details, dnsTxtToken: cp.dnsTxtToken, companyProfile: cp });
}));

// =========================================================================
// APPLICANT REGISTRATION (Email OTP + Phone OTP + Password) & LOGIN
// =========================================================================

ecosystemAuthRouter.post('/auth/applicant/send-email-otp', asyncHandler(async (req, res) => {
  const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  const result = await issueOtp({
    target: parsed.data.email,
    channel: 'email',
    purpose: 'applicant_email',
  });
  if (!result.ok) {
    res.status(429).json({ error: result.error });
    return;
  }
  res.json({
    ok: true,
    deliveryMode: result.deliveryMode,
    expiresInSeconds: result.expiresInSeconds,
    ...(result.demoOtpCode ? { demoOtpCode: result.demoOtpCode } : {}),
  });
}));

ecosystemAuthRouter.post('/auth/applicant/verify-email', asyncHandler(async (req, res) => {
  const parsed = z.object({ email: z.string().email(), code: z.string().regex(/^\d{6}$/) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide your email and 6-digit code.' });
    return;
  }
  const check = await consumeOtp({
    target: parsed.data.email,
    purpose: 'applicant_email',
    code: parsed.data.code,
  });
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }
  res.json({ ok: true, emailVerified: true });
}));

ecosystemAuthRouter.post('/auth/applicant/send-phone-otp', asyncHandler(async (req, res) => {
  const parsed = z.object({ phone: z.string().min(8).max(24) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid phone number including country code (e.g. +919876543210).' });
    return;
  }
  const result = await issueOtp({
    target: parsed.data.phone,
    channel: 'sms',
    purpose: 'applicant_phone',
  });
  if (!result.ok) {
    res.status(429).json({ error: result.error });
    return;
  }
  res.json({
    ok: true,
    deliveryMode: result.deliveryMode,
    expiresInSeconds: result.expiresInSeconds,
    ...(result.demoOtpCode ? { demoOtpCode: result.demoOtpCode } : {}),
  });
}));

ecosystemAuthRouter.post('/auth/applicant/verify-phone', asyncHandler(async (req, res) => {
  const parsed = z.object({ phone: z.string().min(8).max(24), code: z.string().regex(/^\d{6}$/) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide your phone number and 6-digit SMS code.' });
    return;
  }
  const check = await consumeOtp({
    target: parsed.data.phone,
    purpose: 'applicant_phone',
    code: parsed.data.code,
  });
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }
  res.json({ ok: true, phoneVerified: true });
}));

ecosystemAuthRouter.post('/auth/applicant/register', asyncHandler(async (req, res) => {
  const schema = z.object({
    fullName: z.string().min(2).max(120),
    email: z.string().email(),
    phone: z.string().min(8).max(24),
    password: z.string().min(8).max(128),
    country: z.string().min(2).max(80),
    city: z.string().max(80).optional(),
    educationLevel: z.string().max(80).optional(),
    college: z.string().max(180).optional(),
    discipline: z.string().min(2).max(120),
    graduationYear: z.number().int().min(1980).max(2035).optional(),
    currentAcademicYear: z.string().max(60).optional(),
    primaryInterests: z.array(z.string()).max(15).optional(),
    emailOtpVerified: z.boolean().optional(),
    phoneOtpVerified: z.boolean().optional(),
    emailOtpCode: z.string().optional(),
    phoneOtpCode: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all required applicant fields (password min 8 chars).' });
    return;
  }
  const d = parsed.data;
  const normalizedEmail = d.email.trim().toLowerCase();

  const [existing] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
    return;
  }

  // OTP verification is paused for now; if codes are provided, still validate them.
  let emailVerified = false;
  let phoneVerified = false;
  if (d.emailOtpCode) {
    const check = await consumeOtp({ target: normalizedEmail, purpose: 'applicant_email', code: d.emailOtpCode });
    if (!check.ok) {
      res.status(400).json({ error: `Email verification failed: ${check.error}` });
      return;
    }
    emailVerified = true;
  }

  if (d.phoneOtpCode) {
    const pCheck = await consumeOtp({ target: d.phone, purpose: 'applicant_phone', code: d.phoneOtpCode });
    if (!pCheck.ok) {
      res.status(400).json({ error: `Phone verification failed: ${pCheck.error}` });
      return;
    }
    phoneVerified = true;
  }

  const [newUser] = await db
    .insert(users)
    .values({
      uid: `applicant:${normalizedEmail}`,
      email: normalizedEmail,
      fullName: d.fullName.trim(),
      phone: d.phone.trim(),
      passwordHash: hashPassword(d.password),
      emailVerified,
      phoneVerified,
      primaryRole: 'APPLICANT',
      authProvider: emailVerified || phoneVerified ? 'applicant_otp' : 'applicant_password',
    })
    .returning();

  const [profile] = await db
    .insert(applicantProfiles)
    .values({
      userId: newUser.id,
      fullName: d.fullName.trim(),
      email: normalizedEmail,
      phone: d.phone.trim(),
      country: d.country.trim(),
      city: d.city?.trim() || '',
      educationLevel: d.educationLevel?.trim() || 'Undergraduate',
      college: d.college?.trim() || '',
      discipline: d.discipline,
      graduationYear: d.graduationYear ?? null,
      currentAcademicYear: d.currentAcademicYear?.trim() || '',
      primaryInterests: d.primaryInterests ?? [],
    })
    .returning();

  const token = signSessionToken(
    {
      sub: newUser.id,
      email: newUser.email,
      portal: 'applicant',
      primaryRole: 'APPLICANT',
    },
    24 * 7,
  );

  res.status(201).json({
    token,
    user: {
      id: newUser.id,
      uid: newUser.uid,
      email: newUser.email,
      fullName: newUser.fullName,
      avatarUrl: newUser.avatarUrl,
      primaryRole: 'APPLICANT',
      emailVerified,
      phoneVerified,
    },
    profile,
  });
}));

ecosystemAuthRouter.post('/auth/applicant/login', asyncHandler(async (req, res) => {
  const schema = z.object({
    email: z.string().regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/),
    password: z.string().min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter your email and password.' });
    return;
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const [user] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
  if (!user || !user.passwordHash || !verifyPassword(parsed.data.password, user.passwordHash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  // Ensure an applicant profile exists without granting recruiter access
  const [existingProfile] = await db
    .select()
    .from(applicantProfiles)
    .where(eq(applicantProfiles.userId, user.id))
    .limit(1);
  if (!existingProfile) {
    await db.insert(applicantProfiles).values({
      userId: user.id,
      fullName: user.fullName || user.email.split('@')[0],
      email: user.email,
      phone: user.phone || '',
      discipline: 'Software Engineering',
    });
  }

  const token = signSessionToken(
    {
      sub: user.id,
      email: user.email,
      portal: 'applicant',
      primaryRole: user.primaryRole === 'APPLICANT' ? 'APPLICANT' : user.primaryRole,
    },
    24 * 7,
  );

  res.json({
    token,
    user: {
      id: user.id,
      uid: user.uid,
      email: user.email,
      fullName: user.fullName,
      avatarUrl: user.avatarUrl,
      primaryRole: 'APPLICANT',
      emailVerified: user.emailVerified,
      phoneVerified: user.phoneVerified,
    },
  });
}));

// Optional Google Sign-In bridge specifically for Applicants (creates applicant profile, NEVER recruiter access)
ecosystemAuthRouter.post('/auth/applicant/google-sync', requireAuth, asyncHandler<AuthRequest>(async (req, res) => {
  const u = req.appUser!;
  const [existing] = await db
    .select()
    .from(applicantProfiles)
    .where(eq(applicantProfiles.userId, u.id))
    .limit(1);

  if (!existing) {
    const [created] = await db
      .insert(applicantProfiles)
      .values({
        userId: u.id,
        fullName: u.fullName || u.email.split('@')[0],
        email: u.email,
        discipline: 'Software Engineering',
      })
      .returning();
    await db
      .update(users)
      .set({ emailVerified: true, updatedAt: new Date() })
      .where(eq(users.id, u.id));
    res.json({ ok: true, profile: created, isNew: true });
    return;
  }

  res.json({ ok: true, profile: existing, isNew: false });
}));
