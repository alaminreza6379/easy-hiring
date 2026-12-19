import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Camera, CheckCircle2, Clock, Maximize2, ShieldCheck } from 'lucide-react';
import { BrandMark } from '../components/common/BrandMark';
import { Button } from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';

export function AssessmentStartPage() {
  const { templateId } = useParams();
  const [params] = useSearchParams();
  const { apiFetch, toast } = useAuth();
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'granted' | 'denied' | 'unsupported'>('idle');
  const [rulesAccepted, setRulesAccepted] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraStatus('unsupported');
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      setStream(s);
      setCameraStatus('granted');
      if (videoRef.current) videoRef.current.srcObject = s;
    } catch {
      setCameraStatus('denied');
    }
  };

  useEffect(() => {
    return () => {
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [stream]);

  const handleStart = async () => {
    setError(null);
    setStarting(true);
    try {
      const res = await apiFetch<{ session: { id: string } }>(`/api/assessments/${templateId}/start`, {
        method: 'POST',
        body: JSON.stringify({
          jobId: params.get('jobId') || null,
          applicationId: params.get('applicationId') || null,
          cameraConsentAccepted: cameraStatus === 'granted',
          rulesAccepted,
        }),
      });
      stream?.getTracks().forEach((t) => t.stop());
      navigate(`/applicant/assessments/session/${res.session.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start assessment.');
      toast(err instanceof Error ? err.message : 'Start failed.', 'error');
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] py-10 px-4">
      <div className="max-w-2xl mx-auto bg-white border border-[#E5E7EB] rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center justify-between">
          <div className="inline-flex items-center gap-2 font-display font-bold text-[#0F172A]">
            <BrandMark className="w-6 h-6" /> EasyHiring Assessment
          </div>
          <Link to="/applicant/dashboard" className="text-xs text-[#64748B] hover:text-[#0F172A]">Cancel</Link>
        </div>

        <div>
          <h1 className="font-display text-2xl font-bold text-[#0F172A]">Before you begin (30-minute screening)</h1>
          <p className="mt-1.5 text-sm text-[#475569]">
            Questions are dynamically drawn from the matching engineering discipline. The timer is enforced by the server and continues running if the browser refreshes.
          </p>
        </div>

        <div className="bg-[#F6F7F9] border border-[#E5E7EB] rounded-xl p-4 space-y-2 text-xs text-[#334155]">
          <div className="font-semibold text-[#0F172A] flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#2563EB]" /> Consent-based privacy & integrity notice
          </div>
          <p>• EasyHiring does <strong>not</strong> secretly record video, use facial recognition, or run emotion detection.</p>
          <p>• Only metadata events (fullscreen exit, tab visibility change, camera interruption) are logged for reviewer context.</p>
          <p>• No candidate is automatically rejected based on focus or camera events.</p>
          <p>• A normal browser cannot lock the operating system; fullscreen mode serves as a focus aid.</p>
        </div>

        <div className="border border-[#E5E7EB] rounded-xl p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="text-sm font-semibold text-[#0F172A] flex items-center gap-2">
              <Camera className="w-4 h-4 text-[#2563EB]" /> Camera availability check
            </div>
            <Button type="button" variant="secondary" size="sm" onClick={requestCamera}>
              {cameraStatus === 'granted' ? 'Camera ready' : 'Test camera'}
            </Button>
          </div>
          {cameraStatus === 'granted' && (
            <video ref={videoRef} autoPlay playsInline muted className="mt-3 w-full max-w-xs rounded-lg border border-[#E5E7EB] bg-black" />
          )}
          {cameraStatus === 'denied' && (
            <p className="mt-2 text-xs text-[#B45309]">Camera permission denied or unavailable. You may continue with honest disclosure logged.</p>
          )}
          {cameraStatus === 'unsupported' && (
            <p className="mt-2 text-xs text-[#B45309]">Browser does not expose camera access in this context.</p>
          )}
        </div>

        <label className="flex items-start gap-2.5 text-sm text-[#334155] cursor-pointer">
          <input type="checkbox" checked={rulesAccepted} onChange={(e) => setRulesAccepted(e.target.checked)} className="mt-1" />
          <span>I have read the privacy notice and agree to complete this assessment honestly without external assistance.</span>
        </label>

        {error && <div className="text-xs text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2">{error}</div>}

        <Button onClick={handleStart} disabled={!rulesAccepted || starting} className="w-full bg-[#2563EB] hover:bg-[#1D4ED8]">
          {starting ? 'Preparing dynamic question set...' : 'Start 30-Minute Assessment'}
        </Button>
      </div>
    </div>
  );
}

export function AssessmentExamPage() {
  const { sessionId } = useParams();
  const { user, apiFetch, toast } = useAuth();
  const [data, setData] = useState<any>(null);
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const logEvent = useCallback(
    (eventType: string) => {
      if (!sessionId) return;
      void apiFetch(`/api/assessments/sessions/${sessionId}/integrity-event`, {
        method: 'POST',
        body: JSON.stringify({ eventType }),
      }).catch(() => undefined);
    },
    [apiFetch, sessionId],
  );

  useEffect(() => {
    apiFetch<any>(`/api/assessments/sessions/${sessionId}`)
      .then((d) => {
        setData(d);
        setSecondsLeft(d.serverRemainingSeconds || 0);
        const map: Record<string, any> = {};
        for (const a of d.answers || []) map[a.questionId] = a.answerValue;
        setAnswers(map);
      })
      .catch((err) => toast(err.message, 'error'));
  }, [apiFetch, sessionId, toast]);

  useEffect(() => {
    if (!data || data.session?.status !== 'in_progress') return;
    const timer = setInterval(() => {
      setSecondsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [data]);

  useEffect(() => {
    if (!data || data.session?.status !== 'in_progress') return;
    const onVis = () => logEvent(document.hidden ? 'tab_hidden' : 'tab_visible');
    const onFs = () => logEvent(document.fullscreenElement ? 'fullscreen_entered' : 'fullscreen_exited');
    document.addEventListener('visibilitychange', onVis);
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('fullscreenchange', onFs);
    };
  }, [data, logEvent]);

  const saveAnswer = async (questionId: string, val: any) => {
    setAnswers((prev) => ({ ...prev, [questionId]: val }));
    setSaving(true);
    try {
      await apiFetch(`/api/assessments/${sessionId}/answer`, {
        method: 'POST',
        body: JSON.stringify({ questionId, answerValue: val }),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const res = await apiFetch<any>(`/api/assessments/sessions/${sessionId}/submit`, { method: 'POST' });
      setData((prev: any) => ({ ...prev, session: res.session, result: res.result }));
      setConfirmOpen(false);
      toast('Assessment submitted and evaluated!', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Submit failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const fmtTime = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  if (!data) {
    return <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center text-sm text-[#64748B]">Loading assessment session...</div>;
  }

  if (data.session.status === 'submitted' && data.result) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] py-10 px-4">
        <div className="max-w-3xl mx-auto bg-white border border-[#E5E7EB] rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-2 text-[#0F766E] font-semibold">
            <CheckCircle2 className="w-5 h-5" /> Assessment Submitted
          </div>
          <h1 className="font-display text-2xl font-bold text-[#0F172A]">{data.template?.assessmentName}</h1>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <div className="bg-[#F6F7F9] border border-[#E5E7EB] rounded-xl p-4">
              <div className="text-xs text-[#64748B]">Auto-graded score</div>
              <div className="font-mono text-2xl font-bold mt-1 tabular-nums">{data.result.totalScore} / {data.result.maxScore}</div>
            </div>
            <div className="bg-[#F6F7F9] border border-[#E5E7EB] rounded-xl p-4">
              <div className="text-xs text-[#64748B]">Percentage</div>
              <div className="font-mono text-2xl font-bold mt-1 tabular-nums">{data.result.percentage}%</div>
            </div>
            <div className="bg-[#F6F7F9] border border-[#E5E7EB] rounded-xl p-4">
              <div className="text-xs text-[#64748B]">Review status</div>
              <div className="text-sm font-semibold mt-2">{data.result.needsHumanReview ? 'Human review queued' : 'Scored'}</div>
            </div>
          </div>

          <div className="space-y-3">
            {(data.result.questionBreakdown || []).map((q: any, i: number) => (
              <div key={q.questionId} className="border border-[#E5E7EB] rounded-xl p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-sm text-[#0F172A]">Q{i + 1}: {q.title}</div>
                  <span className="font-mono text-xs font-semibold tabular-nums">{q.awardedPoints}/{q.maxPoints} pts · {q.status}</span>
                </div>
                <p className="mt-2 text-xs text-[#475569]">{q.explanation}</p>
              </div>
            ))}
          </div>
          <Link to="/applicant/dashboard" className="inline-flex px-4 py-2 rounded-lg bg-[#0F172A] text-white text-sm font-medium">
            Return to Applicant Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const questions = data.questions || [];
  const currentQ = questions[idx];
  const currentAns = currentQ ? answers[currentQ.id] : undefined;

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-[#0F172A]">
      <header className="h-[64px] bg-white border-b border-[#E5E7EB] px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <BrandMark className="w-6 h-6 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold truncate">{data.template?.assessmentName}</div>
            <div className="text-[11px] text-[#64748B] truncate">{user?.email}</div>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => document.documentElement.requestFullscreen?.().catch(() => undefined)}
            className="hidden sm:inline-flex items-center gap-1 text-xs text-[#475569] hover:text-[#0F172A]"
          >
            <Maximize2 className="w-3.5 h-3.5" /> Fullscreen
          </button>
          <span className={`font-mono text-sm font-bold px-3 py-1 rounded-lg border tabular-nums inline-flex items-center gap-1.5 ${secondsLeft < 300 ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]' : 'bg-[#F6F7F9] border-[#E5E7EB] text-[#0F172A]'}`}>
            <Clock className="w-3.5 h-3.5" /> {fmtTime(secondsLeft)}
          </span>
        </div>
      </header>

      <div className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-4 gap-6">
        <main className="lg:col-span-3 bg-white border border-[#E5E7EB] rounded-2xl p-6 flex flex-col justify-between">
          {currentQ && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#E5E7EB]">
                <div className="text-xs font-semibold text-[#2563EB]">
                  Question {idx + 1} of {questions.length} · {currentQ.subject} · {currentQ.difficulty}
                </div>
                <div className="text-xs text-[#64748B] font-mono tabular-nums">{currentQ.points} pts · {saving ? 'Saving...' : 'Autosaved'}</div>
              </div>
              <h2 className="mt-5 font-display text-xl font-bold text-[#0F172A]">{currentQ.questionTitle}</h2>
              <p className="mt-3 text-sm text-[#334155] whitespace-pre-wrap leading-relaxed">{currentQ.questionText}</p>

              {currentQ.questionType === 'mcq' && (
                <div className="mt-6 space-y-2.5">
                  {(currentQ.options || []).map((opt: any) => (
                    <label
                      key={opt.id}
                      className={`flex items-start gap-3 border rounded-xl p-3.5 cursor-pointer transition-colors ${
                        currentAns === opt.id ? 'border-[#2563EB] bg-[#EFF6FF]/60' : 'border-[#E5E7EB] hover:bg-[#F6F7F9]'
                      }`}
                    >
                      <input
                        type="radio"
                        name={currentQ.id}
                        checked={currentAns === opt.id}
                        onChange={() => void saveAnswer(currentQ.id, opt.id)}
                        className="mt-0.5"
                      />
                      <span className="text-sm text-[#0F172A]">{opt.label}</span>
                    </label>
                  ))}
                </div>
              )}

              {currentQ.questionType === 'multi_select' && (
                <div className="mt-6 space-y-2.5">
                  {(currentQ.options || []).map((opt: any) => {
                    const selected = Array.isArray(currentAns) ? currentAns : [];
                    const checked = selected.includes(opt.id);
                    return (
                      <label key={opt.id} className={`flex items-start gap-3 border rounded-xl p-3.5 cursor-pointer ${checked ? 'border-[#2563EB] bg-[#EFF6FF]/60' : 'border-[#E5E7EB]'}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = checked ? selected.filter((x: string) => x !== opt.id) : [...selected, opt.id];
                            void saveAnswer(currentQ.id, next);
                          }}
                          className="mt-0.5"
                        />
                        <span className="text-sm text-[#0F172A]">{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              )}

              {['coding', 'debugging', 'technical_reasoning', 'engineering_calculation'].includes(currentQ.questionType) && (
                <div className="mt-6 space-y-2">
                  <textarea
                    rows={10}
                    value={typeof currentAns === 'string' ? currentAns : (currentQ.starterCode?.java || '')}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [currentQ.id]: e.target.value }))}
                    onBlur={(e) => void saveAnswer(currentQ.id, e.target.value)}
                    placeholder="Write your solution, debugging explanation, or code here..."
                    className="w-full p-4 font-mono text-xs rounded-xl border border-[#E5E7EB] bg-[#0F172A] text-[#E2E8F0]"
                  />
                  <div className="text-[11px] text-[#64748B]">
                    Open-ended engineering and coding questions are queued for structured human reviewer scoring.
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="mt-8 pt-4 border-t border-[#E5E7EB] flex items-center justify-between gap-3">
            <Button variant="secondary" disabled={idx === 0} onClick={() => setIdx((i) => Math.max(0, i - 1))}>
              Previous
            </Button>
            <div className="flex items-center gap-2">
              {idx < questions.length - 1 ? (
                <Button onClick={() => setIdx((i) => Math.min(questions.length - 1, i + 1))}>Next</Button>
              ) : (
                <Button className="bg-[#0F172A] hover:bg-[#1E293B]" onClick={() => setConfirmOpen(true)}>
                  Submit Assessment
                </Button>
              )}
            </div>
          </div>
        </main>

        <aside className="bg-white border border-[#E5E7EB] rounded-2xl p-5 space-y-4 h-fit">
          <div className="text-sm font-semibold">Question Navigator</div>
          <div className="grid grid-cols-3 gap-2">
            {questions.map((q: any, i: number) => {
              const answered = answers[q.id] !== undefined && answers[q.id] !== '';
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setIdx(i)}
                  className={`py-2.5 rounded-lg text-sm font-mono font-semibold border transition-colors ${
                    i === idx
                      ? 'bg-[#2563EB] text-white border-[#2563EB]'
                      : answered
                        ? 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]'
                        : 'bg-white text-[#475569] border-[#E5E7EB]'
                  }`}
                >
                  Q{i + 1}
                </button>
              );
            })}
          </div>
          <div className="pt-3 border-t border-[#E5E7EB] text-xs text-[#64748B]">
            <p className="flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-[#B45309] shrink-0 mt-0.5" />
              Focus and fullscreen events are logged transparently for reviewer context—never auto-rejecting your application.
            </p>
          </div>
        </aside>
      </div>

      {confirmOpen && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 max-w-md w-full space-y-4">
            <h3 className="font-display text-lg font-bold">Submit assessment?</h3>
            <p className="text-sm text-[#475569]">Once submitted, your answers are locked and evaluated on the backend.</p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirmOpen(false)}>Keep editing</Button>
              <Button disabled={submitting} onClick={handleSubmit}>
                {submitting ? 'Submitting...' : 'Confirm submit'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
