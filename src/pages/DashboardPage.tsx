import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Plus } from 'lucide-react';
import { AppLayout } from '../components/layout/AppLayout';
import {
  Card,
  EmptyState,
  formatDate,
  formatDateTime,
  ProgressBar,
  SkeletonRows,
  StatCard,
  StatusText,
} from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';
import { PIPELINE_STAGES } from '../lib/constants';

interface DashboardData {
  stats: {
    activeJobs: number;
    totalCandidates: number;
    screenedCandidates: number;
    shortlistedCandidates: number;
    interviewsInProgress: number;
    positionsFilled: number;
  };
  pipelineCounts: Record<string, number>;
  activitySeries: { date: string; uploaded: number; screened: number; shortlisted: number }[];
  activeProjects: {
    id: string;
    title: string;
    department: string;
    location: string;
    seniority: string;
    status: string;
    isDemo: boolean;
    createdAt: string;
    hiringManagerName: string | null;
    candidateCount: number;
    screenedCount: number;
    shortlistedCount: number;
  }[];
  recentActivity: {
    id: string;
    eventType: string;
    resourceType: string;
    createdAt: string;
    actorName: string | null;
    actorEmail: string | null;
    metadata: Record<string, unknown>;
  }[];
}

function formatEventLabel(eventType: string): string {
  const map: Record<string, string> = {
    'workspace.created': 'Created workspace',
    'workspace.updated': 'Updated workspace settings',
    'job.created': 'Created job opening',
    'job.updated': 'Updated job details',
    'job.criteria_extracted': 'Extracted AI hiring criteria',
    'job.deleted': 'Deleted job opening',
    'resume.uploaded': 'Uploaded candidate resume',
    'screening.started': 'Started AI screening run',
    'screening.completed': 'Completed AI screening run',
    'candidate.status_changed': 'Updated candidate stage',
    'candidate.note_added': 'Added candidate note',
    'candidate.deleted': 'Deleted candidate record',
    'job_ad.generated': 'Generated job advertisement',
    'member.updated': 'Updated team member role',
    'invitation.created': 'Created workspace invitation',
    'invitation.accepted': 'Accepted workspace invitation',
    'demo.reset': 'Reset demo sample records',
  };
  return map[eventType] || eventType;
}

export function DashboardPage() {
  const { apiFetch, activeWorkspace } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeWorkspace) return;
    let active = true;
    setLoading(true);
    apiFetch<DashboardData>('/api/dashboard')
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiFetch, activeWorkspace?.workspaceId]);

  return (
    <AppLayout
      title="Recruitment Overview"
      breadcrumbs={[{ label: 'Overview' }, { label: 'Dashboard' }]}
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#101828]">
            Recruitment Overview
          </h1>
          <p className="mt-1 text-sm text-[#667085]">
            Monitor hiring activity and manage your recruitment pipeline in {activeWorkspace?.name}.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            to="/app/job-generator"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#E6EAF0] bg-white text-sm font-medium text-[#172033] hover:bg-[#F8FAFC] whitespace-nowrap"
          >
            Draft job ad
          </Link>
          <Link
            to="/app/jobs/new"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#4169E1] text-white text-sm font-medium hover:bg-[#3358CC] whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Create new job</span>
          </Link>
        </div>
      </div>

      {error && (
        <div className="mb-6 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#D94B55]">
          {error}
        </div>
      )}

      {loading || !data ? (
        <SkeletonRows rows={6} />
      ) : (
        <div className="space-y-6">
          {/* 6 KPI Stat Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
            <StatCard label="Active jobs" value={data.stats.activeJobs} />
            <StatCard label="Total candidates" value={data.stats.totalCandidates} />
            <StatCard label="Screened candidates" value={data.stats.screenedCandidates} />
            <StatCard label="Shortlisted" value={data.stats.shortlistedCandidates} />
            <StatCard label="Interviews" value={data.stats.interviewsInProgress} />
            <StatCard label="Positions filled" value={data.stats.positionsFilled} />
          </div>

          {/* Pipeline strip + Activity chart */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            <Card className="xl:col-span-2 p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#101828]">
                    Recruitment activity (last 14 days)
                  </h2>
                  <p className="text-xs text-[#667085] mt-0.5">
                    Derived strictly from database records in this workspace
                  </p>
                </div>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.activitySeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E6EAF0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#667085' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#667085' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #E6EAF0',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Area type="monotone" dataKey="uploaded" name="Uploaded" stroke="#4169E1" fill="#4169E1" fillOpacity={0.12} strokeWidth={2} />
                    <Area type="monotone" dataKey="screened" name="Screened" stroke="#14B8A6" fill="#14B8A6" fillOpacity={0.12} strokeWidth={2} />
                    <Area type="monotone" dataKey="shortlisted" name="Shortlisted" stroke="#15966A" fill="#15966A" fillOpacity={0.1} strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-base font-semibold text-[#101828]">Candidate pipeline</h2>
                <Link to="/app/pipeline" className="text-xs font-medium text-[#4169E1] hover:underline">
                  View board
                </Link>
              </div>
              <div className="space-y-3">
                {PIPELINE_STAGES.map((stage) => {
                  const count = data.pipelineCounts[stage.id] ?? 0;
                  const pct = data.stats.totalCandidates > 0 ? (count / data.stats.totalCandidates) * 100 : 0;
                  return (
                    <div key={stage.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#172033] font-medium">{stage.label}</span>
                        <span className="font-mono tabular-nums text-[#667085]">{count}</span>
                      </div>
                      <ProgressBar value={pct} tone={stage.id === 'shortlisted' || stage.id === 'selected' ? 'teal' : 'blue'} />
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>

          {/* Active projects & Recent activity */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            <Card className="xl:col-span-2 overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E6EAF0] flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-[#101828]">Active recruitment projects</h2>
                <Link to="/app/jobs" className="text-xs font-medium text-[#4169E1] hover:underline">
                  All jobs
                </Link>
              </div>
              {data.activeProjects.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No jobs created yet"
                    description="Create a Backend Engineer vacancy, extract structured criteria with Gemini, and screen five synthetic PDF resumes or your own batch."
                    action={
                      <Link
                        to="/app/jobs/new"
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#4169E1] text-white text-sm font-medium hover:bg-[#3358CC]"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Create first job</span>
                      </Link>
                    }
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm min-w-[640px]">
                    <thead className="bg-[#F8FAFC] border-b border-[#E6EAF0] text-xs font-semibold text-[#667085]">
                      <tr>
                        <th className="py-3 px-6">Job title</th>
                        <th className="py-3 px-4">Candidates</th>
                        <th className="py-3 px-4">Screening progress</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Created</th>
                        <th className="py-3 px-6 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6EAF0]">
                      {data.activeProjects.map((job) => {
                        const pct = job.candidateCount > 0 ? Math.round((job.screenedCount / job.candidateCount) * 100) : 0;
                        return (
                          <tr key={job.id} className="hover:bg-[#F8FAFC] transition-colors">
                            <td className="py-3.5 px-6">
                              <Link to={`/app/jobs/${job.id}`} className="font-medium text-[#101828] hover:text-[#4169E1]">
                                {job.title}
                              </Link>
                              <div className="text-xs text-[#667085] mt-0.5">
                                {job.department} · {job.location}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-[#172033]">
                              {job.candidateCount} ({job.shortlistedCount} shortlisted)
                            </td>
                            <td className="py-3.5 px-4 w-44">
                              <div className="flex items-center gap-2">
                                <ProgressBar value={pct} tone={pct === 100 ? 'teal' : 'blue'} />
                                <span className="font-mono text-xs tabular-nums text-[#667085] w-9 text-right">{pct}%</span>
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <StatusText
                                label={job.status.charAt(0).toUpperCase() + job.status.slice(1)}
                                tone={job.status === 'active' ? 'success' : 'neutral'}
                              />
                            </td>
                            <td className="py-3.5 px-4 text-xs text-[#667085] whitespace-nowrap">
                              {formatDate(job.createdAt)}
                            </td>
                            <td className="py-3.5 px-6 text-right">
                              <Link
                                to={`/app/jobs/${job.id}/screening`}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#4169E1] hover:underline whitespace-nowrap"
                              >
                                <span>Open</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card className="p-6">
              <h2 className="font-display text-base font-semibold text-[#101828] mb-4">Recent activity</h2>
              {data.recentActivity.length === 0 ? (
                <p className="text-sm text-[#667085]">No workspace events recorded yet.</p>
              ) : (
                <ul className="divide-y divide-[#E6EAF0]">
                  {data.recentActivity.slice(0, 8).map((ev) => (
                    <li key={ev.id} className="py-3 first:pt-0 last:pb-0">
                      <div className="text-sm text-[#172033] font-medium">{formatEventLabel(ev.eventType)}</div>
                      <div className="text-xs text-[#667085] mt-0.5">
                        {ev.actorName || ev.actorEmail || 'System'} · {formatDateTime(ev.createdAt)}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
