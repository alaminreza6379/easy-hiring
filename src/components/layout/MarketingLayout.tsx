import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { BrandMark } from '../common/BrandMark';
import { useAuth } from '../../context/AuthContext';

export function MarketingLayout({ children }: { children: React.ReactNode }) {
  const { user, activePortal } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  const links = [
    { to: '/jobs', label: 'Opportunities' },
    { to: '/features', label: 'Platform' },
    { to: '/how-it-works', label: 'Assessments' },
    { to: '/security', label: 'Trust & Privacy' },
    { to: '/about', label: 'About' },
  ];

  const primaryHref = user
    ? activePortal === 'applicant'
      ? '/applicant/dashboard'
      : '/company/dashboard'
    : '/company/login';

  return (
    <div className="min-h-screen flex flex-col bg-[#FFFFFF] text-[#0F172A]">
      {/* Strict 3-zone editorial top bar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-[#E5E7EB]">
        <div className="max-w-[1280px] mx-auto px-6 h-[68px] flex items-center justify-between gap-6">
          <Link
            to="/"
            className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0"
          >
            <BrandMark className="w-6 h-6" />
            <span>EasyHiring</span>
          </Link>

          <nav className="hidden md:flex items-center gap-7" aria-label="Main navigation">
            {links.map((item) => {
              const active = location.pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`text-sm font-medium whitespace-nowrap shrink-0 transition-colors hover:text-[#0F172A] ${
                    active ? 'text-[#2563EB]' : 'text-[#475569]'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="hidden md:flex items-center gap-2.5 shrink-0">
            <Link
              to={user && activePortal === 'applicant' ? '/applicant/dashboard' : '/applicant/login'}
              className="inline-flex items-center justify-center px-3.5 py-2 text-sm font-medium rounded-lg text-[#0F172A] border border-[#E5E7EB] hover:bg-[#F6F7F9] transition-colors whitespace-nowrap shrink-0"
            >
              Find Opportunities
            </Link>
            <Link
              to={primaryHref}
              className="inline-flex items-center justify-center px-4 py-2 text-sm font-medium rounded-lg bg-[#0F172A] text-white hover:bg-[#1E293B] transition-colors whitespace-nowrap shrink-0"
            >
              {user ? 'Open Portal' : 'Hire Talent'}
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((o) => !o)}
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
            className="md:hidden p-2 rounded-lg text-[#0F172A] hover:bg-[#F6F7F9]"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {mobileOpen && (
          <div className="md:hidden border-t border-[#E5E7EB] bg-white px-6 py-4 space-y-2">
            {links.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className="block py-2 text-sm font-medium text-[#0F172A]"
              >
                {item.label}
              </Link>
            ))}
            <div className="pt-2 grid grid-cols-1 gap-2">
              <Link
                to="/applicant/login"
                onClick={() => setMobileOpen(false)}
                className="block w-full text-center py-2.5 px-4 rounded-lg border border-[#E5E7EB] text-[#0F172A] text-sm font-medium"
              >
                Find Opportunities
              </Link>
              <Link
                to="/company/login"
                onClick={() => setMobileOpen(false)}
                className="block w-full text-center py-2.5 px-4 rounded-lg bg-[#0F172A] text-white text-sm font-medium"
              >
                Hire Talent
              </Link>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="bg-[#0F172A] text-[#E2E8F0] border-t border-[#1E293B]">
        <div className="max-w-[1280px] mx-auto px-6 py-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10">
          <div>
            <Link to="/" className="flex items-center gap-2.5 font-display text-lg font-bold text-white">
              <BrandMark className="w-6 h-6" dark />
              <span>EasyHiring</span>
            </Link>
            <p className="mt-3 text-sm text-[#94A3B8] leading-relaxed">
              Real Skills. Real Opportunities. Smarter Hiring. Dual-portal recruitment and engineering assessment built for verified companies and evidence-backed decisions.
            </p>
          </div>
          <div>
            <div className="text-sm font-semibold text-white">For Candidates</div>
            <ul className="mt-3 space-y-2 text-sm text-[#94A3B8]">
              <li><Link to="/jobs" className="hover:text-white transition-colors">Explore Opportunities</Link></li>
              <li><Link to="/applicant/register" className="hover:text-white transition-colors">Create Applicant Account</Link></li>
              <li><Link to="/applicant/login" className="hover:text-white transition-colors">Applicant Sign In</Link></li>
            </ul>
          </div>
          <div>
            <div className="text-sm font-semibold text-white">For Companies</div>
            <ul className="mt-3 space-y-2 text-sm text-[#94A3B8]">
              <li><Link to="/company/register" className="hover:text-white transition-colors">Register Verified Company</Link></li>
              <li><Link to="/company/login" className="hover:text-white transition-colors">Company Sign In</Link></li>
              <li><Link to="/features" className="hover:text-white transition-colors">Screening & Assessments</Link></li>
            </ul>
          </div>
          <div>
            <div className="text-sm font-semibold text-white">Fairness & Privacy</div>
            <p className="mt-3 text-sm text-[#94A3B8] leading-relaxed">
              No automatic rejection based on AI scores, webcam events, or college names. Final hiring decisions always remain human-reviewed.
            </p>
          </div>
        </div>
        <div className="border-t border-[#1E293B]">
          <div className="max-w-[1280px] mx-auto px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#94A3B8]">
            <span>© {new Date().getFullYear()} EasyHiring. All rights reserved.</span>
            <span>Corporate email verification · Private resume storage · Consent-based assessment integrity</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
