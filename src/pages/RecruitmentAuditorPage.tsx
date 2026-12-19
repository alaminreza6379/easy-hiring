import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  FileSearch,
  Info,
  Loader2,
  Scale,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AppLayout } from '../components/layout/AppLayout';
import {
  Button,
  Card,
  EmptyState,
  SkeletonRows,
  StatCard,
  formatDateTime,
} from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';
import type { RecruitmentAuditPayload } from '../db/schema';

interface AuditReportRecord {
  id: string;
  report: RecruitmentAuditPayload;
  modelIdentifier: string;
  createdAt: string;
}

const QUAL_BADGE: Record<string, string> = {
  required: 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]',
  potentially_unnecessary: 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]',
  needs_clarification: 'bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]',
};

export function RecruitmentAuditorPage() {
  const { apiFetch, toast } = useAuth();
  const [reports, setReports] = useState<AuditReportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ reports: AuditReportRecord[] }>('/api/recruitment-audit/reports');
      setReports(data.reports || []);
      setSelectedId((prev) => {
        if (prev && data.reports.some((r) => r.id === prev)) return prev;
        return data.reports[0]?.id ?? null;
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load audit reports.', 'error');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, toast]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const handleRunAudit = async () => {
    setRunning(true);
    try {
      const res = await apiFetch<{ report: AuditReportRecord }>('/api/recruitment-audit/run', {
        method: 'POST',
      });
      toast('Recruitment intelligence audit generated.', 'success');
      await loadReports();
      setSelectedId(res.report.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Audit run failed.', 'error');
    } finally {
      setRunning(false);
    }
  };

  const active = useMemo(
    () => reports.find((r) => r.id === selectedId) ?? reports[0] ?? null,
    [reports, selectedId],
  );

  const stageChartData = useMemo(() => {
    if (!active?.report?.metrics?.stageCounts) return [];
    return Object.entries(active.report.metrics.stageCounts).map(([stage, count]) => ({
      stage: stage.replace(/_/g, ' '),
      count,
    }));
  }, [active]);

  return (
    <AppLayout
      breadcrumbs={[{ label: 'Intelligence' }, { label: 'Recruitment Auditor' }]}
      actions={
        <Button size="sm" onClick={() => void handleRunAudit()} disabled={running}>
          {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          <span>{running ? 'Running Audit...' : 'Run Workspace Audit'}</span>
        </Button>
      }
    >
      <div className="space-y-6">
        <div className="flex flex-col gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#101828]">
              Recruitment Intelligence Auditor
            </h1>
            <p className="mt-1 text-sm text-[#667085]">
              Optional workspace audit assessing job description quality, unnecessary requirements, pipeline conversion bottlenecks, practical testing coverage, rubric alignment, and fairness signals for human review.
            </p>
          </div>
          <div className="bg-[#F8FAFC] border border-[#E6EAF0] rounded-xl px-4 py-3 flex items-start gap-2.5 text-xs text-[#475467]">
            <Info className="w-4 h-4 text-[#4169E1] shrink-0 mt-0.5" />
            <div>
              <strong className="font-semibold text-[#101828]">Human-review boundary:</strong>{' '}
              This auditor analyzes hiring process artifacts and aggregate funnel metrics only. It never infers protected candidate characteristics, and all fairness or consistency signals require human review.
            </div>
          </div>
        </div>

        {loading ? (
          <Card className="p-6">
            <SkeletonRows rows={6} />
          </Card>
        ) : !active ? (
          <EmptyState
            title="No workspace audits generated yet"
            description="Run your first Recruitment Intelligence Audit to analyze live job descriptions, pipeline stages, bottlenecks, and evaluation consistency."
            action={
              <Button onClick={() => void handleRunAudit()} disabled={running}>
                {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSearch className="w-4 h-4" />}
                <span>Run Workspace Audit</span>
              </Button>
            }
          />
        ) : (
          <div className="space-y-6">
            {reports.length > 1 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#667085]">Audit history:</span>
                {reports.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedId(r.id)}
                    className={`px-3 py-1 rounded-lg text-xs font-medium border ${
                      r.id === active.id
                        ? 'bg-[#101828] text-white border-[#101828]'
                        : 'bg-white text-[#475467] border-[#E6EAF0] hover:bg-[#F5F7FB]'
                    }`}
                  >
                    {formatDateTime(r.createdAt)}
                  </button>
                ))}
              </div>
            )}

            {/* Deterministic Funnel KPI Row */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard
                label="Screening → Interview Rate"
                value={`${active.report.metrics.screeningToInterviewRate}%`}
                subtext={`${active.report.metrics.interviewCandidates} of ${active.report.metrics.screenedCandidates} screened`}
              />
              <StatCard
                label="Candidate Drop-Off / Rejected"
                value={`${active.report.metrics.dropOffRate}%`}
                subtext={`${active.report.metrics.rejectedCandidates} of ${active.report.metrics.totalCandidates} total`}
              />
              <StatCard
                label="Avg Days in Pipeline"
                value={active.report.metrics.avgDaysInPipeline}
                subtext={`${active.report.metrics.stalledCandidatesCount} stalled >14 days`}
              />
              <StatCard
                label="Practical & Assessment Coverage"
                value={`${active.report.metrics.practicalTestsSubmitted} / ${active.report.metrics.assessmentSessionsCompleted}`}
                subtext="Practical submitted / Tests completed"
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <Card className="lg:col-span-7 p-5 space-y-2">
                <h2 className="font-display text-base font-semibold text-[#101828]">Executive Summary</h2>
                <p className="text-sm text-[#344054] leading-relaxed">{active.report.summary}</p>
                <div className="pt-2 text-xs text-[#667085] flex flex-wrap gap-4">
                  <span>Jobs audited: {active.report.metrics.totalJobs}</span>
                  <span>Reviewers: {active.report.metrics.reviewerCount}</span>
                  <span>Recruiter notes: {active.report.metrics.noteCount}</span>
                </div>
              </Card>

              <Card className="lg:col-span-5 p-5">
                <h2 className="font-display text-sm font-semibold text-[#101828] flex items-center gap-2 mb-3">
                  <BarChart3 className="w-4 h-4 text-[#4169E1]" />
                  <span>Pipeline Stage Distribution</span>
                </h2>
                {stageChartData.length === 0 ? (
                  <p className="text-xs text-[#667085]">No candidate pipeline data yet.</p>
                ) : (
                  <div className="h-44 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={stageChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E6EAF0" />
                        <XAxis dataKey="stage" tick={{ fontSize: 11, fill: '#667085' }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#667085' }} />
                        <Tooltip />
                        <Bar dataKey="count" fill="#4169E1" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Card>
            </div>

            {/* JD Quality & Qualifications Audit */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card className="p-5 space-y-3">
                <h2 className="font-display text-base font-semibold text-[#101828]">Job Description Quality</h2>
                {active.report.jdQualityFindings.length === 0 ? (
                  <p className="text-xs text-[#667085]">No job description findings recorded.</p>
                ) : (
                  <div className="space-y-3">
                    {active.report.jdQualityFindings.map((item, idx) => (
                      <div key={idx} className="rounded-lg border border-[#E6EAF0] bg-[#F8FAFC] p-3 text-xs space-y-1">
                        <div className="font-semibold text-[#101828]">{item.jobTitle}</div>
                        <p className="text-[#344054]">{item.assessment}</p>
                        <p className="text-[#1E40AF]">
                          <strong className="font-semibold">Recommendation:</strong> {item.recommendation}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="p-5 space-y-3">
                <h2 className="font-display text-base font-semibold text-[#101828]">Qualification Necessity Audit</h2>
                {active.report.qualificationAudit.length === 0 ? (
                  <p className="text-xs text-[#667085]">No qualification flags found.</p>
                ) : (
                  <div className="space-y-2.5">
                    {active.report.qualificationAudit.map((q, idx) => (
                      <div key={idx} className="rounded-lg border border-[#E6EAF0] p-3 text-xs space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#101828]">{q.item}</span>
                          <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${QUAL_BADGE[q.classification] || QUAL_BADGE.needs_clarification}`}>
                            {q.classification.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <p className="text-[#475467]">{q.reasoning}</p>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>

            {/* Bottlenecks & Consistency */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card className="p-5 space-y-3">
                <h2 className="font-display text-base font-semibold text-[#101828] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#B87718]" />
                  <span>Pipeline Bottlenecks & Drop-Off</span>
                </h2>
                {active.report.bottlenecksAndDropOff.length === 0 ? (
                  <p className="text-xs text-[#667085]">No significant stage bottlenecks detected.</p>
                ) : (
                  <div className="space-y-2.5">
                    {active.report.bottlenecksAndDropOff.map((b, idx) => (
                      <div key={idx} className="rounded-lg border border-[#E6EAF0] bg-[#F8FAFC] p-3 text-xs space-y-1">
                        <div className="font-semibold text-[#101828]">{b.stage}</div>
                        <p className="text-[#344054]">{b.issue}</p>
                        <p className="text-[#065F46] font-medium">Next step: {b.suggestedAction}</p>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="p-5 space-y-3">
                <h2 className="font-display text-base font-semibold text-[#101828] flex items-center gap-2">
                  <Scale className="w-4 h-4 text-[#4169E1]" />
                  <span>Evaluation Consistency Signals</span>
                </h2>
                {active.report.consistencySignals.length === 0 ? (
                  <p className="text-xs text-[#667085]">No evaluation inconsistency alerts raised.</p>
                ) : (
                  <div className="space-y-2.5">
                    {active.report.consistencySignals.map((c, idx) => (
                      <div key={idx} className="rounded-lg border border-[#E6EAF0] bg-[#F8FAFC] p-3 text-xs space-y-1">
                        <div className="font-semibold text-[#101828]">{c.area}</div>
                        <p className="text-[#344054]">{c.observation}</p>
                        <p className="text-[#1E40AF]">Action: {c.action}</p>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>

            {/* Practical Testing, Rubric Alignment & Fairness Signals */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card className="p-5 space-y-3">
                <h2 className="font-display text-base font-semibold text-[#101828] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#15966A]" />
                  <span>Practical Testing & Rubric Alignment</span>
                </h2>
                <p className="text-sm text-[#344054] leading-relaxed">
                  {active.report.practicalTestingAssessment}
                </p>
                {active.report.rubricAlignmentNotes.length > 0 && (
                  <ul className="space-y-1.5 text-xs text-[#475467] list-disc pl-4 pt-1">
                    {active.report.rubricAlignmentNotes.map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card className="p-5 space-y-3 border-[#FDE68A] bg-[#FFFBEB]/60">
                <h2 className="font-display text-base font-semibold text-[#92400E] flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4" />
                  <span>Fairness Signals (For Human Review Only)</span>
                </h2>
                {active.report.fairnessSignalsForHumanReview.length === 0 ? (
                  <p className="text-xs text-[#92400E]">No specific fairness risk signals flagged in this audit window.</p>
                ) : (
                  <div className="space-y-2.5">
                    {active.report.fairnessSignalsForHumanReview.map((f, idx) => (
                      <div key={idx} className="rounded-lg border border-[#FDE68A] bg-white p-3 text-xs space-y-1">
                        <div className="font-semibold text-[#92400E]">{f.signal}</div>
                        <p className="text-[#344054]">{f.explanation}</p>
                        <p className="text-[#101828] font-medium">Human action: {f.humanAction}</p>
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-[11px] text-[#92400E]/90 pt-1">{active.report.disclaimer}</p>
              </Card>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
