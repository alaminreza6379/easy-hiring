import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Download, FileText, MessageSquarePlus, Trash2, Wand2 } from 'lucide-react';
import { AppLayout } from '../components/layout/AppLayout';
import {
  Avatar,
  Button,
  Card,
  ConfirmDialog,
  evidenceTone,
  formatDate,
  formatDateTime,
  HumanReviewNotice,
  ProgressBar,
  recommendationTone,
  SkeletonRows,
  StatusText,
} from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';
import { calculateCategoryMatchBreakdown, EVIDENCE_STATUS_LABELS, RECOMMENDATION_LABELS } from '../lib/scoring';
import { hasPermission, PIPELINE_STAGE_LABELS, type PipelineStage } from '../lib/constants';
import type {
  CandidateEvaluationPayload,
  ExtractedResumePage,
  InterviewQuestionItem,
  ParsedCandidateProfile,
} from '../db/schema';
import {
  CandidateCodeIntelTab,
  CandidateEvidenceGraphTab,
  CandidateHiddenStrengthsTab,
} from '../components/intelligence/CandidateIntelligenceTabs';
import { CandidateTalentBriefingTab } from '../components/intelligence/CandidateTalentBriefingTab';

interface CandidateDetailResponse {
  jobCandidate: {
    id: string;
    pipelineStatus: PipelineStage;
    screeningStatus: string;
    evidenceMatchScore: number | null;
    evidenceCoverage: number | null;
    recommendation: string | null;
    aiSummary: string | null;
    interviewQuestions: InterviewQuestionItem[];
    isDemo: boolean;
    createdAt: string;
    updatedAt: string;
  };
  candidate: {
    id: string;
    fullName: string;
    email: string | null;
    phone: string | null;
    location: string | null;
    professionalSummary: string | null;
    parsedProfile: ParsedCandidateProfile;
    originalFilename: string;
    pageCount: number;
    parsingStatus: string;
    extractedText?: string | null;
    extractedPages?: ExtractedResumePage[];
    createdAt: string;
  };
  job: {
    id: string;
    title: string;
    department: string;
    location: string;
  };
  latestEvaluation: {
    id: string;
    modelIdentifier: string;
    evaluation: CandidateEvaluationPayload;
    createdAt: string;
  } | null;
  notes: {
    id: string;
    noteType: string;
    content: string;
    createdAt: string;
    authorName: string | null;
    authorEmail: string | null;
  }[];
  events: {
    id: string;
    previousStatus: string | null;
    newStatus: string;
    reason: string | null;
    createdAt: string;
    changedByName: string | null;
  }[];
}

export function CandidateProfilePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { apiFetch, getActiveToken, activeWorkspace, toast } = useAuth();
  const [data, setData] = useState<CandidateDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'overview' | 'evaluation' | 'talent_briefing' | 'experience' | 'skills' | 'projects' | 'education' | 'code_intel' | 'evidence_graph' | 'hidden_strengths' | 'interviews' | 'activity'>('evaluation');
  const [showResumeSideBySide, setShowResumeSideBySide] = useState(false);
  const [noteContent, setNoteContent] = useState('');
  const [noteType, setNoteType] = useState<'note' | 'feedback' | 'interview_decision'>('note');
  const [savingNote, setSavingNote] = useState(false);
  const [generatingQs, setGeneratingQs] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const loadProfile = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const res = await apiFetch<CandidateDetailResponse>(`/api/candidates/${id}`);
      setData(res);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load candidate.', 'error');
    } finally {
      setLoading(false);
    }
  }, [id, apiFetch, toast]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const updateStage = async (status: string) => {
    if (!data) return;
    try {
      await apiFetch(`/api/job-candidates/${data.jobCandidate.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      toast(`Updated stage to ${PIPELINE_STAGE_LABELS[status as PipelineStage]}.`, 'success');
      await loadProfile();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Stage update failed.', 'error');
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data || noteContent.trim().length < 2) return;
    setSavingNote(true);
    try {
      await apiFetch(`/api/job-candidates/${data.jobCandidate.id}/notes`, {
        method: 'POST',
        body: JSON.stringify({ content: noteContent.trim(), noteType }),
      });
      setNoteContent('');
      toast('Note saved to candidate profile.', 'success');
      await loadProfile();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save note.', 'error');
    } finally {
      setSavingNote(false);
    }
  };

  const handleGenerateQuestions = async () => {
    if (!data) return;
    setGeneratingQs(true);
    try {
      await apiFetch(`/api/job-candidates/${data.jobCandidate.id}/interview-questions`, {
        method: 'POST',
      });
      setTab('interviews');
      toast('Generated tailored interview questions.', 'success');
      await loadProfile();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to generate questions.', 'error');
    } finally {
      setGeneratingQs(false);
    }
  };

  const handleDownloadResume = async () => {
    if (!data) return;
    try {
      const token = await getActiveToken();
      const res = await fetch(`/api/resumes/${data.candidate.id}/download`, {
        headers: {
          Authorization: `Bearer ${token}`,
          ...(activeWorkspace ? { 'x-workspace-id': activeWorkspace.workspaceId } : {}),
        },
      });
      if (!res.ok) throw new Error('Resume file unavailable.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = data.candidate.originalFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to download resume.', 'error');
    }
  };

  const handleDeleteCandidate = async () => {
    if (!data) return;
    try {
      await apiFetch(`/api/candidates/${data.candidate.id}`, { method: 'DELETE' });
      toast('Candidate record and private resume deleted.', 'success');
      navigate(`/app/jobs/${data.job.id}/screening`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const role = activeWorkspace?.role ?? 'REVIEWER';

  return (
    <AppLayout
      title={data?.candidate.fullName || 'Candidate'}
      breadcrumbs={[
        { label: 'Jobs', to: '/app/jobs' },
        ...(data ? [{ label: data.job.title, to: `/app/jobs/${data.job.id}/screening` }] : []),
        { label: data?.candidate.fullName || 'Profile' },
      ]}
    >
      {loading || !data ? (
        <SkeletonRows rows={6} />
      ) : (
        <div className="space-y-6">
          {/* Header */}
          <Card className="p-6">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
              <div className="flex items-start gap-4">
                <Avatar name={data.candidate.fullName} size="lg" />
                <div>
                  <h1 className="font-display text-2xl font-bold text-[#101828]">
                    {data.candidate.fullName}
                  </h1>
                  <div className="mt-1 text-sm text-[#667085] flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>{data.candidate.email || 'Email not found'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{data.candidate.location || 'Location not listed'}</span>
                    {data.candidate.phone && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{data.candidate.phone}</span>
                      </>
                    )}
                  </div>
                  <div className="mt-1.5 text-xs text-[#667085]">
                    Applied for <Link to={`/app/jobs/${data.job.id}/screening`} className="text-[#4169E1] hover:underline font-medium">{data.job.title}</Link>
                    {' · '}
                    <span>{data.candidate.originalFilename}</span>
                    {' · '}
                    <span>Uploaded {formatDate(data.candidate.createdAt)}</span>
                    {data.jobCandidate.isDemo && ' · DEMO'}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">
                <Button variant="secondary" size="sm" onClick={handleDownloadResume}>
                  <Download className="w-3.5 h-3.5" />
                  <span>Resume</span>
                </Button>
                <Button variant="secondary" size="sm" onClick={handleGenerateQuestions} disabled={generatingQs}>
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>{generatingQs ? 'Generating...' : 'Interview questions'}</span>
                </Button>
                <Button
                  size="sm"
                  onClick={() => updateStage('shortlisted')}
                  disabled={data.jobCandidate.pipelineStatus === 'shortlisted'}
                >
                  Shortlist
                </Button>
                <Button variant="secondary" size="sm" onClick={() => updateStage('under_review')}>
                  Review
                </Button>
                <Button variant="secondary" size="sm" onClick={() => updateStage('rejected')}>
                  Reject
                </Button>
                {hasPermission(role, 'canDeleteCandidates') && (
                  <button
                    type="button"
                    onClick={() => setDeleteOpen(true)}
                    aria-label="Delete candidate"
                    className="p-2 rounded-lg text-[#667085] hover:text-[#D94B55] hover:bg-[#FEF2F2]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="mt-6 pt-5 border-t border-[#E6EAF0] grid grid-cols-2 sm:grid-cols-4 gap-5">
              <div>
                <div className="text-xs text-[#667085]">Resume Evidence Match</div>
                <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#101828]">
                  {data.jobCandidate.evidenceMatchScore !== null
                    ? `${data.jobCandidate.evidenceMatchScore.toFixed(1)}%`
                    : 'Not screened'}
                </div>
                {data.jobCandidate.evidenceMatchScore !== null && (
                  <div className="mt-1.5">
                    <ProgressBar value={data.jobCandidate.evidenceMatchScore} tone="teal" />
                  </div>
                )}
              </div>
              <div>
                <div className="text-xs text-[#667085]">Evidence Coverage</div>
                <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#101828]">
                  {data.jobCandidate.evidenceCoverage !== null
                    ? `${data.jobCandidate.evidenceCoverage.toFixed(0)}%`
                    : '—'}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#667085]">AI Recommendation</div>
                <div className="mt-1.5">
                  <StatusText
                    label={
                      data.jobCandidate.recommendation
                        ? RECOMMENDATION_LABELS[data.jobCandidate.recommendation as keyof typeof RECOMMENDATION_LABELS]
                        : 'Pending'
                    }
                    tone={recommendationTone(data.jobCandidate.recommendation)}
                  />
                </div>
              </div>
              <div>
                <div className="text-xs text-[#667085]">Pipeline Stage</div>
                <div className="mt-1 text-sm font-semibold text-[#101828]">
                  {PIPELINE_STAGE_LABELS[data.jobCandidate.pipelineStatus]}
                </div>
              </div>
            </div>
          </Card>

          <HumanReviewNotice />

          {/* Tabs */}
          <div className="flex items-center gap-1 p-1 bg-white border border-[#E6EAF0] rounded-lg overflow-x-auto w-fit max-w-full" role="tablist">
            {(
              [
                { id: 'evaluation', label: 'AI Evaluation' },
                { id: 'talent_briefing', label: 'Talent Briefing' },
                { id: 'evidence_graph', label: 'Evidence Graph' },
                { id: 'code_intel', label: 'Code Intelligence' },
                { id: 'hidden_strengths', label: 'Hidden Strengths' },
                { id: 'overview', label: 'Overview & Notes' },
                { id: 'experience', label: 'Experience' },
                { id: 'skills', label: 'Skills' },
                { id: 'projects', label: 'Projects & Certs' },
                { id: 'education', label: 'Education' },
                { id: 'interviews', label: `Interview Guide (${data.jobCandidate.interviewQuestions.length})` },
                { id: 'activity', label: 'Activity' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                  tab === t.id ? 'bg-[#101828] text-white' : 'text-[#667085] hover:text-[#101828]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'evaluation' && (() => {
            const breakdown = data.latestEvaluation
              ? calculateCategoryMatchBreakdown(data.latestEvaluation.evaluation.criterionEvaluations || [])
              : null;
            const uncertainties = data.latestEvaluation?.evaluation.uncertainties || [];
            const hasResumeText = Boolean(
              data.candidate.extractedText?.trim() || (data.candidate.extractedPages || []).length > 0,
            );

            return (
              <div className="space-y-5">
                {!data.latestEvaluation ? (
                  <Card className="p-8 text-center">
                    <p className="text-sm text-[#667085]">No AI evaluation has been generated for this candidate yet.</p>
                  </Card>
                ) : (
                  <>
                    <div className={`grid grid-cols-1 ${showResumeSideBySide && hasResumeText ? 'xl:grid-cols-12' : ''} gap-5 items-start`}>
                      <div className={`${showResumeSideBySide && hasResumeText ? 'xl:col-span-7' : ''} space-y-5`}>
                        <Card className="p-6 space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <h2 className="font-display text-base font-semibold text-[#101828]">Evaluation summary</h2>
                            {hasResumeText && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => setShowResumeSideBySide((v) => !v)}
                              >
                                <FileText className="w-3.5 h-3.5" />
                                <span>{showResumeSideBySide ? 'Hide original resume' : 'Compare with original resume'}</span>
                              </Button>
                            )}
                          </div>
                          <p className="text-sm text-[#172033] leading-relaxed">{data.latestEvaluation.evaluation.summary}</p>
                          <p className="text-xs text-[#667085] leading-relaxed">{data.latestEvaluation.evaluation.recommendationExplanation}</p>

                          {breakdown && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#E6EAF0]">
                              <div className="rounded-lg bg-[#F8FAFC] border border-[#E6EAF0] p-3.5">
                                <div className="text-xs text-[#667085]">Required / essential criteria match ({breakdown.requiredCount})</div>
                                <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#101828]">
                                  {breakdown.requiredMatchScore !== null ? `${breakdown.requiredMatchScore.toFixed(1)}%` : 'None defined'}
                                </div>
                                {breakdown.requiredMatchScore !== null && (
                                  <div className="mt-1.5">
                                    <ProgressBar value={breakdown.requiredMatchScore} tone={breakdown.requiredMatchScore >= 75 ? 'teal' : 'warning'} />
                                  </div>
                                )}
                              </div>
                              <div className="rounded-lg bg-[#F8FAFC] border border-[#E6EAF0] p-3.5">
                                <div className="text-xs text-[#667085]">Preferred criteria match ({breakdown.preferredCount})</div>
                                <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#101828]">
                                  {breakdown.preferredMatchScore !== null ? `${breakdown.preferredMatchScore.toFixed(1)}%` : 'None defined'}
                                </div>
                                {breakdown.preferredMatchScore !== null && (
                                  <div className="mt-1.5">
                                    <ProgressBar value={breakdown.preferredMatchScore} tone="blue" />
                                  </div>
                                )}
                              </div>
                            </div>
                          )}

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-[#E6EAF0]">
                            <div>
                              <h3 className="text-xs font-semibold text-[#15966A]">Documented strengths</h3>
                              <ul className="mt-2 space-y-1.5 text-sm text-[#172033] list-disc pl-4">
                                {data.latestEvaluation.evaluation.strengths.map((s, i) => (
                                  <li key={i}>{s}</li>
                                ))}
                              </ul>
                            </div>
                            <div>
                              <h3 className="text-xs font-semibold text-[#B87718]">Missing or unverified evidence</h3>
                              <ul className="mt-2 space-y-1.5 text-sm text-[#172033] list-disc pl-4">
                                {data.latestEvaluation.evaluation.missingEvidence.length > 0 ? (
                                  data.latestEvaluation.evaluation.missingEvidence.map((g, i) => <li key={i}>{g}</li>)
                                ) : (
                                  <li className="text-[#667085] list-none -ml-4">None flagged for this role.</li>
                                )}
                              </ul>
                            </div>
                          </div>

                          {uncertainties.length > 0 && (
                            <div className="rounded-lg bg-[#FFFBEB] border border-[#FDE68A] p-4 space-y-1.5">
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#92400E]">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>Potential concerns & items to verify in interview</span>
                              </div>
                              <ul className="text-xs text-[#92400E] space-y-1 list-disc pl-4">
                                {uncertainties.map((u, i) => (
                                  <li key={i}>{u}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </Card>

                        <Card className="overflow-hidden">
                          <div className="px-6 py-4 border-b border-[#E6EAF0]">
                            <h2 className="font-display text-base font-semibold text-[#101828]">
                              Criterion-by-criterion evidence
                            </h2>
                          </div>
                          <div className="divide-y divide-[#E6EAF0]">
                            {data.latestEvaluation.evaluation.criterionEvaluations.map((ce) => (
                              <div key={ce.criterionId} className="p-6 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <span className="font-semibold text-sm text-[#101828]">{ce.criterionName}</span>
                                    <span className="text-xs text-[#667085] ml-2 font-mono tabular-nums">
                                      {ce.weight}% weight · {ce.essential ? 'Essential' : 'Preferred'}
                                    </span>
                                  </div>
                                  <StatusText label={EVIDENCE_STATUS_LABELS[ce.status]} tone={evidenceTone(ce.status)} />
                                </div>
                                <p className="text-sm text-[#172033] leading-relaxed">{ce.explanation}</p>
                                {ce.evidenceExcerpt && (
                                  <blockquote className="rounded-lg bg-[#F8FAFC] border border-[#E6EAF0] px-4 py-2.5 text-xs text-[#172033]">
                                    <span className="italic">“{ce.evidenceExcerpt}”</span>
                                    <div className="mt-1.5 text-[11px] text-[#667085] flex flex-wrap items-center gap-2">
                                      {ce.evidenceSource && <span>Source: {ce.evidenceSource}</span>}
                                      <span aria-hidden="true">·</span>
                                      <span className={ce.evidenceVerified ? 'text-[#15966A] font-medium inline-flex items-center gap-1' : 'text-[#B87718]'}>
                                        {ce.evidenceVerified && <CheckCircle2 className="w-3 h-3" />}
                                        {ce.evidenceVerified ? 'Verified verbatim in resume' : 'Paraphrased or line-wrapped excerpt'}
                                      </span>
                                    </div>
                                  </blockquote>
                                )}
                                {ce.uncertainty && (
                                  <div className="text-xs text-[#B87718]">Uncertainty note: {ce.uncertainty}</div>
                                )}
                              </div>
                            ))}
                          </div>
                        </Card>
                      </div>

                      {showResumeSideBySide && hasResumeText && (
                        <Card className="xl:col-span-5 xl:sticky xl:top-6 overflow-hidden">
                          <div className="px-5 py-3.5 border-b border-[#E6EAF0] bg-[#F8FAFC] flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#101828] truncate">Original extracted resume</div>
                              <div className="text-[11px] text-[#667085] truncate">{data.candidate.originalFilename} · {data.candidate.pageCount} page(s)</div>
                            </div>
                            <Button variant="ghost" size="sm" onClick={handleDownloadResume}>
                              <Download className="w-3.5 h-3.5" />
                              <span>File</span>
                            </Button>
                          </div>
                          <div className="p-5 max-h-[75vh] overflow-y-auto space-y-4 text-xs text-[#172033] leading-relaxed font-mono whitespace-pre-wrap">
                            {(data.candidate.extractedPages || []).length > 0 ? (
                              data.candidate.extractedPages!.map((pg) => (
                                <div key={pg.page} className="space-y-1.5 border-b last:border-b-0 border-[#E6EAF0] pb-4 last:pb-0">
                                  <div className="text-[11px] font-sans font-semibold text-[#667085]">Page {pg.page}</div>
                                  <div>{pg.text}</div>
                                </div>
                              ))
                            ) : (
                              <div>{data.candidate.extractedText}</div>
                            )}
                          </div>
                        </Card>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })()}

          {tab === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <Card className="lg:col-span-2 p-6 space-y-4">
                <h2 className="font-display text-base font-semibold text-[#101828]">Extracted professional summary</h2>
                <p className="text-sm text-[#172033] leading-relaxed">
                  {data.candidate.professionalSummary || 'No summary paragraph found in resume.'}
                </p>
                {data.candidate.parsedProfile.missingFields?.length > 0 && (
                  <div className="pt-4 border-t border-[#E6EAF0] text-xs text-[#667085]">
                    Fields not found in document: {data.candidate.parsedProfile.missingFields.join(', ')}
                  </div>
                )}
              </Card>

              <Card className="p-6 space-y-4">
                <h2 className="font-display text-base font-semibold text-[#101828]">Recruiter notes & feedback</h2>
                <form onSubmit={handleAddNote} className="space-y-3">
                  <select
                    value={noteType}
                    onChange={(e) => setNoteType(e.target.value as typeof noteType)}
                    aria-label="Note type"
                    className="w-full rounded-lg border border-[#E6EAF0] px-3 py-1.5 text-xs bg-white"
                  >
                    <option value="note">General note</option>
                    <option value="feedback">Hiring feedback</option>
                    <option value="interview_decision">Interview decision</option>
                  </select>
                  <textarea
                    rows={3}
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                    placeholder="Record evidence notes or interview feedback..."
                    className="w-full rounded-lg border border-[#E6EAF0] px-3 py-2 text-sm focus:outline-none focus:border-[#4169E1]"
                  />
                  <Button type="submit" size="sm" disabled={savingNote}>
                    <MessageSquarePlus className="w-3.5 h-3.5" />
                    <span>{savingNote ? 'Saving...' : 'Add note'}</span>
                  </Button>
                </form>

                <div className="divide-y divide-[#E6EAF0] pt-2">
                  {data.notes.length === 0 ? (
                    <p className="text-xs text-[#667085]">No notes recorded yet.</p>
                  ) : (
                    data.notes.map((n) => (
                      <div key={n.id} className="py-3">
                        <div className="text-xs text-[#667085]">
                          {n.authorName || n.authorEmail || 'Reviewer'} · {n.noteType.replace('_', ' ')} · {formatDateTime(n.createdAt)}
                        </div>
                        <p className="mt-1 text-sm text-[#172033]">{n.content}</p>
                      </div>
                    ))
                  )}
                </div>
              </Card>
            </div>
          )}

          {tab === 'experience' && (
            <Card className="p-6 space-y-6">
              {data.candidate.parsedProfile.experience.length === 0 ? (
                <p className="text-sm text-[#667085]">No structured work experience extracted.</p>
              ) : (
                data.candidate.parsedProfile.experience.map((exp, i) => (
                  <div key={i} className="border-t first:border-t-0 first:pt-0 pt-5 border-[#E6EAF0]">
                    <div className="font-semibold text-sm text-[#101828]">
                      {exp.title || 'Role unspecified'} — {exp.company || 'Company unspecified'}
                    </div>
                    <div className="text-xs text-[#667085] mt-0.5">
                      {exp.dates || 'Dates not listed'} {exp.location ? `· ${exp.location}` : ''}
                    </div>
                    {exp.highlights?.length > 0 && (
                      <ul className="mt-2.5 space-y-1 text-sm text-[#172033] list-disc pl-5">
                        {exp.highlights.map((h, hi) => <li key={hi}>{h}</li>)}
                      </ul>
                    )}
                  </div>
                ))
              )}
            </Card>
          )}

          {tab === 'skills' && (
            <Card className="p-6 space-y-5">
              <div>
                <h2 className="font-display text-sm font-semibold text-[#101828]">Technical skills found in resume</h2>
                <p className="mt-2 text-sm text-[#172033] leading-relaxed">
                  {data.candidate.parsedProfile.technicalSkills.join(' · ') || 'None extracted'}
                </p>
              </div>
              <div className="pt-4 border-t border-[#E6EAF0]">
                <h2 className="font-display text-sm font-semibold text-[#101828]">Additional role-relevant skills</h2>
                <p className="mt-2 text-sm text-[#172033] leading-relaxed">
                  {data.candidate.parsedProfile.otherSkills.join(' · ') || 'None extracted'}
                </p>
              </div>
            </Card>
          )}

          {tab === 'projects' && (
            <div className="space-y-5">
              <Card className="p-6 space-y-4">
                <h2 className="font-display text-sm font-semibold text-[#101828]">Projects</h2>
                {(data.candidate.parsedProfile.projects || []).length === 0 ? (
                  <p className="text-sm text-[#667085]">Unknown / Not listed in resume.</p>
                ) : (
                  <div className="divide-y divide-[#E6EAF0]">
                    {data.candidate.parsedProfile.projects.map((proj, i) => (
                      <div key={i} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
                        <div className="font-semibold text-sm text-[#101828]">{proj.name || 'Unnamed project'}</div>
                        <p className="text-sm text-[#172033] leading-relaxed">{proj.description || 'No description listed.'}</p>
                        {proj.technologies?.length > 0 && (
                          <div className="text-xs text-[#667085]">Technologies: {proj.technologies.join(' · ')}</div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <Card className="p-6 space-y-3">
                  <h2 className="font-display text-sm font-semibold text-[#101828]">Certifications</h2>
                  {(data.candidate.parsedProfile.certifications || []).length === 0 ? (
                    <p className="text-sm text-[#667085]">Unknown / Not listed in resume.</p>
                  ) : (
                    <ul className="space-y-1.5 text-sm text-[#172033] list-disc pl-4">
                      {data.candidate.parsedProfile.certifications.map((cert, i) => (
                        <li key={i}>{cert}</li>
                      ))}
                    </ul>
                  )}
                </Card>

                <Card className="p-6 space-y-3">
                  <h2 className="font-display text-sm font-semibold text-[#101828]">Achievements</h2>
                  {(data.candidate.parsedProfile.achievements || []).length === 0 ? (
                    <p className="text-sm text-[#667085]">Unknown / Not listed in resume.</p>
                  ) : (
                    <ul className="space-y-1.5 text-sm text-[#172033] list-disc pl-4">
                      {data.candidate.parsedProfile.achievements.map((ach, i) => (
                        <li key={i}>{ach}</li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>
            </div>
          )}

          {tab === 'education' && (
            <Card className="p-6 space-y-4">
              {data.candidate.parsedProfile.education.length === 0 ? (
                <p className="text-sm text-[#667085]">No education entries found.</p>
              ) : (
                data.candidate.parsedProfile.education.map((edu, i) => (
                  <div key={i} className="border-t first:border-t-0 first:pt-0 pt-4 border-[#E6EAF0]">
                    <div className="font-semibold text-sm text-[#101828]">{edu.degree || 'Degree'} {edu.field ? `in ${edu.field}` : ''}</div>
                    <div className="text-xs text-[#667085] mt-0.5">{edu.institution || 'Institution not listed'} · {edu.dates || '—'}</div>
                  </div>
                ))
              )}
            </Card>
          )}

          {tab === 'interviews' && (
            <Card className="p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#101828]">Role-specific interview questions</h2>
                  <p className="text-xs text-[#667085]">Generated from job criteria and areas requiring further verification.</p>
                </div>
                <Button variant="secondary" size="sm" onClick={handleGenerateQuestions} disabled={generatingQs}>
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>{generatingQs ? 'Generating...' : 'Regenerate'}</span>
                </Button>
              </div>
              {data.jobCandidate.interviewQuestions.length === 0 ? (
                <p className="text-sm text-[#667085]">Click Generate to create tailored interview questions.</p>
              ) : (
                <div className="divide-y divide-[#E6EAF0]">
                  {data.jobCandidate.interviewQuestions.map((q) => (
                    <div key={q.id} className="py-4">
                      <div className="text-xs text-[#4169E1] font-semibold">
                        {q.category.replace('_', ' ')} · {q.relatedCriterion}
                      </div>
                      <p className="mt-1 text-sm font-medium text-[#101828]">{q.question}</p>
                      <p className="mt-1 text-xs text-[#667085]">{q.rationale}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {tab === 'code_intel' && (
            <CandidateCodeIntelTab jobCandidateId={data.jobCandidate.id} jobId={data.job.id} />
          )}

          {tab === 'evidence_graph' && (
            <CandidateEvidenceGraphTab jobCandidateId={data.jobCandidate.id} />
          )}

          {tab === 'talent_briefing' && (
            <CandidateTalentBriefingTab jobCandidateId={data.jobCandidate.id} />
          )}

          {tab === 'hidden_strengths' && (
            <CandidateHiddenStrengthsTab jobCandidateId={data.jobCandidate.id} />
          )}

          {tab === 'activity' && (
            <Card className="p-6">
              <ul className="divide-y divide-[#E6EAF0]">
                {data.events.map((ev) => (
                  <li key={ev.id} className="py-3 text-sm">
                    <div className="font-medium text-[#101828]">
                      {ev.previousStatus
                        ? `${PIPELINE_STAGE_LABELS[ev.previousStatus as PipelineStage] || ev.previousStatus} → ${PIPELINE_STAGE_LABELS[ev.newStatus as PipelineStage] || ev.newStatus}`
                        : `Added at ${PIPELINE_STAGE_LABELS[ev.newStatus as PipelineStage] || ev.newStatus}`}
                    </div>
                    <div className="text-xs text-[#667085] mt-0.5">
                      {ev.changedByName || 'User'} · {formatDateTime(ev.createdAt)} {ev.reason ? `· ${ev.reason}` : ''}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      <ConfirmDialog
        open={deleteOpen}
        title="Delete candidate record?"
        description="This permanently removes the candidate profile, evaluations, notes, and private resume file from this workspace."
        confirmLabel="Delete permanently"
        danger
        onConfirm={handleDeleteCandidate}
        onCancel={() => setDeleteOpen(false)}
      />
    </AppLayout>
  );
}
