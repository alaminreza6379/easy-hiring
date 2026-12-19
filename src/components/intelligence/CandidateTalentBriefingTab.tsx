import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Compass, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { Button, Card, formatDateTime, ProgressBar, SkeletonRows, StatusText } from '../common/Ui';
import { useAuth } from '../../context/AuthContext';
import {
  EVIDENCE_ORIGIN_LABELS,
  TALENT_TIER_META,
  TALENT_TIER_ORDER,
  type EvidenceOrigin,
  type TalentTierKey,
} from '../../lib/talentFirst';
import type { RecruiterBriefingPayload } from '../../db/schema';

interface TalentEvalPayload {
  id: string;
  jobCandidateId: string;
  overallMatchScore: number;
  evidenceConfidence: number;
  aiRecommendedTier: TalentTierKey;
  effectiveTier: TalentTierKey;
  humanOverrideTier: TalentTierKey | null;
  humanOverrideReason: string | null;
  dimensionScores: Array<{
    key: string;
    label: string;
    weight: number;
    score: number | null;
    evidenceOrigin: string;
    note: string;
  }>;
  demonstratedStrengths: string[];
  skillGaps: string[];
  unverifiedRequirements: string[];
  strengthsBeyondJd: string[];
  nextAction: {
    action: string;
    label: string;
    rationale: string;
    skipExtraAssessmentNote?: string;
  };
  journeyStages: Array<{ key: string; label: string; status: string; summary: string }>;
  contradictions: Array<{ area: string; observation: string; guidance: string }>;
  crossRoleSuggestions: Array<{
    jobId: string;
    jobTitle: string;
    department: string;
    fitScore: number;
    matchedEvidence: string[];
    rationale: string;
    consentNote: string;
  }>;
  recruiterBriefing: RecruiterBriefingPayload | null;
}

interface AuditEntry {
  id: string;
  actorType: string;
  eventType: string;
  reason: string | null;
  actorName: string | null;
  actorEmail: string | null;
  createdAt: string;
}

export function CandidateTalentBriefingTab({ jobCandidateId }: { jobCandidateId: string }) {
  const { apiFetch, toast } = useAuth();
  const [ev, setEv] = useState<TalentEvalPayload | null>(null);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [generatingBriefing, setGeneratingBriefing] = useState(false);
  const [overrideTier, setOverrideTier] = useState<TalentTierKey>('tier_2_promising');
  const [overrideReason, setOverrideReason] = useState('');
  const [savingOverride, setSavingOverride] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ evaluation: TalentEvalPayload; audit: AuditEntry[] }>(
        `/api/talent-first/candidates/${jobCandidateId}`,
      );
      setEv(res.evaluation);
      setAudit(res.audit || []);
      setOverrideTier(res.evaluation.effectiveTier);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load talent intelligence.', 'error');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, jobCandidateId, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await apiFetch(`/api/talent-first/candidates/${jobCandidateId}/evaluate`, { method: 'POST' });
      toast('Multidimensional evaluation refreshed across all evidence.', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to refresh evaluation.', 'error');
    } finally {
      setRefreshing(false);
    }
  };

  const handleGenerateBriefing = async () => {
    setGeneratingBriefing(true);
    try {
      await apiFetch(`/api/talent-first/candidates/${jobCandidateId}/briefing`, { method: 'POST' });
      toast('Evidence-grounded recruiter briefing generated.', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to generate briefing.', 'error');
    } finally {
      setGeneratingBriefing(false);
    }
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (overrideReason.trim().length < 3) {
      toast('Please include a brief reason for the tier decision.', 'error');
      return;
    }
    setSavingOverride(true);
    try {
      await apiFetch(`/api/talent-first/candidates/${jobCandidateId}/override`, {
        method: 'PATCH',
        body: JSON.stringify({ tier: overrideTier, reason: overrideReason.trim() }),
      });
      setOverrideReason('');
      toast('Human talent tier override recorded in audit trail.', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to record override.', 'error');
    } finally {
      setSavingOverride(false);
    }
  };

  if (loading) return <SkeletonRows rows={6} />;
  if (!ev) return null;

  const tierMeta = TALENT_TIER_META[ev.effectiveTier] || TALENT_TIER_META.tier_5_insufficient;

  return (
    <div className="space-y-6">
      <div className="bg-[#F5F7FB] border border-[#E6EAF0] rounded-xl px-4 py-3 text-xs text-[#475569] flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
        <span>
          <strong>Talent-First Safeguard:</strong> AI recommends and prioritizes evidence — it never rejects candidates or makes final hiring decisions. Unverified items mean missing evidence, never lack of ability.
        </span>
      </div>

      {/* Top Summary Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-5">
          <div className="text-xs text-[#64748B]">Talent Tier (Human-Editable)</div>
          <div className="mt-2">
            <StatusText label={tierMeta.label} tone={tierMeta.tone} />
          </div>
          {ev.humanOverrideTier ? (
            <p className="text-[11px] text-[#475569] mt-2">
              Overridden from AI ({TALENT_TIER_META[ev.aiRecommendedTier]?.shortLabel}): {ev.humanOverrideReason}
            </p>
          ) : (
            <p className="text-[11px] text-[#64748B] mt-2">{tierMeta.description}</p>
          )}
        </Card>

        <Card className="p-5">
          <div className="text-xs text-[#64748B]">Role Match Score</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">{ev.overallMatchScore}%</div>
          <div className="mt-2"><ProgressBar value={ev.overallMatchScore} tone="blue" /></div>
          <p className="text-[11px] text-[#64748B] mt-1.5">Normalized across assessed evidence only.</p>
        </Card>

        <Card className="p-5">
          <div className="text-xs text-[#64748B]">Evidence Confidence</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">{ev.evidenceConfidence}%</div>
          <div className="mt-2"><ProgressBar value={ev.evidenceConfidence} tone="teal" /></div>
          <p className="text-[11px] text-[#64748B] mt-1.5">Distinct from match score — tracks verification depth.</p>
        </Card>
      </div>

      {/* Next Action + Refresh */}
      <Card className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#2563EB]">Recommended Next Action</div>
          <div className="text-base font-semibold text-[#0F172A]">{ev.nextAction.label}</div>
          <p className="text-xs text-[#475569]">{ev.nextAction.rationale}</p>
          {ev.nextAction.skipExtraAssessmentNote && (
            <p className="text-xs text-[#065F46] font-medium">{ev.nextAction.skipExtraAssessmentNote}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button variant="secondary" size="sm" onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Refreshing...' : 'Re-evaluate'}
          </Button>
          <Button size="sm" onClick={handleGenerateBriefing} disabled={generatingBriefing}>
            <Sparkles className="w-3.5 h-3.5" />
            {generatingBriefing ? 'Drafting...' : ev.recruiterBriefing ? 'Refresh Briefing' : 'Generate Briefing'}
          </Button>
        </div>
      </Card>

      {/* Contradiction Alerts */}
      {ev.contradictions.length > 0 && (
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#92400E]">
            <AlertTriangle className="w-4 h-4" />
            <span>Divergent Assessment Signals Detected</span>
          </div>
          {ev.contradictions.map((c, idx) => (
            <div key={idx} className="text-xs text-[#78350F]">
              <strong>{c.area}:</strong> {c.observation} — {c.guidance}
            </div>
          ))}
        </div>
      )}

      {/* AI Recruiter Briefing */}
      {ev.recruiterBriefing && (
        <Card className="p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-base font-semibold text-[#0F172A]">AI Recruiter Briefing</h3>
            <span className="text-[11px] text-[#64748B]">Evidence-grounded · No psychological profiling</span>
          </div>
          <p className="text-sm text-[#334155] leading-relaxed">{ev.recruiterBriefing.whyDeservesAttention}</p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="border border-[#E6EAF0] rounded-lg p-3.5 space-y-1.5">
              <div className="font-semibold text-[#0F172A]">What they do well</div>
              <ul className="list-disc pl-4 text-[#475569] space-y-1">
                {ev.recruiterBriefing.whatTheyDoWell.map((x, i) => <li key={i}>{x}</li>)}
              </ul>
            </div>
            <div className="border border-[#E6EAF0] rounded-lg p-3.5 space-y-1.5">
              <div className="font-semibold text-[#0F172A]">What remains unverified</div>
              <ul className="list-disc pl-4 text-[#475569] space-y-1">
                {ev.recruiterBriefing.whatRemainsUnverified.map((x, i) => <li key={i}>{x}</li>)}
              </ul>
            </div>
            <div className="border border-[#E6EAF0] rounded-lg p-3.5 space-y-1.5">
              <div className="font-semibold text-[#0F172A]">Job-relevant gaps</div>
              <ul className="list-disc pl-4 text-[#475569] space-y-1">
                {(ev.recruiterBriefing.jobRelevantWeaknesses.length ? ev.recruiterBriefing.jobRelevantWeaknesses : ['None flagged']).map((x, i) => <li key={i}>{x}</li>)}
              </ul>
            </div>
            <div className="border border-[#E6EAF0] rounded-lg p-3.5 space-y-1.5">
              <div className="font-semibold text-[#0F172A]">Trainable after joining</div>
              <ul className="list-disc pl-4 text-[#475569] space-y-1">
                {(ev.recruiterBriefing.trainableAfterHire.length ? ev.recruiterBriefing.trainableAfterHire : ['No trainable gaps tagged']).map((x, i) => <li key={i}>{x}</li>)}
              </ul>
            </div>
          </div>

          <div className="border border-[#E6EAF0] rounded-lg p-3.5 text-xs space-y-1.5">
            <div className="font-semibold text-[#0F172A]">Suggested interview questions</div>
            <ol className="list-decimal pl-4 text-[#475569] space-y-1">
              {ev.recruiterBriefing.interviewQuestions.map((q, i) => <li key={i}>{q}</li>)}
            </ol>
          </div>

          <div className="text-xs text-[#475569]">
            <strong className="text-[#0F172A]">Validating practical task:</strong> {ev.recruiterBriefing.validatingPracticalTask}
          </div>
          <p className="text-[11px] text-[#64748B] border-t border-[#E6EAF0] pt-2.5">{ev.recruiterBriefing.disclaimer}</p>
        </Card>
      )}

      {/* 10-Dimension Breakdown & Evidence Origin */}
      <Card className="p-5 overflow-hidden">
        <h3 className="font-display text-base font-semibold text-[#0F172A] mb-3">
          Multidimensional Evidence Breakdown
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F6F7F9] border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                <th className="px-3 py-2.5">Dimension</th>
                <th className="px-3 py-2.5">Weight</th>
                <th className="px-3 py-2.5">Score</th>
                <th className="px-3 py-2.5">Evidence Type</th>
                <th className="px-3 py-2.5">Context</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB]">
              {ev.dimensionScores.map((d) => (
                <tr key={d.key}>
                  <td className="px-3 py-2.5 font-medium text-[#0F172A]">{d.label}</td>
                  <td className="px-3 py-2.5 font-mono text-[#64748B]">{d.weight}%</td>
                  <td className="px-3 py-2.5 font-mono font-semibold text-[#0F172A]">
                    {d.score !== null ? `${d.score}%` : 'Unverified'}
                  </td>
                  <td className="px-3 py-2.5 text-[#475569]">
                    {EVIDENCE_ORIGIN_LABELS[d.evidenceOrigin as EvidenceOrigin] || d.evidenceOrigin}
                  </td>
                  <td className="px-3 py-2.5 text-[#64748B]">{d.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* 9-Stage Journey */}
      <Card className="p-5">
        <h3 className="font-display text-base font-semibold text-[#0F172A] mb-3">9-Stage Recruitment Journey</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {ev.journeyStages.map((st, idx) => (
            <div key={st.key} className="border border-[#E6EAF0] rounded-lg p-3 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#0F172A]">{idx + 1}. {st.label}</span>
                {st.status === 'completed' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#15966A]" />
                ) : (
                  <span className="text-[10px] uppercase text-[#64748B]">{st.status.replace('_', ' ')}</span>
                )}
              </div>
              <p className="text-[#64748B]">{st.summary}</p>
            </div>
          ))}
        </div>
      </Card>

      {/* Cross-Role Suggestions */}
      {ev.crossRoleSuggestions.length > 0 && (
        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2 font-display text-base font-semibold text-[#0F172A]">
            <Compass className="w-4 h-4 text-[#2563EB]" />
            <span>Alternative Role Opportunities (Separate from Original Application)</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {ev.crossRoleSuggestions.map((alt) => (
              <div key={alt.jobId} className="border border-[#E6EAF0] rounded-lg p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Link to={`/app/jobs/${alt.jobId}`} className="font-semibold text-[#2563EB] hover:underline">
                    {alt.jobTitle}
                  </Link>
                  <span className="font-mono font-semibold text-[#0F172A]">{alt.fitScore}% overlap</span>
                </div>
                <div className="text-[#475569]">{alt.rationale}</div>
                <div className="text-[#64748B]">Matched: {alt.matchedEvidence.join(', ')}</div>
                <div className="text-[11px] text-[#64748B] italic">{alt.consentNote}</div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Human Tier Override & Audit Trail */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="p-5">
          <h3 className="font-display text-base font-semibold text-[#0F172A] mb-3">
            Human Tier Override
          </h3>
          <form onSubmit={handleSaveOverride} className="space-y-3">
            <select
              value={overrideTier}
              onChange={(e) => setOverrideTier(e.target.value as TalentTierKey)}
              className="w-full text-sm border border-[#E6EAF0] rounded-lg px-3 py-2 bg-white text-[#0F172A]"
            >
              {TALENT_TIER_ORDER.map((tk) => (
                <option key={tk} value={tk}>{TALENT_TIER_META[tk].label}</option>
              ))}
            </select>
            <textarea
              rows={2}
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="Explain why you are confirming or overriding the AI tier..."
              className="w-full text-sm border border-[#E6EAF0] rounded-lg p-2.5"
            />
            <Button type="submit" size="sm" disabled={savingOverride}>
              {savingOverride ? 'Saving...' : 'Save human decision'}
            </Button>
          </form>
        </Card>

        <Card className="p-5">
          <h3 className="font-display text-base font-semibold text-[#0F172A] mb-3">
            AI & Human Decision Audit Trail
          </h3>
          {audit.length === 0 ? (
            <p className="text-xs text-[#64748B]">No decision events logged yet.</p>
          ) : (
            <ul className="space-y-2.5 max-h-[220px] overflow-y-auto pr-1 text-xs">
              {audit.map((a) => (
                <li key={a.id} className="border-b border-[#E6EAF0] pb-2 last:border-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#0F172A]">
                      {a.actorType === 'human' ? 'Human' : 'AI'} · {a.eventType.replace(/_/g, ' ')}
                    </span>
                    <span className="text-[11px] text-[#64748B]">{formatDateTime(a.createdAt)}</span>
                  </div>
                  {a.reason && <p className="text-[#475569] mt-0.5">{a.reason}</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
