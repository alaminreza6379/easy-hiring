import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Code2,
  FileCode,
  Info,
  Loader2,
  MessageSquareCode,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { AppLayout } from '../components/layout/AppLayout';
import {
  Button,
  Card,
  EmptyState,
  SkeletonRows,
  StatusText,
  formatDateTime,
} from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';
import type {
  CodeUnderstandingEvaluation,
  CodeUnderstandingQuestion,
} from '../db/schema';

interface UnderstandingRecord {
  id: string;
  submissionId: string;
  repoName?: string;
  repoUrl?: string | null;
  title: string;
  questions: CodeUnderstandingQuestion[];
  candidateAnswers: Record<string, string>;
  evaluation: CodeUnderstandingEvaluation | null;
  status: string;
  createdAt: string;
  evaluatedAt: string | null;
}

const UNDERSTANDING_LABEL: Record<string, { label: string; tone: 'success' | 'info' | 'warning' | 'neutral' }> = {
  strong_demonstrated: { label: 'Strong Demonstrated Understanding', tone: 'success' },
  developing_understanding: { label: 'Developing Understanding', tone: 'info' },
  partial_evidence: { label: 'Partial Evidence', tone: 'warning' },
  needs_followup: { label: 'Needs Human Follow-Up', tone: 'warning' },
};

const LEVEL_BADGE: Record<string, string> = {
  strong: 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]',
  moderate: 'bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]',
  limited: 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]',
  unanswered: 'bg-[#F8FAFC] text-[#667085] border-[#E6EAF0]',
};

export function CodeUnderstandingPage({ mode = 'recruiter' }: { mode?: 'recruiter' | 'applicant' }) {
  const { apiFetch, toast } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [list, setList] = useState<UnderstandingRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('id'));
  const [active, setActive] = useState<UnderstandingRecord | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [evaluating, setEvaluating] = useState(false);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      const data = await apiFetch<{ assessments: UnderstandingRecord[] }>('/api/code-understanding');
      setList(data.assessments || []);
      setSelectedId((prev) => {
        if (prev && data.assessments.some((a) => a.id === prev)) return prev;
        return data.assessments[0]?.id ?? null;
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load understanding assessments.', 'error');
    } finally {
      setLoadingList(false);
    }
  }, [apiFetch, toast]);

  const loadDetail = useCallback(
    async (id: string) => {
      setLoadingDetail(true);
      try {
        const data = await apiFetch<{ assessment: UnderstandingRecord }>(`/api/code-understanding/${id}`);
        setActive(data.assessment);
        setAnswers(data.assessment.candidateAnswers || {});
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Unable to load assessment.', 'error');
      } finally {
        setLoadingDetail(false);
      }
    },
    [apiFetch, toast],
  );

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId);
      const next = new URLSearchParams(searchParams);
      next.set('id', selectedId);
      setSearchParams(next, { replace: true });
    } else {
      setActive(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const handleEvaluate = async () => {
    if (!active) return;
    const nonEmptyCount = Object.values(answers).filter((v) => v.trim().length > 0).length;
    if (nonEmptyCount === 0) {
      toast('Enter at least one answer before requesting evaluation.', 'error');
      return;
    }
    setEvaluating(true);
    try {
      const res = await apiFetch<{ assessment: UnderstandingRecord }>(
        `/api/code-understanding/${active.id}/evaluate`,
        {
          method: 'POST',
          body: JSON.stringify({ answers }),
        },
      );
      setActive({ ...res.assessment, repoName: active.repoName });
      toast('Responses evaluated for demonstrated engineering understanding.', 'success');
      await loadList();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Evaluation failed.', 'error');
    } finally {
      setEvaluating(false);
    }
  };

  const content = (
    <div className="space-y-6">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#101828]">
              Code Understanding Verification
            </h1>
            <p className="mt-1 text-sm text-[#667085]">
              Questions tied directly to submitted source files verify architectural reasoning, debugging ability, trade-offs, and refactoring judgment.
            </p>
          </div>
          {mode === 'applicant' && (
            <Link
              to="/applicant/dashboard"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E6EAF0] bg-white text-sm font-medium text-[#172033] hover:bg-[#F5F7FB]"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Portal</span>
            </Link>
          )}
        </div>

        <div className="bg-[#F8FAFC] border border-[#E6EAF0] rounded-xl px-4 py-3 flex items-start gap-2.5 text-xs text-[#475467]">
          <Info className="w-4 h-4 text-[#4169E1] shrink-0 mt-0.5" />
          <div>
            <strong className="font-semibold text-[#101828]">Fairness safeguard:</strong>{' '}
            This module evaluates demonstrated engineering understanding only. It never produces speculative AI-authorship or plagiarism percentages, and all evaluations are intended to guide human technical conversations.
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <Card className="lg:col-span-4 p-4">
          <h2 className="font-display text-sm font-semibold text-[#101828] pb-3 border-b border-[#E6EAF0]">
            Assessments ({list.length})
          </h2>
          <div className="mt-3 space-y-2 max-h-[600px] overflow-y-auto">
            {loadingList ? (
              <SkeletonRows rows={3} />
            ) : list.length === 0 ? (
              <EmptyState
                title="No understanding checks yet"
                description={
                  mode === 'recruiter'
                    ? 'Open any analyzed repository in Code Intelligence and click Verify Understanding to generate tailored questions.'
                    : 'No code understanding assessments have been assigned yet.'
                }
                action={
                  mode === 'recruiter' ? (
                    <Link
                      to="/app/code-intelligence"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#4169E1] text-white text-xs font-medium hover:bg-[#3358CC]"
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      <span>Open Code Intelligence</span>
                    </Link>
                  ) : undefined
                }
              />
            ) : (
              list.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={`w-full text-left rounded-lg border p-3 transition-colors ${
                    item.id === selectedId
                      ? 'border-[#4169E1] bg-[#F5F8FF]'
                      : 'border-[#E6EAF0] bg-white hover:border-[#CBD5E1]'
                  }`}
                >
                  <div className="text-sm font-semibold text-[#101828] truncate">{item.title}</div>
                  <div className="text-[11px] text-[#667085] mt-0.5 truncate">
                    {item.repoName || 'Submitted repository'}
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px]">
                    <StatusText
                      label={item.status}
                      tone={item.status === 'evaluated' ? 'success' : 'info'}
                    />
                    <span className="text-[#667085] font-mono">{item.questions.length} Qs</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </Card>

        <div className="lg:col-span-8 space-y-4">
          {loadingDetail ? (
            <Card className="p-6">
              <SkeletonRows rows={5} />
            </Card>
          ) : !active ? (
            <EmptyState
              title="Select an assessment"
              description="Review code-linked prompts, enter explanations or refactoring code, and evaluate demonstrated understanding."
            />
          ) : (
            <>
              <Card className="p-5 sm:p-6 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#101828]">{active.title}</h2>
                    <div className="text-xs text-[#667085] mt-0.5">
                      Repository: <span className="font-medium text-[#101828]">{active.repoName || 'Code Submission'}</span> · Created {formatDateTime(active.createdAt)}
                    </div>
                  </div>
                  <StatusText
                    label={active.status === 'evaluated' ? 'Evaluated' : 'Awaiting Responses'}
                    tone={active.status === 'evaluated' ? 'success' : 'info'}
                  />
                </div>

                {active.evaluation && (
                  <div className="rounded-xl border border-[#BFDBFE] bg-[#F5F8FF] p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#1E40AF] flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4" />
                        <span>Evaluation Summary</span>
                      </span>
                      <StatusText
                        label={UNDERSTANDING_LABEL[active.evaluation.overallUnderstanding]?.label || active.evaluation.overallUnderstanding}
                        tone={UNDERSTANDING_LABEL[active.evaluation.overallUnderstanding]?.tone || 'info'}
                      />
                    </div>
                    <p className="text-sm text-[#172033] leading-relaxed">{active.evaluation.summary}</p>
                    <p className="text-xs text-[#475467]">
                      <strong className="font-semibold text-[#101828]">Human review note:</strong>{' '}
                      {active.evaluation.humanReviewNote}
                    </p>
                  </div>
                )}
              </Card>

              <div className="space-y-4">
                {active.questions.map((q, idx) => {
                  const qEval = active.evaluation?.questionAssessments?.find((e) => e.questionId === q.id);
                  return (
                    <Card key={q.id} className="p-5 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-xs text-[#4169E1] font-semibold">
                            <MessageSquareCode className="w-3.5 h-3.5" />
                            <span>Question {idx + 1} · {q.type.replace(/_/g, ' ')}</span>
                          </div>
                          <div className="text-[11px] font-mono text-[#667085] flex items-center gap-1.5">
                            <FileCode className="w-3.5 h-3.5" />
                            <span>{q.filePath} ({q.lineRange})</span>
                          </div>
                        </div>
                        {qEval && (
                          <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${LEVEL_BADGE[qEval.understandingLevel] || LEVEL_BADGE.unanswered}`}>
                            {qEval.understandingLevel}
                          </span>
                        )}
                      </div>

                      {q.codeExcerpt && (
                        <pre className="rounded-lg bg-[#0F172A] text-[#E2E8F0] p-3 text-xs font-mono overflow-x-auto leading-relaxed">
                          <code>{q.codeExcerpt}</code>
                        </pre>
                      )}

                      <p className="text-sm font-medium text-[#101828] leading-relaxed">{q.question}</p>

                      <textarea
                        rows={4}
                        value={answers[q.id] || ''}
                        onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                        placeholder="Explain your reasoning, edge cases, trade-offs, or paste a refactored snippet..."
                        className="w-full rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-2.5 text-sm text-[#101828] focus:outline-2 focus:outline-[#4169E1]"
                      />

                      {qEval && (
                        <div className="rounded-lg bg-[#F8FAFC] border border-[#E6EAF0] p-3 space-y-2 text-xs">
                          <p className="text-[#344054]">{qEval.feedback}</p>
                          {qEval.verifiedConcepts.length > 0 && (
                            <div className="text-[#065F46]">
                              <strong className="font-semibold">Demonstrated concepts:</strong>{' '}
                              {qEval.verifiedConcepts.join(', ')}
                            </div>
                          )}
                          {qEval.missingConcepts.length > 0 && (
                            <div className="text-[#92400E]">
                              <strong className="font-semibold">Areas to explore in interview:</strong>{' '}
                              {qEval.missingConcepts.join(', ')}
                            </div>
                          )}
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>

              <div className="flex justify-end">
                <Button onClick={() => void handleEvaluate()} disabled={evaluating}>
                  {evaluating ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : active.status === 'evaluated' ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>{evaluating ? 'Evaluating...' : active.status === 'evaluated' ? 'Re-evaluate Responses' : 'Submit & Evaluate Understanding'}</span>
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );

  if (mode === 'applicant') {
    return (
      <div className="min-h-screen bg-[#F5F7FB] text-[#172033]">
        <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8">{content}</main>
      </div>
    );
  }

  return (
    <AppLayout breadcrumbs={[{ label: 'Intelligence' }, { label: 'Code Understanding' }]}>
      {content}
    </AppLayout>
  );
}
