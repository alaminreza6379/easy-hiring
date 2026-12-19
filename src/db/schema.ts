import {
  pgTable,
  uuid,
  text,
  timestamp,
  jsonb,
  boolean,
  integer,
  real,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';

export interface WorkspaceSettings {
  retentionDays: number;
  maxBatchSize: number;
  maxFileSizeMb: number;
  maxConcurrency: number;
  interviewQuestionCount: number;
  strongMatchThreshold: number;
  reviewMatchThreshold: number;
  preferredWorkflow: string;
  defaultCriteriaWeights: {
    requiredSkills: number;
    experience: number;
    responsibilities: number;
    preferredSkills: number;
    qualifications: number;
  };
}

export interface JobCriterion {
  id: string;
  name: string;
  category: 'required_skill' | 'preferred_skill' | 'experience' | 'responsibility' | 'certification' | 'other';
  description: string;
  essential: boolean;
  weight: number;
  requirementClass?: 'essential' | 'important' | 'trainable' | 'preferred' | 'transferable';
  rationale?: string;
}

export interface ResumeExperienceItem {
  company: string | null;
  title: string | null;
  dates: string | null;
  location: string | null;
  highlights: string[];
}

export interface ResumeEducationItem {
  institution: string | null;
  degree: string | null;
  field: string | null;
  dates: string | null;
}

export interface ParsedCandidateProfile {
  technicalSkills: string[];
  otherSkills: string[];
  experience: ResumeExperienceItem[];
  education: ResumeEducationItem[];
  certifications: string[];
  projects: { name: string; description: string; technologies: string[] }[];
  achievements: string[];
  totalYearsEstimate: number | null;
  missingFields: string[];
}

export interface ExtractedResumePage {
  page: number;
  text: string;
}

export interface CriterionEvaluationItem {
  criterionId: string;
  criterionName: string;
  criterionCategory: string;
  essential: boolean;
  weight: number;
  status: 'strong_evidence' | 'partial_evidence' | 'not_evidenced' | 'unclear';
  evidenceExcerpt: string | null;
  evidenceVerified: boolean;
  evidenceSource: string | null;
  explanation: string;
  uncertainty: string | null;
}

export interface CandidateEvaluationPayload {
  summary: string;
  criterionEvaluations: CriterionEvaluationItem[];
  strengths: string[];
  missingEvidence: string[];
  uncertainties: string[];
  recommendationExplanation: string;
  scoredWeightTotal: number;
  unclearWeightTotal: number;
  evidenceMatchScore: number;
  evidenceCoverage: number;
  recommendation:
    | 'strong_potential_match'
    | 'potential_match_review'
    | 'insufficient_evidence'
    | 'low_evidence_alignment';
}

export interface InterviewQuestionItem {
  id: string;
  category: 'technical' | 'role_specific' | 'behavioural' | 'verification';
  question: string;
  rationale: string;
  relatedCriterion: string;
}

export interface StructuredJobAd {
  jobTitle: string;
  openingParagraph: string;
  companyIntro: string;
  roleSummary: string;
  responsibilities: string[];
  requiredSkills: string[];
  preferredSkills: string[];
  experienceRequirements: string[];
  benefits: string[];
  applicationInstructions: string;
  equalOpportunityStatement: string;
}

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  fullName: text('full_name'),
  avatarUrl: text('avatar_url'),
  passwordHash: text('password_hash'),
  phone: text('phone'),
  emailVerified: boolean('email_verified').notNull().default(false),
  phoneVerified: boolean('phone_verified').notNull().default(false),
  primaryRole: text('primary_role').notNull().default('RECRUITER'), // APPLICANT | COMPANY_OWNER | RECRUITER | HIRING_MANAGER | ASSESSOR | PLATFORM_OPERATOR
  authProvider: text('auth_provider').notNull().default('firebase'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const workspaces = pgTable('workspaces', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  organizationType: text('organization_type').notNull().default('Company'),
  country: text('country').notNull().default('United States'),
  website: text('website'),
  industry: text('industry'),
  contactEmail: text('contact_email'),
  description: text('description'),
  teamSize: text('team_size'),
  accentColor: text('accent_color').notNull().default('#4169E1'),
  logoUrl: text('logo_url'),
  settings: jsonb('settings').$type<WorkspaceSettings>().notNull().default({
    retentionDays: 180,
    maxBatchSize: 20,
    maxFileSizeMb: 10,
    maxConcurrency: 2,
    interviewQuestionCount: 6,
    strongMatchThreshold: 75,
    reviewMatchThreshold: 50,
    preferredWorkflow: 'standard_ats',
    defaultCriteriaWeights: {
      requiredSkills: 40,
      experience: 25,
      responsibilities: 20,
      preferredSkills: 10,
      qualifications: 5,
    },
  }),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const workspaceMembers = pgTable(
  'workspace_members',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('RECRUITER'),
    status: text('status').notNull().default('active'),
    lastActiveAt: timestamp('last_active_at').defaultNow().notNull(),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('wm_workspace_user_idx').on(table.workspaceId, table.userId),
    index('wm_user_idx').on(table.userId),
  ],
);

export const workspaceInvitations = pgTable(
  'workspace_invitations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    invitedEmail: text('invited_email').notNull(),
    role: text('role').notNull().default('RECRUITER'),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    acceptedAt: timestamp('accepted_at'),
    acceptedBy: uuid('accepted_by').references(() => users.id, { onDelete: 'set null' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('wi_workspace_idx').on(table.workspaceId)],
);

export const jobs = pgTable(
  'jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    department: text('department').notNull().default('Engineering'),
    employmentType: text('employment_type').notNull().default('Full-time'),
    workArrangement: text('work_arrangement').notNull().default('Hybrid'),
    location: text('location').notNull().default('Remote'),
    seniority: text('seniority').notNull().default('Senior'),
    hiringManagerId: uuid('hiring_manager_id').references(() => users.id, { onDelete: 'set null' }),
    description: text('description').notNull(),
    responsibilities: text('responsibilities').notNull().default(''),
    requiredSkills: jsonb('required_skills').$type<string[]>().notNull().default([]),
    preferredSkills: jsonb('preferred_skills').$type<string[]>().notNull().default([]),
    experienceRange: text('experience_range').default(''),
    salaryRange: text('salary_range').default(''),
    benefits: text('benefits').default(''),
    criteria: jsonb('criteria').$type<JobCriterion[]>().notNull().default([]),
    status: text('status').notNull().default('active'),
    isPublic: boolean('is_public').notNull().default(false),
    discipline: text('discipline').notNull().default('Software Engineering'),
    applicationDeadline: timestamp('application_deadline'),
    assessmentTemplateId: uuid('assessment_template_id'),
    practicalChallengeId: uuid('practical_challenge_id'),
    minEducation: text('min_education').default(''),
    eligibilityNotes: text('eligibility_notes').default(''),
    isDemo: boolean('is_demo').notNull().default(false),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('jobs_workspace_idx').on(table.workspaceId),
    index('jobs_status_idx').on(table.status),
    index('jobs_created_idx').on(table.createdAt),
    index('jobs_public_idx').on(table.isPublic),
    index('jobs_discipline_idx').on(table.discipline),
  ],
);

export const candidates = pgTable(
  'candidates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    fullName: text('full_name').notNull(),
    email: text('email'),
    phone: text('phone'),
    location: text('location'),
    professionalSummary: text('professional_summary'),
    parsedProfile: jsonb('parsed_profile').$type<ParsedCandidateProfile>().notNull().default({
      technicalSkills: [],
      otherSkills: [],
      experience: [],
      education: [],
      certifications: [],
      projects: [],
      achievements: [],
      totalYearsEstimate: null,
      missingFields: [],
    }),
    resumeStoragePath: text('resume_storage_path'),
    originalFilename: text('original_filename').notNull(),
    resumeMimeType: text('resume_mime_type').notNull().default('application/pdf'),
    resumeSizeBytes: integer('resume_size_bytes').notNull().default(0),
    resumeHash: text('resume_hash').notNull(),
    pageCount: integer('page_count').notNull().default(1),
    parsingStatus: text('parsing_status').notNull().default('pending'),
    parsingError: text('parsing_error'),
    extractedText: text('extracted_text'),
    extractedPages: jsonb('extracted_pages').$type<ExtractedResumePage[]>().notNull().default([]),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    isDemo: boolean('is_demo').notNull().default(false),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('candidates_workspace_idx').on(table.workspaceId),
    index('candidates_hash_idx').on(table.resumeHash),
    index('candidates_name_idx').on(table.fullName),
  ],
);

export const jobCandidates = pgTable(
  'job_candidates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: uuid('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    candidateId: uuid('candidate_id')
      .references(() => candidates.id, { onDelete: 'cascade' })
      .notNull(),
    pipelineStatus: text('pipeline_status').notNull().default('applied'),
    evidenceMatchScore: real('evidence_match_score'),
    evidenceCoverage: real('evidence_coverage'),
    recommendation: text('recommendation'),
    screeningStatus: text('screening_status').notNull().default('pending'),
    screeningError: text('screening_error'),
    aiSummary: text('ai_summary'),
    relevantExperienceYears: real('relevant_experience_years'),
    assignedRecruiterId: uuid('assigned_recruiter_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    interviewQuestions: jsonb('interview_questions').$type<InterviewQuestionItem[]>().notNull().default([]),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('jc_job_candidate_idx').on(table.jobId, table.candidateId),
    index('jc_workspace_idx').on(table.workspaceId),
    index('jc_job_idx').on(table.jobId),
    index('jc_pipeline_idx').on(table.pipelineStatus),
    index('jc_screening_idx').on(table.screeningStatus),
  ],
);

export const screeningRuns = pgTable(
  'screening_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: uuid('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('pending'),
    totalCandidates: integer('total_candidates').notNull().default(0),
    completedCandidates: integer('completed_candidates').notNull().default(0),
    failedCandidates: integer('failed_candidates').notNull().default(0),
    modelIdentifier: text('model_identifier').notNull().default('gemini-helium'),
    startedBy: uuid('started_by').references(() => users.id, { onDelete: 'set null' }),
    startedAt: timestamp('started_at').defaultNow().notNull(),
    completedAt: timestamp('completed_at'),
  },
  (table) => [
    index('sr_workspace_idx').on(table.workspaceId),
    index('sr_job_idx').on(table.jobId),
  ],
);

export const candidateEvaluations = pgTable(
  'candidate_evaluations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    jobCandidateId: uuid('job_candidate_id')
      .references(() => jobCandidates.id, { onDelete: 'cascade' })
      .notNull(),
    screeningRunId: uuid('screening_run_id').references(() => screeningRuns.id, {
      onDelete: 'set null',
    }),
    modelIdentifier: text('model_identifier').notNull(),
    evaluation: jsonb('evaluation').$type<CandidateEvaluationPayload>().notNull(),
    evidenceMatchScore: real('evidence_match_score').notNull(),
    evidenceCoverage: real('evidence_coverage').notNull(),
    recommendation: text('recommendation').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('ce_workspace_idx').on(table.workspaceId),
    index('ce_jc_idx').on(table.jobCandidateId),
  ],
);

export const candidateNotes = pgTable(
  'candidate_notes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    jobCandidateId: uuid('job_candidate_id')
      .references(() => jobCandidates.id, { onDelete: 'cascade' })
      .notNull(),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    noteType: text('note_type').notNull().default('note'),
    content: text('content').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('cn_workspace_idx').on(table.workspaceId),
    index('cn_jc_idx').on(table.jobCandidateId),
  ],
);

export const pipelineEvents = pgTable(
  'pipeline_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    jobCandidateId: uuid('job_candidate_id')
      .references(() => jobCandidates.id, { onDelete: 'cascade' })
      .notNull(),
    previousStatus: text('previous_status'),
    newStatus: text('new_status').notNull(),
    changedBy: uuid('changed_by').references(() => users.id, { onDelete: 'set null' }),
    reason: text('reason'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('pe_workspace_idx').on(table.workspaceId),
    index('pe_jc_idx').on(table.jobCandidateId),
  ],
);

export const jobAdvertisements = pgTable(
  'job_advertisements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    content: text('content').notNull(),
    structuredAd: jsonb('structured_ad').$type<StructuredJobAd>(),
    style: text('style').notNull().default('corporate'),
    status: text('status').notNull().default('draft'),
    missingInfoWarnings: jsonb('missing_info_warnings').$type<string[]>().notNull().default([]),
    generatedBy: uuid('generated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('ja_workspace_idx').on(table.workspaceId)],
);

export const platformCatalog = pgTable(
  'platform_catalog',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    officialUrl: text('official_url').notNull(),
    description: text('description').notNull().default(''),
    supportedMarkets: jsonb('supported_markets').$type<string[]>().notNull().default([]),
    supportedCategories: jsonb('supported_categories').$type<string[]>().notNull().default([]),
    seniorityLevels: jsonb('seniority_levels').$type<string[]>().notNull().default([]),
    companyTypes: jsonb('company_types').$type<string[]>().notNull().default([]),
    suggestedFormat: text('suggested_format').notNull().default('Full structured job post'),
    audienceDescription: text('audience_description').notNull().default(''),
    integrationStatus: text('integration_status').notNull().default('recommendation_only'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('pc_workspace_idx').on(table.workspaceId)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    eventType: text('event_type').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('al_workspace_idx').on(table.workspaceId),
    index('al_created_idx').on(table.createdAt),
  ],
);

// =========================================================================
// EASYHIRING ECOSYSTEM EXTENSION TABLES
// =========================================================================

export interface TestCaseItem {
  id: string;
  input: string;
  expectedOutput: string;
  description?: string;
}

export interface QuestionOption {
  id: string;
  label: string;
}

export interface QuestionSelectionRule {
  slotIndex: number;
  label: string;
  durationSeconds: number;
  subjects: string[];
  difficulties: string[];
  questionTypes: string[];
}

export interface StarterProjectFile {
  path: string;
  language: string;
  content: string;
}

export interface PracticalRubricScores {
  correctness: number; // max 25
  designAndArchitecture: number; // max 20
  codeQuality: number; // max 15
  problemSolving: number; // max 15
  testing: number; // max 10
  edgeCases: number; // max 10
  explanationClarity: number; // max 5
}

export const otpVerifications = pgTable(
  'otp_verifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    target: text('target').notNull(), // normalized email or phone
    channel: text('channel').notNull(), // email | sms
    purpose: text('purpose').notNull(), // company_register | applicant_email | applicant_phone | password_reset
    codeHash: text('code_hash').notNull(),
    salt: text('salt').notNull(),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    expiresAt: timestamp('expires_at').notNull(),
    consumedAt: timestamp('consumed_at'),
    deliveryStatus: text('delivery_status').notNull().default('pending'), // sent | demo_mode | failed
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('otp_target_purpose_idx').on(table.target, table.purpose),
    index('otp_expires_idx').on(table.expiresAt),
  ],
);

export const companyProfiles = pgTable(
  'company_profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    legalName: text('legal_name').notNull(),
    website: text('website').notNull(),
    corporateEmail: text('corporate_email').notNull(),
    emailDomain: text('email_domain').notNull(),
    domainMatchesWebsite: boolean('domain_matches_website').notNull().default(false),
    contactName: text('contact_name').notNull(),
    designation: text('designation').notNull(),
    country: text('country').notNull(),
    industry: text('industry').notNull(),
    companySize: text('company_size').notNull(),
    contactPhone: text('contact_phone').notNull(),
    logoUrl: text('logo_url'),
    businessRegInfo: text('business_reg_info'),
    verificationStatus: text('verification_status').notNull().default('pending_email_verification'),
    // pending_email_verification | pending_domain_verification | pending_review | verified | suspended
    emailVerifiedAt: timestamp('email_verified_at'),
    dnsTxtToken: text('dns_txt_token'),
    domainVerifiedAt: timestamp('domain_verified_at'),
    verifiedAt: timestamp('verified_at'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('cp_email_domain_idx').on(table.emailDomain),
    index('cp_status_idx').on(table.verificationStatus),
  ],
);

export const companyVerificationRecords = pgTable(
  'company_verification_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    companyProfileId: uuid('company_profile_id')
      .references(() => companyProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    method: text('method').notNull(), // email_otp | dns_txt | operator_review | demo_verification
    status: text('status').notNull(), // pending | passed | failed
    details: text('details'),
    checkedAt: timestamp('checked_at').defaultNow().notNull(),
  },
  (table) => [index('cvr_company_idx').on(table.companyProfileId)],
);

export const applicantProfiles = pgTable(
  'applicant_profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    fullName: text('full_name').notNull(),
    email: text('email').notNull(),
    phone: text('phone'),
    country: text('country').default(''),
    city: text('city').default(''),
    headline: text('headline').default(''),
    summary: text('summary').default(''),
    educationLevel: text('education_level').default('Undergraduate'),
    college: text('college').default(''),
    discipline: text('discipline').notNull().default('Software Engineering'),
    graduationYear: integer('graduation_year'),
    currentAcademicYear: text('current_academic_year').default(''),
    primaryInterests: jsonb('primary_interests').$type<string[]>().notNull().default([]),
    certifications: jsonb('certifications').$type<{ name: string; issuer: string; year?: string; url?: string }[]>().notNull().default([]),
    experiences: jsonb('experiences').$type<ResumeExperienceItem[]>().notNull().default([]),
    resumeStoragePath: text('resume_storage_path'),
    resumeFilename: text('resume_filename'),
    resumeMimeType: text('resume_mime_type'),
    resumeSizeBytes: integer('resume_size_bytes'),
    resumeExtractedText: text('resume_extracted_text'),
    resumeParsedProfile: jsonb('resume_parsed_profile').$type<ParsedCandidateProfile>(),
    linkedinUrl: text('linkedin_url'),
    portfolioUrl: text('portfolio_url'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('ap_discipline_idx').on(table.discipline),
    index('ap_email_idx').on(table.email),
  ],
);

export const applicantEducation = pgTable(
  'applicant_education',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    applicantId: uuid('applicant_id')
      .references(() => applicantProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    institution: text('institution').notNull(),
    discipline: text('discipline').notNull(),
    degree: text('degree').notNull(),
    yearOfStudy: text('year_of_study').default(''),
    graduationYear: integer('graduation_year'),
    overallScore: text('overall_score').default(''),
    scoreType: text('score_type').default('CGPA / 10'),
    semesterGrades: jsonb('semester_grades').$type<{ semester: string; score: string }[]>().notNull().default([]),
    relevantSubjects: jsonb('relevant_subjects').$type<string[]>().notNull().default([]),
    academicProjects: text('academic_projects').default(''),
    verified: boolean('verified').notNull().default(false), // self-reported unless checked
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('ae_applicant_idx').on(table.applicantId)],
);

export const applicantSkills = pgTable(
  'applicant_skills',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    applicantId: uuid('applicant_id')
      .references(() => applicantProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    skillName: text('skill_name').notNull(),
    proficiency: text('proficiency').notNull().default('Intermediate'), // Beginner | Intermediate | Advanced
    category: text('category').notNull().default('Technical'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('as_applicant_idx').on(table.applicantId)],
);

export const applicantProjects = pgTable(
  'applicant_projects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    applicantId: uuid('applicant_id')
      .references(() => applicantProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    technologies: jsonb('technologies').$type<string[]>().notNull().default([]),
    repoUrl: text('repo_url'),
    liveUrl: text('live_url'),
    roleSummary: text('role_summary'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('apr_applicant_idx').on(table.applicantId)],
);

export const applicantGithubConnections = pgTable(
  'applicant_github_connections',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    applicantId: uuid('applicant_id')
      .references(() => applicantProfiles.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    githubUsername: text('github_username').notNull(),
    profileUrl: text('profile_url').notNull(),
    avatarUrl: text('avatar_url'),
    bio: text('bio'),
    publicReposCount: integer('public_repos_count').notNull().default(0),
    followersCount: integer('followers_count').notNull().default(0),
    connectionMode: text('connection_mode').notNull().default('public_api'), // public_api | oauth
    aiPortfolioSummary: text('ai_portfolio_summary'),
    lastSyncedAt: timestamp('last_synced_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('agc_applicant_idx').on(table.applicantId)],
);

export const applicantGithubRepositories = pgTable(
  'applicant_github_repositories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    connectionId: uuid('connection_id')
      .references(() => applicantGithubConnections.id, { onDelete: 'cascade' })
      .notNull(),
    applicantId: uuid('applicant_id')
      .references(() => applicantProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    repoName: text('repo_name').notNull(),
    fullName: text('full_name').notNull(),
    description: text('description'),
    primaryLanguage: text('primary_language'),
    starsCount: integer('stars_count').notNull().default(0),
    forksCount: integer('forks_count').notNull().default(0),
    topics: jsonb('topics').$type<string[]>().notNull().default([]),
    repoUrl: text('repo_url').notNull(),
    selectedForPortfolio: boolean('selected_for_portfolio').notNull().default(false),
    pushedAt: timestamp('pushed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('agr_applicant_idx').on(table.applicantId)],
);

export const assessmentQuestions = pgTable(
  'assessment_questions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }), // null = system question
    isSystem: boolean('is_system').notNull().default(false),
    discipline: text('discipline').notNull(),
    subject: text('subject').notNull(),
    role: text('role').notNull().default('Software Engineer'),
    seniorityLevel: text('seniority_level').notNull().default('Mid-level'),
    questionType: text('question_type').notNull(), // mcq | multi_select | coding | debugging | technical_reasoning | engineering_calculation
    difficulty: text('difficulty').notNull(), // Beginner | Intermediate | Advanced
    questionTitle: text('question_title').notNull(),
    questionText: text('question_text').notNull(),
    inputFormat: text('input_format'),
    expectedOutput: text('expected_output'),
    options: jsonb('options').$type<QuestionOption[]>().notNull().default([]),
    correctAnswer: jsonb('correct_answer').$type<unknown>(),
    explanation: text('explanation').notNull(),
    starterCode: jsonb('starter_code').$type<Record<string, string>>().notNull().default({}),
    timeLimitSeconds: integer('time_limit_seconds').notNull().default(600),
    points: integer('points').notNull().default(100),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    programmingLanguage: text('programming_language'),
    publicTestCases: jsonb('public_test_cases').$type<TestCaseItem[]>().notNull().default([]),
    hiddenTestCases: jsonb('hidden_test_cases').$type<TestCaseItem[]>().notNull().default([]),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('aq_discipline_idx').on(table.discipline),
    index('aq_subject_idx').on(table.subject),
    index('aq_difficulty_idx').on(table.difficulty),
    index('aq_workspace_idx').on(table.workspaceId),
  ],
);

export const practicalChallengeTemplates = pgTable(
  'practical_challenge_templates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    isSystem: boolean('is_system').notNull().default(true),
    discipline: text('discipline').notNull(),
    role: text('role').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    requirements: jsonb('requirements').$type<string[]>().notNull().default([]),
    durationSeconds: integer('duration_seconds').notNull().default(5400), // 90 mins
    supportedLanguages: jsonb('supported_languages').$type<string[]>().notNull().default(['java', 'python', 'javascript', 'cpp']),
    defaultLanguage: text('default_language').notNull().default('java'),
    starterFiles: jsonb('starter_files').$type<StarterProjectFile[]>().notNull().default([]),
    evaluationCriteria: jsonb('evaluation_criteria').$type<{ name: string; maxPoints: number; description: string }[]>().notNull().default([]),
    submissionFormat: text('submission_format').notNull().default('code_workspace'), // code_workspace | structured_engineering
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('pct_discipline_idx').on(table.discipline)],
);

export const assessmentTemplates = pgTable(
  'assessment_templates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    isSystem: boolean('is_system').notNull().default(true),
    discipline: text('discipline').notNull(),
    role: text('role').notNull(),
    assessmentName: text('assessment_name').notNull(),
    description: text('description').notNull(),
    durationSeconds: integer('duration_seconds').notNull().default(1800), // 30 mins
    questionCount: integer('question_count').notNull().default(3),
    difficulty: text('difficulty').notNull().default('Intermediate'),
    programmingLanguages: jsonb('programming_languages').$type<string[]>().notNull().default(['java', 'python', 'javascript', 'cpp']),
    questionSelectionRules: jsonb('question_selection_rules').$type<QuestionSelectionRule[]>().notNull().default([]),
    practicalTaskTemplateId: uuid('practical_task_template_id').references(() => practicalChallengeTemplates.id, {
      onDelete: 'set null',
    }),
    maturityStatus: text('maturity_status').notNull().default('full'), // full | extensible_template
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('at_discipline_idx').on(table.discipline)],
);

export const jobApplications = pgTable(
  'job_applications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: uuid('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    applicantId: uuid('applicant_id')
      .references(() => applicantProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    jobCandidateId: uuid('job_candidate_id').references(() => jobCandidates.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('submitted'),
    // submitted | resume_review | assessment_pending | assessment_in_progress | assessment_completed | technical_review | interview | shortlisted | selected | rejected | withdrawn
    coverNote: text('cover_note').default(''),
    eligibilityConfirmed: boolean('eligibility_confirmed').notNull().default(true),
    statusHistory: jsonb('status_history').$type<{ status: string; at: string; note?: string }[]>().notNull().default([]),
    isDemo: boolean('is_demo').notNull().default(false),
    appliedAt: timestamp('applied_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('ja_job_applicant_unique_idx').on(table.jobId, table.applicantId),
    index('ja_workspace_app_idx').on(table.workspaceId),
    index('ja_applicant_idx').on(table.applicantId),
    index('ja_status_idx').on(table.status),
  ],
);

export const assessmentSessions = pgTable(
  'assessment_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    applicantId: uuid('applicant_id')
      .references(() => applicantProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
    applicationId: uuid('application_id').references(() => jobApplications.id, { onDelete: 'set null' }),
    templateId: uuid('template_id')
      .references(() => assessmentTemplates.id, { onDelete: 'cascade' })
      .notNull(),
    selectedQuestionIds: jsonb('selected_question_ids').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('in_progress'), // in_progress | submitted | expired
    cameraConsentAccepted: boolean('camera_consent_accepted').notNull().default(false),
    rulesAccepted: boolean('rules_accepted').notNull().default(false),
    startedAt: timestamp('started_at').defaultNow().notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    submittedAt: timestamp('submitted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('ases_applicant_idx').on(table.applicantId),
    index('ases_job_idx').on(table.jobId),
    index('ases_status_idx').on(table.status),
  ],
);

export const assessmentAnswers = pgTable(
  'assessment_answers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .references(() => assessmentSessions.id, { onDelete: 'cascade' })
      .notNull(),
    questionId: uuid('question_id')
      .references(() => assessmentQuestions.id, { onDelete: 'cascade' })
      .notNull(),
    answerValue: jsonb('answer_value').$type<unknown>(),
    language: text('language'),
    savedAt: timestamp('saved_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('aa_session_question_idx').on(table.sessionId, table.questionId)],
);

export const assessmentResults = pgTable(
  'assessment_results',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .references(() => assessmentSessions.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    applicantId: uuid('applicant_id')
      .references(() => applicantProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    totalScore: real('total_score').notNull().default(0),
    maxScore: real('max_score').notNull().default(100),
    percentage: real('percentage').notNull().default(0),
    questionBreakdown: jsonb('question_breakdown').$type<{
      questionId: string;
      title: string;
      questionType: string;
      subject: string;
      awardedPoints: number;
      maxPoints: number;
      status: string;
      explanation: string;
      needsHumanReview: boolean;
    }[]>().notNull().default([]),
    needsHumanReview: boolean('needs_human_review').notNull().default(false),
    evaluatedAt: timestamp('evaluated_at').defaultNow().notNull(),
  },
  (table) => [
    index('ar_applicant_idx').on(table.applicantId),
    index('ar_workspace_idx').on(table.workspaceId),
  ],
);

export const assessmentIntegrityEvents = pgTable(
  'assessment_integrity_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assessmentSessionId: uuid('assessment_session_id')
      .references(() => assessmentSessions.id, { onDelete: 'cascade' })
      .notNull(),
    eventType: text('event_type').notNull(),
    // assessment_started | fullscreen_entered | fullscreen_exited | tab_hidden | tab_visible | camera_interrupted | camera_restored | assessment_submitted
    timestamp: timestamp('timestamp').defaultNow().notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  },
  (table) => [index('aie_session_idx').on(table.assessmentSessionId)],
);

export const practicalChallengeSubmissions = pgTable(
  'practical_challenge_submissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    applicantId: uuid('applicant_id')
      .references(() => applicantProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
    applicationId: uuid('application_id').references(() => jobApplications.id, { onDelete: 'set null' }),
    challengeTemplateId: uuid('challenge_template_id')
      .references(() => practicalChallengeTemplates.id, { onDelete: 'cascade' })
      .notNull(),
    selectedLanguage: text('selected_language').notNull().default('java'),
    files: jsonb('files').$type<StarterProjectFile[]>().notNull().default([]),
    readmeContent: text('readme_content').default(''),
    designExplanation: text('design_explanation').default(''),
    gitRepoUrl: text('git_repo_url'),
    lastExecutionOutput: text('last_execution_output'),
    status: text('status').notNull().default('in_progress'), // in_progress | submitted | reviewed
    startedAt: timestamp('started_at').defaultNow().notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    submittedAt: timestamp('submitted_at'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('pcs_applicant_idx').on(table.applicantId),
    index('pcs_workspace_idx').on(table.workspaceId),
  ],
);

export const practicalChallengeReviews = pgTable(
  'practical_challenge_reviews',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    submissionId: uuid('submission_id')
      .references(() => practicalChallengeSubmissions.id, { onDelete: 'cascade' })
      .notNull(),
    reviewerId: uuid('reviewer_id').references(() => users.id, { onDelete: 'set null' }),
    rubricScores: jsonb('rubric_scores').$type<PracticalRubricScores>().notNull(),
    totalScore: real('total_score').notNull(),
    feedback: text('feedback').notNull(),
    aiSummary: text('ai_summary'),
    reviewedAt: timestamp('reviewed_at').defaultNow().notNull(),
  },
  (table) => [index('pcr_submission_idx').on(table.submissionId)],
);

export const applicantNotifications = pgTable(
  'applicant_notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    applicantId: uuid('applicant_id')
      .references(() => applicantProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    linkUrl: text('link_url'),
    read: boolean('read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('an_applicant_idx').on(table.applicantId)],
);

export const companyNotifications = pgTable(
  'company_notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    linkUrl: text('link_url'),
    read: boolean('read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('cn_company_ws_idx').on(table.workspaceId)],
);

// ============================================================
// ADVANCED TALENT INTELLIGENCE ENGINE
// ============================================================

export type CodeFindingCategory =
  | 'strengths'
  | 'improvement_opportunities'
  | 'architecture'
  | 'problem_solving'
  | 'testing'
  | 'reliability'
  | 'security'
  | 'maintainability';

export type CodeConfidenceLevel = 'high' | 'medium' | 'low';
export type IntelligenceFactType =
  | 'observed_fact'
  | 'machine_interpretation'
  | 'unverified_inference';

export interface CodeDimensionAssessment {
  dimension: string;
  status: 'strong' | 'moderate' | 'needs_improvement' | 'insufficient_evidence';
  summary: string;
  observedSignals: string[];
  factType: IntelligenceFactType;
}

export interface CodeEvidenceFinding {
  id: string;
  category: CodeFindingCategory;
  kind: 'strength' | 'improvement' | 'observation';
  repoName: string;
  filePath: string;
  lineRange: string;
  snippet: string;
  observedImplementation: string;
  whyGoodOrProblematic: string;
  engineeringPrinciple: string;
  suggestedImprovement: string;
  confidence: CodeConfidenceLevel;
  factType: IntelligenceFactType;
  sourceVerified: boolean;
}

export interface ExposedSecretWarning {
  filePath: string;
  lineNumber: number;
  ruleName: string;
  actionTaken: 'redacted_before_storage_and_ai';
}

export interface SpringBootInspection {
  detected: boolean;
  classAndInterfaceDesign: string[];
  dependencyInjection: string[];
  layerSeparation: string[];
  restApiDesign: string[];
  entityAndDtoDesign: string[];
  databaseRelationships: string[];
  transactionManagement: string[];
  exceptionHandling: string[];
  validationSignals: string[];
  testingSignals: string[];
  solidObservations: string[];
}

export interface StaticCodeMetrics {
  languages: { language: string; fileCount: number }[];
  analyzedFileCount: number;
  skippedFileCount: number;
  totalAnalyzedBytes: number;
  testFileCount: number;
  sourceFileCount: number;
  duplicateBlockCount: number;
  readmePresent: boolean;
  ciConfigPresent: boolean;
  complexitySignals: string[];
  errorHandlingSignals: string[];
  securityPatternSignals: string[];
  nonTalentDisclaimer: string;
  springBoot: SpringBootInspection;
}

export interface CodeUnderstandingQuestion {
  id: string;
  type: 'architectural' | 'implementation_choice' | 'edge_case' | 'load_failure' | 'debugging' | 'refactoring' | 'testing' | 'alternatives';
  repoName: string;
  filePath: string;
  lineRange: string;
  codeExcerpt: string;
  question: string;
  whatToLookFor: string;
}

export interface CodeUnderstandingEvaluation {
  overallUnderstanding: 'strong_demonstrated' | 'developing_understanding' | 'partial_evidence' | 'needs_followup';
  summary: string;
  humanReviewNote: string;
  questionAssessments: {
    questionId: string;
    understandingLevel: 'strong' | 'moderate' | 'limited' | 'unanswered';
    feedback: string;
    verifiedConcepts: string[];
    missingConcepts: string[];
  }[];
}

export interface TalentEvidenceSource {
  type: 'job_requirement' | 'resume' | 'code_repo' | 'practical_challenge' | 'assessment' | 'code_understanding' | 'recruiter_note';
  label: string;
  refId: string;
  excerpt: string;
  route?: string;
}

export interface HiddenStrengthItem {
  id: string;
  strength: string;
  supportingEvidence: string;
  whereFound: string;
  whyItMatters: string;
  confidence: CodeConfidenceLevel;
  followUpQuestion: string;
  factType: IntelligenceFactType;
}

export interface RecruitmentAuditPayload {
  summary: string;
  metrics: {
    totalJobs: number;
    totalCandidates: number;
    screenedCandidates: number;
    shortlistedCandidates: number;
    interviewCandidates: number;
    rejectedCandidates: number;
    screeningToInterviewRate: number;
    dropOffRate: number;
    avgDaysInPipeline: number;
    practicalTestsStarted: number;
    practicalTestsSubmitted: number;
    assessmentSessionsTotal: number;
    assessmentSessionsCompleted: number;
    reviewerCount: number;
    noteCount: number;
    stageCounts: Record<string, number>;
    stalledCandidatesCount: number;
  };
  jdQualityFindings: { jobTitle: string; assessment: string; recommendation: string }[];
  qualificationAudit: { item: string; classification: 'required' | 'potentially_unnecessary' | 'needs_clarification'; reasoning: string }[];
  consistencySignals: { area: string; observation: string; action: string }[];
  bottlenecksAndDropOff: { stage: string; issue: string; suggestedAction: string }[];
  practicalTestingAssessment: string;
  rubricAlignmentNotes: string[];
  fairnessSignalsForHumanReview: { signal: string; explanation: string; humanAction: string }[];
  disclaimer: string;
}

export const codeSubmissions = pgTable(
  'code_submissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
    jobCandidateId: uuid('job_candidate_id').references(() => jobCandidates.id, { onDelete: 'set null' }),
    applicantId: uuid('applicant_id').references(() => applicantProfiles.id, { onDelete: 'set null' }),
    submittedByUserId: uuid('submitted_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    sourceType: text('source_type').notNull(), // github_oauth | github_public_url | zip_upload | practical_challenge
    repoName: text('repo_name').notNull(),
    repoUrl: text('repo_url'),
    defaultBranch: text('default_branch'),
    primaryLanguage: text('primary_language'),
    detectedFrameworks: jsonb('detected_frameworks').$type<string[]>().notNull().default([]),
    isPrivateAuthorized: boolean('is_private_authorized').notNull().default(false),
    consentGranted: boolean('consent_granted').notNull().default(true),
    retentionUntil: timestamp('retention_until'),
    fileCount: integer('file_count').notNull().default(0),
    skippedFilesCount: integer('skipped_files_count').notNull().default(0),
    totalBytes: integer('total_bytes').notNull().default(0),
    secretsRedactedCount: integer('secrets_redacted_count').notNull().default(0),
    analysisStatus: text('analysis_status').notNull().default('pending'), // pending | analyzing | completed | failed
    errorMessage: text('error_message'),
    // Redacted file snapshot excerpts for source inspection (bounded, no secrets, no binaries)
    fileSnapshots: jsonb('file_snapshots').$type<{ path: string; language: string; content: string }[]>().notNull().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('cs_ws_idx').on(table.workspaceId),
    index('cs_jc_idx').on(table.jobCandidateId),
    index('cs_applicant_idx').on(table.applicantId),
  ],
);

export const codeIntelligenceReports = pgTable(
  'code_intelligence_reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    submissionId: uuid('submission_id')
      .references(() => codeSubmissions.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    summary: text('summary').notNull(),
    dimensions: jsonb('dimensions').$type<CodeDimensionAssessment[]>().notNull().default([]),
    findings: jsonb('findings').$type<CodeEvidenceFinding[]>().notNull().default([]),
    positiveSignals: jsonb('positive_signals').$type<string[]>().notNull().default([]),
    exposedSecrets: jsonb('exposed_secrets').$type<ExposedSecretWarning[]>().notNull().default([]),
    staticMetrics: jsonb('static_metrics').$type<StaticCodeMetrics>().notNull(),
    modelIdentifier: text('model_identifier').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('cir_ws_idx').on(table.workspaceId)],
);

export const talentEvidenceLinks = pgTable(
  'talent_evidence_links',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: uuid('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    jobCandidateId: uuid('job_candidate_id')
      .references(() => jobCandidates.id, { onDelete: 'cascade' })
      .notNull(),
    criterionId: text('criterion_id'),
    skillName: text('skill_name').notNull(),
    jobRequirement: text('job_requirement').notNull(),
    resumeClaim: text('resume_claim').notNull(),
    submittedWorkEvidence: text('submitted_work_evidence').notNull(),
    assessmentVerification: text('assessment_verification').notNull(),
    unverifiedGap: text('unverified_gap').notNull(),
    evidenceLevel: text('evidence_level').notNull(), // strong | moderate | limited | none
    sources: jsonb('sources').$type<TalentEvidenceSource[]>().notNull().default([]),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('tel_ws_idx').on(table.workspaceId),
    index('tel_jc_idx').on(table.jobCandidateId),
  ],
);

export const codeUnderstandingAssessments = pgTable(
  'code_understanding_assessments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    submissionId: uuid('submission_id')
      .references(() => codeSubmissions.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    jobCandidateId: uuid('job_candidate_id').references(() => jobCandidates.id, { onDelete: 'set null' }),
    applicantId: uuid('applicant_id').references(() => applicantProfiles.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    questions: jsonb('questions').$type<CodeUnderstandingQuestion[]>().notNull().default([]),
    candidateAnswers: jsonb('candidate_answers').$type<Record<string, string>>().notNull().default({}),
    evaluation: jsonb('evaluation').$type<CodeUnderstandingEvaluation | null>(),
    status: text('status').notNull().default('assigned'), // assigned | submitted | evaluated
    modelIdentifier: text('model_identifier').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    evaluatedAt: timestamp('evaluated_at'),
  },
  (table) => [
    index('cua_submission_idx').on(table.submissionId),
    index('cua_ws_idx').on(table.workspaceId),
    index('cua_applicant_idx').on(table.applicantId),
  ],
);

export const hiddenStrengthReports = pgTable(
  'hidden_strength_reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
    jobCandidateId: uuid('job_candidate_id')
      .references(() => jobCandidates.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull().default('Potential Strengths Beyond the Resume'),
    summary: text('summary').notNull(),
    strengths: jsonb('strengths').$type<HiddenStrengthItem[]>().notNull().default([]),
    modelIdentifier: text('model_identifier').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('hsr_ws_idx').on(table.workspaceId),
    index('hsr_jc_idx').on(table.jobCandidateId),
  ],
);

export const recruitmentAuditReports = pgTable(
  'recruitment_audit_reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
    generatedBy: uuid('generated_by').references(() => users.id, { onDelete: 'set null' }),
    report: jsonb('report').$type<RecruitmentAuditPayload>().notNull(),
    modelIdentifier: text('model_identifier').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('rar_ws_idx').on(table.workspaceId)],
);

// ============================================================
// TALENT-FIRST RECRUITMENT INTELLIGENCE TABLES
// ============================================================

export interface RecruiterBriefingPayload {
  whyDeservesAttention: string;
  whatTheyDoWell: string[];
  whatRemainsUnverified: string[];
  jobRelevantWeaknesses: string[];
  trainableAfterHire: string[];
  interviewQuestions: string[];
  validatingPracticalTask: string;
  disclaimer: string;
}

export const jobDimensionWeights = pgTable(
  'job_dimension_weights',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: uuid('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    weights: jsonb('weights').$type<Record<string, number>>().notNull(),
    requirementIssues: jsonb('requirement_issues')
      .$type<Array<{ severity: string; code: string; message: string; suggestion: string }>>()
      .notNull()
      .default([]),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('jdw_ws_idx').on(table.workspaceId)],
);

export const talentEvaluations = pgTable(
  'talent_evaluations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: uuid('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    jobCandidateId: uuid('job_candidate_id')
      .references(() => jobCandidates.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    overallMatchScore: real('overall_match_score').notNull().default(0),
    evidenceConfidence: real('evidence_confidence').notNull().default(0),
    aiRecommendedTier: text('ai_recommended_tier').notNull().default('tier_5_insufficient'),
    effectiveTier: text('effective_tier').notNull().default('tier_5_insufficient'),
    humanOverrideTier: text('human_override_tier'),
    humanOverrideReason: text('human_override_reason'),
    humanOverrideBy: uuid('human_override_by').references(() => users.id, { onDelete: 'set null' }),
    humanOverrideAt: timestamp('human_override_at'),
    dimensionScores: jsonb('dimension_scores')
      .$type<Array<{ key: string; label: string; weight: number; score: number | null; evidenceOrigin: string; note: string }>>()
      .notNull()
      .default([]),
    demonstratedStrengths: jsonb('demonstrated_strengths').$type<string[]>().notNull().default([]),
    skillGaps: jsonb('skill_gaps').$type<string[]>().notNull().default([]),
    unverifiedRequirements: jsonb('unverified_requirements').$type<string[]>().notNull().default([]),
    strengthsBeyondJd: jsonb('strengths_beyond_jd').$type<string[]>().notNull().default([]),
    nextAction: jsonb('next_action')
      .$type<{ action: string; label: string; rationale: string; skipExtraAssessmentNote?: string }>()
      .notNull(),
    journeyStages: jsonb('journey_stages')
      .$type<Array<{ key: string; label: string; status: string; summary: string }>>()
      .notNull()
      .default([]),
    contradictions: jsonb('contradictions')
      .$type<Array<{ area: string; observation: string; guidance: string }>>()
      .notNull()
      .default([]),
    crossRoleSuggestions: jsonb('cross_role_suggestions')
      .$type<Array<{ jobId: string; jobTitle: string; department: string; fitScore: number; matchedEvidence: string[]; rationale: string; consentNote: string }>>()
      .notNull()
      .default([]),
    recruiterBriefing: jsonb('recruiter_briefing').$type<RecruiterBriefingPayload | null>(),
    modelIdentifier: text('model_identifier'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('te_ws_idx').on(table.workspaceId),
    index('te_job_idx').on(table.jobId),
    index('te_tier_idx').on(table.effectiveTier),
  ],
);

export const talentDecisionAudit = pgTable(
  'talent_decision_audit',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
    jobCandidateId: uuid('job_candidate_id').references(() => jobCandidates.id, { onDelete: 'set null' }),
    actorType: text('actor_type').notNull(), // 'ai' | 'human'
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    eventType: text('event_type').notNull(),
    // ai_evaluated | ai_briefing_generated | ai_requirements_classified | human_tier_override | human_next_action_override | human_requirements_updated | human_weights_updated
    previousValue: jsonb('previous_value').$type<Record<string, unknown> | null>(),
    newValue: jsonb('new_value').$type<Record<string, unknown> | null>(),
    reason: text('reason'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('tda_ws_idx').on(table.workspaceId),
    index('tda_jc_idx').on(table.jobCandidateId),
    index('tda_created_idx').on(table.createdAt),
  ],
);



