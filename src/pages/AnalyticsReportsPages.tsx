import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download } from 'lucide-react';
import { AppLayout } from '../components/layout/AppLayout';
import { Button, Card, SkeletonRows, StatCard } from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';
import { getAuthToken } from '../lib/firebase';
import { PIPELINE_STAGE_LABELS, type PipelineStage } from '../lib/constants';

interface AnalyticsPayload {
  summary: {
    totalCandidates: number;
    screenedCandidates: number;
    screeningCompletionRate: number;
    shortlistRate: number;
    screeningRuns: number;
    failedAnalyses: number;
  };
  byJob: {
    jobId: string;
    title: string;
    department: string;
    total: number;
    screened: number;
    shortlisted: number;
    avgMatch: number | null;
  }[];
  pipelineDistribution: { stage: string; count: number }[];
  recommendationDistribution: { label: string; count: number }[];
}

export function AnalyticsPage() {
  const { apiFetch, activeWorkspace, toast } = useAuth();
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!activeWorkspace) return;
    setLoading(true);
    apiFetch<AnalyticsPayload>('/api/analytics')
      .then(setData)
      .catch((err) => toast(err instanceof Error ? err.message : 'Unable to load analytics.', 'error'))
      .finally(() => setLoading(false));
  }, [activeWorkspace?.workspaceId, apiFetch, toast]);

  return (
    <AppLayout title="Analytics" breadcrumbs={[{ label: 'Insights' }, { label: 'Analytics' }]}>
      <div className="mb-6">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#101828]">Recruitment analytics</h1>
        <p className="mt-1 text-sm text-[#667085]">Live operational metrics computed directly from database records.</p>
      </div>

      {loading || !data ? (
        <SkeletonRows rows={5} />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            <StatCard label="Total candidates" value={data.summary.totalCandidates} />
            <StatCard label="Screened" value={data.summary.screenedCandidates} />
            <StatCard label="Completion rate" value={`${data.summary.screeningCompletionRate}%`} />
            <StatCard label="Shortlist rate" value={`${data.summary.shortlistRate}%`} />
            <StatCard label="Screening runs" value={data.summary.screeningRuns} />
            <StatCard label="Processing failures" value={data.summary.failedAnalyses} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="p-6">
              <h2 className="font-display text-base font-semibold text-[#101828] mb-4">Pipeline distribution</h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.pipelineDistribution.map((d) => ({
                      stage: PIPELINE_STAGE_LABELS[d.stage as PipelineStage] || d.stage,
                      count: d.count,
                    }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E6EAF0" />
                    <XAxis dataKey="stage" tick={{ fontSize: 10, fill: '#667085' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#667085' }} axisLine={false} tickLine={false} />
                    <Tooltip />
                    <Bar dataKey="count" name="Candidates" fill="#4169E1" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-6">
              <h2 className="font-display text-base font-semibold text-[#101828] mb-4">Recommendation breakdown</h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.recommendationDistribution} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="#E6EAF0" />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#667085' }} />
                    <YAxis dataKey="label" type="category" width={140} tick={{ fontSize: 11, fill: '#667085' }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Candidates" fill="#14B8A6" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <Card className="overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E6EAF0]">
              <h2 className="font-display text-base font-semibold text-[#101828]">Performance by job</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm min-w-[640px]">
                <thead className="bg-[#F8FAFC] border-b border-[#E6EAF0] text-xs font-semibold text-[#667085]">
                  <tr>
                    <th className="py-3 px-6">Job</th>
                    <th className="py-3 px-4">Applicants</th>
                    <th className="py-3 px-4">Screened</th>
                    <th className="py-3 px-4">Shortlisted</th>
                    <th className="py-3 px-6 text-right">Avg. Evidence Match</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF0]">
                  {data.byJob.map((j) => (
                    <tr key={j.jobId}>
                      <td className="py-3.5 px-6 font-medium text-[#101828]">
                        {j.title}
                        <span className="block text-xs font-normal text-[#667085]">{j.department}</span>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs tabular-nums">{j.total}</td>
                      <td className="py-3.5 px-4 font-mono text-xs tabular-nums">{j.screened}</td>
                      <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-[#15966A]">{j.shortlisted}</td>
                      <td className="py-3.5 px-6 text-right font-mono text-xs tabular-nums">
                        {j.avgMatch !== null ? `${j.avgMatch.toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </AppLayout>
  );
}

export function ReportsPage() {
  const { activeWorkspace, toast } = useAuth();
  const [includeContact, setIncludeContact] = useState(false);

  const exportCsv = async (type: string) => {
    try {
      const token = await getAuthToken();
      const res = await fetch(
        `/api/reports/export?type=${encodeURIComponent(type)}&includeContact=${includeContact}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            ...(activeWorkspace ? { 'x-workspace-id': activeWorkspace.workspaceId } : {}),
          },
        },
      );
      if (!res.ok) throw new Error('Export failed.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `easyhiring-${type}-report.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast(`Downloaded ${type} CSV report.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to export report.', 'error');
    }
  };

  const reports = [
    { type: 'shortlist', title: 'Candidate shortlist export', desc: 'All candidates currently in the Shortlisted stage with Evidence Match and Coverage.' },
    { type: 'screening', title: 'Job screening report', desc: 'Complete list of evaluated candidates, scores, and AI recommendations across jobs.' },
    { type: 'pipeline', title: 'Pipeline stage report', desc: 'Current stage distribution across every open vacancy in this workspace.' },
    { type: 'activity', title: 'Recruitment activity log', desc: 'Chronological audit export of workspace actions, uploads, and stage changes.' },
  ];

  return (
    <AppLayout title="Reports" breadcrumbs={[{ label: 'Insights' }, { label: 'Reports' }]}>
      <div className="mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#101828]">Reports & exports</h1>
          <p className="mt-1 text-sm text-[#667085]">Export safe, formula-escaped CSV reports scoped to your workspace permissions.</p>
        </div>
        <label className="flex items-center gap-2 text-xs text-[#172033]">
          <input
            type="checkbox"
            checked={includeContact}
            onChange={(e) => setIncludeContact(e.target.checked)}
          />
          Include candidate email addresses
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {reports.map((r) => (
          <Card key={r.type} className="p-6 flex flex-col justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[#101828]">{r.title}</h2>
              <p className="mt-1.5 text-sm text-[#667085]">{r.desc}</p>
            </div>
            <div>
              <Button variant="secondary" size="sm" onClick={() => exportCsv(r.type)}>
                <Download className="w-3.5 h-3.5" />
                <span>Download CSV</span>
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </AppLayout>
  );
}
