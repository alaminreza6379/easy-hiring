import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  ExternalLink,
  FileCode,
  FolderGit2,
  GitBranch,
  Github,
  Info,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  MessageSquareCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { AppLayout } from '../components/layout/AppLayout';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  SkeletonRows,
  StatusText,
  formatDateTime,
} from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';
import type {
  CodeDimensionAssessment,
  CodeEvidenceFinding,
  CodeFindingCategory,
  ExposedSecretWarning,
  StaticCodeMetrics,
} from '../db/schema';

interface SubmissionListItem {
  id: string;
  sourceType: string;
  repoName: string;
  repoUrl: string | null;
  primaryLanguage: string | null;
  detectedFrameworks: string[];
  isPrivateAuthorized: boolean;
  fileCount: number;
  skippedFilesCount: number;
  totalBytes: number;
  secretsRedactedCount: number;
  analysisStatus: string;
  errorMessage: string | null;
  retentionUntil: string | null;
  hasReport: boolean;
  summaryPreview: string | null;
  findingsCount: number;
  strengthsCount: number;
  createdAt: string;
}

interface SubmissionDetail {
  id: string;
  sourceType: string;
  repoName: string;
  repoUrl: string | null;
  defaultBranch: string | null;
  primaryLanguage: string | null;
  detectedFrameworks: string[];
  isPrivateAuthorized: boolean;
  consentGranted: boolean;
  retentionUntil: string | null;
  fileCount: number;
  skippedFilesCount: number;
  totalBytes: number;
  secretsRedactedCount: number;
  analysisStatus: string;
  errorMessage: string | null;
  fileSnapshots: { path: string; language: string; content: string }[];
  createdAt: string;
}

interface CodeReport {
  id: string;
  submissionId: string;
  summary: string;
  dimensions: CodeDimensionAssessment[];
  findings: CodeEvidenceFinding[];
  positiveSignals: string[];
  exposedSecrets: ExposedSecretWarning[];
  staticMetrics: StaticCodeMetrics;
  modelIdentifier: string;
  createdAt: string;
}

interface UnderstandingStub {
  id: string;
  title: string;
  status: string;
  createdAt: string;
}

interface GithubStatus {
  configured: boolean;
  connected: boolean;
  githubUsername: string | null;
  includePrivate: boolean;
  redirectUri: string;
}

interface GithubRepoOption {
  id: number;
  name: string;
  fullName: string;
  url: string;
  description: string | null;
  language: string | null;
  isPrivate: boolean;
  defaultBranch: string;
}

interface JobOption {
  id: string;
  title: string;
}

type ReportTab =
  | 'overview'
  | 'strengths'
  | 'improvement_opportunities'
  | 'architecture'
  | 'problem_solving'
  | 'testing'
  | 'reliability'
  | 'security'
  | 'maintainability'
  | 'spring_boot'
  | 'secrets'
  | 'files';

const FACT_TYPE_LABEL: Record<string, { label: string; className: string }> = {
  observed_fact: { label: 'Observed Fact', className: 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]' },
  machine_interpretation: { label: 'AI Interpretation', className: 'bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]' },
  unverified_inference: { label: 'Unverified Inference', className: 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]' },
};

const DIM_STATUS_TONE: Record<string, 'success' | 'info' | 'warning' | 'neutral'> = {
  strong: 'success',
  moderate: 'info',
  needs_improvement: 'warning',
  insufficient_evidence: 'neutral',
};

const DIM_STATUS_LABEL: Record<string, string> = {
  strong: 'Strong Evidence',
  moderate: 'Moderate Evidence',
  needs_improvement: 'Needs Improvement',
  insufficient_evidence: 'Insufficient Evidence',
};

function safeExternalUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function CodeIntelligencePage() {
  const { apiFetch, getActiveToken, toast, activeWorkspace } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [submissions, setSubmissions] = useState<SubmissionListItem[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('submissionId'));
  const [detail, setDetail] = useState<{
    submission: SubmissionDetail;
    report: CodeReport | null;
    understandings: UnderstandingStub[];
  } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [jobs, setJobs] = useState<JobOption[]>([]);
  const [ghStatus, setGhStatus] = useState<GithubStatus | null>(null);
  const [ghRepos, setGhRepos] = useState<GithubRepoOption[]>([]);
  const [loadingGhRepos, setLoadingGhRepos] = useState(false);
  const [includePrivate, setIncludePrivate] = useState(false);

  const [submitMode, setSubmitMode] = useState<'url' | 'oauth' | 'zip'>('url');
  const [repoUrl, setRepoUrl] = useState('');
  const [zipName, setZipName] = useState('');
  const [zipFile, setZipFile] = useState<File | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string>(searchParams.get('jobId') || '');
  const [selectedCandidateId] = useState<string>(searchParams.get('jobCandidateId') || '');
  const [retentionDays, setRetentionDays] = useState(90);
  const [consentGranted, setConsentGranted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<ReportTab>('overview');
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [generatingQuestions, setGeneratingQuestions] = useState(false);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SubmissionListItem | null>(null);

  const popupPollRef = useRef<number | null>(null);

  const loadSubmissions = useCallback(async () => {
    setLoadingList(true);
    try {
      const data = await apiFetch<{ submissions: SubmissionListItem[] }>('/api/code-intelligence/submissions');
      setSubmissions(data.submissions || []);
      setSelectedId((prev) => {
        if (prev && data.submissions.some((s) => s.id === prev)) return prev;
        return data.submissions[0]?.id ?? null;
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load code submissions.', 'error');
    } finally {
      setLoadingList(false);
    }
  }, [apiFetch, toast]);

  const loadGithubStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/github/status', { credentials: 'include' });
      if (res.ok) {
        const data = (await res.json()) as GithubStatus;
        setGhStatus(data);
        if (data.connected) {
          setLoadingGhRepos(true);
          const repoRes = await fetch('/api/auth/github/repos', { credentials: 'include' });
          if (repoRes.ok) {
            const repoData = (await repoRes.json()) as { repos: GithubRepoOption[] };
            setGhRepos(repoData.repos || []);
          }
          setLoadingGhRepos(false);
        } else {
          setGhRepos([]);
        }
      }
    } catch {
      setLoadingGhRepos(false);
    }
  }, []);

  const loadDetail = useCallback(
    async (id: string) => {
      setLoadingDetail(true);
      try {
        const data = await apiFetch<{
          submission: SubmissionDetail;
          report: CodeReport | null;
          understandings: UnderstandingStub[];
        }>(`/api/code-intelligence/submissions/${id}`, { credentials: 'include' });
        setDetail(data);
        setSelectedFilePath(data.submission.fileSnapshots?.[0]?.path ?? null);
        setActiveTab('overview');
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Unable to load report details.', 'error');
      } finally {
        setLoadingDetail(false);
      }
    },
    [apiFetch, toast],
  );

  useEffect(() => {
    void loadSubmissions();
    void loadGithubStatus();
    apiFetch<{ jobs: JobOption[] }>('/api/jobs')
      .then((d) => setJobs((d.jobs || []).map((j) => ({ id: j.id, title: j.title }))))
      .catch(() => undefined);
  }, [apiFetch, loadSubmissions, loadGithubStatus]);

  useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId);
      const next = new URLSearchParams(searchParams);
      next.set('submissionId', selectedId);
      setSearchParams(next, { replace: true });
    } else {
      setDetail(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS' && event.data?.provider === 'github') {
        if (popupPollRef.current) window.clearInterval(popupPollRef.current);
        toast('GitHub account connected (read-only).', 'success');
        void loadGithubStatus();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR' && event.data?.provider === 'github') {
        if (popupPollRef.current) window.clearInterval(popupPollRef.current);
        toast(event.data?.error || 'GitHub authorization failed.', 'error');
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (popupPollRef.current) window.clearInterval(popupPollRef.current);
    };
  }, [loadGithubStatus, toast]);

  const handleConnectGithub = async () => {
    try {
      const res = await fetch(
        `/api/auth/github/url?includePrivate=${includePrivate ? 'true' : 'false'}`,
        { credentials: 'include' },
      );
      const body = (await res.json()) as { configured?: boolean; url?: string; error?: string };
      if (!res.ok || !body.url) {
        toast(body.error || 'GitHub OAuth is not configured yet.', 'info');
        return;
      }
      const popup = window.open(body.url, 'easyhiring_github_oauth', 'width=640,height=720');
      if (!popup) {
        toast('Please allow popups for this site to connect GitHub.', 'error');
        return;
      }
      if (popupPollRef.current) window.clearInterval(popupPollRef.current);
      popupPollRef.current = window.setInterval(() => {
        if (popup.closed) {
          if (popupPollRef.current) window.clearInterval(popupPollRef.current);
          void loadGithubStatus();
        }
      }, 600);
    } catch {
      toast('Unable to initiate GitHub OAuth flow.', 'error');
    }
  };

  const handleDisconnectGithub = async () => {
    try {
      const res = await fetch('/api/auth/github/logout', {
        method: 'POST',
        credentials: 'include',
      });
      if (res.ok) {
        toast('GitHub OAuth session disconnected.', 'success');
        void loadGithubStatus();
      }
    } catch {
      toast('Unable to disconnect GitHub.', 'error');
    }
  };

  const submitGithubUrl = async (urlToAnalyze: string, sourceType: 'github_public_url' | 'github_oauth') => {
    if (!consentGranted) {
      toast('Please confirm candidate/owner consent before analyzing code.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ submission: SubmissionDetail }>('/api/code-intelligence/submissions/github', {
        method: 'POST',
        credentials: 'include',
        body: JSON.stringify({
          repoUrl: urlToAnalyze.trim(),
          sourceType,
          jobId: selectedJobId || null,
          jobCandidateId: selectedCandidateId || null,
          consentGranted: true,
          retentionDays,
          autoAnalyze: true,
        }),
      });
      toast(`Analyzed ${res.submission.repoName}.`, 'success');
      if (sourceType === 'github_public_url') setRepoUrl('');
      await loadSubmissions();
      setSelectedId(res.submission.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to analyze repository.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const submitZipUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!zipFile) {
      toast('Select a .zip archive to upload.', 'error');
      return;
    }
    if (!consentGranted) {
      toast('Please confirm candidate/owner consent before analyzing uploaded code.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const token = await getActiveToken();
      const form = new FormData();
      form.append('file', zipFile);
      form.append('consentGranted', 'true');
      if (zipName.trim()) form.append('repoName', zipName.trim());
      if (selectedJobId) form.append('jobId', selectedJobId);
      if (selectedCandidateId) form.append('jobCandidateId', selectedCandidateId);

      const headers = new Headers();
      headers.set('Authorization', `Bearer ${token}`);
      if (activeWorkspace?.workspaceId) headers.set('x-workspace-id', activeWorkspace.workspaceId);

      const res = await fetch('/api/code-intelligence/submissions/upload', {
        method: 'POST',
        headers,
        body: form,
      });
      const body = (await res.json().catch(() => ({}))) as { submission?: SubmissionDetail; error?: string };
      if (!res.ok || !body.submission) {
        throw new Error(body.error || 'ZIP upload failed.');
      }
      toast(`Analyzed ${body.submission.repoName}.`, 'success');
      setZipFile(null);
      setZipName('');
      await loadSubmissions();
      setSelectedId(body.submission.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to upload ZIP project.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReanalyze = async () => {
    if (!detail) return;
    setReanalyzing(true);
    try {
      await apiFetch(`/api/code-intelligence/submissions/${detail.submission.id}/analyze`, {
        method: 'POST',
      });
      toast('Repository re-analyzed with updated findings.', 'success');
      await loadDetail(detail.submission.id);
      await loadSubmissions();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Re-analysis failed.', 'error');
    } finally {
      setReanalyzing(false);
    }
  };

  const handleGenerateUnderstanding = async () => {
    if (!detail) return;
    setGeneratingQuestions(true);
    try {
      const res = await apiFetch<{ assessment: { id: string } }>(
        `/api/code-understanding/${detail.submission.id}/generate`,
        { method: 'POST' },
      );
      toast('Code understanding questions generated.', 'success');
      navigate(`/app/code-understanding?id=${res.assessment.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to generate questions.', 'error');
    } finally {
      setGeneratingQuestions(false);
    }
  };

  const handleDeleteSubmission = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/code-intelligence/submissions/${deleteTarget.id}`, { method: 'DELETE' });
      toast(`Deleted ${deleteTarget.repoName} and its redacted snapshots.`, 'success');
      if (selectedId === deleteTarget.id) setSelectedId(null);
      setDeleteTarget(null);
      await loadSubmissions();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to delete submission.', 'error');
    }
  };

  const reportFindings = useMemo(() => detail?.report?.findings ?? [], [detail?.report?.findings]);

  const filteredFindings = useMemo(() => {
    if (activeTab === 'strengths') {
      return reportFindings.filter((f) => f.category === 'strengths' || f.kind === 'strength');
    }
    if (activeTab === 'improvement_opportunities') {
      return reportFindings.filter(
        (f) => f.category === 'improvement_opportunities' || f.kind === 'improvement',
      );
    }
    const categories: CodeFindingCategory[] = [
      'architecture',
      'problem_solving',
      'testing',
      'reliability',
      'security',
      'maintainability',
    ];
    if (categories.includes(activeTab as CodeFindingCategory)) {
      return reportFindings.filter((f) => f.category === activeTab);
    }
    return reportFindings;
  }, [activeTab, reportFindings]);

  const activeFile = useMemo(
    () => detail?.submission.fileSnapshots?.find((f) => f.path === selectedFilePath) ?? null,
    [detail?.submission.fileSnapshots, selectedFilePath],
  );

  const tabs: { id: ReportTab; label: string; count?: number; show?: boolean }[] = [
    { id: 'overview', label: 'Overview & 12 Dimensions' },
    { id: 'strengths', label: 'Strengths', count: reportFindings.filter((f) => f.category === 'strengths' || f.kind === 'strength').length },
    { id: 'improvement_opportunities', label: 'Improvements', count: reportFindings.filter((f) => f.category === 'improvement_opportunities' || f.kind === 'improvement').length },
    { id: 'architecture', label: 'Architecture', count: reportFindings.filter((f) => f.category === 'architecture').length },
    { id: 'problem_solving', label: 'Problem-Solving', count: reportFindings.filter((f) => f.category === 'problem_solving').length },
    { id: 'testing', label: 'Testing', count: reportFindings.filter((f) => f.category === 'testing').length },
    { id: 'reliability', label: 'Reliability', count: reportFindings.filter((f) => f.category === 'reliability').length },
    { id: 'security', label: 'Security', count: reportFindings.filter((f) => f.category === 'security').length },
    { id: 'maintainability', label: 'Maintainability', count: reportFindings.filter((f) => f.category === 'maintainability').length },
    { id: 'spring_boot', label: 'Spring Boot', show: Boolean(detail?.report?.staticMetrics?.springBoot?.detected) },
    { id: 'secrets', label: 'Secret Redactions', count: detail?.report?.exposedSecrets?.length ?? 0 },
    { id: 'files', label: 'Source Files', count: detail?.submission.fileSnapshots?.length ?? 0 },
  ];

  return (
    <AppLayout
      breadcrumbs={[{ label: 'Intelligence' }, { label: 'Code Intelligence' }]}
      actions={
        <Link
          to="/app/code-understanding"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E6EAF0] bg-white text-sm font-medium text-[#172033] hover:bg-[#F5F7FB] whitespace-nowrap"
        >
          <MessageSquareCode className="w-4 h-4 text-[#4169E1]" />
          <span>Code Understanding</span>
        </Link>
      }
    >
      <div className="space-y-6">
        {/* Header & Non-Talent Notice */}
        <div className="flex flex-col gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#101828]">Code Intelligence Engine</h1>
            <p className="mt-1 text-sm text-[#667085]">
              Voluntary, evidence-backed static and AI-assisted code review across 12 engineering dimensions, with dedicated Java & Spring Boot inspection.
            </p>
          </div>
          <div className="bg-[#F8FAFC] border border-[#E6EAF0] rounded-xl px-4 py-3 flex items-start gap-2.5 text-xs text-[#475467]">
            <Info className="w-4 h-4 text-[#4169E1] shrink-0 mt-0.5" />
            <div>
              <strong className="font-semibold text-[#101828]">Evaluation integrity safeguard:</strong>{' '}
              Lines of code, commit count, repository stars, language popularity, and commit frequency are never used as direct measures of talent. Untrusted code is never executed on the web server, and detected credentials are redacted before storage or AI analysis.
            </div>
          </div>
        </div>

        {/* Submission Composer Card */}
        <Card className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E6EAF0]">
            <div>
              <h2 className="font-display text-base font-semibold text-[#101828]">Submit Code for Evidence Analysis</h2>
              <p className="text-xs text-[#667085] mt-0.5">
                Read-only access by default. Private repositories require explicit opt-in authorization.
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-[#E6EAF0] p-0.5 bg-[#F8FAFC]">
              {[
                { id: 'url' as const, label: 'Public GitHub URL', icon: GitBranch },
                { id: 'oauth' as const, label: 'GitHub OAuth', icon: Github },
                { id: 'zip' as const, label: 'Upload ZIP', icon: UploadCloud },
              ].map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSubmitMode(m.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      submitMode === m.id
                        ? 'bg-white text-[#101828] shadow-xs border border-[#E6EAF0]'
                        : 'text-[#667085] hover:text-[#101828]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Associate with Job (optional)</span>
              <select
                value={selectedJobId}
                onChange={(e) => setSelectedJobId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-sm text-[#101828]"
              >
                <option value="">General workspace analysis</option>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.title}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Snapshot Retention Window</span>
              <select
                value={retentionDays}
                onChange={(e) => setRetentionDays(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-sm text-[#101828]"
              >
                <option value={30}>30 days</option>
                <option value={90}>90 days (recommended)</option>
                <option value={180}>180 days</option>
                <option value={365}>365 days</option>
              </select>
            </label>

            <label className="flex items-start gap-2.5 pt-5 text-xs text-[#344054] cursor-pointer">
              <input
                type="checkbox"
                checked={consentGranted}
                onChange={(e) => setConsentGranted(e.target.checked)}
                className="mt-0.5 rounded border-[#D0D5DD]"
              />
              <span>
                I confirm voluntary candidate/owner consent for read-only static & AI code review.
              </span>
            </label>
          </div>

          <div className="mt-4">
            {submitMode === 'url' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitGithubUrl(repoUrl, 'github_public_url');
                }}
                className="flex flex-col sm:flex-row gap-3"
              >
                <input
                  type="url"
                  required
                  value={repoUrl}
                  onChange={(e) => setRepoUrl(e.target.value)}
                  placeholder="https://github.com/owner/repository"
                  className="flex-1 rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-2 text-sm text-[#101828]"
                />
                <Button type="submit" disabled={submitting}>
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  <span>{submitting ? 'Analyzing...' : 'Analyze Repository'}</span>
                </Button>
              </form>
            )}

            {submitMode === 'oauth' && (
              <div className="space-y-4">
                {!ghStatus?.connected ? (
                  <div className="rounded-lg border border-[#E6EAF0] bg-[#F8FAFC] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="text-sm font-semibold text-[#101828] flex items-center gap-2">
                        <Github className="w-4 h-4" />
                        <span>Voluntary GitHub OAuth (Read-Only)</span>
                      </div>
                      <p className="text-xs text-[#667085]">
                        {ghStatus?.configured
                          ? 'Connect your GitHub account to choose repositories for evaluation. Access tokens remain strictly on the server.'
                          : 'GitHub OAuth credentials (GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET) are not yet configured in environment secrets. You can analyze any public GitHub URL or ZIP archive immediately.'}
                      </p>
                      <label className="inline-flex items-center gap-2 text-xs text-[#475467] pt-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includePrivate}
                          onChange={(e) => setIncludePrivate(e.target.checked)}
                        />
                        <Lock className="w-3 h-3" />
                        <span>Explicitly authorize read-only access to private repositories I select</span>
                      </label>
                    </div>
                    <Button
                      variant={ghStatus?.configured ? 'primary' : 'secondary'}
                      onClick={() => void handleConnectGithub()}
                    >
                      <Github className="w-4 h-4" />
                      <span>Connect GitHub</span>
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-2.5 text-xs text-[#065F46]">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          Connected as <strong>@{ghStatus.githubUsername}</strong> ({ghStatus.includePrivate ? 'public + authorized private read-only' : 'public read-only'})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDisconnectGithub()}
                        className="font-semibold underline hover:no-underline"
                      >
                        Disconnect
                      </button>
                    </div>

                    {loadingGhRepos ? (
                      <SkeletonRows rows={3} />
                    ) : ghRepos.length === 0 ? (
                      <div className="text-xs text-[#667085]">No accessible repositories returned by GitHub.</div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-72 overflow-y-auto pr-1">
                        {ghRepos.map((repo) => (
                          <div
                            key={repo.id}
                            className="border border-[#E6EAF0] rounded-lg p-3 bg-white flex flex-col justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-sm font-semibold text-[#101828] truncate">
                                <FolderGit2 className="w-3.5 h-3.5 text-[#4169E1] shrink-0" />
                                <span className="truncate">{repo.fullName}</span>
                                {repo.isPrivate && <Lock className="w-3 h-3 text-[#B87718] shrink-0" />}
                              </div>
                              <p className="text-xs text-[#667085] mt-1 line-clamp-2">
                                {repo.description || 'No description provided.'}
                              </p>
                              <div className="text-[11px] text-[#475467] mt-1 font-mono">
                                {repo.language || 'Unknown'} · {repo.defaultBranch}
                              </div>
                            </div>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={submitting}
                              onClick={() => void submitGithubUrl(repo.url, 'github_oauth')}
                            >
                              Analyze
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {submitMode === 'zip' && (
              <form onSubmit={submitZipUpload} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Project Label (optional)</span>
                  <input
                    type="text"
                    value={zipName}
                    onChange={(e) => setZipName(e.target.value)}
                    placeholder="spring-order-service"
                    className="mt-1 w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-sm text-[#101828]"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">ZIP Archive (max 10 MB)</span>
                  <input
                    type="file"
                    accept=".zip,application/zip"
                    onChange={(e) => setZipFile(e.target.files?.[0] ?? null)}
                    className="mt-1 w-full text-xs text-[#475467] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-[#D0D5DD] file:text-xs file:font-medium file:bg-white hover:file:bg-[#F5F7FB]"
                  />
                </label>
                <Button type="submit" disabled={submitting || !zipFile}>
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
                  <span>{submitting ? 'Scanning...' : 'Upload & Analyze'}</span>
                </Button>
              </form>
            )}
          </div>
        </Card>

        {/* Main Master-Detail Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Submissions List */}
          <Card className="lg:col-span-4 p-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E6EAF0]">
              <h2 className="font-display text-sm font-semibold text-[#101828]">
                Analyzed Repositories ({submissions.length})
              </h2>
              <button
                type="button"
                onClick={() => void loadSubmissions()}
                aria-label="Refresh submissions"
                className="p-1.5 rounded-md text-[#667085] hover:bg-[#F5F7FB]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="mt-3 space-y-2 max-h-[680px] overflow-y-auto pr-1">
              {loadingList ? (
                <SkeletonRows rows={4} />
              ) : submissions.length === 0 ? (
                <EmptyState
                  title="No repositories yet"
                  description="Submit a public GitHub URL, connect via GitHub OAuth, or upload a ZIP project to generate a Code Evidence Report."
                />
              ) : (
                submissions.map((item) => {
                  const active = item.id === selectedId;
                  return (
                    <div
                      key={item.id}
                      className={`rounded-lg border p-3 transition-colors cursor-pointer ${
                        active
                          ? 'border-[#4169E1] bg-[#F5F8FF]'
                          : 'border-[#E6EAF0] bg-white hover:border-[#CBD5E1]'
                      }`}
                      onClick={() => setSelectedId(item.id)}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#101828] truncate flex items-center gap-1.5">
                            <Code2 className="w-3.5 h-3.5 text-[#4169E1] shrink-0" />
                            <span className="truncate">{item.repoName}</span>
                          </div>
                          <div className="text-[11px] text-[#667085] mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span>{item.primaryLanguage || 'Mixed'}</span>
                            {item.detectedFrameworks.slice(0, 2).map((fw) => (
                              <span key={fw} className="font-medium text-[#1E40AF]">
                                · {fw}
                              </span>
                            ))}
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`Delete ${item.repoName}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteTarget(item);
                          }}
                          className="p-1 rounded text-[#94A3B8] hover:text-[#D94B55] hover:bg-[#FEF2F2]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <StatusText
                          label={item.analysisStatus}
                          tone={
                            item.analysisStatus === 'completed'
                              ? 'success'
                              : item.analysisStatus === 'failed'
                              ? 'danger'
                              : 'info'
                          }
                        />
                        <div className="text-[#667085] font-mono tabular-nums">
                          {item.fileCount} files · {item.findingsCount} findings
                        </div>
                      </div>
                      {item.secretsRedactedCount > 0 && (
                        <div className="mt-1.5 text-[11px] text-[#B87718] flex items-center gap-1">
                          <KeyRound className="w-3 h-3" />
                          <span>{item.secretsRedactedCount} secret(s) redacted</span>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </Card>

          {/* Report Inspector */}
          <div className="lg:col-span-8 space-y-4">
            {loadingDetail ? (
              <Card className="p-6">
                <SkeletonRows rows={6} />
              </Card>
            ) : !detail ? (
              <EmptyState
                title="Select a repository to inspect evidence"
                description="Every finding includes verified file paths, line ranges, snippets, engineering principles, and improvement recommendations."
              />
            ) : (
              <>
                <Card className="p-5 sm:p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display text-xl font-bold text-[#101828] truncate">
                          {detail.submission.repoName}
                        </h2>
                        {detail.report?.staticMetrics?.springBoot?.detected && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] text-[11px] font-semibold">
                            <Layers className="w-3 h-3" />
                            Java / Spring Boot
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#667085]">
                        <span>Source: {detail.submission.sourceType.replace(/_/g, ' ')}</span>
                        <span>Analyzed {formatDateTime(detail.submission.createdAt)}</span>
                        {safeExternalUrl(detail.submission.repoUrl) && (
                          <a
                            href={safeExternalUrl(detail.submission.repoUrl)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#4169E1] hover:underline"
                          >
                            <span>View repository</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button variant="secondary" size="sm" onClick={() => void handleReanalyze()} disabled={reanalyzing}>
                        <RefreshCw className={`w-3.5 h-3.5 ${reanalyzing ? 'animate-spin' : ''}`} />
                        <span>Re-analyze</span>
                      </Button>
                      <Button size="sm" onClick={() => void handleGenerateUnderstanding()} disabled={generatingQuestions}>
                        {generatingQuestions ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <MessageSquareCode className="w-3.5 h-3.5" />
                        )}
                        <span>Verify Understanding</span>
                      </Button>
                    </div>
                  </div>

                  {detail.report && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-[#E6EAF0]">
                      <div className="bg-[#F8FAFC] rounded-lg p-3 border border-[#E6EAF0]">
                        <div className="text-[11px] text-[#667085]">Files Analyzed</div>
                        <div className="font-mono text-lg font-semibold text-[#101828] tabular-nums">
                          {detail.report.staticMetrics.analyzedFileCount}
                        </div>
                      </div>
                      <div className="bg-[#F8FAFC] rounded-lg p-3 border border-[#E6EAF0]">
                        <div className="text-[11px] text-[#667085]">Test Files Detected</div>
                        <div className="font-mono text-lg font-semibold text-[#101828] tabular-nums">
                          {detail.report.staticMetrics.testFileCount}
                        </div>
                      </div>
                      <div className="bg-[#F8FAFC] rounded-lg p-3 border border-[#E6EAF0]">
                        <div className="text-[11px] text-[#667085]">Duplicate Blocks</div>
                        <div className="font-mono text-lg font-semibold text-[#101828] tabular-nums">
                          {detail.report.staticMetrics.duplicateBlockCount}
                        </div>
                      </div>
                      <div className="bg-[#F8FAFC] rounded-lg p-3 border border-[#E6EAF0]">
                        <div className="text-[11px] text-[#667085]">Secrets Redacted</div>
                        <div className="font-mono text-lg font-semibold text-[#101828] tabular-nums">
                          {detail.submission.secretsRedactedCount}
                        </div>
                      </div>
                    </div>
                  )}

                  {detail.understandings.length > 0 && (
                    <div className="text-xs text-[#475467] flex flex-wrap items-center gap-2 pt-2 border-t border-[#E6EAF0]">
                      <span className="font-semibold text-[#101828]">Linked Understanding Checks:</span>
                      {detail.understandings.map((u) => (
                        <Link
                          key={u.id}
                          to={`/app/code-understanding?id=${u.id}`}
                          className="text-[#4169E1] hover:underline font-medium"
                        >
                          {u.title} ({u.status})
                        </Link>
                      ))}
                    </div>
                  )}
                </Card>

                {/* Report Tabs */}
                <div className="flex flex-wrap gap-1.5 border-b border-[#E6EAF0] pb-2">
                  {tabs
                    .filter((t) => t.show !== false)
                    .map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setActiveTab(t.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                          activeTab === t.id
                            ? 'bg-[#101828] text-white'
                            : 'bg-white border border-[#E6EAF0] text-[#475467] hover:bg-[#F5F7FB]'
                        }`}
                      >
                        {t.label}
                        {typeof t.count === 'number' && (
                          <span className={`ml-1.5 font-mono ${activeTab === t.id ? 'text-[#CBD5E1]' : 'text-[#94A3B8]'}`}>
                            {t.count}
                          </span>
                        )}
                      </button>
                    ))}
                </div>

                {/* Tab Content */}
                {!detail.report && activeTab !== 'files' ? (
                  <Card className="p-6">
                    <EmptyState
                      title={detail.submission.analysisStatus === 'failed' ? 'Analysis failed' : 'Report not generated yet'}
                      description={detail.submission.errorMessage || 'Click Re-analyze to generate the 12-dimension Code Evidence Report.'}
                    />
                  </Card>
                ) : activeTab === 'overview' && detail.report ? (
                  <div className="space-y-4">
                    <Card className="p-5">
                      <h3 className="font-display text-sm font-semibold text-[#101828]">Executive Summary</h3>
                      <p className="mt-2 text-sm text-[#344054] leading-relaxed">{detail.report.summary}</p>
                      <div className="mt-3 text-xs text-[#667085] flex flex-wrap gap-4">
                        <span>README: {detail.report.staticMetrics.readmePresent ? 'Present' : 'Not detected'}</span>
                        <span>CI Config: {detail.report.staticMetrics.ciConfigPresent ? 'Present' : 'Not detected'}</span>
                        <span>Skipped files: {detail.report.staticMetrics.skippedFileCount}</span>
                      </div>
                    </Card>

                    {detail.report.positiveSignals.length > 0 && (
                      <Card className="p-5 border-[#A7F3D0] bg-[#F0FDF9]">
                        <h3 className="font-display text-sm font-semibold text-[#065F46] flex items-center gap-2">
                          <ShieldCheck className="w-4 h-4" />
                          <span>Positive Engineering Signals</span>
                        </h3>
                        <ul className="mt-2.5 space-y-1.5 text-sm text-[#065F46]">
                          {detail.report.positiveSignals.map((sig, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                              <span>{sig}</span>
                            </li>
                          ))}
                        </ul>
                      </Card>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {detail.report.dimensions.map((dim) => {
                        const factBadge = FACT_TYPE_LABEL[dim.factType] || FACT_TYPE_LABEL.machine_interpretation;
                        return (
                          <Card key={dim.dimension} className="p-4 flex flex-col gap-2">
                            <div className="flex items-start justify-between gap-2">
                              <h4 className="font-display text-sm font-semibold text-[#101828]">{dim.dimension}</h4>
                              <StatusText
                                label={DIM_STATUS_LABEL[dim.status] || dim.status}
                                tone={DIM_STATUS_TONE[dim.status] || 'neutral'}
                              />
                            </div>
                            <p className="text-xs text-[#475467] leading-relaxed">{dim.summary}</p>
                            {dim.observedSignals.length > 0 && (
                              <ul className="text-[11px] text-[#344054] list-disc pl-4 space-y-0.5">
                                {dim.observedSignals.map((s, idx) => (
                                  <li key={idx}>{s}</li>
                                ))}
                              </ul>
                            )}
                            <div className="pt-1">
                              <span className={`inline-flex px-2 py-0.5 rounded border text-[10px] font-semibold ${factBadge.className}`}>
                                {factBadge.label}
                              </span>
                            </div>
                          </Card>
                        );
                      })}
                    </div>
                  </div>
                ) : activeTab === 'spring_boot' && detail.report?.staticMetrics.springBoot.detected ? (
                  <Card className="p-5 space-y-4">
                    <h3 className="font-display text-base font-semibold text-[#101828]">
                      Java & Spring Boot Architecture Inspection
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {[
                        ['Class & Interface Design', detail.report.staticMetrics.springBoot.classAndInterfaceDesign],
                        ['Dependency Injection', detail.report.staticMetrics.springBoot.dependencyInjection],
                        ['Controller–Service–Repository Layering', detail.report.staticMetrics.springBoot.layerSeparation],
                        ['REST API Implementation', detail.report.staticMetrics.springBoot.restApiDesign],
                        ['Entity & DTO Design', detail.report.staticMetrics.springBoot.entityAndDtoDesign],
                        ['Database Relationships', detail.report.staticMetrics.springBoot.databaseRelationships],
                        ['Transaction Management (@Transactional)', detail.report.staticMetrics.springBoot.transactionManagement],
                        ['Exception Handling', detail.report.staticMetrics.springBoot.exceptionHandling],
                        ['Bean Validation', detail.report.staticMetrics.springBoot.validationSignals],
                        ['Unit & Integration Testing', detail.report.staticMetrics.springBoot.testingSignals],
                        ['SOLID Observations', detail.report.staticMetrics.springBoot.solidObservations],
                      ].map(([label, items]) => (
                        <div key={label as string} className="rounded-lg border border-[#E6EAF0] bg-[#F8FAFC] p-3">
                          <div className="text-xs font-semibold text-[#101828]">{label as string}</div>
                          {(items as string[]).length === 0 ? (
                            <p className="text-xs text-[#667085] mt-1">No explicit signal detected in analyzed files.</p>
                          ) : (
                            <ul className="mt-1.5 space-y-1 text-xs text-[#344054] list-disc pl-4">
                              {(items as string[]).map((line, i) => (
                                <li key={i}>{line}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      ))}
                    </div>
                  </Card>
                ) : activeTab === 'secrets' && detail.report ? (
                  <Card className="p-5">
                    <h3 className="font-display text-sm font-semibold text-[#101828] flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-[#B87718]" />
                      <span>Exposed Secret Redaction Log</span>
                    </h3>
                    <p className="text-xs text-[#667085] mt-1">
                      Raw credential values are stripped before persistence and never sent to AI models or displayed here.
                    </p>
                    {detail.report.exposedSecrets.length === 0 ? (
                      <div className="mt-4 text-sm text-[#065F46] bg-[#ECFDF5] border border-[#A7F3D0] rounded-lg px-4 py-3">
                        No potential hardcoded secrets were detected in the analyzed source files.
                      </div>
                    ) : (
                      <div className="mt-4 overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-[#E6EAF0] text-[#667085]">
                            <tr>
                              <th className="py-2 pr-4 font-semibold">File Path</th>
                              <th className="py-2 pr-4 font-semibold">Line</th>
                              <th className="py-2 pr-4 font-semibold">Rule</th>
                              <th className="py-2 font-semibold">Action Taken</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#F1F5F9]">
                            {detail.report.exposedSecrets.map((s, idx) => (
                              <tr key={idx}>
                                <td className="py-2 pr-4 font-mono text-[#101828]">{s.filePath}</td>
                                <td className="py-2 pr-4 font-mono">{s.lineNumber}</td>
                                <td className="py-2 pr-4 text-[#92400E] font-medium">{s.ruleName}</td>
                                <td className="py-2 text-[#065F46]">Redacted before storage & AI</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Card>
                ) : activeTab === 'files' ? (
                  <Card className="grid grid-cols-1 md:grid-cols-12 overflow-hidden">
                    <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-[#E6EAF0] max-h-[520px] overflow-y-auto bg-[#F8FAFC]">
                      {detail.submission.fileSnapshots.map((f) => (
                        <button
                          key={f.path}
                          type="button"
                          onClick={() => setSelectedFilePath(f.path)}
                          className={`w-full text-left px-3 py-2 text-xs font-mono border-b border-[#EEF2F7] flex items-center gap-2 ${
                            f.path === selectedFilePath
                              ? 'bg-[#EFF6FF] text-[#1E40AF] font-semibold'
                              : 'text-[#344054] hover:bg-white'
                          }`}
                        >
                          <FileCode className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{f.path}</span>
                        </button>
                      ))}
                    </div>
                    <div className="md:col-span-8 p-4 max-h-[520px] overflow-auto bg-[#0F172A] text-[#E2E8F0]">
                      {activeFile ? (
                        <div>
                          <div className="text-[11px] font-mono text-[#94A3B8] pb-2 mb-2 border-b border-[#1E293B]">
                            {activeFile.path} ({activeFile.language}) · Redacted snapshot
                          </div>
                          <pre className="text-xs font-mono leading-relaxed whitespace-pre-wrap break-words">
                            {activeFile.content}
                          </pre>
                        </div>
                      ) : (
                        <div className="text-xs text-[#94A3B8]">Select a file to view its redacted source code.</div>
                      )}
                    </div>
                  </Card>
                ) : filteredFindings.length === 0 ? (
                  <Card className="p-6">
                    <EmptyState
                      title="No findings in this category"
                      description="No strong or actionable observations were recorded for this report section."
                    />
                  </Card>
                ) : (
                  <div className="space-y-4">
                    {filteredFindings.map((finding) => {
                      const factBadge = FACT_TYPE_LABEL[finding.factType] || FACT_TYPE_LABEL.machine_interpretation;
                      return (
                        <Card key={finding.id} className="p-5 space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`text-xs font-semibold inline-flex items-center gap-1 ${
                                    finding.kind === 'strength'
                                      ? 'text-[#065F46]'
                                      : finding.kind === 'improvement'
                                      ? 'text-[#B87718]'
                                      : 'text-[#4169E1]'
                                  }`}
                                >
                                  {finding.kind === 'strength' ? (
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                  ) : finding.kind === 'improvement' ? (
                                    <AlertTriangle className="w-3.5 h-3.5" />
                                  ) : (
                                    <Info className="w-3.5 h-3.5" />
                                  )}
                                  {finding.kind === 'strength'
                                    ? 'Strength'
                                    : finding.kind === 'improvement'
                                    ? 'Improvement Opportunity'
                                    : 'Observation'}
                                </span>
                                <span className="text-xs text-[#667085]">· {finding.engineeringPrinciple}</span>
                              </div>
                              <div className="mt-1 text-xs font-mono text-[#101828]">
                                {finding.repoName} / <span className="text-[#4169E1]">{finding.filePath}</span> ({finding.lineRange})
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${factBadge.className}`}>
                                {factBadge.label}
                              </span>
                              <span className="px-2 py-0.5 rounded border border-[#E6EAF0] bg-[#F8FAFC] text-[#475467] text-[10px] font-semibold">
                                {finding.confidence} confidence
                              </span>
                              {finding.sourceVerified && (
                                <span className="px-2 py-0.5 rounded border border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46] text-[10px] font-semibold">
                                  Path verified
                                </span>
                              )}
                            </div>
                          </div>

                          {finding.snippet && (
                            <pre className="rounded-lg bg-[#0F172A] text-[#E2E8F0] p-3 text-xs font-mono overflow-x-auto leading-relaxed">
                              <code>{finding.snippet}</code>
                            </pre>
                          )}

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                            <div className="bg-[#F8FAFC] rounded-lg p-3 border border-[#E6EAF0]">
                              <div className="font-semibold text-[#101828]">Observed implementation</div>
                              <p className="mt-1 text-[#344054] leading-relaxed">{finding.observedImplementation}</p>
                            </div>
                            <div className="bg-[#F8FAFC] rounded-lg p-3 border border-[#E6EAF0]">
                              <div className="font-semibold text-[#101828]">Why it matters</div>
                              <p className="mt-1 text-[#344054] leading-relaxed">{finding.whyGoodOrProblematic}</p>
                            </div>
                          </div>

                          {finding.suggestedImprovement && (
                            <div className="text-xs text-[#344054] bg-[#EFF6FF] border border-[#BFDBFE] rounded-lg px-3.5 py-2.5">
                              <strong className="font-semibold text-[#1E40AF]">Suggested next step: </strong>
                              {finding.suggestedImprovement}
                            </div>
                          )}
                        </Card>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete code submission?"
        description={`This permanently removes "${deleteTarget?.repoName}", its redacted file snapshots, and its linked Code Evidence Report.`}
        confirmLabel="Delete permanently"
        danger
        onConfirm={() => void handleDeleteSubmission()}
        onCancel={() => setDeleteTarget(null)}
      />
    </AppLayout>
  );
}
