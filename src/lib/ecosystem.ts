export const ENGINEERING_DISCIPLINES = [
  'Software Engineering',
  'Computer Science and Information Technology',
  'Electrical Engineering',
  'Electronics and Communication Engineering',
  'Mechanical Engineering',
  'Civil Engineering',
] as const;

export type EngineeringDiscipline = (typeof ENGINEERING_DISCIPLINES)[number];

export const DEFAULT_PUBLIC_EMAIL_DOMAINS = [
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.in',
  'yahoo.co.uk',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'protonmail.com',
  'proton.me',
  'pm.me',
  'aol.com',
  'zoho.com',
  'mail.com',
  'gmx.com',
  'yandex.com',
  'tutanota.com',
  'fastmail.com',
  'rediffmail.com',
] as const;

export function extractEmailDomain(email: string): string {
  const parts = email.trim().toLowerCase().split('@');
  return parts.length === 2 ? parts[1] : '';
}

export function extractWebsiteHostname(website: string): string {
  const trimmed = website.trim();
  if (!trimmed) return '';
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withScheme);
    return url.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function validateCorporateEmail(
  email: string,
  extraBlocklist: string[] = [],
): { valid: boolean; domain: string; reason?: string } {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    return { valid: false, domain: '', reason: 'Please enter a valid corporate email address.' };
  }
  const domain = extractEmailDomain(normalized);
  const blocked = new Set<string>([
    ...DEFAULT_PUBLIC_EMAIL_DOMAINS,
    ...extraBlocklist.map((d) => d.trim().toLowerCase()).filter(Boolean),
  ]);
  if (blocked.has(domain)) {
    return {
      valid: false,
      domain,
      reason: `Public email provider "${domain}" is not allowed for company registration. Please use your corporate email address.`,
    };
  }
  return { valid: true, domain };
}

export function checkDomainMatchesWebsite(emailDomain: string, website: string): boolean {
  const host = extractWebsiteHostname(website);
  if (!host || !emailDomain) return false;
  return host === emailDomain || host.endsWith(`.${emailDomain}`) || emailDomain.endsWith(`.${host}`);
}

export const COMPANY_VERIFICATION_LABELS: Record<string, string> = {
  pending_email_verification: 'Pending Email Verification',
  pending_domain_verification: 'Pending Domain Verification',
  pending_review: 'Pending Review',
  verified: 'Verified',
  suspended: 'Suspended',
};

export const APPLICATION_STATUS_LABELS: Record<string, string> = {
  submitted: 'Submitted',
  resume_review: 'Resume Review',
  assessment_pending: 'Assessment Pending',
  assessment_in_progress: 'Assessment In Progress',
  assessment_completed: 'Assessment Completed',
  technical_review: 'Technical Review',
  interview: 'Interview',
  shortlisted: 'Shortlisted',
  selected: 'Selected',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};

export const APPLICATION_STATUS_ORDER = [
  'submitted',
  'resume_review',
  'assessment_pending',
  'assessment_in_progress',
  'assessment_completed',
  'technical_review',
  'interview',
  'shortlisted',
  'selected',
  'rejected',
  'withdrawn',
] as const;

export const PRACTICAL_RUBRIC_CATEGORIES = [
  { key: 'correctness', label: 'Correctness', maxPoints: 25, description: 'Functional completeness against requirements and outputs.' },
  { key: 'designAndArchitecture', label: 'Design & Architecture', maxPoints: 20, description: 'Modularity, separation of concerns, and clear domain modeling.' },
  { key: 'codeQuality', label: 'Code Quality', maxPoints: 15, description: 'Readability, naming, structure, and maintainability.' },
  { key: 'problemSolving', label: 'Problem-Solving', maxPoints: 15, description: 'Algorithmic choices and practical trade-offs.' },
  { key: 'testing', label: 'Testing', maxPoints: 10, description: 'Unit or integration checks and verifiable behavior.' },
  { key: 'edgeCases', label: 'Edge Cases & Reliability', maxPoints: 10, description: 'Validation, error handling, and boundary safety.' },
  { key: 'explanationClarity', label: 'Explanation & Clarity', maxPoints: 5, description: 'README and design rationale clarity.' },
] as const;

export const SUPPORTED_CODE_LANGUAGES = [
  { id: 'java', label: 'Java', monaco: 'java', judge0Id: 62 },
  { id: 'python', label: 'Python 3', monaco: 'python', judge0Id: 71 },
  { id: 'javascript', label: 'JavaScript (Node)', monaco: 'javascript', judge0Id: 63 },
  { id: 'cpp', label: 'C++ (GCC)', monaco: 'cpp', judge0Id: 54 },
] as const;

export const MIN_PROJECT_NOTE_LENGTH = 20;

export function countProjectsWithNotes(
  projects: Array<{ description?: string | null }>,
  minLength: number = MIN_PROJECT_NOTE_LENGTH,
): number {
  return projects.filter((p) => (p.description?.trim().length ?? 0) >= minLength).length;
}

export interface ApplicantProfileCompletionInput {
  fullName?: string | null;
  phone?: string | null;
  summary?: string | null;
  discipline?: string | null;
  college?: string | null;
  resumeFilename?: string | null;
  educationCount: number;
  skillsCount: number;
  projectsCount: number;
  projectsWithDescriptionCount?: number;
  githubConnected: boolean;
}

export function getApplicantProfileMissingFields(profile: ApplicantProfileCompletionInput): {
  completion: number;
  isComplete: boolean;
  missingFields: string[];
} {
  const validProjectCount =
    profile.projectsWithDescriptionCount !== undefined
      ? profile.projectsWithDescriptionCount
      : profile.projectsCount;

  const checks: { label: string; passed: boolean }[] = [
    { label: 'Full name', passed: Boolean(profile.fullName?.trim()) },
    { label: 'Phone number', passed: Boolean(profile.phone?.trim()) },
    { label: 'Professional summary', passed: Boolean(profile.summary?.trim()) },
    { label: 'Engineering discipline', passed: Boolean(profile.discipline?.trim()) },
    { label: 'College or education entry', passed: Boolean(profile.college?.trim()) || profile.educationCount > 0 },
    { label: 'At least one skill', passed: profile.skillsCount > 0 },
    {
      label: `At least one project with a brief note on what you worked on (${MIN_PROJECT_NOTE_LENGTH}+ chars)`,
      passed: validProjectCount > 0,
    },
    { label: 'Uploaded resume (PDF or DOCX)', passed: Boolean(profile.resumeFilename) },
  ];
  const passedCount = checks.filter((c) => c.passed).length;
  const missingFields = checks.filter((c) => !c.passed).map((c) => c.label);
  const completion = Math.round((passedCount / checks.length) * 100);
  return {
    completion,
    isComplete: missingFields.length === 0,
    missingFields,
  };
}

export function calculateApplicantProfileCompletion(profile: ApplicantProfileCompletionInput): number {
  return getApplicantProfileMissingFields(profile).completion;
}
