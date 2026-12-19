import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, GraduationCap } from 'lucide-react';
import { BrandMark } from '../components/common/BrandMark';
import { Button } from '../components/common/Ui';
import { useAuth, type AppUserProfile } from '../context/AuthContext';
import { ENGINEERING_DISCIPLINES } from '../lib/ecosystem';
import { getAuthToken } from '../lib/firebase';

export function ApplicantLoginPage() {
  const { setCustomSession, signIn, toast } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/applicant/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const text = await res.text();
      let data: { error?: string; token?: string; user?: AppUserProfile } = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        throw new Error(`Server returned an unexpected response (${res.status}). Check /api/health and Vercel function logs.`);
      }
      if (!res.ok || !data.token || !data.user) throw new Error(data.error || 'Sign-in failed.');
      await setCustomSession({
        token: data.token,
        user: data.user,
        portal: 'applicant',
      });
      toast('Welcome back to EasyHiring!', 'success');
      navigate('/applicant/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await signIn();
      const token = await getAuthToken();
      await fetch('/api/auth/applicant/google-sync', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      toast('Signed in with Google as applicant.', 'success');
      navigate('/applicant/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex flex-col justify-center items-center px-4 py-12">
      <div className="w-full max-w-md bg-white border border-[#E5E7EB] rounded-2xl p-8">
        <div className="flex items-center justify-between">
          <Link to="/" className="inline-flex items-center gap-2 font-display text-lg font-bold text-[#0F172A]">
            <BrandMark className="w-6 h-6" />
            <span>EasyHiring</span>
          </Link>
          <span className="text-xs font-medium text-[#2563EB]">Applicant Portal</span>
        </div>

        <h1 className="mt-6 font-display text-2xl font-bold tracking-tight text-[#0F172A]">
          Applicant sign in
        </h1>
        <p className="mt-1.5 text-sm text-[#475569]">
          Track applications, update your portfolio, and complete technical assessments.
        </p>

        <form onSubmit={handleLogin} className="mt-6 space-y-4">
          <div>
            <label htmlFor="app-email" className="block text-xs font-medium text-[#334155] mb-1">Email</label>
            <input
              id="app-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#E5E7EB]"
            />
          </div>
          <div>
            <label htmlFor="app-password" className="block text-xs font-medium text-[#334155] mb-1">Password</label>
            <input
              id="app-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#E5E7EB]"
            />
          </div>

          {error && (
            <div className="text-xs text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <Button type="submit" disabled={submitting} className="w-full bg-[#2563EB] hover:bg-[#1D4ED8]">
            {submitting ? 'Signing in...' : 'Sign in'}
          </Button>
        </form>

        <div className="my-5 flex items-center gap-3 text-xs text-[#94A3B8]">
          <div className="flex-1 border-t border-[#E5E7EB]" />
          <span>or optional Google sign-in</span>
          <div className="flex-1 border-t border-[#E5E7EB]" />
        </div>

        <Button
          type="button"
          variant="secondary"
          disabled={submitting}
          onClick={handleGoogle}
          className="w-full border-[#CBD5E1]"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
            <path fill="#34A853" d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z" />
            <path fill="#FBBC05" d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z" />
            <path fill="#EA4335" d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98-3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
          </svg>
          <span>Continue with Google</span>
        </Button>

        <div className="mt-6 text-center text-sm text-[#475569]">
          New candidate?{' '}
          <Link to="/applicant/register" className="text-[#2563EB] font-medium hover:underline">
            Create account
          </Link>
        </div>
        <div className="mt-2 text-center text-xs text-[#64748B]">
          Hiring for your company?{' '}
          <Link to="/company/login" className="text-[#0F172A] font-medium hover:underline">
            Company Portal
          </Link>
        </div>
      </div>
    </div>
  );
}

export function ApplicantRegisterPage() {
  const { setCustomSession, toast } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    country: 'India',
    city: '',
    educationLevel: 'Undergraduate',
    college: '',
    discipline: 'Software Engineering',
    graduationYear: '2026',
    currentAcademicYear: 'Final Year',
    primaryInterests: 'Backend APIs, Distributed Systems',
  });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const update = (k: keyof typeof form, v: string) => setForm((p) => ({ ...p, [k]: v }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/applicant/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          graduationYear: form.graduationYear ? Number(form.graduationYear) : undefined,
          primaryInterests: form.primaryInterests.split(',').map((s) => s.trim()).filter(Boolean),
        }),
      });
      const text = await res.text();
      let data: { error?: string; token?: string; user?: AppUserProfile } = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        throw new Error(`Server returned an unexpected response (${res.status}). Check /api/health and Vercel function logs.`);
      }
      if (!res.ok || !data.token || !data.user) throw new Error(data.error || 'Registration failed.');
      await setCustomSession({
        token: data.token,
        user: data.user,
        portal: 'applicant',
      });
      toast('Account created! Welcome to EasyHiring.', 'success');
      navigate('/applicant/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] py-10 px-4">
      <div className="max-w-3xl mx-auto bg-white border border-[#E5E7EB] rounded-2xl p-6 sm:p-10">
        <div className="flex items-center justify-between">
          <Link to="/" className="inline-flex items-center gap-2 font-display text-lg font-bold text-[#0F172A]">
            <BrandMark className="w-6 h-6" />
            <span>EasyHiring</span>
          </Link>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2563EB]">
            <GraduationCap className="w-4 h-4" /> Applicant Registration
          </span>
        </div>

        <h1 className="mt-6 font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
          Create your engineering profile
        </h1>
        <p className="mt-1.5 text-sm text-[#475569]">
          Sign up to explore verified roles and take engineering assessments. First-year through final-year students are welcome.
        </p>

        <form onSubmit={handleSubmit} className="mt-7 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Full name *</label>
              <input required value={form.fullName} onChange={(e) => update('fullName', e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Password * (min 8 chars)</label>
              <input type="password" required minLength={8} value={form.password} onChange={(e) => update('password', e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Email address *</label>
              <input type="email" required value={form.email} onChange={(e) => update('email', e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Phone number with country code *</label>
              <input required value={form.phone} onChange={(e) => update('phone', e.target.value)} placeholder="+919876543210" className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Country *</label>
              <input required value={form.country} onChange={(e) => update('country', e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">City</label>
              <input value={form.city} onChange={(e) => update('city', e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Engineering discipline *</label>
              <select value={form.discipline} onChange={(e) => update('discipline', e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB] bg-white">
                {ENGINEERING_DISCIPLINES.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">College / University</label>
              <input value={form.college} onChange={(e) => update('college', e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Current academic year</label>
              <select value={form.currentAcademicYear} onChange={(e) => update('currentAcademicYear', e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB] bg-white">
                <option value="First Year">First Year</option>
                <option value="Second Year">Second Year</option>
                <option value="Third Year">Third Year</option>
                <option value="Final Year">Final Year</option>
                <option value="Graduate">Graduate / Working Professional</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Graduation year</label>
              <input type="number" min="1980" max="2035" value={form.graduationYear} onChange={(e) => update('graduationYear', e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#334155] mb-1">Primary technical interests (comma-separated)</label>
              <input value={form.primaryInterests} onChange={(e) => update('primaryInterests', e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
          </div>

          {error && <div className="text-xs text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3.5 py-2.5">{error}</div>}

          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
            <div className="text-xs text-[#64748B]">
              Already have an account?{' '}
              <Link to="/applicant/login" className="text-[#2563EB] font-medium hover:underline">Sign in</Link>
            </div>
            <Button type="submit" disabled={submitting} className="w-full sm:w-auto bg-[#2563EB] hover:bg-[#1D4ED8]">
              {submitting ? 'Creating account...' : 'Create applicant account'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
