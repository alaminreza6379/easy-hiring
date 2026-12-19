import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import { Clock, FileCode2, Play, Save, Send } from 'lucide-react';
import { BrandMark } from '../components/common/BrandMark';
import { Button } from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';
import { SUPPORTED_CODE_LANGUAGES } from '../lib/ecosystem';

interface WorkspaceFile {
  path: string;
  language: string;
  content: string;
}

export function PracticalChallengePage() {
  const { submissionId } = useParams();
  const { apiFetch, toast } = useAuth();
  const [data, setData] = useState<any>(null);
  const [files, setFiles] = useState<WorkspaceFile[]>([]);
  const [activePath, setActivePath] = useState('');
  const [language, setLanguage] = useState('java');
  const [designExplanation, setDesignExplanation] = useState('');
  const [gitRepoUrl, setGitRepoUrl] = useState('');
  const [consoleOut, setConsoleOut] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiFetch<any>(`/api/challenges/submissions/${submissionId}`)
      .then((d) => {
        setData(d);
        setFiles(d.submission.files || []);
        setActivePath(d.submission.files?.[0]?.path || '');
        setLanguage(d.submission.selectedLanguage || 'java');
        setDesignExplanation(d.submission.designExplanation || '');
        setGitRepoUrl(d.submission.gitRepoUrl || '');
        setConsoleOut(d.submission.lastExecutionOutput || '');
        setSecondsLeft(d.serverRemainingSeconds || 0);
      })
      .catch((err) => toast(err.message, 'error'));
  }, [apiFetch, submissionId, toast]);

  useEffect(() => {
    if (!data || data.submission.status !== 'in_progress') return;
    const t = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [data]);

  const activeFile = files.find((f) => f.path === activePath) ?? files[0];

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiFetch(`/api/challenges/submissions/${submissionId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          selectedLanguage: language,
          files,
          designExplanation,
          gitRepoUrl,
          readmeContent: files.find((f) => f.path.toLowerCase().includes('readme'))?.content || '',
        }),
      });
      toast('Workspace saved.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRun = async () => {
    if (!activeFile) return;
    setRunning(true);
    try {
      const res = await apiFetch<any>(`/api/challenges/submissions/${submissionId}/run`, {
        method: 'POST',
        body: JSON.stringify({ sourceCode: activeFile.content, language }),
      });
      setConsoleOut(`[${res.status}] ${res.message}\n${res.stdout || ''}${res.stderr || ''}${res.compileOutput || ''}`.trim());
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Execution error.', 'error');
    } finally {
      setRunning(false);
    }
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      await handleSave();
      const res = await apiFetch<any>(`/api/challenges/submissions/${submissionId}/submit`, { method: 'POST' });
      setData((prev: any) => ({ ...prev, submission: res.submission }));
      toast('Practical challenge submitted for human review!', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Submission failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const fmt = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  if (!data) {
    return <div className="min-h-screen bg-[#0F172A] text-[#CBD5E1] flex items-center justify-center text-sm">Loading Monaco workspace...</div>;
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#0F172A] text-[#E2E8F0]">
      <header className="h-[60px] bg-[#0B1220] border-b border-[#1E293B] px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link to="/applicant/dashboard" className="inline-flex items-center gap-2 text-white font-display font-bold text-sm">
            <BrandMark className="w-5 h-5" dark /> EasyHiring
          </Link>
          <span className="text-[#64748B]">/</span>
          <span className="text-sm font-medium truncate">{data.template?.title}</span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="font-mono text-xs px-2.5 py-1 rounded bg-[#1E293B] text-[#CBD5E1] tabular-nums inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" /> {fmt(secondsLeft)}
          </span>
          {data.template?.submissionFormat === 'code_workspace' && (
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="px-2 py-1 text-xs rounded bg-[#1E293B] border border-[#334155] text-white"
            >
              {SUPPORTED_CODE_LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
          )}
          <Button size="sm" variant="secondary" disabled={saving || data.submission.status !== 'in_progress'} onClick={handleSave}>
            <Save className="w-3.5 h-3.5" /> {saving ? 'Saving' : 'Save'}
          </Button>
          {data.template?.submissionFormat === 'code_workspace' && (
            <Button size="sm" variant="secondary" disabled={running} onClick={handleRun}>
              <Play className="w-3.5 h-3.5" /> {running ? 'Running' : 'Run'}
            </Button>
          )}
          <Button size="sm" disabled={submitting || data.submission.status !== 'in_progress'} onClick={handleSubmit} className="bg-[#2563EB] hover:bg-[#1D4ED8]">
            <Send className="w-3.5 h-3.5" /> {data.submission.status === 'submitted' ? 'Submitted' : 'Submit'}
          </Button>
        </div>
      </header>

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
        {/* Requirements & Explorer */}
        <aside className="lg:col-span-3 border-r border-[#1E293B] p-4 overflow-y-auto space-y-5 bg-[#0B1220]">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8] mb-2">Files</div>
            <div className="space-y-1">
              {files.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => setActivePath(f.path)}
                  className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-xs font-mono text-left ${
                    activeFile?.path === f.path ? 'bg-[#1E293B] text-white' : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  <FileCode2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{f.path}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-[#1E293B]">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8] mb-2">Requirements</div>
            <ul className="space-y-1.5 text-xs text-[#CBD5E1] list-disc list-inside">
              {(data.template?.requirements || []).map((r: string) => <li key={r}>{r}</li>)}
            </ul>
          </div>

          <div className="pt-4 border-t border-[#1E293B] space-y-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">Design Explanation</label>
            <textarea
              rows={4}
              value={designExplanation}
              onChange={(e) => setDesignExplanation(e.target.value)}
              placeholder="Explain architecture choices & trade-offs..."
              className="w-full p-2 text-xs rounded bg-[#1E293B] border border-[#334155] text-white"
            />
            <input
              value={gitRepoUrl}
              onChange={(e) => setGitRepoUrl(e.target.value)}
              placeholder="Optional GitHub repo URL"
              className="w-full px-2.5 py-1.5 text-xs rounded bg-[#1E293B] border border-[#334155] text-white"
            />
          </div>
        </aside>

        {/* Monaco Editor + Output Console */}
        <section className="lg:col-span-9 flex flex-col min-h-[540px]">
          <div className="flex-1 min-h-[380px]">
            {activeFile && (
              <Editor
                height="100%"
                theme="vs-dark"
                language={activeFile.path.endsWith('.md') ? 'markdown' : language}
                value={activeFile.content}
                onChange={(val) =>
                  setFiles((prev) => prev.map((f) => (f.path === activeFile.path ? { ...f, content: val ?? '' } : f)))
                }
                options={{ minimap: { enabled: false }, fontSize: 13, automaticLayout: true }}
              />
            )}
          </div>
          <div className="h-[150px] bg-[#0B1220] border-t border-[#1E293B] p-3 overflow-y-auto">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8] mb-1">
              Sandbox Output {data.sandboxConfigured ? '(Judge0 Connected)' : '(Sandbox Not Configured — Safe Human-Review Mode)'}
            </div>
            <pre className="font-mono text-xs text-[#CBD5E1] whitespace-pre-wrap">
              {consoleOut || 'Click "Run" to execute in the configured sandbox service, or save & submit directly for human code review.'}
            </pre>
          </div>
        </section>
      </div>
    </div>
  );
}
