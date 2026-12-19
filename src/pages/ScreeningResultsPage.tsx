import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, CheckSquare, Compass, Download, Play, RefreshCw, Search, Upload, X } from 'lucide-react';
import { AppLayout } from '../components/layout/AppLayout';
import {
  Button,
  Card,
  EmptyState,
  formatDateTime,
  HumanReviewNotice,
  ProgressBar,
  recommendationTone,
  SkeletonRows,
  StatCard,
  StatusText,
} from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';
import { buildCsv } from '../lib/csv';
import { RECOMMENDATION_LABELS, EVIDENCE_STATUS_LABELS } from '../lib/scoring';
import { PIPELINE_STAGE_LABELS, type PipelineStage } from '../lib/constants';
import type { CandidateEvaluationPayload, ParsedCandidateProfile } from '../db/schema';

interface ScreenedCandidateRow {
  jobCandidateId: string;
  candidateId: string;
  fullName: string;
  email: string | null;
  location: string | null;
  originalFilename: string;
  parsingStatus: string;
  parsedProfile: ParsedCandidateProfile;
  isDemo: boolean;
  pipelineStatus: PipelineStage;
  screeningStatus: string;
  screeningError: string | null;
  evidenceMatchScore: number | null;
  evidenceCoverage: number | null;
  recommendation: string | null;
  aiSummary: string | null;
  relevantExperienceYears: number | null;
  createdAt: string;
  latestEvaluation: CandidateEvaluationPayload | null;
}

interface ScreeningRunItem {
  id: string;
  jobId: string;
  jobTitle?: string;
  status: string;
  totalCandidates: number;
  completedCandidates: number;
  failedCandidates: number;
  modelIdentifier: string;
  startedAt: string;
  completedAt: string | null;
}

export function ScreeningResultsPage() {
  const { jobId } = useParams();
  const { apiFetch, toast } = useAuth();

  const [jobTitle, setJobTitle] = useState('');
  const [candidates, setCandidates] = useState<ScreenedCandidateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [recFilter, setRecFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'score' | 'coverage' | 'experience' | 'recent'>('score');

  const [running, setRunning] = useState(false);
  const [runProgress, setRunProgress] = useState<ScreeningRunItem | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [intelByCandidate, setIntelByCandidate] = useState<
    Record<
      string,
      {
        codeReposCount: number;
        codeAnalyzedCount: number;
        evidenceStrongCount: number;
        evidenceModerateCount: number;
        evidenceTotalCount: number;
        hiddenStrengthsCount: number;
      }
    >
  >({});

  const loadData = useCallback(async () => {
    if (!jobId) return;
    setLoading(true);
    try {
      const [jobRes, candRes, intelRes] = await Promise.all([
        apiFetch<{ job: { title: string } }>(`/api/jobs/${jobId}`),
        apiFetch<{ candidates: ScreenedCandidateRow[] }>(`/api/jobs/${jobId}/candidates`),
        apiFetch<{
          byCandidate: Record<
            string,
            {
              codeReposCount: number;
              codeAnalyzedCount: number;
              evidenceStrongCount: number;
              evidenceModerateCount: number;
              evidenceTotalCount: number;
              hiddenStrengthsCount: number;
            }
          >;
        }>(`/api/intelligence/compare/${jobId}`).catch(() => ({ byCandidate: {} })),
      ]);
      setJobTitle(jobRes.job.title);
      setCandidates(candRes.candidates || []);
      setIntelByCandidate(intelRes.byCandidate || {});
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load screening results.', 'error');
    } finally {
      setLoading(false);
    }
  }, [jobId, apiFetch, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const startScreening = async (rescreenAll = false) => {
    if (!jobId) return;
    setRunning(true);
    try {
      const { run } = await apiFetch<{ run: ScreeningRunItem }>(`/api/jobs/${jobId}/screening-runs`, {
        method: 'POST',
        body: JSON.stringify({ rescreenAll }),
      });
      setRunProgress(run);

      let done = false;
      while (!done) {
        const step = await apiFetch<{ done: boolean; run: ScreeningRunItem }>(
          `/api/screening-runs/${run.id}/process-next`,
          { method: 'POST' },
        );
        setRunProgress(step.run);
        done = step.done;
      }

      toast('AI screening completed with evidence verification.', 'success');
      await loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Screening could not be started.', 'error');
    } finally {
      setRunning(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleBulkShortlist = async () => {
    if (selectedIds.length === 0) return;
    try {
      await apiFetch('/api/job-candidates/bulk-status', {
        method: 'POST',
        body: JSON.stringify({ ids: selectedIds, status: 'shortlisted', reason: 'Shortlisted from screening results' }),
      });
      toast(`Shortlisted ${selectedIds.length} candidate(s).`, 'success');
      setSelectedIds([]);
      await loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Bulk update failed.', 'error');
    }
  };

  const handleQuickStage = async (jcId: string, status: string) => {
    try {
      await apiFetch(`/api/job-candidates/${jcId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      toast(`Moved candidate to ${PIPELINE_STAGE_LABELS[status as PipelineStage]}.`, 'success');
      await loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Status update failed.', 'error');
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Rank',
      'Candidate Name',
      'Email',
      'Location',
      'Evidence Match %',
      'Evidence Coverage %',
      'Recommendation',
      'Experience (Years)',
      'Relevant Skills',
      'Top Strength',
      'Primary Missing Evidence',
      'Pipeline Stage',
      'Screening Status',
    ];
    const rows = filtered.map((c, idx) => [
      idx + 1,
      c.fullName,
      c.email || '',
      c.location || 'Unknown',
      c.evidenceMatchScore !== null ? c.evidenceMatchScore.toFixed(1) : '',
      c.evidenceCoverage !== null ? c.evidenceCoverage.toFixed(0) : '',
      c.recommendation
        ? RECOMMENDATION_LABELS[c.recommendation as keyof typeof RECOMMENDATION_LABELS] || c.recommendation
        : c.screeningStatus,
      c.relevantExperienceYears !== null ? c.relevantExperienceYears : '',
      (c.parsedProfile?.technicalSkills || []).join('; '),
      c.latestEvaluation?.strengths?.[0] || '',
      c.latestEvaluation?.missingEvidence?.[0] || '',
      PIPELINE_STAGE_LABELS[c.pipelineStatus] || c.pipelineStatus,
      c.screeningStatus,
    ]);
    const csv = buildCsv(headers, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(jobTitle || 'candidates').toLowerCase().replace(/\s+/g, '-')}-ranked.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast('Exported ranked candidate list to CSV.', 'success');
  };

  const filtered = candidates
    .filter((c) => {
      const matchQ =
        !query.trim() ||
        c.fullName.toLowerCase().includes(query.toLowerCase()) ||
        (c.parsedProfile?.technicalSkills || []).some((s) => s.toLowerCase().includes(query.toLowerCase()));
      const matchRec = recFilter === 'all' || c.recommendation === recFilter;
      return matchQ && matchRec;
    })
    .sort((a, b) => {
      if (sortBy === 'coverage') return (b.evidenceCoverage ?? -1) - (a.evidenceCoverage ?? -1);
      if (sortBy === 'experience') return (b.relevantExperienceYears ?? -1) - (a.relevantExperienceYears ?? -1);
      if (sortBy === 'recent') return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      return (b.evidenceMatchScore ?? -1) - (a.evidenceMatchScore ?? -1);
    });

  const compareCandidates = candidates.filter((c) => selectedIds.includes(c.jobCandidateId)).slice(0, 4);
  const allCriteriaNames = Array.from(
    new Set(
      compareCandidates.flatMap((c) => (c.latestEvaluation?.criterionEvaluations || []).map((ce) => ce.criterionName)),
    ),
  );

  const screenedCount = candidates.filter((c) => c.screeningStatus === 'completed').length;
  const strongCount = candidates.filter((c) => c.recommendation === 'strong_potential_match').length;
  const reviewCount = candidates.filter((c) => c.recommendation === 'potential_match_review').length;
  const insufficientCount = candidates.filter((c) => c.recommendation === 'insufficient_evidence').length;
  const failedCount = candidates.filter((c) => c.screeningStatus === 'failed').length;

  return (
    <AppLayout
      title="Screening Results"
      breadcrumbs={[
        { label: 'Jobs', to: '/app/jobs' },
        { label: jobTitle || 'Job', to: `/app/jobs/${jobId}` },
        { label: 'Screening results' },
      ]}
    >
      <div className="space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#101828]">
              {jobTitle || 'Screening Results'}
            </h1>
            <p className="mt-1 text-sm text-[#667085]">
              Deterministic Resume Evidence Match ranking verified against extracted resume excerpts.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to={`/app/talent-intelligence${jobId ? `?jobId=${jobId}` : ''}`}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#E6EAF0] bg-white text-sm font-medium text-[#172033] hover:bg-[#F8FAFC]"
            >
              <Compass className="w-4 h-4 text-[#2563EB]" />
              <span>Talent Tiers & Rules</span>
            </Link>
            <Link
              to={`/app/jobs/${jobId}/upload`}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#E6EAF0] bg-white text-sm font-medium text-[#172033] hover:bg-[#F8FAFC]"
            >
              <Upload className="w-4 h-4" />
              <span>Upload resumes</span>
            </Link>
            {filtered.length > 0 && (
              <Button variant="secondary" onClick={handleExportCsv}>
                <Download className="w-4 h-4" />
                <span>Export CSV</span>
              </Button>
            )}
            {screenedCount > 0 && (
              <Button variant="secondary" onClick={() => startScreening(true)} disabled={running}>
                <RefreshCw className={`w-4 h-4 ${running ? 'animate-spin' : ''}`} />
                <span>Re-screen all</span>
              </Button>
            )}
            <Button onClick={() => startScreening(false)} disabled={running || candidates.length === 0}>
              <Play className="w-4 h-4" />
              <span>{running ? 'Screening...' : 'Start AI screening'}</span>
            </Button>
          </div>
        </div>

        <HumanReviewNotice />

        {/* Live Batch Progress */}
        {runProgress && (running || runProgress.status === 'running') && (
          <Card className="p-5">
            <div className="flex items-center justify-between text-sm mb-2">
              <span className="font-semibold text-[#101828]">
                Screening in progress ({runProgress.completedCandidates + runProgress.failedCandidates} of {runProgress.totalCandidates})
              </span>
              <span className="font-mono text-xs tabular-nums text-[#667085]">
                {Math.round(
                  ((runProgress.completedCandidates + runProgress.failedCandidates) /
                    Math.max(1, runProgress.totalCandidates)) *
                    100,
                )}
                %
              </span>
            </div>
            <ProgressBar
              value={
                ((runProgress.completedCandidates + runProgress.failedCandidates) /
                  Math.max(1, runProgress.totalCandidates)) *
                100
              }
              tone="blue"
            />
          </Card>
        )}

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          <StatCard label="Total resumes" value={candidates.length} />
          <StatCard label="Screened" value={screenedCount} />
          <StatCard label="Strong matches" value={strongCount} />
          <StatCard label="Further review" value={reviewCount} />
          <StatCard label="Insufficient evidence" value={insufficientCount} />
          <StatCard label="Failures" value={failedCount} />
        </div>

        {/* Toolbar & Compare bar */}
        <Card className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-[#667085] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search candidates or skills..."
                aria-label="Search candidates"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#E6EAF0] focus:outline-none focus:border-[#4169E1]"
              />
            </div>
            <select
              value={recFilter}
              onChange={(e) => setRecFilter(e.target.value)}
              aria-label="Filter by recommendation"
              className="rounded-lg border border-[#E6EAF0] bg-white px-3 py-2 text-xs font-medium text-[#172033]"
            >
              <option value="all">All recommendations</option>
              <option value="strong_potential_match">Strong potential match</option>
              <option value="potential_match_review">Further review</option>
              <option value="insufficient_evidence">Insufficient evidence</option>
              <option value="low_evidence_alignment">Low alignment</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              aria-label="Sort candidates"
              className="rounded-lg border border-[#E6EAF0] bg-white px-3 py-2 text-xs font-medium text-[#172033]"
            >
              <option value="score">Sort: Evidence Match</option>
              <option value="coverage">Sort: Evidence Coverage</option>
              <option value="experience">Sort: Experience</option>
              <option value="recent">Sort: Recent Upload</option>
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {selectedIds.length >= 2 && selectedIds.length <= 4 && (
              <Button variant="secondary" size="sm" onClick={() => setCompareOpen(true)}>
                Compare ({selectedIds.length})
              </Button>
            )}
            {selectedIds.length >= 1 && (
              <Button size="sm" onClick={handleBulkShortlist}>
                <CheckSquare className="w-3.5 h-3.5" />
                <span>Shortlist ({selectedIds.length})</span>
              </Button>
            )}
          </div>
        </Card>

        {/* Ranked Candidates Table */}
        {loading ? (
          <SkeletonRows rows={5} />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No resumes uploaded for this job"
            description="Upload PDF or DOCX resumes—or load the five synthetic Backend Engineer PDFs—to run evidence-backed Gemini screening."
            action={
              <Link
                to={`/app/jobs/${jobId}/upload`}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#4169E1] text-white text-sm font-medium"
              >
                <Upload className="w-4 h-4" />
                <span>Upload resumes</span>
              </Link>
            }
          />
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm min-w-[1040px]">
                <thead className="bg-[#F8FAFC] border-b border-[#E6EAF0] text-xs font-semibold text-[#667085]">
                  <tr>
                    <th className="py-3 px-4 w-10">
                      <span className="sr-only">Select</span>
                    </th>
                    <th className="py-3 px-2 w-12 text-center">Rank</th>
                    <th className="py-3 px-4">Candidate</th>
                    <th className="py-3 px-4">Resume Evidence Match</th>
                    <th className="py-3 px-4">Coverage</th>
                    <th className="py-3 px-4">Recommendation</th>
                    <th className="py-3 px-4">Strengths / Missing evidence</th>
                    <th className="py-3 px-4">Stage</th>
                    <th className="py-3 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF0]">
                  {filtered.map((c, idx) => {
                    const checked = selectedIds.includes(c.jobCandidateId);
                    const skills = c.parsedProfile?.technicalSkills || [];
                    const recLabel = c.recommendation
                      ? RECOMMENDATION_LABELS[c.recommendation as keyof typeof RECOMMENDATION_LABELS] || c.recommendation
                      : c.screeningStatus === 'failed'
                      ? 'Screening failed'
                      : 'Pending screening';
                    const topStrength = c.latestEvaluation?.strengths?.[0];
                    const topGap = c.latestEvaluation?.missingEvidence?.[0];

                    return (
                      <tr key={c.jobCandidateId} className="hover:bg-[#F8FAFC] align-top">
                        <td className="py-4 px-4">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelect(c.jobCandidateId)}
                            aria-label={`Select ${c.fullName}`}
                            className="mt-1"
                          />
                        </td>
                        <td className="py-4 px-2 text-center font-mono text-xs font-semibold tabular-nums text-[#667085]">
                          #{idx + 1}
                        </td>
                        <td className="py-4 px-4 max-w-[260px]">
                          <Link
                            to={`/app/candidates/${c.jobCandidateId}`}
                            className="font-semibold text-[#101828] hover:text-[#4169E1]"
                          >
                            {c.fullName}
                          </Link>
                          <div className="text-xs text-[#667085] mt-0.5">
                            {c.location || 'Location not listed'}
                            {c.relevantExperienceYears !== null && ` · ${c.relevantExperienceYears} yrs`}
                            {c.isDemo && ' · DEMO'}
                          </div>
                          {skills.length > 0 && (
                            <div className="mt-1 text-[11px] text-[#475467] truncate">
                              {skills.slice(0, 3).join(' · ')}
                              {skills.length > 3 ? ` +${skills.length - 3} more` : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-4 px-4 w-44">
                          {c.evidenceMatchScore !== null ? (
                            <div className="space-y-1.5">
                              <div className="font-mono text-sm font-semibold tabular-nums text-[#101828]">
                                {c.evidenceMatchScore.toFixed(1)}%
                              </div>
                              <ProgressBar
                                value={c.evidenceMatchScore}
                                tone={
                                  c.evidenceMatchScore >= 75
                                    ? 'teal'
                                    : c.evidenceMatchScore >= 50
                                    ? 'blue'
                                    : 'warning'
                                }
                              />
                            </div>
                          ) : (
                            <span className="text-xs text-[#667085]">Not screened</span>
                          )}
                        </td>
                        <td className="py-4 px-4 font-mono text-xs tabular-nums text-[#172033]">
                          {c.evidenceCoverage !== null ? `${c.evidenceCoverage.toFixed(0)}%` : '—'}
                        </td>
                        <td className="py-4 px-4">
                          <StatusText
                            label={recLabel}
                            tone={c.screeningStatus === 'failed' ? 'danger' : recommendationTone(c.recommendation)}
                          />
                        </td>
                        <td className="py-4 px-4 max-w-xs text-xs space-y-1">
                          {topStrength && (
                            <div className="text-[#172033] truncate">
                              <span className="font-semibold text-[#15966A]">Strength: </span>
                              {topStrength}
                            </div>
                          )}
                          {topGap && (
                            <div className="text-[#667085] truncate">
                              <span className="font-semibold text-[#B87718]">Missing: </span>
                              {topGap}
                            </div>
                          )}
                          {!topStrength && !topGap && (
                            <span className="text-[#667085]">Run AI screening to view evidence</span>
                          )}
                        </td>
                        <td className="py-4 px-4">
                          <select
                            value={c.pipelineStatus}
                            onChange={(e) => handleQuickStage(c.jobCandidateId, e.target.value)}
                            aria-label={`Stage for ${c.fullName}`}
                            className="rounded-md border border-[#E6EAF0] bg-white px-2 py-1 text-xs font-medium text-[#172033]"
                          >
                            {Object.entries(PIPELINE_STAGE_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>{v}</option>
                            ))}
                          </select>
                        </td>
                        <td className="py-4 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-3">
                            {c.screeningStatus === 'failed' && (
                              <button
                                type="button"
                                onClick={() => startScreening(false)}
                                disabled={running}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#D94B55] hover:underline disabled:opacity-50"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>Retry</span>
                              </button>
                            )}
                            <Link
                              to={`/app/candidates/${c.jobCandidateId}`}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#4169E1] hover:underline"
                            >
                              <span>Inspect</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {/* Side-by-Side Comparison Modal */}
        {compareOpen && compareCandidates.length >= 2 && (
          <div className="fixed inset-0 z-50 bg-[#101828]/50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Candidate comparison matrix">
            <div className="bg-white border border-[#E6EAF0] rounded-2xl max-w-6xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl">
              <div className="px-6 py-4 border-b border-[#E6EAF0] flex items-center justify-between">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#101828]">Side-by-side candidate comparison</h2>
                  <p className="text-xs text-[#667085]">Comparing verified resume evidence across {compareCandidates.length} selected applicants.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setCompareOpen(false)}
                  aria-label="Close comparison"
                  className="p-2 rounded-lg text-[#667085] hover:bg-[#F5F7FB]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="overflow-auto p-6">
                <table className="w-full text-left text-sm min-w-[680px]">
                  <thead>
                    <tr className="border-b border-[#E6EAF0]">
                      <th className="py-3 pr-4 text-xs font-semibold text-[#667085] w-52">Metric / Criterion</th>
                      {compareCandidates.map((c) => (
                        <th key={c.jobCandidateId} className="py-3 px-4">
                          <div className="font-semibold text-[#101828]">{c.fullName}</div>
                          <div className="text-xs font-normal text-[#667085]">{c.location || 'Location unspecified'}</div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6EAF0]">
                    <tr>
                      <td className="py-3 pr-4 text-xs font-medium text-[#667085]">Resume Evidence Match</td>
                      {compareCandidates.map((c) => (
                        <td key={c.jobCandidateId} className="py-3 px-4 font-mono font-semibold tabular-nums">
                          {c.evidenceMatchScore !== null ? `${c.evidenceMatchScore.toFixed(1)}%` : '—'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 text-xs font-medium text-[#667085]">Evidence Coverage</td>
                      {compareCandidates.map((c) => (
                        <td key={c.jobCandidateId} className="py-3 px-4 font-mono tabular-nums">
                          {c.evidenceCoverage !== null ? `${c.evidenceCoverage.toFixed(0)}%` : '—'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 text-xs font-medium text-[#667085]">Code Repositories Analyzed</td>
                      {compareCandidates.map((c) => {
                        const intel = intelByCandidate[c.jobCandidateId];
                        return (
                          <td key={c.jobCandidateId} className="py-3 px-4 font-mono text-xs tabular-nums">
                            {intel ? `${intel.codeAnalyzedCount} / ${intel.codeReposCount}` : '0'}
                          </td>
                        );
                      })}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 text-xs font-medium text-[#667085]">Evidence Graph (Strong / Mod / Total)</td>
                      {compareCandidates.map((c) => {
                        const intel = intelByCandidate[c.jobCandidateId];
                        return (
                          <td key={c.jobCandidateId} className="py-3 px-4 font-mono text-xs tabular-nums">
                            {intel && intel.evidenceTotalCount > 0
                              ? `${intel.evidenceStrongCount} / ${intel.evidenceModerateCount} / ${intel.evidenceTotalCount}`
                              : 'Not built'}
                          </td>
                        );
                      })}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 text-xs font-medium text-[#667085]">Hidden Strengths Discovered</td>
                      {compareCandidates.map((c) => {
                        const intel = intelByCandidate[c.jobCandidateId];
                        return (
                          <td key={c.jobCandidateId} className="py-3 px-4 font-mono text-xs tabular-nums">
                            {intel ? intel.hiddenStrengthsCount : 0}
                          </td>
                        );
                      })}
                    </tr>
                    {allCriteriaNames.map((critName) => (
                      <tr key={critName}>
                        <td className="py-3 pr-4 text-xs font-medium text-[#172033]">{critName}</td>
                        {compareCandidates.map((c) => {
                          const ev = c.latestEvaluation?.criterionEvaluations.find((x) => x.criterionName === critName);
                          return (
                            <td key={c.jobCandidateId} className="py-3 px-4 text-xs align-top">
                              {ev ? (
                                <div className="space-y-1">
                                  <StatusText
                                    label={EVIDENCE_STATUS_LABELS[ev.status]}
                                    tone={
                                      ev.status === 'strong_evidence'
                                        ? 'success'
                                        : ev.status === 'partial_evidence'
                                        ? 'warning'
                                        : ev.status === 'not_evidenced'
                                        ? 'danger'
                                        : 'neutral'
                                    }
                                  />
                                  {ev.evidenceExcerpt && (
                                    <p className="text-[#667085] italic">“{ev.evidenceExcerpt.slice(0, 120)}”</p>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[#667085]">—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="px-6 py-4 border-t border-[#E6EAF0] bg-[#F8FAFC] flex items-center justify-end gap-3">
                <Button variant="secondary" onClick={() => setCompareOpen(false)}>Close</Button>
                <Button onClick={async () => { await handleBulkShortlist(); setCompareOpen(false); }}>
                  Shortlist selected ({compareCandidates.length})
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}

// Screening Runs History Index
export function ScreeningRunsListPage() {
  const { apiFetch, activeWorkspace, toast } = useAuth();
  const [runs, setRuns] = useState<ScreeningRunItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!activeWorkspace) return;
    apiFetch<{ runs: ScreeningRunItem[] }>('/api/screening-runs')
      .then((res) => setRuns(res.runs || []))
      .catch((err) => toast(err instanceof Error ? err.message : 'Unable to load screening runs.', 'error'))
      .finally(() => setLoading(false));
  }, [activeWorkspace?.workspaceId, apiFetch, toast]);

  return (
    <AppLayout title="Screening Runs" breadcrumbs={[{ label: 'Recruitment' }, { label: 'Screening runs' }]}>
      <div className="mb-6">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#101828]">Screening runs</h1>
        <p className="mt-1 text-sm text-[#667085]">Audit history of every AI batch screening run in your workspace.</p>
      </div>
      {loading ? (
        <SkeletonRows rows={4} />
      ) : runs.length === 0 ? (
        <EmptyState
          title="No screening runs yet"
          description="Open a job opening, upload resumes, and click Start AI screening to evaluate candidates."
          action={<Link to="/app/jobs" className="inline-flex items-center px-4 py-2 rounded-lg bg-[#4169E1] text-white text-sm font-medium">View jobs</Link>}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm min-w-[700px]">
              <thead className="bg-[#F8FAFC] border-b border-[#E6EAF0] text-xs font-semibold text-[#667085]">
                <tr>
                  <th className="py-3 px-6">Job</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Completed / Total</th>
                  <th className="py-3 px-4">Failed</th>
                  <th className="py-3 px-4">Started</th>
                  <th className="py-3 px-6 text-right">Results</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6EAF0]">
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3.5 px-6 font-medium text-[#101828]">{r.jobTitle}</td>
                    <td className="py-3.5 px-4">
                      <StatusText
                        label={r.status.replace(/_/g, ' ')}
                        tone={r.status === 'completed' ? 'success' : r.status === 'running' ? 'info' : 'warning'}
                      />
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs tabular-nums">
                      {r.completedCandidates} / {r.totalCandidates}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-[#D94B55]">{r.failedCandidates}</td>
                    <td className="py-3.5 px-4 text-xs text-[#667085]">{formatDateTime(r.startedAt)}</td>
                    <td className="py-3.5 px-6 text-right">
                      <Link to={`/app/jobs/${r.jobId}/screening`} className="text-xs font-medium text-[#4169E1] hover:underline">
                        Open results →
                      </Link>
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
