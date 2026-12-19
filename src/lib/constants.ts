export const PIPELINE_STAGES = [
  { id: 'applied', label: 'Applied' },
  { id: 'screening', label: 'Screening' },
  { id: 'under_review', label: 'Under Review' },
  { id: 'shortlisted', label: 'Shortlisted' },
  { id: 'interview', label: 'Interview' },
  { id: 'selected', label: 'Selected' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'on_hold', label: 'On Hold' },
] as const;

export type PipelineStage = (typeof PIPELINE_STAGES)[number]['id'];

export const PIPELINE_STAGE_LABELS: Record<PipelineStage, string> = {
  applied: 'Applied',
  screening: 'Screening',
  under_review: 'Under Review',
  shortlisted: 'Shortlisted',
  interview: 'Interview',
  selected: 'Selected',
  rejected: 'Rejected',
  on_hold: 'On Hold',
};

export const WORKSPACE_ROLES = [
  'OWNER',
  'ADMIN',
  'RECRUITER',
  'HIRING_MANAGER',
  'REVIEWER',
] as const;

export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

export const ROLE_LABELS: Record<WorkspaceRole, string> = {
  OWNER: 'Workspace Owner',
  ADMIN: 'HR Administrator',
  RECRUITER: 'Recruiter',
  HIRING_MANAGER: 'Hiring Manager',
  REVIEWER: 'Reviewer',
};

export const ROLE_PERMISSIONS: Record<
  WorkspaceRole,
  {
    canManageWorkspace: boolean;
    canManageTeam: boolean;
    canManageJobs: boolean;
    canUploadResumes: boolean;
    canRunScreening: boolean;
    canChangePipeline: boolean;
    canAddNotes: boolean;
    canGenerateAds: boolean;
    canExportReports: boolean;
    canViewAuditLogs: boolean;
    canDeleteCandidates: boolean;
  }
> = {
  OWNER: {
    canManageWorkspace: true,
    canManageTeam: true,
    canManageJobs: true,
    canUploadResumes: true,
    canRunScreening: true,
    canChangePipeline: true,
    canAddNotes: true,
    canGenerateAds: true,
    canExportReports: true,
    canViewAuditLogs: true,
    canDeleteCandidates: true,
  },
  ADMIN: {
    canManageWorkspace: true,
    canManageTeam: true,
    canManageJobs: true,
    canUploadResumes: true,
    canRunScreening: true,
    canChangePipeline: true,
    canAddNotes: true,
    canGenerateAds: true,
    canExportReports: true,
    canViewAuditLogs: true,
    canDeleteCandidates: true,
  },
  RECRUITER: {
    canManageWorkspace: false,
    canManageTeam: false,
    canManageJobs: true,
    canUploadResumes: true,
    canRunScreening: true,
    canChangePipeline: true,
    canAddNotes: true,
    canGenerateAds: true,
    canExportReports: true,
    canViewAuditLogs: false,
    canDeleteCandidates: false,
  },
  HIRING_MANAGER: {
    canManageWorkspace: false,
    canManageTeam: false,
    canManageJobs: false,
    canUploadResumes: false,
    canRunScreening: false,
    canChangePipeline: true,
    canAddNotes: true,
    canGenerateAds: false,
    canExportReports: false,
    canViewAuditLogs: false,
    canDeleteCandidates: false,
  },
  REVIEWER: {
    canManageWorkspace: false,
    canManageTeam: false,
    canManageJobs: false,
    canUploadResumes: false,
    canRunScreening: false,
    canChangePipeline: false,
    canAddNotes: true,
    canGenerateAds: false,
    canExportReports: false,
    canViewAuditLogs: false,
    canDeleteCandidates: false,
  },
};

export function hasPermission(
  role: WorkspaceRole,
  permission: keyof (typeof ROLE_PERMISSIONS)['OWNER'],
): boolean {
  return ROLE_PERMISSIONS[role]?.[permission] ?? false;
}
