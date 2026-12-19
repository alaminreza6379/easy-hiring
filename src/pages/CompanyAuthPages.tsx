import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, Building2, CheckCircle2, ShieldCheck } from 'lucide-react';
import { BrandMark } from '../components/common/BrandMark';
import { Button } from '../components/common/Ui';
import { useAuth, type AppUserProfile } from '../context/AuthContext';
import { checkDomainMatchesWebsite, validateCorporateEmail } from '../lib/ecosystem';

export function CompanyLoginPage() {
  const { setCustomSession, toast } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/company/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, rememberMe }),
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
        portal: 'company',
      });
      toast('Signed in to EasyHiring Company Portal.', 'success');
      navigate('/company/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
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
          <span className="text-xs font-medium text-[#475569]">Company Portal</span>
        </div>

        <h1 className="mt-6 font-display text-2xl font-bold tracking-tight text-[#0F172A]">
          Company sign in
        </h1>
        <p className="mt-1.5 text-sm text-[#475569]">
          Sign in with your corporate email and password. Google sign-in is disabled for company portals.
        </p>

        <form onSubmit={handleLogin} className="mt-6 space-y-4">
          <div>
            <label htmlFor="corp-email" className="block text-xs font-medium text-[#334155] mb-1">
              Corporate email
            </label>
            <input
              id="corp-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="hr@yourcompany.com"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#E5E7EB] focus:outline-none focus:border-[#2563EB]"
            />
          </div>
          <div>
            <label htmlFor="corp-password" className="block text-xs font-medium text-[#334155] mb-1">
              Password
            </label>
            <input
              id="corp-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#E5E7EB] focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          <div className="flex items-center justify-between text-xs">
            <label className="inline-flex items-center gap-2 text-[#475569] cursor-pointer">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="rounded border-[#CBD5E1]"
              />
              <span>Remember me</span>
            </label>
          </div>

          {error && (
            <div className="text-xs text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <Button type="submit" disabled={submitting} className="w-full bg-[#0F172A] hover:bg-[#1E293B]">
            {submitting ? 'Signing in...' : 'Sign in to Company Portal'}
          </Button>
        </form>

        <div className="mt-6 pt-4 border-t border-[#E5E7EB] text-xs text-[#64748B] flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 text-[#0F172A] shrink-0 mt-0.5" />
          <span>Public email providers (Gmail, Yahoo, Outlook, iCloud, ProtonMail) are blocked on company registration.</span>
        </div>

        <div className="mt-5 text-center text-sm text-[#475569]">
          New company?{' '}
          <Link to="/company/register" className="text-[#2563EB] font-medium hover:underline">
            Register company
          </Link>
        </div>
        <div className="mt-2 text-center text-xs text-[#64748B]">
          Looking for engineering jobs?{' '}
          <Link to="/applicant/login" className="text-[#0F172A] font-medium hover:underline">
            Applicant Portal
          </Link>
        </div>
      </div>
    </div>
  );
}

export function CompanyRegisterPage() {
  const { setCustomSession, toast } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    legalName: '',
    website: '',
    corporateEmail: '',
    password: '',
    confirmPassword: '',
    contactName: '',
    designation: '',
    country: 'United States',
    industry: 'Software & Technology',
    companySize: '50-200',
    contactPhone: '',
    businessRegInfo: '',
    logoUrl: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const emailCheck = form.corporateEmail ? validateCorporateEmail(form.corporateEmail) : null;
  const domainMatches =
    emailCheck?.valid && form.website ? checkDomainMatchesWebsite(emailCheck.domain, form.website) : null;

  const update = (k: keyof typeof form, v: string) => setForm((prev) => ({ ...prev, [k]: v }));

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const check = validateCorporateEmail(form.corporateEmail);
    if (!check.valid) {
      setError(check.reason || 'Invalid corporate email.');
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/company/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const text = await res.text();
      let data: { error?: string; token?: string; user?: AppUserProfile; workspaceId?: string } = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        throw new Error(`Server returned an unexpected response (${res.status}). Check /api/health and Vercel function logs.`);
      }
      if (!res.ok || !data.token || !data.user) throw new Error(data.error || 'Company registration failed.');
      await setCustomSession({
        token: data.token,
        user: data.user,
        portal: 'company',
        workspaceId: data.workspaceId,
      });
      toast('Company workspace created. Complete domain verification to publish public jobs.', 'success');
      navigate('/company/dashboard', { replace: true });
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
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569]">
            <Building2 className="w-3.5 h-3.5" /> Company Registration
          </span>
        </div>

        <h1 className="mt-6 font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
          Register your company
        </h1>
        <p className="mt-2 text-sm text-[#475569] leading-relaxed">
          Use your corporate email address to create a workspace. Domain verification or review is still required before publishing vacancies to the public directory.
        </p>

        <form onSubmit={handleRegister} className="mt-7 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Company legal name *</label>
              <input required value={form.legalName} onChange={(e) => update('legalName', e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Company website *</label>
              <input required value={form.website} onChange={(e) => update('website', e.target.value)} placeholder="https://company.com" className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Corporate email * (no public providers)</label>
              <input
                type="email"
                required
                value={form.corporateEmail}
                onChange={(e) => update('corporateEmail', e.target.value)}
                placeholder="hr@company.com"
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]"
              />
              {emailCheck && !emailCheck.valid && (
                <p className="mt-1 text-xs text-[#DC2626]">{emailCheck.reason}</p>
              )}
              {emailCheck?.valid && domainMatches !== null && (
                <p className={`mt-1 text-xs flex items-center gap-1 ${domainMatches ? 'text-[#0F766E]' : 'text-[#B45309]'}`}>
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {domainMatches
                      ? `Email domain "${emailCheck.domain}" matches submitted website.`
                      : `Domain "${emailCheck.domain}" differs from website host — DNS TXT check required.`}
                  </span>
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Contact phone *</label>
              <input required value={form.contactPhone} onChange={(e) => update('contactPhone', e.target.value)} placeholder="+1 555-0100" className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Password * (min 8 chars)</label>
              <input type="password" required minLength={8} value={form.password} onChange={(e) => update('password', e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Confirm password *</label>
              <input type="password" required minLength={8} value={form.confirmPassword} onChange={(e) => update('confirmPassword', e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Contact person full name *</label>
              <input required value={form.contactName} onChange={(e) => update('contactName', e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Designation *</label>
              <input required value={form.designation} onChange={(e) => update('designation', e.target.value)} placeholder="Head of Talent" className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Country *</label>
              <input required value={form.country} onChange={(e) => update('country', e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Industry *</label>
              <input required value={form.industry} onChange={(e) => update('industry', e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Company size *</label>
              <select value={form.companySize} onChange={(e) => update('companySize', e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB] bg-white">
                <option value="1-10">1–10 employees</option>
                <option value="11-50">11–50 employees</option>
                <option value="50-200">50–200 employees</option>
                <option value="201-1000">201–1,000 employees</option>
                <option value="1000+">1,000+ employees</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Business registration info (optional)</label>
              <input value={form.businessRegInfo} onChange={(e) => update('businessRegInfo', e.target.value)} placeholder="CIN / EIN / Registration ID" className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
            </div>
          </div>

          {error && (
            <div className="text-xs text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3.5 py-2.5">
              {error}
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
            <div className="text-xs text-[#64748B]">
              Already registered?{' '}
              <Link to="/company/login" className="text-[#2563EB] font-medium hover:underline">
                Company sign in
              </Link>
            </div>
            <Button type="submit" disabled={submitting} className="w-full sm:w-auto bg-[#0F172A] hover:bg-[#1E293B]">
              {submitting ? 'Creating workspace...' : 'Create company workspace'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
