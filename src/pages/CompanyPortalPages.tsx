import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BadgeCheck,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Code2,
  ExternalLink,
  Globe,
  Info,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AppLayout } from '../components/layout/AppLayout';
import {
  Button,
  Card,
  EmptyState,
  SkeletonRows,
  StatCard,
  StatusText,
  formatDate,
  formatDateTime,
} from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';
import {
  APPLICATION_STATUS_LABELS,
  APPLICATION_STATUS_ORDER,
  COMPANY_VERIFICATION_LABELS,
  ENGINEERING_DISCIPLINES,
  PRACTICAL_RUBRIC_CATEGORIES,
} from '../lib/ecosystem';

interface CompanyProfile {
  id: string;
  companyName: string;
  corporateDomain: string;
  website: string;
  verificationStatus: string;
  domainMatchVerified: boolean;
  dnsTxtToken: string | null;
  dnsVerifiedAt: string | null;
  industry: string | null;
}

interface CompanyDashboardData {
  companyProfile: CompanyProfile | null;
  verificationHistory: Array<{
    id: string;
    verificationType: string;
    status: string;
    notes: string | null;
    checkedAt: string;
  }>;
  jobs: Array<{
    id: string;
    title: string;
    department: string;
    discipline: string;
    status: string;
    isPublic: boolean;
    assessmentTemplateId: string | null;
    practicalChallengeId: string | null;
    createdAt: string;
  }>;
  notifications: Array<{
    id: string;
    title: string;
    message: string;
    createdAt: string;
    readAt: string | null;
  }>;
  kpis: {
    activeJobs: number;
    publicJobs: number;
    totalApplications: number;
    assessmentsPending: number;
    assessmentsCompleted: number;
    practicalChallengesPending: number;
    shortlisted: number;
    interviewsScheduled: number;
  };
}

function verificationTone(status: string | undefined): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'verified') return 'success';
  if (status === 'suspended') return 'danger';
  if (status === 'pending_review' || status === 'pending_domain_verification' || status === 'pending_email_verification') {
    return 'warning';
  }
  return 'neutral';
}

export function CompanyDashboardPage() {
  const { apiFetch, toast } = useAuth();
  const [data, setData] = useState<CompanyDashboardData | null>(null);
  const [templates, setTemplates] = useState<Array<{ id: string; title: string; discipline: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [verifyingDns, setVerifyingDns] = useState(false);
  const [togglingJobId, setTogglingJobId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [dash, tpl] = await Promise.all([
        apiFetch<CompanyDashboardData>('/api/company/dashboard'),
        apiFetch<{ templates: Array<{ id: string; title: string; discipline: string }> }>(
          '/api/company/assessment-templates',
        ),
      ]);
      setData(dash);
      setTemplates(tpl.templates || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load company portal.', 'error');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleVerifyDomain = async () => {
    setVerifyingDns(true);
    try {
      const res = await apiFetch<{ verified: boolean; message: string }>('/api/auth/company/verify-domain', {
        method: 'POST',
      });
      toast(res.message, res.verified ? 'success' : 'info');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'DNS check failed.', 'error');
    } finally {
      setVerifyingDns(false);
    }
  };

  const handleTogglePublic = async (jobId: string, nextPublic: boolean, assessmentTemplateId?: string | null) => {
    setTogglingJobId(jobId);
    try {
      await apiFetch(`/api/company/jobs/${jobId}/publish`, {
        method: 'PATCH',
        body: JSON.stringify({
          isPublic: nextPublic,
          ...(assessmentTemplateId !== undefined ? { assessmentTemplateId } : {}),
        }),
      });
      toast(nextPublic ? 'Job published to the public directory.' : 'Job unpublished from public directory.', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update publishing status.', 'error');
    } finally {
      setTogglingJobId(null);
    }
  };

  const cp = data?.companyProfile ?? null;
  const isVerified = cp?.verificationStatus === 'verified';

  return (
    <AppLayout
      title="Company Portal"
      breadcrumbs={[{ label: 'Company Portal' }, { label: 'Overview' }]}
      actions={
        <div className="flex items-center gap-2">
          <Link to="/jobs">
            <Button variant="secondary" size="sm">
              <ExternalLink className="w-3.5 h-3.5" />
              Public Board
            </Button>
          </Link>
          <Link to="/app/jobs/new">
            <Button size="sm">
              <Plus className="w-3.5 h-3.5" />
              Create job
            </Button>
          </Link>
        </div>
      }
    >
      {loading ? (
        <SkeletonRows rows={6} />
      ) : (
        <div className="space-y-6">
          {/* Verification Status Card */}
          <Card className="p-6">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
              <div className="space-y-2 max-w-2xl">
                <div className="flex flex-wrap items-center gap-2.5">
                  {isVerified ? (
                    <BadgeCheck className="w-5 h-5 text-[#15966A]" />
                  ) : (
                    <ShieldAlert className="w-5 h-5 text-[#B87718]" />
                  )}
                  <h1 className="font-display text-lg font-semibold text-[#0F172A]">
                    {cp?.companyName || 'Company Profile Not Registered'}
                  </h1>
                  <StatusText
                    label={
                      cp
                        ? COMPANY_VERIFICATION_LABELS[cp.verificationStatus] || cp.verificationStatus
                        : 'Pending Setup'
                    }
                    tone={verificationTone(cp?.verificationStatus)}
                  />
                </div>
                <p className="text-sm text-[#475569]">
                  {cp ? (
                    <>
                      Corporate domain: <span className="font-mono text-[#0F172A]">{cp.corporateDomain}</span>
                      {' · '}Website:{' '}
                      <a
                        href={cp.website.startsWith('http') ? cp.website : `https://${cp.website}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#2563EB] hover:underline"
                      >
                        {cp.website}
                      </a>
                    </>
                  ) : (
                    'Workspace created via recruiter sign-in. Complete corporate registration at /company/register to enable public vacancy publishing and domain verification.'
                  )}
                </p>
                <p className="text-xs text-[#64748B] flex items-start gap-1.5">
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    Email OTP verification confirms inbox ownership only — it does not prove legal company
                    registration. Only accounts marked <strong>Verified</strong> can publish vacancies to the public
                    directory.
                  </span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {cp && !isVerified && (
                  <Button variant="secondary" size="sm" onClick={handleVerifyDomain} disabled={verifyingDns}>
                    <RefreshCw className={`w-3.5 h-3.5 ${verifyingDns ? 'animate-spin' : ''}`} />
                    {verifyingDns ? 'Checking DNS...' : 'Check DNS TXT'}
                  </Button>
                )}
                {!cp && (
                  <Link to="/company/register">
                    <Button variant="secondary" size="sm">
                      Register Corporate Profile
                    </Button>
                  </Link>
                )}
                <Link to="/app/dashboard">
                  <Button variant="ghost" size="sm">
                    Resume Screening Dashboard
                  </Button>
                </Link>
              </div>
            </div>

            {cp && !isVerified && cp.dnsTxtToken && (
              <div className="mt-4 pt-4 border-t border-[#E5E7EB] bg-[#F6F7F9] -mx-6 -mb-6 px-6 py-4 rounded-b-xl">
                <div className="text-xs font-semibold text-[#0F172A] mb-1">Optional DNS TXT domain check</div>
                <p className="text-xs text-[#475569] mb-2">
                  Add this TXT record to <span className="font-mono">{cp.corporateDomain}</span> to verify domain
                  control, then click <strong>Check DNS TXT</strong>.
                </p>
                <code className="block text-xs font-mono bg-white border border-[#E5E7EB] rounded-lg px-3 py-2 text-[#0F172A] break-all">
                  {cp.dnsTxtToken}
                </code>
              </div>
            )}
          </Card>

          {/* KPI Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <StatCard label="Active Jobs" value={data?.kpis.activeJobs ?? 0} />
            <StatCard label="Public Vacancies" value={data?.kpis.publicJobs ?? 0} />
            <StatCard label="Total Applications" value={data?.kpis.totalApplications ?? 0} />
            <StatCard label="Shortlisted" value={data?.kpis.shortlisted ?? 0} />
            <StatCard label="Assessments Pending" value={data?.kpis.assessmentsPending ?? 0} />
            <StatCard label="Assessments Completed" value={data?.kpis.assessmentsCompleted ?? 0} />
            <StatCard label="Practical Reviews Pending" value={data?.kpis.practicalChallengesPending ?? 0} />
            <StatCard label="Interviews Scheduled" value={data?.kpis.interviewsScheduled ?? 0} />
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            {/* Public Job Publishing Controls */}
            <Card className="xl:col-span-2 overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E5E7EB] flex items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#0F172A]">Public Vacancy Publishing</h2>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Control which jobs appear on the public EasyHiring directory and attach a screening template.
                  </p>
                </div>
                <Link to="/app/jobs" className="text-xs font-medium text-[#2563EB] hover:underline whitespace-nowrap">
                  Manage all jobs
                </Link>
              </div>

              {!data?.jobs.length ? (
                <div className="p-6">
                  <EmptyState
                    title="No jobs in this workspace yet"
                    description="Create a vacancy to screen uploaded resumes and optionally publish it for direct engineering applicants."
                    action={
                      <Link to="/app/jobs/new">
                        <Button size="sm">Create your first job</Button>
                      </Link>
                    }
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#F6F7F9] border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                        <th className="px-5 py-3">Role & Discipline</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Assessment Template</th>
                        <th className="px-5 py-3 text-right">Public Board</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB] text-sm">
                      {data.jobs.map((job) => (
                        <tr key={job.id} className="hover:bg-[#F8FAFC]">
                          <td className="px-5 py-3.5">
                            <Link
                              to={`/app/jobs/${job.id}`}
                              className="font-medium text-[#0F172A] hover:text-[#2563EB]"
                            >
                              {job.title}
                            </Link>
                            <div className="text-xs text-[#64748B]">{job.discipline || job.department}</div>
                          </td>
                          <td className="px-4 py-3.5">
                            <StatusText
                              label={job.status}
                              tone={job.status === 'active' ? 'success' : 'neutral'}
                            />
                          </td>
                          <td className="px-4 py-3.5">
                            <select
                              aria-label={`Assessment template for ${job.title}`}
                              value={job.assessmentTemplateId || ''}
                              onChange={(e) =>
                                void handleTogglePublic(job.id, job.isPublic, e.target.value || null)
                              }
                              className="text-xs border border-[#E5E7EB] rounded-lg px-2.5 py-1.5 bg-white text-[#0F172A] max-w-[200px]"
                            >
                              <option value="">None attached</option>
                              {templates.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.title}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <Button
                              variant={job.isPublic ? 'secondary' : 'primary'}
                              size="sm"
                              disabled={togglingJobId === job.id || (!isVerified && !job.isPublic)}
                              title={
                                !isVerified && !job.isPublic
                                  ? 'Only verified companies can publish public vacancies.'
                                  : undefined
                              }
                              onClick={() => void handleTogglePublic(job.id, !job.isPublic)}
                            >
                              <Globe className="w-3.5 h-3.5" />
                              {job.isPublic ? 'Unpublish' : 'Publish'}
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            {/* Notifications & Quick Links */}
            <div className="space-y-6">
              <Card className="p-5">
                <h2 className="font-display text-base font-semibold text-[#0F172A] mb-3">Quick Workflows</h2>
                <div className="space-y-2">
                  <Link
                    to="/company/applications"
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg border border-[#E5E7EB] hover:bg-[#F6F7F9] text-sm font-medium text-[#0F172A]"
                  >
                    <span>Review inbound applications</span>
                    <span className="font-mono text-xs text-[#64748B]">{data?.kpis.totalApplications ?? 0}</span>
                  </Link>
                  <Link
                    to="/company/assessments"
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg border border-[#E5E7EB] hover:bg-[#F6F7F9] text-sm font-medium text-[#0F172A]"
                  >
                    <span>Score practical submissions</span>
                    <span className="font-mono text-xs text-[#64748B]">
                      {data?.kpis.practicalChallengesPending ?? 0}
                    </span>
                  </Link>
                  <Link
                    to="/company/question-bank"
                    className="flex items-center justify-between px-3 py-2.5 rounded-lg border border-[#E5E7EB] hover:bg-[#F6F7F9] text-sm font-medium text-[#0F172A]"
                  >
                    <span>Browse 100-question bank</span>
                    <BookOpen className="w-4 h-4 text-[#64748B]" />
                  </Link>
                </div>
              </Card>

              <Card className="p-5">
                <h2 className="font-display text-base font-semibold text-[#0F172A] mb-3">Recent Activity</h2>
                {!data?.notifications.length ? (
                  <p className="text-xs text-[#64748B]">No recent portal notifications.</p>
                ) : (
                  <ul className="space-y-3">
                    {data.notifications.slice(0, 6).map((n) => (
                      <li key={n.id} className="border-b border-[#E5E7EB] last:border-b-0 pb-2.5 last:pb-0">
                        <div className="text-xs font-semibold text-[#0F172A]">{n.title}</div>
                        <p className="text-xs text-[#475569] mt-0.5">{n.message}</p>
                        <div className="text-[11px] text-[#94A3B8] mt-1">{formatDateTime(n.createdAt)}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}

interface CompanyApplicationRow {
  id: string;
  status: string;
  coverNote: string | null;
  appliedAt: string;
  updatedAt: string;
  jobCandidateId: string | null;
  jobId: string;
  jobTitle: string;
  discipline: string;
  applicantId: string;
  applicantName: string;
  applicantEmail: string;
  applicantCollege: string | null;
  applicantDiscipline: string | null;
  academicYear: string | null;
  resumeFilename: string | null;
  evidenceMatchScore: number | null;
  evidenceCoverage: number | null;
  recommendation: string | null;
  screeningStatus: string | null;
  aiSummary: string | null;
  projects: Array<{
    id: string;
    title: string;
    description: string;
    technologies: string[];
    repoUrl: string | null;
  }>;
}

const RECOMMENDATION_BADGE_LABELS: Record<string, { label: string; tone: 'success' | 'info' | 'warning' | 'neutral' }> = {
  strong_potential_match: { label: 'Strong match', tone: 'success' },
  potential_match_review: { label: 'Review match', tone: 'info' },
  insufficient_evidence: { label: 'Needs review', tone: 'warning' },
  low_evidence_alignment: { label: 'Low match (kept)', tone: 'neutral' },
};

export function CompanyApplicationsPage() {
  const { apiFetch, toast } = useAuth();
  const [applications, setApplications] = useState<CompanyApplicationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [ranking, setRanking] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ applications: CompanyApplicationRow[] }>('/api/company/applications');
      setApplications(res.applications || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not load applications.', 'error');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSyncAndRank = async () => {
    setRanking(true);
    try {
      const res = await apiFetch<{ total: number; screened: number; skipped: number; failed: number }>(
        '/api/company/applications/sync-and-rank',
        { method: 'POST', body: JSON.stringify({}) },
      );
      toast(
        `Ranked ${res.screened}/${res.total} applicant(s). All applicants remain visible (never auto-rejected).`,
        'success',
      );
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not run AI ranking.', 'error');
    } finally {
      setRanking(false);
    }
  };

  const handleStatusChange = async (id: string, nextStatus: string) => {
    setUpdatingId(id);
    try {
      await apiFetch(`/api/company/applications/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setApplications((prev) => prev.map((a) => (a.id === id ? { ...a, status: nextStatus } : a)));
      toast(`Application moved to ${APPLICATION_STATUS_LABELS[nextStatus] || nextStatus}.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to update status.', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const filtered = applications.filter((a) => {
    if (statusFilter && a.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        a.applicantName.toLowerCase().includes(q) ||
        a.applicantEmail.toLowerCase().includes(q) ||
        a.jobTitle.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <AppLayout
      title="Applications"
      breadcrumbs={[{ label: 'Company Portal', to: '/company/dashboard' }, { label: 'Applications' }]}
    >
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-semibold text-[#0F172A]">Inbound Applications</h1>
            <p className="text-sm text-[#64748B] mt-0.5">
              AI reviews every full resume and project note to rank best fit first. All applicants stay visible and are never automatically rejected.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={handleSyncAndRank} disabled={ranking || applications.length === 0}>
              <RefreshCw className={`w-3.5 h-3.5 ${ranking ? 'animate-spin' : ''}`} />
              {ranking ? 'Ranking...' : 'Rank All (AI)'}
            </Button>
            <div className="relative">
              <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search candidate or job..."
                className="pl-9 pr-3 py-2 text-sm border border-[#E5E7EB] rounded-lg bg-white text-[#0F172A] w-56 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB]"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="text-sm border border-[#E5E7EB] rounded-lg px-3 py-2 bg-white text-[#0F172A]"
            >
              <option value="">All statuses</option>
              {APPLICATION_STATUS_ORDER.map((s) => (
                <option key={s} value={s}>
                  {APPLICATION_STATUS_LABELS[s] || s}
                </option>
              ))}
            </select>
          </div>
        </div>

        <Card className="overflow-hidden">
          {loading ? (
            <div className="p-6">
              <SkeletonRows rows={5} />
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No applications match this view"
                description="Publish a verified vacancy on the public job board to start receiving direct applicant submissions."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F6F7F9] border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    <th className="px-4 py-3">Rank</th>
                    <th className="px-5 py-3">Applicant</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">AI Fit</th>
                    <th className="px-4 py-3">Projects</th>
                    <th className="px-4 py-3">Applied</th>
                    <th className="px-5 py-3">Stage (Human)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB] text-sm">
                  {filtered.map((app, index) => {
                    const recInfo = app.recommendation
                      ? RECOMMENDATION_BADGE_LABELS[app.recommendation] || {
                          label: app.recommendation,
                          tone: 'neutral' as const,
                        }
                      : null;
                    return (
                      <React.Fragment key={app.id}>
                        <tr className="hover:bg-[#F8FAFC]">
                          <td className="px-4 py-3.5 font-mono text-xs text-[#64748B] whitespace-nowrap">
                            #{index + 1}
                          </td>
                          <td className="px-5 py-3.5">
                            <button
                              type="button"
                              onClick={() => setExpandedId(expandedId === app.id ? null : app.id)}
                              className="text-left"
                            >
                              <div className="font-medium text-[#0F172A] hover:text-[#2563EB]">
                                {app.applicantName}
                              </div>
                              <div className="text-xs text-[#64748B]">{app.applicantEmail}</div>
                            </button>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="text-[#0F172A] font-medium">{app.jobTitle}</div>
                            <Link
                              to={`/app/jobs/${app.jobId}/screening`}
                              className="text-xs text-[#2563EB] hover:underline"
                            >
                              Open screening board →
                            </Link>
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            {typeof app.evidenceMatchScore === 'number' ? (
                              <div className="space-y-0.5">
                                <div className="font-mono text-xs font-semibold text-[#0F172A] tabular-nums">
                                  {app.evidenceMatchScore}% match
                                </div>
                                {recInfo && <StatusText label={recInfo.label} tone={recInfo.tone} />}
                              </div>
                            ) : (
                              <span className="text-xs text-[#64748B]">
                                {app.screeningStatus === 'processing' ? 'Screening...' : 'Pending AI rank'}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-[#475569] whitespace-nowrap">
                            {app.projects.length} project{app.projects.length === 1 ? '' : 's'}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-[#64748B] whitespace-nowrap">
                            {formatDate(app.appliedAt)}
                          </td>
                          <td className="px-5 py-3.5">
                            <select
                              aria-label={`Status for ${app.applicantName}`}
                              value={app.status}
                              disabled={updatingId === app.id}
                              onChange={(e) => void handleStatusChange(app.id, e.target.value)}
                              className="text-xs border border-[#E5E7EB] rounded-lg px-2.5 py-1.5 bg-white text-[#0F172A]"
                            >
                              {APPLICATION_STATUS_ORDER.map((s) => (
                                <option key={s} value={s}>
                                  {APPLICATION_STATUS_LABELS[s] || s}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                        {expandedId === app.id && (
                          <tr className="bg-[#F6F7F9]">
                            <td colSpan={7} className="px-5 py-4 text-xs text-[#334155] space-y-3">
                              {app.aiSummary && (
                                <div>
                                  <span className="font-semibold text-[#0F172A]">AI full-resume summary: </span>
                                  {app.aiSummary}
                                  {typeof app.evidenceCoverage === 'number' && (
                                    <span className="text-[#64748B]"> · Evidence coverage: {app.evidenceCoverage}%</span>
                                  )}
                                </div>
                              )}
                              <div>
                                <span className="font-semibold text-[#0F172A]">Projects & work notes: </span>
                                {app.projects.length === 0 ? (
                                  'No projects listed.'
                                ) : (
                                  <ul className="mt-1 space-y-1.5 list-disc pl-4">
                                    {app.projects.map((p) => (
                                      <li key={p.id}>
                                        <span className="font-semibold text-[#0F172A]">{p.title}:</span> {p.description}
                                        {p.technologies?.length ? (
                                          <span className="text-[#64748B]"> ({p.technologies.join(', ')})</span>
                                        ) : null}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                              <div>
                                <span className="font-semibold text-[#0F172A]">Applicant note: </span>
                                {app.coverNote?.trim() || 'No cover note provided.'}
                              </div>
                              {app.jobCandidateId && (
                                <div>
                                  <Link
                                    to={`/app/candidates/${app.jobCandidateId}`}
                                    className="font-semibold text-[#2563EB] hover:underline"
                                  >
                                    View full evidence report & resume →
                                  </Link>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </AppLayout>
  );
}

interface CompanyAssessmentPayload {
  results: Array<{
    id: string;
    sessionId: string;
    totalScore: number;
    maxScore: number;
    percentage: number;
    needsHumanReview: boolean;
    evaluatedAt: string;
    applicantName: string;
    applicantDiscipline: string | null;
  }>;
  submissions: Array<{
    id: string;
    status: string;
    selectedLanguage: string;
    files: Array<{ path: string; language: string; content: string }>;
    readmeContent: string | null;
    designExplanation: string | null;
    gitRepoUrl: string | null;
    lastExecutionOutput: string | null;
    submittedAt: string | null;
    applicantName: string;
    challengeTitle: string;
  }>;
  templates: Array<{
    id: string;
    title: string;
    discipline: string;
    durationMinutes: number;
    questionCount: number;
    isSystem: boolean;
  }>;
  challenges: Array<{
    id: string;
    title: string;
    discipline: string;
    durationMinutes: number;
    difficulty: string;
    isSystem: boolean;
  }>;
  integrityBySession: Record<string, Record<string, number>>;
}

export function CompanyAssessmentsPage() {
  const { apiFetch, toast } = useAuth();
  const [tab, setTab] = useState<'screening' | 'practical' | 'templates'>('screening');
  const [data, setData] = useState<CompanyAssessmentPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedSubId, setSelectedSubId] = useState<string | null>(null);
  const [activeFilePath, setActiveFilePath] = useState<string>('');
  const [rubricScores, setRubricScores] = useState<Record<string, number>>({
    correctness: 18,
    designAndArchitecture: 15,
    codeQuality: 11,
    problemSolving: 11,
    testing: 7,
    edgeCases: 7,
    explanationClarity: 4,
  });
  const [feedback, setFeedback] = useState('');
  const [generateAiSummary, setGenerateAiSummary] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<CompanyAssessmentPayload>('/api/company/assessments');
      setData(res);
      if (res.submissions?.length && !selectedSubId) {
        setSelectedSubId(res.submissions[0].id);
        setActiveFilePath(res.submissions[0].files?.[0]?.path || '');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load assessments.', 'error');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, selectedSubId, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedSub = data?.submissions.find((s) => s.id === selectedSubId) ?? null;
  const activeFile = selectedSub?.files?.find((f) => f.path === activeFilePath) ?? selectedSub?.files?.[0] ?? null;
  const totalRubric = Object.values(rubricScores).reduce((sum, n) => sum + (Number(n) || 0), 0);

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSub) return;
    if (feedback.trim().length < 5) {
      toast('Please enter brief review feedback (at least 5 characters).', 'error');
      return;
    }
    setSubmittingReview(true);
    try {
      await apiFetch(`/api/company/challenges/${selectedSub.id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          rubricScores,
          feedback: feedback.trim(),
          generateAiSummary,
        }),
      });
      toast('Practical review saved.', 'success');
      setFeedback('');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save review.', 'error');
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <AppLayout
      title="Assessments"
      breadcrumbs={[{ label: 'Company Portal', to: '/company/dashboard' }, { label: 'Assessments' }]}
    >
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-semibold text-[#0F172A]">Engineering Assessments</h1>
            <p className="text-sm text-[#64748B] mt-0.5">
              Review dynamic screening outcomes, score 90-minute practical submissions, and manage templates.
            </p>
          </div>
          <div className="inline-flex bg-white border border-[#E5E7EB] rounded-lg p-1 self-start">
            {(
              [
                ['screening', 'Screening Results'],
                ['practical', 'Practical Submissions'],
                ['templates', 'Templates'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  tab === key ? 'bg-[#0F172A] text-white' : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-[#F6F7F9] border border-[#E5E7EB] rounded-lg px-4 py-2.5 text-xs text-[#475569] flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
          <span>
            Integrity signals (tab switches, fullscreen exits) are strictly advisory metadata for human reviewers and{' '}
            <strong className="text-[#0F172A]">never automatically reject</strong> a candidate.
          </span>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : tab === 'screening' ? (
          <Card className="overflow-hidden">
            {!data?.results.length ? (
              <div className="p-6">
                <EmptyState
                  title="No completed screening assessments yet"
                  description="Once applicants submit a 30-minute assessment attached to your jobs, scores and advisory telemetry appear here."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F6F7F9] border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      <th className="px-5 py-3">Applicant</th>
                      <th className="px-4 py-3">Discipline</th>
                      <th className="px-4 py-3">Score</th>
                      <th className="px-4 py-3">Review Status</th>
                      <th className="px-4 py-3">Integrity Metadata</th>
                      <th className="px-5 py-3 text-right">Completed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB] text-sm">
                    {data.results.map((r) => {
                      const events = data.integrityBySession[r.sessionId] || {};
                      const eventSummary = Object.entries(events)
                        .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`)
                        .join(' · ');
                      return (
                        <tr key={r.id} className="hover:bg-[#F8FAFC]">
                          <td className="px-5 py-3.5 font-medium text-[#0F172A]">{r.applicantName}</td>
                          <td className="px-4 py-3.5 text-xs text-[#475569]">{r.applicantDiscipline || '—'}</td>
                          <td className="px-4 py-3.5 font-mono text-xs text-[#0F172A] tabular-nums">
                            {r.totalScore}/{r.maxScore} ({Math.round(r.percentage)}%)
                          </td>
                          <td className="px-4 py-3.5">
                            <StatusText
                              label={r.needsHumanReview ? 'Human review queued' : 'Auto-scored'}
                              tone={r.needsHumanReview ? 'warning' : 'success'}
                            />
                          </td>
                          <td className="px-4 py-3.5 text-xs text-[#64748B]">
                            {eventSummary || 'No events logged'}
                          </td>
                          <td className="px-5 py-3.5 text-right text-xs text-[#64748B]">
                            {formatDateTime(r.evaluatedAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        ) : tab === 'practical' ? (
          !data?.submissions.length ? (
            <EmptyState
              title="No practical submissions yet"
              description="Submitted 90-minute coding workspaces will appear here for structured 100-point rubric review."
            />
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* List */}
              <Card className="xl:col-span-3 divide-y divide-[#E5E7EB] overflow-hidden self-start">
                {data.submissions.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      setSelectedSubId(sub.id);
                      setActiveFilePath(sub.files?.[0]?.path || '');
                    }}
                    className={`w-full text-left px-4 py-3.5 transition-colors ${
                      selectedSub?.id === sub.id ? 'bg-[#F0F4FF] border-l-2 border-[#2563EB]' : 'hover:bg-[#F6F7F9]'
                    }`}
                  >
                    <div className="text-sm font-medium text-[#0F172A] truncate">{sub.applicantName}</div>
                    <div className="text-xs text-[#64748B] truncate mt-0.5">{sub.challengeTitle}</div>
                    <div className="mt-1.5 flex items-center justify-between">
                      <span className="text-[11px] font-mono text-[#475569]">{sub.selectedLanguage}</span>
                      <StatusText
                        label={sub.status}
                        tone={sub.status === 'reviewed' ? 'success' : sub.status === 'submitted' ? 'info' : 'neutral'}
                      />
                    </div>
                  </button>
                ))}
              </Card>

              {/* Code & Rubric */}
              {selectedSub && (
                <div className="xl:col-span-9 space-y-5">
                  <Card className="overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display text-base font-semibold text-[#0F172A]">
                          {selectedSub.applicantName} — {selectedSub.challengeTitle}
                        </h3>
                        <p className="text-xs text-[#64748B]">
                          Submitted {formatDateTime(selectedSub.submittedAt)}
                          {selectedSub.gitRepoUrl && (
                            <>
                              {' · '}
                              <a
                                href={selectedSub.gitRepoUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[#2563EB] hover:underline"
                              >
                                Repository link
                              </a>
                            </>
                          )}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {(selectedSub.files || []).map((f) => (
                          <button
                            key={f.path}
                            type="button"
                            onClick={() => setActiveFilePath(f.path)}
                            className={`px-2.5 py-1 rounded text-xs font-mono ${
                              activeFile?.path === f.path
                                ? 'bg-[#0F172A] text-white'
                                : 'bg-[#F6F7F9] text-[#475569] hover:text-[#0F172A]'
                            }`}
                          >
                            {f.path}
                          </button>
                        ))}
                      </div>
                    </div>
                    <pre className="bg-[#0F172A] text-[#E2E8F0] p-4 text-xs font-mono overflow-x-auto max-h-[320px]">
                      {activeFile?.content || '// No file content'}
                    </pre>
                    {(selectedSub.designExplanation || selectedSub.lastExecutionOutput) && (
                      <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#E5E7EB] border-t border-[#E5E7EB]">
                        <div className="p-4">
                          <div className="text-xs font-semibold text-[#0F172A] mb-1">Design explanation</div>
                          <p className="text-xs text-[#475569] whitespace-pre-wrap">
                            {selectedSub.designExplanation || 'None provided.'}
                          </p>
                        </div>
                        <div className="p-4">
                          <div className="text-xs font-semibold text-[#0F172A] mb-1">Last sandbox run output</div>
                          <pre className="text-[11px] font-mono text-[#475569] whitespace-pre-wrap">
                            {selectedSub.lastExecutionOutput || 'No execution output recorded.'}
                          </pre>
                        </div>
                      </div>
                    )}
                  </Card>

                  <Card className="p-5">
                    <form onSubmit={handleSubmitReview} className="space-y-4">
                      <div className="flex items-center justify-between">
                        <h3 className="font-display text-base font-semibold text-[#0F172A]">
                          100-Point Human Review Rubric
                        </h3>
                        <span className="font-mono text-lg font-semibold text-[#0F172A] tabular-nums">
                          {totalRubric} / 100
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {PRACTICAL_RUBRIC_CATEGORIES.map((cat) => (
                          <div key={cat.key} className="border border-[#E5E7EB] rounded-lg p-3">
                            <div className="flex items-center justify-between gap-2">
                              <label htmlFor={`rubric-${cat.key}`} className="text-xs font-semibold text-[#0F172A]">
                                {cat.label}
                              </label>
                              <div className="flex items-center gap-1">
                                <input
                                  id={`rubric-${cat.key}`}
                                  type="number"
                                  min={0}
                                  max={cat.maxPoints}
                                  value={rubricScores[cat.key] ?? 0}
                                  onChange={(e) =>
                                    setRubricScores((prev) => ({
                                      ...prev,
                                      [cat.key]: Math.min(cat.maxPoints, Math.max(0, Number(e.target.value) || 0)),
                                    }))
                                  }
                                  className="w-14 text-right font-mono text-xs border border-[#E5E7EB] rounded px-1.5 py-1"
                                />
                                <span className="text-xs font-mono text-[#64748B]">/{cat.maxPoints}</span>
                              </div>
                            </div>
                            <p className="text-[11px] text-[#64748B] mt-1">{cat.description}</p>
                          </div>
                        ))}
                      </div>
                      <div>
                        <label htmlFor="review-feedback" className="block text-xs font-semibold text-[#0F172A] mb-1">
                          Reviewer feedback
                        </label>
                        <textarea
                          id="review-feedback"
                          rows={3}
                          value={feedback}
                          onChange={(e) => setFeedback(e.target.value)}
                          placeholder="Summarize strengths, architecture trade-offs, and questions for the interview panel..."
                          className="w-full text-sm border border-[#E5E7EB] rounded-lg p-3 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB]"
                        />
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <label className="inline-flex items-center gap-2 text-xs text-[#475569] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={generateAiSummary}
                            onChange={(e) => setGenerateAiSummary(e.target.checked)}
                            className="rounded border-[#CBD5E1]"
                          />
                          <span>Include optional AI code summary (never issues hire/reject verdict)</span>
                        </label>
                        <Button type="submit" disabled={submittingReview}>
                          <ClipboardCheck className="w-4 h-4" />
                          {submittingReview ? 'Saving review...' : 'Save rubric review'}
                        </Button>
                      </div>
                    </form>
                  </Card>
                </div>
              )}
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card className="p-5">
              <h3 className="font-display text-base font-semibold text-[#0F172A] mb-3">
                Dynamic Screening Templates ({data?.templates.length ?? 0})
              </h3>
              <div className="divide-y divide-[#E5E7EB]">
                {(data?.templates || []).map((t) => (
                  <div key={t.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-[#0F172A]">{t.title}</div>
                      <div className="text-xs text-[#64748B]">
                        {t.discipline} · {t.durationMinutes} min · {t.questionCount} questions
                      </div>
                    </div>
                    <StatusText label={t.isSystem ? 'System' : 'Custom'} tone={t.isSystem ? 'info' : 'neutral'} />
                  </div>
                ))}
              </div>
            </Card>
            <Card className="p-5">
              <h3 className="font-display text-base font-semibold text-[#0F172A] mb-3">
                Practical Challenge Templates ({data?.challenges.length ?? 0})
              </h3>
              <div className="divide-y divide-[#E5E7EB]">
                {(data?.challenges || []).map((c) => (
                  <div key={c.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-[#0F172A] flex items-center gap-1.5">
                        <Code2 className="w-4 h-4 text-[#2563EB]" />
                        {c.title}
                      </div>
                      <div className="text-xs text-[#64748B]">
                        {c.discipline} · {c.durationMinutes} min · {c.difficulty}
                      </div>
                    </div>
                    <StatusText label={c.isSystem ? 'System' : 'Custom'} tone={c.isSystem ? 'info' : 'neutral'} />
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}
      </div>
    </AppLayout>
  );
}

interface QuestionRow {
  id: string;
  isSystem: boolean;
  discipline: string;
  subject: string;
  role: string;
  seniorityLevel: string;
  questionType: string;
  difficulty: string;
  questionTitle: string;
  questionText: string;
  options: Array<{ id: string; label: string }>;
  explanation: string;
  points: number;
  active: boolean;
}

export function QuestionBankPage() {
  const { apiFetch, toast } = useAuth();
  const [questions, setQuestions] = useState<QuestionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [disciplineFilter, setDisciplineFilter] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    discipline: ENGINEERING_DISCIPLINES[0] as string,
    subject: 'Backend APIs',
    role: 'Backend Engineer',
    seniorityLevel: 'Entry / Mid',
    questionType: 'technical_reasoning',
    difficulty: 'Intermediate',
    questionTitle: '',
    questionText: '',
    explanation: '',
    points: 35,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (disciplineFilter) qs.set('discipline', disciplineFilter);
      if (difficultyFilter) qs.set('difficulty', difficultyFilter);
      const res = await apiFetch<{ questions: QuestionRow[] }>(`/api/question-bank?${qs.toString()}`);
      setQuestions(res.questions || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load question bank.', 'error');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, difficultyFilter, disciplineFilter, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiFetch('/api/question-bank', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      toast('Custom question added to your workspace.', 'success');
      setShowCreate(false);
      setForm((f) => ({ ...f, questionTitle: '', questionText: '', explanation: '' }));
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not create question.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (q: QuestionRow) => {
    try {
      await apiFetch(`/api/question-bank/${q.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !q.active }),
      });
      toast(q.active ? 'Question deactivated.' : 'Question reactivated.', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  return (
    <AppLayout
      title="Question Bank"
      breadcrumbs={[{ label: 'Company Portal', to: '/company/dashboard' }, { label: 'Question Bank' }]}
      actions={
        <Button size="sm" onClick={() => setShowCreate(true)}>
          <Plus className="w-4 h-4" />
          Add custom question
        </Button>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-semibold text-[#0F172A]">Engineering Question Bank</h1>
            <p className="text-sm text-[#64748B] mt-0.5">
              100 seeded original questions across engineering disciplines. System questions are read-only; add custom
              questions tailored to your team.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filter by discipline"
              value={disciplineFilter}
              onChange={(e) => setDisciplineFilter(e.target.value)}
              className="text-sm border border-[#E5E7EB] rounded-lg px-3 py-2 bg-white text-[#0F172A]"
            >
              <option value="">All disciplines</option>
              {ENGINEERING_DISCIPLINES.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by difficulty"
              value={difficultyFilter}
              onChange={(e) => setDifficultyFilter(e.target.value)}
              className="text-sm border border-[#E5E7EB] rounded-lg px-3 py-2 bg-white text-[#0F172A]"
            >
              <option value="">All difficulties</option>
              <option value="Beginner">Beginner</option>
              <option value="Intermediate">Intermediate</option>
              <option value="Advanced">Advanced</option>
            </select>
          </div>
        </div>

        {showCreate && (
          <Card className="p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-base font-semibold text-[#0F172A]">New Custom Question</h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                aria-label="Close form"
                className="text-[#64748B] hover:text-[#0F172A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Discipline</label>
                <select
                  value={form.discipline}
                  onChange={(e) => setForm({ ...form, discipline: e.target.value })}
                  className="w-full text-sm border border-[#E5E7EB] rounded-lg px-3 py-2 bg-white"
                >
                  {ENGINEERING_DISCIPLINES.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Subject</label>
                <input
                  required
                  value={form.subject}
                  onChange={(e) => setForm({ ...form, subject: e.target.value })}
                  className="w-full text-sm border border-[#E5E7EB] rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Type</label>
                <select
                  value={form.questionType}
                  onChange={(e) => setForm({ ...form, questionType: e.target.value })}
                  className="w-full text-sm border border-[#E5E7EB] rounded-lg px-3 py-2 bg-white"
                >
                  <option value="technical_reasoning">Technical Reasoning</option>
                  <option value="debugging">Debugging</option>
                  <option value="coding">Coding</option>
                  <option value="engineering_calculation">Engineering Calculation</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Difficulty</label>
                <select
                  value={form.difficulty}
                  onChange={(e) => setForm({ ...form, difficulty: e.target.value })}
                  className="w-full text-sm border border-[#E5E7EB] rounded-lg px-3 py-2 bg-white"
                >
                  <option value="Beginner">Beginner</option>
                  <option value="Intermediate">Intermediate</option>
                  <option value="Advanced">Advanced</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-[#475569] mb-1">Question title</label>
                <input
                  required
                  value={form.questionTitle}
                  onChange={(e) => setForm({ ...form, questionTitle: e.target.value })}
                  placeholder="e.g. Designing idempotent webhook ingestion"
                  className="w-full text-sm border border-[#E5E7EB] rounded-lg px-3 py-2"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-[#475569] mb-1">Prompt</label>
                <textarea
                  required
                  rows={3}
                  value={form.questionText}
                  onChange={(e) => setForm({ ...form, questionText: e.target.value })}
                  className="w-full text-sm border border-[#E5E7EB] rounded-lg px-3 py-2"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-[#475569] mb-1">Reviewer explanation / rubric note</label>
                <textarea
                  required
                  rows={2}
                  value={form.explanation}
                  onChange={(e) => setForm({ ...form, explanation: e.target.value })}
                  className="w-full text-sm border border-[#E5E7EB] rounded-lg px-3 py-2"
                />
              </div>
              <div className="md:col-span-2 flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setShowCreate(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={creating}>
                  {creating ? 'Saving...' : 'Create question'}
                </Button>
              </div>
            </form>
          </Card>
        )}

        {loading ? (
          <SkeletonRows rows={6} />
        ) : questions.length === 0 ? (
          <EmptyState
            title="No questions match your filters"
            description="Try selecting a different discipline or difficulty, or add a custom question for your workspace."
          />
        ) : (
          <div className="space-y-3">
            <div className="text-xs text-[#64748B]">Showing {questions.length} question{questions.length === 1 ? '' : 's'}</div>
            {questions.map((q) => (
              <Card key={q.id} className={`p-5 ${!q.active ? 'opacity-60' : ''}`}>
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                      <span className="font-semibold text-[#0F172A]">{q.discipline}</span>
                      <span>·</span>
                      <span>{q.subject}</span>
                      <span>·</span>
                      <span>{q.difficulty}</span>
                      <span>·</span>
                      <span className="font-mono">{q.questionType.replace(/_/g, ' ')}</span>
                      <span>·</span>
                      <span className="font-mono">{q.points} pts</span>
                    </div>
                    <h3 className="font-display text-sm font-semibold text-[#0F172A]">{q.questionTitle}</h3>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusText
                      label={q.isSystem ? 'System (read-only)' : q.active ? 'Custom · Active' : 'Custom · Inactive'}
                      tone={q.isSystem ? 'info' : q.active ? 'success' : 'neutral'}
                    />
                    {!q.isSystem && (
                      <Button variant="ghost" size="sm" onClick={() => void handleToggleActive(q)}>
                        {q.active ? 'Deactivate' : 'Activate'}
                      </Button>
                    )}
                  </div>
                </div>
                <p className="mt-2 text-sm text-[#334155] whitespace-pre-wrap">{q.questionText}</p>
                {q.options && q.options.length > 0 && (
                  <ul className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-[#475569]">
                    {q.options.map((opt) => (
                      <li key={opt.id} className="bg-[#F6F7F9] border border-[#E5E7EB] rounded px-2.5 py-1.5">
                        <span className="font-mono font-semibold text-[#0F172A] mr-1.5">{opt.id}.</span>
                        {opt.label}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-3 pt-2.5 border-t border-[#E5E7EB] text-xs text-[#64748B] flex items-start gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#15966A] shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-[#0F172A]">Rationale:</strong> {q.explanation}
                  </span>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
