import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Download, FileUp, Trash2, AlertCircle } from 'lucide-react';
import { AppLayout } from '../components/layout/AppLayout';
import { Button, Card, ProgressBar, StatusText } from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';
import { JobUnifiedIntakeCard } from '../components/intelligence/JobUnifiedIntakeCard';

interface UploadResultItem {
  filename: string;
  status: 'queued' | 'processing' | 'uploaded' | 'duplicate' | 'rejected';
  fullName?: string;
  parsingStatus?: string;
  parsingError?: string | null;
  duplicateWarning?: string | null;
  error?: string;
}

interface SyntheticMeta {
  id: string;
  filename: string;
  name: string;
  profileLabel: string;
  location: string;
}

export function UploadResumesPage() {
  const { jobId } = useParams();
  const navigate = useNavigate();
  const { apiFetch, getActiveToken, activeWorkspace, toast } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [jobTitle, setJobTitle] = useState('Job');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ processed: number; total: number }>({ processed: 0, total: 0 });
  const [loadingSynthetic, setLoadingSynthetic] = useState(false);
  const [results, setResults] = useState<UploadResultItem[]>([]);
  const [syntheticList, setSyntheticList] = useState<SyntheticMeta[]>([]);

  useEffect(() => {
    if (!jobId) return;
    apiFetch<{ job: { title: string } }>(`/api/jobs/${jobId}`)
      .then((res) => setJobTitle(res.job.title))
      .catch(() => {});
    apiFetch<{ resumes: SyntheticMeta[] }>('/api/synthetic-resumes')
      .then((res) => setSyntheticList(res.resumes || []))
      .catch(() => {});
  }, [jobId, apiFetch]);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const incoming = Array.from(list);
    setSelectedFiles((prev) => {
      const merged = [...prev, ...incoming];
      return merged.slice(0, 20);
    });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    addFiles(e.dataTransfer.files);
  };

  const handleUploadBatch = async () => {
    if (!jobId || selectedFiles.length === 0) return;
    const filesToProcess = [...selectedFiles];
    setUploading(true);
    setUploadProgress({ processed: 0, total: filesToProcess.length });
    setResults(filesToProcess.map((f) => ({ filename: f.name, status: 'queued' })));

    try {
      const token = await getActiveToken();
      let successCount = 0;

      for (let i = 0; i < filesToProcess.length; i += 1) {
        const file = filesToProcess[i];
        setResults((prev) =>
          prev.map((item, idx) => (idx === i ? { ...item, status: 'processing' } : item)),
        );

        try {
          const formData = new FormData();
          formData.append('files', file);

          const res = await fetch(`/api/jobs/${jobId}/resumes/upload`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              ...(activeWorkspace ? { 'x-workspace-id': activeWorkspace.workspaceId } : {}),
            },
            body: formData,
          });
          const body = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(body.error || 'Upload failed.');
          }
          const single: UploadResultItem = (body.results && body.results[0]) || {
            filename: file.name,
            status: 'rejected',
            error: 'No response returned for file.',
          };
          if (single.status === 'uploaded') successCount += 1;
          setResults((prev) => prev.map((item, idx) => (idx === i ? single : item)));
        } catch (err) {
          setResults((prev) =>
            prev.map((item, idx) =>
              idx === i
                ? {
                    filename: file.name,
                    status: 'rejected',
                    error: err instanceof Error ? err.message : 'Unable to process file.',
                  }
                : item,
            ),
          );
        } finally {
          setUploadProgress({ processed: i + 1, total: filesToProcess.length });
        }
      }

      setSelectedFiles([]);
      toast(
        `Processed ${filesToProcess.length} file(s): ${successCount} uploaded and ready for screening.`,
        successCount > 0 ? 'success' : 'info',
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to upload resumes.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleLoadSynthetic = async () => {
    if (!jobId) return;
    setLoadingSynthetic(true);
    try {
      const res = await apiFetch<{ results: UploadResultItem[] }>(
        `/api/jobs/${jobId}/resumes/load-synthetic`,
        { method: 'POST' },
      );
      setResults(res.results || []);
      toast('Generated, parsed, and extracted 5 synthetic PDF resumes with Gemini.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load synthetic resumes.', 'error');
    } finally {
      setLoadingSynthetic(false);
    }
  };

  const uploadedCount = results.filter((r) => r.status === 'uploaded').length;

  return (
    <AppLayout
      title="Upload Resumes"
      breadcrumbs={[
        { label: 'Jobs', to: '/app/jobs' },
        { label: jobTitle, to: `/app/jobs/${jobId}` },
        { label: 'Upload resumes' },
      ]}
    >
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#101828]">Upload candidate resumes</h1>
            <p className="mt-1 text-sm text-[#667085]">
              Batch upload PDF or DOCX resumes (max 20 files, 10 MB each). Files are stored privately, validated by signature, hashed for duplicates, and parsed server-side.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/app/talent-intelligence?jobId=${jobId}`}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#E6EAF0] bg-white text-sm font-medium text-[#172033] hover:bg-[#F8FAFC] whitespace-nowrap"
            >
              <span>Talent Tiers</span>
            </Link>
            <Link
              to={`/app/jobs/${jobId}/screening`}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#4169E1] text-white text-sm font-medium hover:bg-[#3358CC] whitespace-nowrap"
            >
              <span>Go to screening</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>

        {jobId && (
          <JobUnifiedIntakeCard
            jobId={jobId}
            compact
            onUpdated={() => {
              // Keeps summary live right on this page
            }}
          />
        )}

        {/* Drag and Drop Area */}
        <Card className="p-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-xl p-10 text-center transition-colors ${
              dragActive ? 'border-[#4169E1] bg-[#EEF2FF]' : 'border-[#CBD5E1] bg-[#F8FAFC]'
            }`}
          >
            <FileUp className="w-8 h-8 text-[#4169E1] mx-auto" />
            <h2 className="mt-3 font-display text-base font-semibold text-[#101828]">
              Drag and drop PDF or DOCX resumes here
            </h2>
            <p className="mt-1 text-xs text-[#667085]">
              Up to 20 files per batch · Maximum 10 MB per file · Private workspace storage
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              multiple
              onChange={(e) => addFiles(e.target.files)}
              className="sr-only"
              aria-label="Choose resume files"
            />
            <div className="mt-5">
              <Button variant="secondary" onClick={() => fileInputRef.current?.click()}>
                Browse files
              </Button>
            </div>
          </div>

          {selectedFiles.length > 0 && (
            <div className="mt-6 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold text-[#101828]">
                  Selected files ({selectedFiles.length})
                </div>
                <Button onClick={handleUploadBatch} disabled={uploading}>
                  {uploading ? 'Extracting & uploading...' : `Upload ${selectedFiles.length} resume(s)`}
                </Button>
              </div>
              <ul className="divide-y divide-[#E6EAF0] border border-[#E6EAF0] rounded-lg">
                {selectedFiles.map((file, idx) => (
                  <li key={`${file.name}-${idx}`} className="px-4 py-2.5 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <div className="font-medium text-[#101828] truncate">{file.name}</div>
                      <div className="text-xs text-[#667085] font-mono tabular-nums">
                        {(file.size / 1024).toFixed(1)} KB
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove ${file.name}`}
                      className="text-[#667085] hover:text-[#D94B55]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        {/* Synthetic Demo Resumes */}
        <Card className="p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[#101828]">
                Synthetic demo pack (5 real PDF resumes)
              </h2>
              <p className="mt-1 text-xs text-[#667085]">
                Fictional Backend Engineer resumes generated on the server as real PDFs spanning strong match, partial match, transferable experience, missing evidence, and insufficient documentation.
              </p>
            </div>
            <Button variant="secondary" onClick={handleLoadSynthetic} disabled={loadingSynthetic}>
              {loadingSynthetic ? 'Generating & parsing PDFs...' : 'Upload all 5 synthetic PDFs'}
            </Button>
          </div>
          {syntheticList.length > 0 && (
            <ul className="mt-4 divide-y divide-[#E6EAF0] border-t border-[#E6EAF0]">
              {syntheticList.map((s) => (
                <li key={s.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="font-medium text-[#101828]">{s.name}</span>
                    <span className="text-[#667085]"> · {s.profileLabel} · {s.location}</span>
                  </div>
                  <a
                    href={`/api/synthetic-resumes/${s.id}/pdf`}
                    className="inline-flex items-center gap-1 text-[#4169E1] hover:underline whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Ingestion Results & Live Progress */}
        {results.length > 0 && (
          <Card className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="font-display text-base font-semibold text-[#101828]">
                  {uploading ? 'Processing resumes...' : 'Processing results'}
                </h2>
                {uploadProgress.total > 0 && (
                  <p className="text-xs text-[#667085] mt-0.5 font-mono tabular-nums">
                    {uploadProgress.processed} of {uploadProgress.total} completed
                  </p>
                )}
              </div>
              {uploadedCount > 0 && !uploading && (
                <Button onClick={() => navigate(`/app/jobs/${jobId}/screening`)}>
                  <span>Run AI screening</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
              )}
            </div>
            {uploading && uploadProgress.total > 0 && (
              <div className="mb-4">
                <ProgressBar
                  value={(uploadProgress.processed / Math.max(1, uploadProgress.total)) * 100}
                  tone="blue"
                />
              </div>
            )}
            <ul className="divide-y divide-[#E6EAF0]">
              {results.map((r, i) => (
                <li key={`${r.filename}-${i}`} className="py-3 flex items-start justify-between gap-4 text-sm">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {r.status === 'uploaded' ? (
                      <CheckCircle2 className="w-4 h-4 text-[#15966A] mt-0.5 shrink-0" />
                    ) : r.status === 'processing' || r.status === 'queued' ? (
                      <FileUp className={`w-4 h-4 text-[#4169E1] mt-0.5 shrink-0 ${r.status === 'processing' ? 'animate-pulse' : ''}`} />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-[#D99529] mt-0.5 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="font-medium text-[#101828] truncate">
                        {r.fullName || r.filename}
                      </div>
                      <div className="text-xs text-[#667085] truncate">{r.filename}</div>
                      {(r.error || r.parsingError || r.duplicateWarning) && (
                        <div className="text-xs text-[#B87718] mt-1">
                          {r.error || r.parsingError || r.duplicateWarning}
                        </div>
                      )}
                    </div>
                  </div>
                  <StatusText
                    label={
                      r.status === 'queued'
                        ? 'Queued'
                        : r.status === 'processing'
                        ? 'Extracting...'
                        : r.status === 'uploaded'
                        ? r.parsingStatus === 'needs_review'
                          ? 'Needs review'
                          : 'Parsed'
                        : r.status === 'duplicate'
                        ? 'Duplicate'
                        : 'Rejected'
                    }
                    tone={
                      r.status === 'uploaded' && r.parsingStatus === 'parsed'
                        ? 'success'
                        : r.status === 'rejected'
                        ? 'danger'
                        : r.status === 'processing'
                        ? 'info'
                        : r.status === 'queued'
                        ? 'neutral'
                        : 'warning'
                    }
                  />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </AppLayout>
  );
}
