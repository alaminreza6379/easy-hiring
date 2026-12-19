import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Code2,
  ExternalLink,
  GitBranch,
  Info,
  Loader2,
  Network,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  SkeletonRows,
  StatusText,
  formatDateTime,
} from '../common/Ui';
import { useAuth } from '../../context/AuthContext';
import type { HiddenStrengthItem, TalentEvidenceSource } from '../../db/schema';

interface LinkedSubmissionItem {
  id: string;
  repoName: string;
  repoUrl: string | null;
  primaryLanguage: string | null;
  detectedFrameworks: string[];
  fileCount: number;
  findingsCount: number;
  strengthsCount: number;
  analysisStatus: string;
  summaryPreview: string | null;
  createdAt: string;
}

interface EvidenceLinkRow {
  id: string;
  skillName: string;
  jobRequirement: string;
  resumeClaim: string;
  submittedWorkEvidence: string;
  assessmentVerification: string;
  unverifiedGap: string;
  evidenceLevel: 'strong' | 'moderate' | 'limited' | 'none';
  sources: TalentEvidenceSource[];
}

interface HiddenStrengthReportRow {
  id: string;
  title: string;
  summary: string;
  strengths: HiddenStrengthItem[];
  createdAt: string;
}

const EVIDENCE_LEVEL_STYLE: Record<string, { label: string; className: string }> = {
  strong: { label: 'Strong Evidence', className: 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]' },
  moderate: { label: 'Moderate Evidence', className: 'bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]' },
  limited: { label: 'Limited Evidence', className: 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]' },
  none: { label: 'Not Yet Evidenced', className: 'bg-[#F8FAFC] text-[#667085] border-[#E6EAF0]' },
};

export function CandidateCodeIntelTab({
  jobCandidateId,
  jobId,
}: {
  jobCandidateId: string;
  jobId: string;
}) {
  const { apiFetch, toast } = useAuth();
  const [subs, setSubs] = useState<LinkedSubmissionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [repoUrl, setRepoUrl] = useState('');
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadSubs = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ submissions: LinkedSubmissionItem[] }>(
        `/api/code-intelligence/submissions?jobCandidateId=${jobCandidateId}`,
      );
      setSubs(data.submissions || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load code submissions.', 'error');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, jobCandidateId, toast]);

  useEffect(() => {
    void loadSubs();
  }, [loadSubs]);

  const handleAnalyzeRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consent) {
      toast('Confirm voluntary candidate consent before analyzing code.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/api/code-intelligence/submissions/github', {
        method: 'POST',
        credentials: 'include',
        body: JSON.stringify({
          repoUrl: repoUrl.trim(),
          sourceType: 'github_public_url',
          jobId,
          jobCandidateId,
          consentGranted: true,
          retentionDays: 90,
          autoAnalyze: true,
        }),
      });
      setRepoUrl('');
      toast('Repository analyzed and linked to this candidate.', 'success');
      await loadSubs();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to analyze repository.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <Card className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-[#101828]">
              Link & Analyze Candidate Code
            </h2>
            <p className="text-xs text-[#667085] mt-0.5">
              Voluntary public GitHub URL analysis (or use the full Code Intelligence workspace for GitHub OAuth & ZIP upload).
            </p>
          </div>
          <Link
            to={`/app/code-intelligence?jobId=${jobId}&jobCandidateId=${jobCandidateId}`}
            className="text-xs font-medium text-[#4169E1] hover:underline inline-flex items-center gap-1"
          >
            <span>Open full studio</span>
            <ExternalLink className="w-3 h-3" />
          </Link>
        </div>

        <form onSubmit={handleAnalyzeRepo} className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="url"
              required
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/owner/repository"
              className="flex-1 rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-2 text-sm text-[#101828]"
            />
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitBranch className="w-4 h-4" />}
              <span>{submitting ? 'Analyzing...' : 'Analyze Repo'}</span>
            </Button>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-[#475467] cursor-pointer">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>Candidate voluntarily shared this repository for read-only engineering review.</span>
          </label>
        </form>
      </Card>

      {loading ? (
        <SkeletonRows rows={3} />
      ) : subs.length === 0 ? (
        <EmptyState
          title="No linked repositories yet"
          description="Analyze a candidate-submitted GitHub repository above to view code quality findings across 12 engineering dimensions."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {subs.map((s) => (
            <Card key={s.id} className="p-5 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-display font-semibold text-sm text-[#101828] flex items-center gap-1.5">
                    <Code2 className="w-4 h-4 text-[#4169E1] shrink-0" />
                    <span>{s.repoName}</span>
                  </div>
                  <StatusText
                    label={s.analysisStatus}
                    tone={s.analysisStatus === 'completed' ? 'success' : s.analysisStatus === 'failed' ? 'danger' : 'info'}
                  />
                </div>
                <div className="text-xs text-[#667085] font-mono">
                  {s.primaryLanguage || 'Mixed'} · {s.fileCount} files · {s.findingsCount} findings ({s.strengthsCount} strengths)
                </div>
                {s.summaryPreview && <p className="text-xs text-[#344054] line-clamp-3">{s.summaryPreview}</p>}
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-[#E6EAF0] text-xs">
                <span className="text-[#667085]">{formatDateTime(s.createdAt)}</span>
                <Link
                  to={`/app/code-intelligence?submissionId=${s.id}`}
                  className="font-medium text-[#4169E1] hover:underline"
                >
                  Inspect report →
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export function CandidateEvidenceGraphTab({ jobCandidateId }: { jobCandidateId: string }) {
  const { apiFetch, toast } = useAuth();
  const [links, setLinks] = useState<EvidenceLinkRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [rebuilding, setRebuilding] = useState(false);

  const loadGraph = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ links: EvidenceLinkRow[] }>(`/api/talent-evidence/${jobCandidateId}`);
      setLinks(data.links || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load evidence graph.', 'error');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, jobCandidateId, toast]);

  useEffect(() => {
    void loadGraph();
  }, [loadGraph]);

  const handleRebuild = async () => {
    setRebuilding(true);
    try {
      const data = await apiFetch<{ links: EvidenceLinkRow[] }>(
        `/api/talent-evidence/${jobCandidateId}/rebuild`,
        { method: 'POST' },
      );
      setLinks(data.links || []);
      toast('Talent Evidence Graph rebuilt from all available sources.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to rebuild graph.', 'error');
    } finally {
      setRebuilding(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-[#101828] flex items-center gap-2">
            <Network className="w-4 h-4 text-[#4169E1]" />
            <span>Talent Evidence Graph</span>
          </h2>
          <p className="text-xs text-[#667085] mt-0.5">
            Connects job requirements, resume claims, submitted code, practical challenges, assessments, and recruiter observations.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => void handleRebuild()} disabled={rebuilding}>
          <RefreshCw className={`w-3.5 h-3.5 ${rebuilding ? 'animate-spin' : ''}`} />
          <span>{rebuilding ? 'Rebuilding...' : 'Rebuild Graph'}</span>
        </Button>
      </div>

      <div className="bg-[#F8FAFC] border border-[#E6EAF0] rounded-lg px-3.5 py-2.5 text-xs text-[#475467] flex items-start gap-2">
        <Info className="w-4 h-4 text-[#4169E1] shrink-0 mt-0.5" />
        <span>
          Missing or unverified evidence never proves a candidate lacks ability — it highlights areas worth exploring during a practical task or interview.
        </span>
      </div>

      {loading ? (
        <SkeletonRows rows={4} />
      ) : links.length === 0 ? (
        <EmptyState
          title="No evidence links built yet"
          description="Ensure this job has extracted criteria, then click Rebuild Graph to synthesize cross-source evidence."
        />
      ) : (
        <div className="space-y-4">
          {links.map((link) => {
            const badge = EVIDENCE_LEVEL_STYLE[link.evidenceLevel] || EVIDENCE_LEVEL_STYLE.none;
            return (
              <Card key={link.id} className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-[#101828]">{link.skillName}</h3>
                  <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${badge.className}`}>
                    {badge.label}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                  <div className="rounded-lg border border-[#E6EAF0] bg-[#F8FAFC] p-3">
                    <div className="font-semibold text-[#101828]">A. Job requires</div>
                    <p className="mt-1 text-[#344054]">{link.jobRequirement}</p>
                  </div>
                  <div className="rounded-lg border border-[#E6EAF0] bg-[#F8FAFC] p-3">
                    <div className="font-semibold text-[#101828]">B. Resume claims</div>
                    <p className="mt-1 text-[#344054]">{link.resumeClaim}</p>
                  </div>
                  <div className="rounded-lg border border-[#E6EAF0] bg-[#F8FAFC] p-3">
                    <div className="font-semibold text-[#101828]">C. Submitted work</div>
                    <p className="mt-1 text-[#344054]">{link.submittedWorkEvidence}</p>
                  </div>
                  <div className="rounded-lg border border-[#E6EAF0] bg-[#F8FAFC] p-3">
                    <div className="font-semibold text-[#101828]">D. Assessment verifies</div>
                    <p className="mt-1 text-[#344054]">{link.assessmentVerification}</p>
                  </div>
                  <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3">
                    <div className="font-semibold text-[#92400E]">E. Unverified gap</div>
                    <p className="mt-1 text-[#92400E]">{link.unverifiedGap}</p>
                  </div>
                </div>

                {link.sources.length > 0 && (
                  <div className="pt-2 border-t border-[#E6EAF0] flex flex-wrap gap-2">
                    {link.sources.map((src, i) => (
                      <span
                        key={i}
                        className="inline-flex items-center gap-1.5 text-[11px] bg-white border border-[#E6EAF0] rounded px-2.5 py-1 text-[#344054]"
                        title={src.excerpt}
                      >
                        <CheckCircle2 className="w-3 h-3 text-[#4169E1]" />
                        {src.route ? (
                          <Link to={src.route} className="hover:text-[#4169E1] hover:underline font-medium">
                            {src.label}
                          </Link>
                        ) : (
                          <span className="font-medium">{src.label}</span>
                        )}
                      </span>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function CandidateHiddenStrengthsTab({ jobCandidateId }: { jobCandidateId: string }) {
  const { apiFetch, toast } = useAuth();
  const [report, setReport] = useState<HiddenStrengthReportRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [discovering, setDiscovering] = useState(false);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ report: HiddenStrengthReportRow | null }>(
        `/api/hidden-strengths/${jobCandidateId}`,
      );
      setReport(data.report);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load hidden strengths report.', 'error');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, jobCandidateId, toast]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const handleDiscover = async () => {
    setDiscovering(true);
    try {
      const data = await apiFetch<{ report: HiddenStrengthReportRow }>(
        `/api/hidden-strengths/${jobCandidateId}/discover`,
        { method: 'POST' },
      );
      setReport(data.report);
      toast('Updated Potential Strengths Beyond the Resume.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Strength discovery failed.', 'error');
    } finally {
      setDiscovering(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-[#101828]">
            Potential Strengths Beyond the Resume
          </h2>
          <p className="text-xs text-[#667085] mt-0.5">
            Highlights engineering practices evidenced in submitted code and practical reviews that may be understated on the resume. Never infers personality traits.
          </p>
        </div>
        <Button size="sm" onClick={() => void handleDiscover()} disabled={discovering}>
          {discovering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          <span>{discovering ? 'Discovering...' : report ? 'Refresh Discovery' : 'Discover Strengths'}</span>
        </Button>
      </div>

      {loading ? (
        <SkeletonRows rows={3} />
      ) : !report ? (
        <EmptyState
          title="No hidden strengths report yet"
          description="Click Discover Strengths to cross-check submitted code findings and practical feedback against the resume summary."
        />
      ) : (
        <div className="space-y-4">
          <Card className="p-5 bg-[#F0FDF9] border-[#A7F3D0]">
            <p className="text-sm text-[#065F46] leading-relaxed">{report.summary}</p>
            <div className="text-[11px] text-[#065F46]/80 mt-2">
              Generated {formatDateTime(report.createdAt)}
            </div>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {report.strengths.map((item) => (
              <Card key={item.id} className="p-5 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-[#101828]">{item.strength}</h3>
                  <span className="px-2 py-0.5 rounded border border-[#E6EAF0] bg-[#F8FAFC] text-[#475467] text-[10px] font-semibold shrink-0">
                    {item.confidence} confidence
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-[#101828]">Supporting evidence: </span>
                  <span className="text-[#344054]">{item.supportingEvidence}</span>
                </div>
                <div>
                  <span className="font-semibold text-[#101828]">Where found: </span>
                  <span className="font-mono text-[#4169E1]">{item.whereFound}</span>
                </div>
                <div>
                  <span className="font-semibold text-[#101828]">Why it matters for this role: </span>
                  <span className="text-[#344054]">{item.whyItMatters}</span>
                </div>
                <div className="rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] p-2.5 text-[#1E40AF]">
                  <strong className="font-semibold">Follow-up validation question: </strong>
                  {item.followUpQuestion}
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
