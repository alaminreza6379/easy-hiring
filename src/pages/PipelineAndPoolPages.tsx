import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { AppLayout } from '../components/layout/AppLayout';
import {
  Button,
  Card,
  EmptyState,
  formatDate,
  recommendationTone,
  SkeletonRows,
  StatusText,
} from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';
import { PIPELINE_STAGES, PIPELINE_STAGE_LABELS, type PipelineStage } from '../lib/constants';
import { RECOMMENDATION_LABELS } from '../lib/scoring';
import type { ParsedCandidateProfile } from '../db/schema';

interface PipelineItem {
  jobCandidateId: string;
  candidateId: string;
  candidateName: string;
  location: string | null;
  jobId: string;
  jobTitle: string;
  department: string;
  pipelineStatus: PipelineStage;
  screeningStatus: string;
  evidenceMatchScore: number | null;
  evidenceCoverage: number | null;
  recommendation: string | null;
  updatedAt: string;
  recruiterName: string | null;
}

export function PipelinePage() {
  const { apiFetch, activeWorkspace, toast } = useAuth();
  const [items, setItems] = useState<PipelineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<'kanban' | 'list'>('kanban');
  const [dragId, setDragId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ items: PipelineItem[] }>('/api/pipeline');
      setItems(res.items || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load pipeline.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeWorkspace) void load();
  }, [activeWorkspace?.workspaceId]);

  const moveStage = async (jcId: string, nextStage: string) => {
    try {
      await apiFetch(`/api/job-candidates/${jcId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStage }),
      });
      setItems((prev) =>
        prev.map((it) => (it.jobCandidateId === jcId ? { ...it, pipelineStatus: nextStage as PipelineStage } : it)),
      );
      toast(`Moved to ${PIPELINE_STAGE_LABELS[nextStage as PipelineStage]}.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to move candidate.', 'error');
    }
  };

  return (
    <AppLayout title="Pipeline" breadcrumbs={[{ label: 'Recruitment' }, { label: 'Pipeline' }]}>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#101828]">Recruitment pipeline</h1>
          <p className="mt-1 text-sm text-[#667085]">Drag cards across stages or use the stage selector menu. Every change is logged.</p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-white border border-[#E6EAF0] rounded-lg w-fit">
          {(['kanban', 'list'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setView(mode)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                view === mode ? 'bg-[#101828] text-white' : 'text-[#667085] hover:text-[#101828]'
              }`}
            >
              {mode === 'kanban' ? 'Kanban board' : 'List view'}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <SkeletonRows rows={5} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No candidates in pipeline"
          description="Upload resumes to a job opening to start tracking candidates across hiring stages."
          action={<Link to="/app/jobs" className="inline-flex items-center px-4 py-2 rounded-lg bg-[#4169E1] text-white text-sm font-medium">View jobs</Link>}
        />
      ) : view === 'list' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm min-w-[760px]">
              <thead className="bg-[#F8FAFC] border-b border-[#E6EAF0] text-xs font-semibold text-[#667085]">
                <tr>
                  <th className="py-3 px-6">Candidate</th>
                  <th className="py-3 px-4">Job</th>
                  <th className="py-3 px-4">Evidence Match</th>
                  <th className="py-3 px-4">Recommendation</th>
                  <th className="py-3 px-4">Stage</th>
                  <th className="py-3 px-6 text-right">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6EAF0]">
                {items.map((it) => (
                  <tr key={it.jobCandidateId} className="hover:bg-[#F8FAFC]">
                    <td className="py-3.5 px-6">
                      <Link to={`/app/candidates/${it.jobCandidateId}`} className="font-semibold text-[#101828] hover:text-[#4169E1]">
                        {it.candidateName}
                      </Link>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#667085]">{it.jobTitle}</td>
                    <td className="py-3.5 px-4 font-mono text-xs tabular-nums">
                      {it.evidenceMatchScore !== null ? `${it.evidenceMatchScore.toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusText
                        label={it.recommendation ? RECOMMENDATION_LABELS[it.recommendation as keyof typeof RECOMMENDATION_LABELS] : 'Pending'}
                        tone={recommendationTone(it.recommendation)}
                      />
                    </td>
                    <td className="py-3.5 px-4">
                      <select
                        value={it.pipelineStatus}
                        onChange={(e) => moveStage(it.jobCandidateId, e.target.value)}
                        aria-label={`Stage for ${it.candidateName}`}
                        className="rounded-md border border-[#E6EAF0] bg-white px-2 py-1 text-xs"
                      >
                        {PIPELINE_STAGES.map((s) => (
                          <option key={s.id} value={s.id}>{s.label}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3.5 px-6 text-right text-xs text-[#667085]">{formatDate(it.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="overflow-x-auto pb-4">
          <div className="flex gap-4 min-w-max">
            {PIPELINE_STAGES.map((stage) => {
              const colItems = items.filter((it) => it.pipelineStatus === stage.id);
              return (
                <div
                  key={stage.id}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragId) {
                      void moveStage(dragId, stage.id);
                      setDragId(null);
                    }
                  }}
                  className="w-[268px] shrink-0 bg-[#EEF2F7]/70 rounded-xl p-3 flex flex-col min-h-[340px]"
                >
                  <div className="flex items-center justify-between px-1 mb-3">
                    <span className="text-xs font-semibold text-[#101828]">{stage.label}</span>
                    <span className="font-mono text-xs text-[#667085] tabular-nums">{colItems.length}</span>
                  </div>
                  <div className="space-y-2.5 flex-1">
                    {colItems.map((it) => (
                      <div
                        key={it.jobCandidateId}
                        draggable
                        onDragStart={() => setDragId(it.jobCandidateId)}
                        className="bg-white border border-[#E6EAF0] rounded-lg p-3.5 cursor-grab active:cursor-grabbing space-y-2"
                      >
                        <Link
                          to={`/app/candidates/${it.jobCandidateId}`}
                          className="font-semibold text-sm text-[#101828] hover:text-[#4169E1] block truncate"
                        >
                          {it.candidateName}
                        </Link>
                        <div className="text-xs text-[#667085] truncate">{it.jobTitle}</div>
                        <div className="flex items-center justify-between text-xs pt-1 border-t border-[#F1F5F9]">
                          <span className="font-mono tabular-nums font-medium text-[#101828]">
                            {it.evidenceMatchScore !== null ? `${it.evidenceMatchScore.toFixed(0)}% match` : 'Unscreened'}
                          </span>
                          <select
                            value={it.pipelineStatus}
                            onChange={(e) => moveStage(it.jobCandidateId, e.target.value)}
                            aria-label={`Move ${it.candidateName} to stage`}
                            className="text-[11px] text-[#667085] bg-transparent border border-[#E6EAF0] rounded px-1 py-0.5"
                          >
                            {PIPELINE_STAGES.map((s) => (
                              <option key={s.id} value={s.id}>{s.label}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </AppLayout>
  );
}

interface PoolCandidate {
  id: string;
  fullName: string;
  email: string | null;
  location: string | null;
  parsedProfile: ParsedCandidateProfile;
  isDemo: boolean;
  createdAt: string;
  applications: {
    jobCandidateId: string;
    jobId: string;
    jobTitle: string;
    pipelineStatus: string;
    evidenceMatchScore: number | null;
  }[];
}

export function TalentPoolPage() {
  const { apiFetch, activeWorkspace, toast } = useAuth();
  const [candidates, setCandidates] = useState<PoolCandidate[]>([]);
  const [jobs, setJobs] = useState<{ id: string; title: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [assignJobMap, setAssignJobMap] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!activeWorkspace) return;
    setLoading(true);
    Promise.all([
      apiFetch<{ candidates: PoolCandidate[] }>('/api/candidates'),
      apiFetch<{ jobs: { id: string; title: string }[] }>('/api/jobs'),
    ])
      .then(([cRes, jRes]) => {
        setCandidates(cRes.candidates || []);
        setJobs(jRes.jobs || []);
      })
      .catch((err) => toast(err instanceof Error ? err.message : 'Unable to load talent pool.', 'error'))
      .finally(() => setLoading(false));
  }, [activeWorkspace?.workspaceId, apiFetch, toast]);

  const filtered = candidates.filter((c) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      c.fullName.toLowerCase().includes(q) ||
      (c.location || '').toLowerCase().includes(q) ||
      (c.parsedProfile?.technicalSkills || []).some((s) => s.toLowerCase().includes(q))
    );
  });

  const handleAssign = async (candidateId: string) => {
    const jobId = assignJobMap[candidateId] || jobs[0]?.id;
    if (!jobId) return;
    try {
      await apiFetch(`/api/candidates/${candidateId}/assign-job`, {
        method: 'POST',
        body: JSON.stringify({ jobId }),
      });
      toast('Assigned candidate to job opening.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Assignment failed.', 'error');
    }
  };

  return (
    <AppLayout title="Talent Pool" breadcrumbs={[{ label: 'Recruitment' }, { label: 'Talent pool' }]}>
      <div className="mb-6">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#101828]">Talent pool</h1>
        <p className="mt-1 text-sm text-[#667085]">Searchable directory of parsed candidate records retained under your workspace policy.</p>
      </div>

      <Card className="p-4 mb-5">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-[#667085] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, skill, or location..."
            aria-label="Search talent pool"
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#E6EAF0] focus:outline-none focus:border-[#4169E1]"
          />
        </div>
      </Card>

      {loading ? (
        <SkeletonRows rows={5} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No candidates in your talent pool"
          description="Uploaded resumes automatically appear here so you can reuse profiles across future roles."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm min-w-[820px]">
              <thead className="bg-[#F8FAFC] border-b border-[#E6EAF0] text-xs font-semibold text-[#667085]">
                <tr>
                  <th className="py-3 px-6">Candidate</th>
                  <th className="py-3 px-4">Skills</th>
                  <th className="py-3 px-4">Applications</th>
                  <th className="py-3 px-6 text-right">Assign to job</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6EAF0]">
                {filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3.5 px-6">
                      <Link
                        to={`/app/candidates/${c.applications[0]?.jobCandidateId || c.id}`}
                        className="font-semibold text-[#101828] hover:text-[#4169E1]"
                      >
                        {c.fullName}
                      </Link>
                      <div className="text-xs text-[#667085]">
                        {c.location || 'Unspecified'}
                        {c.parsedProfile?.totalYearsEstimate !== null && ` · ${c.parsedProfile.totalYearsEstimate} yrs`}
                        {c.isDemo && ' · DEMO'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#667085] max-w-xs truncate">
                      {(c.parsedProfile?.technicalSkills || []).slice(0, 6).join(' · ') || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#172033]">
                      {c.applications.map((a) => `${a.jobTitle} (${PIPELINE_STAGE_LABELS[a.pipelineStatus as PipelineStage] || a.pipelineStatus})`).join(', ') || 'None'}
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      {jobs.length > 0 && (
                        <div className="inline-flex items-center gap-2">
                          <select
                            value={assignJobMap[c.id] || jobs[0].id}
                            onChange={(e) => setAssignJobMap((prev) => ({ ...prev, [c.id]: e.target.value }))}
                            aria-label={`Choose job for ${c.fullName}`}
                            className="rounded-md border border-[#E6EAF0] bg-white px-2 py-1 text-xs"
                          >
                            {jobs.map((j) => (
                              <option key={j.id} value={j.id}>{j.title}</option>
                            ))}
                          </select>
                          <Button variant="secondary" size="sm" onClick={() => handleAssign(c.id)}>
                            Assign
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </AppLayout>
  );
}
