import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Shield } from 'lucide-react';
import { BrandMark } from '../components/common/BrandMark';
import { Button } from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';

export function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const { user, signIn, loading, error, toast } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && user) {
      navigate('/app/dashboard', { replace: true });
    }
  }, [user, loading, navigate]);

  const handleGoogle = async () => {
    setLocalError(null);
    setSubmitting(true);
    try {
      await signIn();
      toast('Signed in to EasyHiring.', 'success');
      navigate('/app/dashboard', { replace: true });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to complete Google Sign-In.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FB] flex flex-col justify-center items-center px-4 py-12">
      <div className="w-full max-w-md bg-white border border-[#E6EAF0] rounded-2xl p-8">
        <Link to="/" className="inline-flex items-center gap-2.5 font-display text-xl font-bold text-[#101828]">
          <BrandMark className="w-7 h-7" />
          <span>EasyHiring</span>
        </Link>

        <h1 className="mt-6 font-display text-2xl font-bold tracking-tight text-[#101828]">
          {mode === 'login' ? 'Sign in to your workspace' : 'Create your EasyHiring workspace'}
        </h1>
        <p className="mt-2 text-sm text-[#667085] leading-relaxed">
          {mode === 'login'
            ? 'Continue with Google to access your jobs, candidate evaluations, and team settings.'
            : 'Start with a private multi-tenant workspace. You will be assigned the Workspace Owner role automatically.'}
        </p>

        <div className="mt-7 space-y-4">
          <Button
            type="button"
            variant="secondary"
            size="lg"
            onClick={handleGoogle}
            disabled={submitting || loading}
            className="w-full border-[#CBD5E1] font-semibold"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
              <path fill="#34A853" d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z" />
              <path fill="#FBBC05" d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z" />
              <path fill="#EA4335" d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
            </svg>
            <span>{submitting ? 'Signing in...' : 'Continue with Google'}</span>
          </Button>

          {(localError || error) && (
            <div className="text-xs text-[#D94B55] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3.5 py-2.5">
              {localError || error}
            </div>
          )}

          <div className="border-t border-[#E6EAF0] pt-4 text-xs text-[#667085] flex items-start gap-2">
            <Shield className="w-4 h-4 text-[#4169E1] shrink-0 mt-0.5" />
            <span>
              Protected by verified Google sign-in and strict workspace-level data isolation. Your uploaded resumes remain private to your team.
            </span>
          </div>
        </div>

        <div className="mt-6 text-center text-sm text-[#667085]">
          {mode === 'login' ? (
            <>
              New to EasyHiring?{' '}
              <Link to="/signup" className="text-[#4169E1] font-medium hover:underline">
                Create account
              </Link>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <Link to="/login" className="text-[#4169E1] font-medium hover:underline">
                Sign in
              </Link>
            </>
          )}
        </div>
      </div>

      <Link to="/" className="mt-6 text-xs text-[#667085] hover:text-[#101828]">
        Back to EasyHiring home
      </Link>
    </div>
  );
}

export function AcceptInvitePage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const { user, signIn, apiFetch, refreshSession, switchWorkspace, toast } = useAuth();
  const [status, setStatus] = useState<'idle' | 'accepting' | 'done' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const navigate = useNavigate();

  const handleAccept = async () => {
    setStatus('accepting');
    try {
      const res = await apiFetch<{ workspaceId: string; role: string }>('/api/invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
      await refreshSession();
      switchWorkspace(res.workspaceId);
      setStatus('done');
      toast('Invitation accepted. Welcome to the workspace!', 'success');
      setTimeout(() => navigate('/app/dashboard'), 1200);
    } catch (err) {
      setStatus('error');
      setMessage(err instanceof Error ? err.message : 'Unable to accept invitation.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FB] flex items-center justify-center px-4">
      <div className="max-w-md w-full bg-white border border-[#E6EAF0] rounded-2xl p-8 text-center">
        <BrandMark className="w-8 h-8 mx-auto" />
        <h1 className="mt-4 font-display text-xl font-bold text-[#101828]">Accept workspace invitation</h1>
        {!token ? (
          <p className="mt-3 text-sm text-[#D94B55]">No invitation token found in the link.</p>
        ) : !user ? (
          <div className="mt-5 space-y-4">
            <p className="text-sm text-[#667085]">Sign in with the invited Google email address to join this workspace.</p>
            <Button onClick={() => void signIn()} className="w-full">
              Continue with Google
            </Button>
          </div>
        ) : status === 'done' ? (
          <div className="mt-5 flex flex-col items-center gap-2 text-[#15966A]">
            <CheckCircle2 className="w-8 h-8" />
            <p className="text-sm font-medium">Joined successfully! Redirecting...</p>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <p className="text-sm text-[#667085]">Signed in as <strong className="text-[#101828]">{user.email}</strong>.</p>
            {message && <p className="text-xs text-[#D94B55]">{message}</p>}
            <Button onClick={handleAccept} disabled={status === 'accepting'} className="w-full">
              <span>{status === 'accepting' ? 'Joining...' : 'Join workspace'}</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
