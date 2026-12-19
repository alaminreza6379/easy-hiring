import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileUp,
  Globe,
  Play,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';
import { Button, Card, ProgressBar, StatusText } from '../common/Ui';
import { useAuth } from '../../context/AuthContext';

interface UploadItemResult {
  filename: string;
  status: 'queued' | 'processing' | 'uploaded' | 'duplicate' | 'rejected';
  fullName?: string;
  parsingStatus?: string;
  parsingError?: string | null;
  duplicateWarning?: string | null;
  error?: string;
}

interface IntakeSummary {
  job: {
    id: string;
    title: string;
    status: string;
    isPublic: boolean;
    publicApplyPath: string;
    hasCriteria: boolean;
  };
  counts: {
    total: number;
    recruiterUploads: number;
    applicantPortal: number;
    pendingScreening: number;
    unsyncedApplications: number;
  };
  recentApplicants: Array<{
    id: string;
    status: string;
    appliedAt: string;
    jobCandidateId: string | null;
    applicantName: string;
    applicantEmail: string;
    resumeFilename: string | null;
  }>;
}

export function JobUnifiedIntakeCard({
  jobId,
  onUpdated,
  compact = false,
}: {
  jobId: string;
  onUpdated?: () => void | Promise<void>;
  compact?: boolean;
}) {
  const { apiFetch, getActiveToken, activeWorkspace, toast } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [summary, setSummary] = useState<IntakeSummary | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ processed: 0, total: 0 });
  const [uploadResults, setUploadResults] = useState<UploadItemResult[]>([]);
  const [autoCheckOnUpload, setAutoCheckOnUpload] = useState(true);
  const [checking, setChecking] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadSummary = useCallback(async () => {
    if (!jobId) return;
    try {
      const res = await apiFetch<IntakeSummary>(`/api/talent-first/jobs/${jobId}/intake-summary`);
      setSummary(res);
    } catch {
      setSummary(null);
    }
  }, [apiFetch, jobId]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const runUnifiedCheck = useCallback(
    async (rescreenAll = false) => {
      if (!jobId) return;
      setChecking(true);
      try {
        const res = await apiFetch<{
          syncedApplications: number;
          screenedCandidates: number;
          evaluatedCount: number;
          total: number;
          skipped: number;
          failed: number;
          hasCriteria: boolean;
        }>(`/api/talent-first/jobs/${jobId}/sync-and-check`, {
          method: 'POST',
          body: JSON.stringify({ rescreenAll }),
        });

        const parts = [`Ranked ${res.evaluatedCount}/${res.total} candidate(s)`];
        if (res.screenedCandidates > 0) parts.push(`screened ${res.screenedCandidates}`);
        if (res.syncedApplications > 0) parts.push(`${res.syncedApplications} portal submission(s) synced`);
        if (!res.hasCriteria) parts.push('add job criteria for full AI resume screening');
        toast(`${parts.join(' · ')}. Nobody is auto-rejected.`, res.failed > 0 ? 'info' : 'success');

        await loadSummary();
        if (onUpdated) await onUpdated();
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Unable to run unified check.', 'error');
      } finally {
        setChecking(false);
      }
    },
    [apiFetch, jobId, loadSummary, onUpdated, toast],
  );

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const incoming = Array.from(list);
    setSelectedFiles((prev) => [...prev, ...incoming].slice(0, 20));
  };

  const handleUpload = async () => {
    if (!jobId || selectedFiles.length === 0) return;
    const batch = [...selectedFiles];
    setUploading(true);
    setUploadProgress({ processed: 0, total: batch.length });
    setUploadResults(batch.map((f) => ({ filename: f.name, status: 'queued' })));

    let successCount = 0;
    try {
      const token = await getActiveToken();
      for (let i = 0; i < batch.length; i += 1) {
        const file = batch[i];
        setUploadResults((prev) => prev.map((it, idx) => (idx === i ? { ...it, status: 'processing' } : it)));
        try {
          const fd = new FormData();
          fd.append('files', file);
          const res = await fetch(`/api/jobs/${jobId}/resumes/upload`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              ...(activeWorkspace ? { 'x-workspace-id': activeWorkspace.workspaceId } : {}),
            },
            body: fd,
          });
          const body = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(body.error || 'Upload failed.');
          const item: UploadItemResult = (body.results && body.results[0]) || {
            filename: file.name,
            status: 'rejected',
            error: 'No response returned.',
          };
          if (item.status === 'uploaded') successCount += 1;
          setUploadResults((prev) => prev.map((it, idx) => (idx === i ? item : it)));
        } catch (err) {
          setUploadResults((prev) =>
            prev.map((it, idx) =>
              idx === i
                ? {
                    filename: file.name,
                    status: 'rejected',
                    error: err instanceof Error ? err.message : 'Unable to upload file.',
                  }
                : it,
            ),
          );
        } finally {
          setUploadProgress({ processed: i + 1, total: batch.length });
        }
      }

      setSelectedFiles([]);
      await loadSummary();

      if (successCount > 0 && autoCheckOnUpload) {
        await runUnifiedCheck(false);
      } else {
        toast(`Processed ${batch.length} resume(s): ${successCount} added.`, successCount > 0 ? 'success' : 'info');
        if (onUpdated) await onUpdated();
      }
    } finally {
      setUploading(false);
    }
  };

  const handlePublishJob = async () => {
    if (!jobId) return;
    setPublishing(true);
    try {
      await apiFetch(`/api/company/jobs/${jobId}/publish`, {
        method: 'PATCH',
        body: JSON.stringify({ isPublic: true }),
      });
      toast('Job is now live on the Applicant Portal — applicants can submit resumes directly.', 'success');
      await loadSummary();
      if (onUpdated) await onUpdated();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to publish job.', 'error');
    } finally {
      setPublishing(false);
    }
  };

  const applyUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/jobs/${jobId}` : `/jobs/${jobId}`;

  const handleCopyApplyLink = async () => {
    try {
      await navigator.clipboard.writeText(applyUrl);
      setCopied(true);
      toast('Applicant submission link copied.', 'success');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast('Copy failed — open the link directly.', 'info');
    }
  };

  return (
    <Card className={compact ? 'p-4 space-y-4' : 'p-5 space-y-5'}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6EAF0] pb-3.5">
        <div>
          <h2 className="font-display text-base font-semibold text-[#0F172A]">
            Resume Uploads & Applicant Submissions
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Upload one or multiple resumes directly AND receive applicant portal submissions for this job in the exact same queue.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {summary && (
            <div className="flex items-center gap-3 text-xs text-[#475569] pr-2">
              <span className="font-mono tabular-nums">
                <strong className="text-[#0F172A]">{summary.counts.recruiterUploads}</strong> uploaded
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                <strong className="text-[#0F172A]">{summary.counts.applicantPortal}</strong> portal
              </span>
              {summary.counts.pendingScreening > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[#B45309] font-medium">
                    {summary.counts.pendingScreening} pending check
                  </span>
                </>
              )}
            </div>
          )}
          <Button
            size="sm"
            onClick={() => runUnifiedCheck(false)}
            disabled={checking || uploading || (summary ? summary.counts.total === 0 : false)}
          >
            <Play className={`w-3.5 h-3.5 ${checking ? 'animate-pulse' : ''}`} />
            <span>{checking ? 'Checking all...' : 'Check & Rank All'}</span>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left: Recruiter Upload */}
        <div className="flex flex-col gap-3">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              addFiles(e.dataTransfer.files);
            }}
            className={`flex-1 flex flex-col items-center justify-center border-2 border-dashed rounded-xl p-5 text-center transition-colors ${
              dragActive ? 'border-[#2563EB] bg-[#EFF6FF]' : 'border-[#CBD5E1] bg-[#F8FAFC]'
            }`}
          >
            <FileUp className="w-6 h-6 text-[#2563EB] mx-auto" />
            <div className="mt-2 text-sm font-semibold text-[#0F172A]">
              Give / Upload Resumes (PDF or DOCX)
            </div>
            <p className="text-xs text-[#64748B] mt-0.5">
              Drop a single resume or up to 20 files at once (max 10 MB each)
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              multiple
              onChange={(e) => addFiles(e.target.files)}
              className="sr-only"
              aria-label="Upload resumes for this job"
            />
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                Choose Resume(s)
              </Button>
              <Link
                to={`/app/jobs/${jobId}/upload`}
                className="text-xs text-[#2563EB] hover:underline font-medium"
              >
                Full uploader / sample PDFs →
              </Link>
            </div>
          </div>

          {selectedFiles.length > 0 && (
            <div className="border border-[#E6EAF0] rounded-lg p-3 space-y-2.5 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0F172A]">
                  Ready to upload ({selectedFiles.length})
                </span>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-[#475569] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoCheckOnUpload}
                    onChange={(e) => setAutoCheckOnUpload(e.target.checked)}
                  />
                  Auto-check & rank after upload
                </label>
              </div>
              <ul className="divide-y divide-[#E6EAF0] max-h-32 overflow-y-auto text-xs">
                {selectedFiles.map((f, idx) => (
                  <li key={`${f.name}-${idx}`} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="truncate text-[#0F172A]">{f.name}</span>
                    <button
                      type="button"
                      onClick={() => setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove ${f.name}`}
                      className="text-[#94A3B8] hover:text-[#DC2626]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
              <Button size="sm" onClick={handleUpload} disabled={uploading} className="w-full">
                {uploading ? 'Uploading & extracting...' : `Upload ${selectedFiles.length} Resume(s)`}
              </Button>
            </div>
          )}

          {uploadResults.length > 0 && (
            <div className="border border-[#E6EAF0] rounded-lg p-3 space-y-2 bg-white">
              {uploading && (
                <ProgressBar
                  value={(uploadProgress.processed / Math.max(1, uploadProgress.total)) * 100}
                  tone="blue"
                />
              )}
              <ul className="divide-y divide-[#E6EAF0] max-h-36 overflow-y-auto text-xs">
                {uploadResults.map((r, i) => (
                  <li key={`${r.filename}-${i}`} className="py-1.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {r.status === 'uploaded' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                      ) : r.status === 'processing' || r.status === 'queued' ? (
                        <RefreshCw className={`w-3.5 h-3.5 text-[#2563EB] shrink-0 ${r.status === 'processing' ? 'animate-spin' : ''}`} />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
                      )}
                      <span className="truncate text-[#0F172A]">{r.fullName || r.filename}</span>
                    </div>
                    <StatusText
                      label={
                        r.status === 'uploaded'
                          ? 'Added'
                          : r.status === 'processing'
                          ? 'Parsing...'
                          : r.status === 'queued'
                          ? 'Queued'
                          : r.status === 'duplicate'
                          ? 'Duplicate'
                          : 'Error'
                      }
                      tone={
                        r.status === 'uploaded'
                          ? 'success'
                          : r.status === 'rejected'
                          ? 'danger'
                          : r.status === 'processing'
                          ? 'info'
                          : 'warning'
                      }
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Right: Applicant Submissions for This Same Job */}
        <div className="border border-[#E6EAF0] rounded-xl p-4 bg-[#F8FAFC] flex flex-col justify-between gap-3">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#2563EB] shrink-0" />
                <span className="text-sm font-semibold text-[#0F172A]">
                  Applicant Submissions (Same Job)
                </span>
              </div>
              {summary && (
                <StatusText
                  label={summary.job.isPublic && summary.job.status === 'active' ? 'Open for apply' : 'Private / draft'}
                  tone={summary.job.isPublic && summary.job.status === 'active' ? 'success' : 'warning'}
                />
              )}
            </div>

            {summary && (!summary.job.isPublic || summary.job.status !== 'active') ? (
              <div className="rounded-lg bg-[#FFFBEB] border border-[#FDE68A] p-3 text-xs text-[#92400E] space-y-2">
                <p>
                  This job is not published to the public Applicant Portal yet. Publish it so applicants can submit their profile & resume directly into this ranking queue.
                </p>
                <Button size="sm" variant="secondary" onClick={handlePublishJob} disabled={publishing}>
                  <Globe className="w-3.5 h-3.5" />
                  <span>{publishing ? 'Publishing...' : 'Publish Job for Applicants'}</span>
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-2 bg-white border border-[#E6EAF0] rounded-lg px-2.5 py-1.5">
                <code className="text-[11px] text-[#334155] truncate flex-1">{applyUrl}</code>
                <button
                  type="button"
                  onClick={handleCopyApplyLink}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2563EB] hover:underline shrink-0"
                >
                  <Copy className="w-3 h-3" />
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <a
                  href={`/jobs/${jobId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#475569] hover:text-[#0F172A] shrink-0"
                >
                  <ExternalLink className="w-3 h-3" />
                  Open
                </a>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                <span>Recent portal submissions ({summary?.counts.applicantPortal ?? 0})</span>
                <button
                  type="button"
                  onClick={() => void loadSummary()}
                  className="inline-flex items-center gap-1 text-[#2563EB] hover:underline normal-case font-medium"
                >
                  <RefreshCw className="w-3 h-3" /> Refresh
                </button>
              </div>
              {!summary || summary.recentApplicants.length === 0 ? (
                <p className="text-xs text-[#64748B] bg-white border border-dashed border-[#CBD5E1] rounded-lg p-3">
                  No applicant portal submissions yet. Share the link above—applicants who complete their profile (with a project note & resume) will automatically appear here and be checked alongside your uploaded resumes.
                </p>
              ) : (
                <ul className="divide-y divide-[#E6EAF0] bg-white border border-[#E6EAF0] rounded-lg max-h-36 overflow-y-auto text-xs">
                  {summary.recentApplicants.map((app) => (
                    <li key={app.id} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        {app.jobCandidateId ? (
                          <Link
                            to={`/app/candidates/${app.jobCandidateId}`}
                            className="font-medium text-[#0F172A] hover:text-[#2563EB] truncate block"
                          >
                            {app.applicantName}
                          </Link>
                        ) : (
                          <span className="font-medium text-[#0F172A] truncate block">{app.applicantName}</span>
                        )}
                        <span className="text-[11px] text-[#64748B] truncate block">
                          {app.resumeFilename || app.applicantEmail}
                        </span>
                      </div>
                      <StatusText
                        label={app.jobCandidateId ? 'In ranking' : 'Pending sync'}
                        tone={app.jobCandidateId ? 'success' : 'warning'}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="text-[11px] text-[#64748B]">
            Both recruiter-uploaded resumes and applicant-submitted profiles are evaluated using the same criteria & 10 dimensions—no applicant is ever auto-rejected.
          </div>
        </div>
      </div>
    </Card>
  );
}
