import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Compass,
  RefreshCw,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { AppLayout } from '../components/layout/AppLayout';
import {
  Button,
  Card,
  EmptyState,
  formatDateTime,
  ProgressBar,
  SkeletonRows,
  StatCard,
  StatusText,
} from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';
import { JobUnifiedIntakeCard } from '../components/intelligence/JobUnifiedIntakeCard';
import {
  DEFAULT_DIMENSION_WEIGHTS,
  DIMENSION_META,
  REQUIREMENT_CLASS_META,
  TALENT_FIRST_POLICY_NOTICE,
  TALENT_TIER_META,
  TALENT_TIER_ORDER,
  type ClassifiedCriterion,
  type EvaluationDimensionWeights,
  type RequirementClass,
  type TalentTierKey,
} from '../lib/talentFirst';

interface JobOption {
  id: string;
  title: string;
  department: string;
  status: string;
}

interface RankedCandidate {
  rank: number;
  jobCandidateId: string;
  source?: 'applicant_portal' | 'recruiter_upload';
  originalFilename?: string;
  projectsCount?: number;
  screeningStatus?: string;
  fullName: string;
  email: string | null;
  pipelineStatus: string;
  overallMatchScore: number;
  evidenceConfidence: number;
  aiRecommendedTier: TalentTierKey;
  effectiveTier: TalentTierKey;
  humanOverrideTier: string | null;
  humanOverrideReason: string | null;
  demonstratedStrengths: string[];
  skillGaps: string[];
  unverifiedRequirements: string[];
  strengthsBeyondJd: string[];
  nextAction: { action: string; label: string; rationale: string; skipExtraAssessmentNote?: string };
  crossRoleCount: number;
  contradictionsCount: number;
}

export function TalentIntelligencePage() {
  const { apiFetch, toast } = useAuth();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<'rankings' | 'requirements' | 'cross_role' | 'continuous'>('rankings');

  const [jobs, setJobs] = useState<JobOption[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>(searchParams.get('jobId') || '');
  const [loading, setLoading] = useState(true);

  // Rankings state
  const [rankings, setRankings] = useState<RankedCandidate[]>([]);
  const [tierCounts, setTierCounts] = useState<Record<string, number>>({});
  const [tierFilter, setTierFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'recruiter_upload' | 'applicant_portal'>('all');
  const [evaluatingAll, setEvaluatingAll] = useState(false);

  // Same-rubric comparison state
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareResult, setCompareResult] = useState<{
    comparable: boolean;
    summary: string;
    advantagesA: string[];
    advantagesB: string[];
    unverifiedNotes: string[];
  } | null>(null);

  // Requirements & Weights state
  const [criteria, setCriteria] = useState<ClassifiedCriterion[]>([]);
  const [weights, setWeights] = useState<EvaluationDimensionWeights>({ ...DEFAULT_DIMENSION_WEIGHTS });
  const [issues, setIssues] = useState<Array<{ severity: string; code: string; message: string; suggestion: string }>>([]);
  const [classifying, setClassifying] = useState(false);
  const [savingReq, setSavingReq] = useState(false);
  const [savingWeights, setSavingWeights] = useState(false);

  // Cross-role state
  const [crossRole, setCrossRole] = useState<
    Array<{
      jobCandidateId: string;
      candidateName: string;
      originalJobTitle: string;
      effectiveTier: TalentTierKey;
      alternatives: Array<{
        jobId: string;
        jobTitle: string;
        department: string;
        fitScore: number;
        matchedEvidence: string[];
        rationale: string;
        consentNote: string;
      }>;
    }>
  >([]);

  // Continuous intelligence & audit state
  const [continuous, setContinuous] = useState<any>(null);

  const loadJobs = useCallback(async () => {
    try {
      const res = await apiFetch<{ jobs: JobOption[] }>('/api/jobs');
      const list = res.jobs || [];
      setJobs(list);
      if (!selectedJobId && list.length > 0) {
        setSelectedJobId(list[0].id);
      }
    } catch {
      setJobs([]);
    }
  }, [apiFetch, selectedJobId]);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  const loadJobRankings = useCallback(async (jobId: string) => {
    if (!jobId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [rRes, reqRes] = await Promise.all([
        apiFetch<{ candidates: RankedCandidate[]; tierCounts: Record<string, number> }>(
          `/api/talent-first/jobs/${jobId}/rankings`,
        ),
        apiFetch<{
          criteria: ClassifiedCriterion[];
          weights: EvaluationDimensionWeights;
          issues: Array<{ severity: string; code: string; message: string; suggestion: string }>;
        }>(`/api/talent-first/jobs/${jobId}/requirements`),
      ]);
      setRankings(rRes.candidates || []);
      setTierCounts(rRes.tierCounts || {});
      setCriteria(reqRes.criteria || []);
      setWeights(reqRes.weights || { ...DEFAULT_DIMENSION_WEIGHTS });
      setIssues(reqRes.issues || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load talent intelligence data.', 'error');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, toast]);

  const loadSecondary = useCallback(async () => {
    try {
      const [cr, ci] = await Promise.all([
        apiFetch<{ suggestions: typeof crossRole }>('/api/talent-first/cross-role'),
        apiFetch<any>('/api/talent-first/continuous-intelligence'),
      ]);
      setCrossRole(cr.suggestions || []);
      setContinuous(ci);
    } catch {
      // keep existing state
    }
  }, [apiFetch]);

  useEffect(() => {
    if (selectedJobId) {
      void loadJobRankings(selectedJobId);
    } else if (jobs.length === 0) {
      setLoading(false);
    }
    void loadSecondary();
  }, [selectedJobId, jobs.length, loadJobRankings, loadSecondary]);

  const handleEvaluateAll = async () => {
    if (!selectedJobId) return;
    setEvaluatingAll(true);
    try {
      const res = await apiFetch<{ evaluatedCount: number; total: number }>(
        `/api/talent-first/jobs/${selectedJobId}/evaluate-all`,
        { method: 'POST' },
      );
      toast(`Re-evaluated ${res.evaluatedCount}/${res.total} applicant(s) without auto-rejection.`, 'success');
      await loadJobRankings(selectedJobId);
      await loadSecondary();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Re-evaluation failed.', 'error');
    } finally {
      setEvaluatingAll(false);
    }
  };

  const handleClassifyRequirements = async () => {
    if (!selectedJobId) return;
    setClassifying(true);
    try {
      const res = await apiFetch<{ criteria: ClassifiedCriterion[]; issues: typeof issues }>(
        `/api/talent-first/jobs/${selectedJobId}/requirements/classify`,
        { method: 'POST' },
      );
      setCriteria(res.criteria || []);
      setIssues(res.issues || []);
      toast('Requirements classified into Essential, Important, Trainable, Preferred, and Transferable.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Classification failed.', 'error');
    } finally {
      setClassifying(false);
    }
  };

  const handleSaveRequirements = async () => {
    if (!selectedJobId) return;
    setSavingReq(true);
    try {
      const res = await apiFetch<{ criteria: ClassifiedCriterion[]; issues: typeof issues }>(
        `/api/talent-first/jobs/${selectedJobId}/requirements`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            updates: criteria.map((c) => ({
              id: c.id,
              requirementClass: c.requirementClass,
              rationale: c.rationale,
            })),
          }),
        },
      );
      setCriteria(res.criteria);
      setIssues(res.issues);
      toast('Updated requirement classifications saved to audit trail.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save requirements.', 'error');
    } finally {
      setSavingReq(false);
    }
  };

  const handleSaveWeights = async () => {
    if (!selectedJobId) return;
    setSavingWeights(true);
    try {
      const res = await apiFetch<{ weights: EvaluationDimensionWeights }>(
        `/api/talent-first/jobs/${selectedJobId}/weights`,
        { method: 'PATCH', body: JSON.stringify({ weights }) },
      );
      setWeights(res.weights);
      toast('Normalized job-specific weights saved.', 'success');
      await loadJobRankings(selectedJobId);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save weights.', 'error');
    } finally {
      setSavingWeights(false);
    }
  };

  const handleCompare = async () => {
    if (compareIds.length !== 2) return;
    try {
      const res = await apiFetch<typeof compareResult>('/api/talent-first/compare', {
        method: 'POST',
        body: JSON.stringify({ candidateAId: compareIds[0], candidateBId: compareIds[1] }),
      });
      setCompareResult(res);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to compare candidates.', 'error');
    }
  };

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  };

  const filteredRankings = rankings.filter((r) => {
    const matchTier = tierFilter === 'all' || r.effectiveTier === tierFilter;
    const matchSource = sourceFilter === 'all' || (r.source ?? 'recruiter_upload') === sourceFilter;
    return matchTier && matchSource;
  });

  return (
    <AppLayout
      title="Talent Intelligence"
      breadcrumbs={[{ label: 'Intelligence' }, { label: 'Talent-First Evaluation' }]}
      actions={
        <div className="flex items-center gap-2">
          <select
            aria-label="Select job"
            value={selectedJobId}
            onChange={(e) => {
              setSelectedJobId(e.target.value);
              setCompareIds([]);
              setCompareResult(null);
            }}
            className="text-sm border border-[#E6EAF0] rounded-lg px-3 py-1.5 bg-white text-[#0F172A] max-w-[240px]"
          >
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>{j.title}</option>
            ))}
          </select>
          <Button variant="secondary" size="sm" onClick={handleEvaluateAll} disabled={evaluatingAll || !selectedJobId}>
            <RefreshCw className={`w-3.5 h-3.5 ${evaluatingAll ? 'animate-spin' : ''}`} />
            {evaluatingAll ? 'Evaluating...' : 'Refresh Rankings'}
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        <div className="bg-white border border-[#E6EAF0] rounded-xl px-4 py-3 text-xs text-[#475569] flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
          <span>{TALENT_FIRST_POLICY_NOTICE}</span>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-1 bg-white border border-[#E6EAF0] rounded-lg p-1 w-fit">
          {(
            [
              ['rankings', 'Talent Tiers & Ranking', Scale],
              ['requirements', 'JD Requirements & Weights', SlidersHorizontal],
              ['cross_role', 'Cross-Role Discovery', Compass],
              ['continuous', 'Continuous Intelligence & Audit', BarChart3],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                tab === key ? 'bg-[#0F172A] text-white' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {loading ? (
          <SkeletonRows rows={6} />
        ) : jobs.length === 0 ? (
          <EmptyState
            title="No jobs in this workspace yet"
            description="Create a job to classify requirements, configure evaluation weights, and rank applicants fairly across 5 talent tiers."
            action={
              <Link to="/app/jobs/new">
                <Button size="sm">Create your first job</Button>
              </Link>
            }
          />
        ) : tab === 'rankings' ? (
          <div className="space-y-5">
            {selectedJobId && (
              <JobUnifiedIntakeCard
                jobId={selectedJobId}
                compact
                onUpdated={async () => {
                  await loadJobRankings(selectedJobId);
                  await loadSecondary();
                }}
              />
            )}

            {/* 5-Tier Counts Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              {TALENT_TIER_ORDER.map((tk) => (
                <button
                  key={tk}
                  type="button"
                  onClick={() => setTierFilter(tierFilter === tk ? 'all' : tk)}
                  className={`text-left rounded-xl border p-4 bg-white transition-colors ${
                    tierFilter === tk ? 'border-[#2563EB] ring-1 ring-[#2563EB]' : 'border-[#E6EAF0] hover:border-[#94A3B8]'
                  }`}
                >
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    {TALENT_TIER_META[tk].shortLabel}
                  </div>
                  <div className="mt-1 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
                    {tierCounts[tk] ?? 0}
                  </div>
                  <div className="text-[11px] text-[#475569] truncate mt-0.5">
                    {TALENT_TIER_META[tk].label.split('—')[1]?.trim()}
                  </div>
                </button>
              ))}
            </div>

            {compareIds.length === 2 && (
              <Card className="p-4 flex flex-wrap items-center justify-between gap-3 bg-[#EFF6FF] border-[#BFDBFE]">
                <div className="text-xs text-[#1E3A8A]">
                  <strong>Same-rubric comparison ready:</strong> Explain why one candidate ranks above another using identical job weights.
                </div>
                <div className="flex items-center gap-2">
                  <Button size="sm" onClick={handleCompare}>Explain Ranking Delta</Button>
                  <Button size="sm" variant="ghost" onClick={() => { setCompareIds([]); setCompareResult(null); }}>Clear</Button>
                </div>
              </Card>
            )}

            {compareResult && (
              <Card className="p-5 space-y-3 border-[#BFDBFE]">
                <div className="text-sm font-semibold text-[#0F172A]">{compareResult.summary}</div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div>
                    <div className="font-semibold text-[#0F172A] mb-1">Candidate A advantages</div>
                    <ul className="list-disc pl-4 text-[#475569] space-y-0.5">
                      {(compareResult.advantagesA.length ? compareResult.advantagesA : ['No 8+ pt lead on shared assessed dimensions']).map((x, i) => <li key={i}>{x}</li>)}
                    </ul>
                  </div>
                  <div>
                    <div className="font-semibold text-[#0F172A] mb-1">Candidate B advantages</div>
                    <ul className="list-disc pl-4 text-[#475569] space-y-0.5">
                      {(compareResult.advantagesB.length ? compareResult.advantagesB : ['No 8+ pt lead on shared assessed dimensions']).map((x, i) => <li key={i}>{x}</li>)}
                    </ul>
                  </div>
                </div>
                {compareResult.unverifiedNotes.length > 0 && (
                  <div className="text-[11px] text-[#64748B] border-t border-[#E6EAF0] pt-2">
                    Unverified dimensions: {compareResult.unverifiedNotes.join(' · ')}
                  </div>
                )}
              </Card>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 bg-white border border-[#E6EAF0] rounded-lg p-1 w-fit">
                {(
                  [
                    ['all', `All sources (${rankings.length})`],
                    ['recruiter_upload', `Uploaded (${rankings.filter((r) => (r.source ?? 'recruiter_upload') === 'recruiter_upload').length})`],
                    ['applicant_portal', `Portal applicants (${rankings.filter((r) => r.source === 'applicant_portal').length})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSourceFilter(key)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      sourceFilter === key ? 'bg-[#0F172A] text-white' : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {(tierFilter !== 'all' || sourceFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setTierFilter('all');
                    setSourceFilter('all');
                  }}
                  className="text-xs text-[#2563EB] hover:underline font-medium"
                >
                  Clear filters
                </button>
              )}
            </div>

            <Card className="overflow-hidden">
              {filteredRankings.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No applicants in this filter"
                    description="Clear filters, upload resumes above, or share the Applicant Portal link so candidates can apply directly into this job."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#F6F7F9] border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                        <th className="px-3 py-3">Cmp</th>
                        <th className="px-3 py-3">Rank</th>
                        <th className="px-4 py-3">Candidate & Source</th>
                        <th className="px-4 py-3">Talent Tier</th>
                        <th className="px-4 py-3">Match / Confidence</th>
                        <th className="px-4 py-3">Strengths & Gaps</th>
                        <th className="px-4 py-3">Recommended Next Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {filteredRankings.map((c) => {
                        const meta = TALENT_TIER_META[c.effectiveTier] || TALENT_TIER_META.tier_5_insufficient;
                        const isPortal = c.source === 'applicant_portal';
                        return (
                          <tr key={c.jobCandidateId} className="hover:bg-[#F8FAFC]">
                            <td className="px-3 py-3.5">
                              <input
                                type="checkbox"
                                checked={compareIds.includes(c.jobCandidateId)}
                                onChange={() => toggleCompare(c.jobCandidateId)}
                                aria-label={`Compare ${c.fullName}`}
                              />
                            </td>
                            <td className="px-3 py-3.5 font-mono font-semibold text-[#64748B]">#{c.rank}</td>
                            <td className="px-4 py-3.5">
                              <Link to={`/app/candidates/${c.jobCandidateId}`} className="font-semibold text-[#0F172A] hover:text-[#2563EB] text-sm">
                                {c.fullName}
                              </Link>
                              <div className="text-[#64748B]">{c.email || c.originalFilename || '—'}</div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                                <span className={isPortal ? 'text-[#2563EB] font-medium' : 'text-[#475569] font-medium'}>
                                  {isPortal ? 'Applicant portal' : 'Recruiter upload'}
                                </span>
                                {c.screeningStatus && c.screeningStatus !== 'completed' && (
                                  <span className="text-[#B45309]">· {c.screeningStatus}</span>
                                )}
                                {(c.projectsCount ?? 0) > 0 && (
                                  <span className="text-[#64748B]">· {c.projectsCount} project(s)</span>
                                )}
                              </div>
                              {c.contradictionsCount > 0 && (
                                <div className="text-[#B45309] font-medium mt-0.5">
                                  {c.contradictionsCount} divergent signal(s)
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <StatusText label={meta.shortLabel} tone={meta.tone} />
                              <div className="text-[11px] text-[#64748B] mt-0.5">
                                {c.humanOverrideTier ? 'Human override' : 'AI recommendation'}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 w-48 whitespace-nowrap">
                              <div className="flex items-center justify-between gap-2 font-mono text-[11px] mb-1">
                                <span className="font-semibold text-[#0F172A]">{c.overallMatchScore}% match</span>
                                <span className="text-[#64748B]">{c.evidenceConfidence}% conf</span>
                              </div>
                              <ProgressBar value={c.overallMatchScore} tone="blue" />
                            </td>
                            <td className="px-4 py-3.5 max-w-xs space-y-1">
                              {c.demonstratedStrengths.length > 0 && (
                                <div className="text-[#065F46] line-clamp-1">
                                  <strong>Strengths:</strong> {c.demonstratedStrengths.slice(0, 2).join(', ')}
                                </div>
                              )}
                              {c.skillGaps.length > 0 && (
                                <div className="text-[#92400E] line-clamp-1">
                                  <strong>Gaps:</strong> {c.skillGaps.slice(0, 2).join(', ')}
                                </div>
                              )}
                              {c.unverifiedRequirements.length > 0 && (
                                <div className="text-[#64748B] line-clamp-1">
                                  <strong>Unverified:</strong> {c.unverifiedRequirements.length} item(s)
                                </div>
                              )}
                              {c.strengthsBeyondJd.length > 0 && (
                                <div className="text-[#2563EB] line-clamp-1">
                                  <strong>Beyond JD:</strong> {c.strengthsBeyondJd.length} signal(s)
                                </div>
                              )}
                              {c.demonstratedStrengths.length === 0 &&
                                c.skillGaps.length === 0 &&
                                c.unverifiedRequirements.length === 0 &&
                                c.strengthsBeyondJd.length === 0 && (
                                  <div className="text-[#64748B]">
                                    {c.screeningStatus === 'completed'
                                      ? 'See profile for full evidence details'
                                      : 'Click Check & Rank All to extract'}
                                  </div>
                                )}
                            </td>
                            <td className="px-4 py-3.5 max-w-xs">
                              <div className="font-semibold text-[#0F172A]">{c.nextAction.label}</div>
                              <div className="text-[#64748B] line-clamp-2 mt-0.5">{c.nextAction.rationale}</div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        ) : tab === 'requirements' ? (
          <div className="space-y-6">
            {issues.length > 0 && (
              <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#92400E]">
                  <AlertTriangle className="w-4 h-4" />
                  <span>Job Requirement Health Warnings</span>
                </div>
                {issues.map((iss, idx) => (
                  <div key={idx} className="text-xs text-[#78350F]">
                    <strong>{iss.message}</strong> {iss.suggestion}
                  </div>
                ))}
              </div>
            )}

            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#0F172A]">
                    Intelligent Requirement Classification (A–E)
                  </h2>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Separate essential needs from trainable, preferred, and transferable skills. Lacking preferred or trainable skills never excludes candidates.
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={handleClassifyRequirements} disabled={classifying}>
                    <Sparkles className="w-3.5 h-3.5" />
                    {classifying ? 'Classifying...' : 'Auto-Classify (AI)'}
                  </Button>
                  <Button size="sm" onClick={handleSaveRequirements} disabled={savingReq || criteria.length === 0}>
                    {savingReq ? 'Saving...' : 'Save Classifications'}
                  </Button>
                </div>
              </div>

              {criteria.length === 0 ? (
                <p className="text-xs text-[#64748B]">No extracted criteria on this job yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#F6F7F9] border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                        <th className="px-3 py-2.5">Requirement</th>
                        <th className="px-3 py-2.5">Weight</th>
                        <th className="px-3 py-2.5">Classification</th>
                        <th className="px-3 py-2.5">Rationale</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {criteria.map((c) => (
                        <tr key={c.id}>
                          <td className="px-3 py-3 font-medium text-[#0F172A]">
                            <div>{c.name}</div>
                            <div className="text-[#64748B] font-normal line-clamp-1">{c.description}</div>
                          </td>
                          <td className="px-3 py-3 font-mono text-[#475569]">{c.weight}%</td>
                          <td className="px-3 py-3">
                            <select
                              value={c.requirementClass}
                              onChange={(e) => {
                                const next = e.target.value as RequirementClass;
                                setCriteria((prev) =>
                                  prev.map((item) => (item.id === c.id ? { ...item, requirementClass: next } : item)),
                                );
                              }}
                              className="text-xs border border-[#E6EAF0] rounded-lg px-2.5 py-1.5 bg-white text-[#0F172A]"
                            >
                              {(Object.keys(REQUIREMENT_CLASS_META) as RequirementClass[]).map((rk) => (
                                <option key={rk} value={rk}>
                                  {REQUIREMENT_CLASS_META[rk].code}. {REQUIREMENT_CLASS_META[rk].label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-3 py-3 text-[#475569]">
                            {c.rationale || REQUIREMENT_CLASS_META[c.requirementClass].description}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#0F172A]">
                    Job-Specific Evaluation Weights (10 Dimensions)
                  </h2>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Weights are automatically normalized to 100% upon saving and never applied across unrelated roles.
                  </p>
                </div>
                <Button size="sm" onClick={handleSaveWeights} disabled={savingWeights}>
                  {savingWeights ? 'Saving...' : 'Save & Re-rank'}
                </Button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {DIMENSION_META.map((dim) => (
                  <div key={dim.key} className="border border-[#E6EAF0] rounded-lg p-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-semibold text-[#0F172A]">{dim.label}</div>
                      <div className="text-[11px] text-[#64748B]">{dim.description}</div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={weights[dim.key] ?? 0}
                        onChange={(e) =>
                          setWeights((prev) => ({
                            ...prev,
                            [dim.key]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                          }))
                        }
                        className="w-16 text-right font-mono text-xs border border-[#E6EAF0] rounded px-2 py-1"
                      />
                      <span className="text-xs font-mono text-[#64748B]">%</span>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        ) : tab === 'cross_role' ? (
          <Card className="p-5 space-y-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[#0F172A]">Cross-Role Talent Discovery</h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Evidence-backed alternative roles inside this workspace — kept strictly separate from original applications and subject to applicant consent.
              </p>
            </div>
            {crossRole.length === 0 ? (
              <EmptyState
                title="No cross-role matches detected yet"
                description="Add multiple active roles with listed skills and evaluate candidates to surface evidence-backed alternative opportunities."
              />
            ) : (
              <div className="space-y-4">
                {crossRole.map((item) => (
                  <div key={item.jobCandidateId} className="border border-[#E6EAF0] rounded-xl p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <Link to={`/app/candidates/${item.jobCandidateId}`} className="font-semibold text-sm text-[#0F172A] hover:text-[#2563EB]">
                          {item.candidateName}
                        </Link>
                        <div className="text-xs text-[#64748B]">Originally applied to: {item.originalJobTitle}</div>
                      </div>
                      <StatusText
                        label={TALENT_TIER_META[item.effectiveTier]?.shortLabel || item.effectiveTier}
                        tone={TALENT_TIER_META[item.effectiveTier]?.tone || 'neutral'}
                      />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      {item.alternatives.map((alt) => (
                        <div key={alt.jobId} className="bg-[#F6F7F9] border border-[#E5E7EB] rounded-lg p-3 space-y-1">
                          <div className="flex justify-between gap-2">
                            <span className="font-semibold text-[#0F172A]">{alt.jobTitle}</span>
                            <span className="font-mono font-semibold text-[#2563EB]">{alt.fitScore}% overlap</span>
                          </div>
                          <div className="text-[#475569]">{alt.rationale}</div>
                          <div className="text-[#64748B]">Evidence: {alt.matchedEvidence.join(', ')}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        ) : (
          <div className="space-y-6">
            {continuous && (
              <>
                <div className="rounded-xl border border-[#E6EAF0] bg-[#F5F7FB] p-4 text-xs text-[#475569]">
                  <strong>Safeguard:</strong> {continuous.safeguardNotice}
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <StatCard label="Candidates Tracked" value={continuous.sampleSize} />
                  <StatCard label="Missed by Low Resume (<60%)" value={continuous.missedByResumeCount} />
                  <StatCard label="Human Tier Overrides" value={continuous.humanOverrideCount} />
                  <StatCard label="Restrictive Jobs Flagged" value={continuous.restrictiveJobs?.length ?? 0} />
                </div>
                <Card className="p-5 space-y-3">
                  <h2 className="font-display text-base font-semibold text-[#0F172A]">
                    Continuous Intelligence Insights
                  </h2>
                  <div className="space-y-3">
                    {(continuous.insights || []).map((ins: any, idx: number) => (
                      <div key={idx} className="border border-[#E6EAF0] rounded-lg p-3.5 text-xs space-y-1">
                        <div className="font-semibold text-[#0F172A]">{ins.area}</div>
                        <p className="text-[#475569]">{ins.observation}</p>
                        <p className="text-[#2563EB]">{ins.recommendation}</p>
                      </div>
                    ))}
                  </div>
                </Card>
                <Card className="p-5 space-y-3">
                  <h2 className="font-display text-base font-semibold text-[#0F172A]">
                    Immutable Audit Trail (AI Recommendations vs Human Decisions)
                  </h2>
                  {(continuous.recentAudit || []).length === 0 ? (
                    <p className="text-xs text-[#64748B]">No events logged yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#F6F7F9] border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                            <th className="px-3 py-2">Actor</th>
                            <th className="px-3 py-2">Event</th>
                            <th className="px-3 py-2">Reason</th>
                            <th className="px-3 py-2 text-right">Time</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E5E7EB]">
                          {continuous.recentAudit.slice(0, 25).map((a: any) => (
                            <tr key={a.id}>
                              <td className="px-3 py-2 font-medium text-[#0F172A]">
                                {a.actorType === 'human' ? 'Human' : 'AI'}
                              </td>
                              <td className="px-3 py-2 text-[#475569]">{String(a.eventType).replace(/_/g, ' ')}</td>
                              <td className="px-3 py-2 text-[#64748B]">{a.reason || '—'}</td>
                              <td className="px-3 py-2 text-right text-[#64748B] whitespace-nowrap">
                                {formatDateTime(a.createdAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              </>
            )}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
