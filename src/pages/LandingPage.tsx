import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Code2,
  FileSearch,
  Github,
  GraduationCap,
  Layers,
  Lock,
  ShieldCheck,
  Timer,
  Users,
} from 'lucide-react';
import { MarketingLayout } from '../components/layout/MarketingLayout';
import { ProgressBar } from '../components/common/Ui';

type PreviewTab = 'pipeline' | 'assessment' | 'challenge';

const DISCIPLINES = [
  {
    name: 'Software Engineering',
    status: 'Full assessment engine',
    detail: '70+ curated questions, 30-min dynamic screening, and 90-min Monaco coding workspace.',
    primary: true,
  },
  {
    name: 'Computer Science & IT',
    status: 'Extensible template',
    detail: 'Architecture, OS, networking, databases, and information security fundamentals.',
    primary: false,
  },
  {
    name: 'Electrical Engineering',
    status: 'Extensible template',
    detail: 'Circuits, power systems, protection coordination, and structured study submissions.',
    primary: false,
  },
  {
    name: 'Electronics & Communication',
    status: 'Extensible template',
    detail: 'Digital logic, signal processing, analog design, and embedded diagnostics.',
    primary: false,
  },
  {
    name: 'Mechanical Engineering',
    status: 'Extensible template',
    detail: 'Mechanics of materials, thermodynamics, fluids, heat transfer, and fatigue reviews.',
    primary: false,
  },
  {
    name: 'Civil Engineering',
    status: 'Starter template',
    detail: 'Structural brief template ready for firm-specific codes and load-case questions.',
    primary: false,
  },
];

export function LandingPage() {
  const [previewTab, setPreviewTab] = useState<PreviewTab>('pipeline');

  return (
    <MarketingLayout>
      {/* Hero — Crisp editorial minimal aesthetic with dual portal CTAs */}
      <section className="bg-white border-b border-[#E5E7EB]">
        <div className="max-w-[1280px] mx-auto px-6 pt-16 sm:pt-24 pb-20">
          <div className="max-w-3xl">
            <div className="text-sm font-medium text-[#2563EB] tracking-tight">
              Real Skills. Real Opportunities. Smarter Hiring.
            </div>
            <h1 className="mt-4 font-display text-4xl sm:text-6xl font-bold tracking-[-0.03em] text-[#0F172A] leading-[1.06]">
              Evidence-backed hiring for verified teams and real engineers.
            </h1>
            <p className="mt-6 text-lg text-[#475569] leading-relaxed max-w-2xl">
              EasyHiring unites two purpose-built portals—an engineering career and assessment hub for candidates, and a verified recruitment workspace combining resume screening, coding challenges, and human-reviewed decisions for companies.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3.5">
              <Link
                to="/jobs"
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-lg bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] transition-colors whitespace-nowrap"
              >
                <span>Find Opportunities</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/company/login"
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-lg bg-[#0F172A] text-white text-sm font-semibold hover:bg-[#1E293B] transition-colors whitespace-nowrap"
              >
                <Building2 className="w-4 h-4" />
                <span>Hire Talent</span>
              </Link>
              <Link
                to="/company/register"
                className="inline-flex items-center gap-1.5 px-4 py-3 text-sm font-medium text-[#475569] hover:text-[#0F172A] whitespace-nowrap"
              >
                Verify company account
              </Link>
            </div>
          </div>

          {/* Interactive Unified Product Preview */}
          <div className="mt-14 bg-[#F6F7F9] border border-[#E5E7EB] rounded-2xl p-4 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-4 pb-4 border-b border-[#E5E7EB]">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#0F172A]">
                  Unified Recruitment & Assessment Ecosystem
                </div>
                <div className="text-xs text-[#64748B] mt-0.5">
                  Illustrative preview · Actual company workspaces verify corporate domains before publishing
                </div>
              </div>
              <div
                className="flex flex-wrap items-center gap-1 p-1 bg-white border border-[#E5E7EB] rounded-lg w-full sm:w-auto max-w-full"
                role="tablist"
                aria-label="Product preview views"
              >
                {(
                  [
                    { id: 'pipeline', label: 'Unified pipeline' },
                    { id: 'assessment', label: '30m screening' },
                    { id: 'challenge', label: '90m workspace' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={previewTab === tab.id}
                    onClick={() => setPreviewTab(tab.id)}
                    className={`flex-1 sm:flex-none px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap text-center ${
                      previewTab === tab.id
                        ? 'bg-[#0F172A] text-white'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {previewTab === 'pipeline' && (
              <div className="mt-5 overflow-x-auto bg-white border border-[#E5E7EB] rounded-xl">
                <table className="w-full text-left text-sm min-w-[680px]">
                  <thead className="border-b border-[#E5E7EB] bg-[#FAFAFB] text-xs font-semibold text-[#64748B]">
                    <tr>
                      <th className="py-3 px-4">Candidate</th>
                      <th className="py-3 px-4">Resume Evidence</th>
                      <th className="py-3 px-4">Screening Score</th>
                      <th className="py-3 px-4">Stage</th>
                      <th className="py-3 px-4">Key evidence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    <tr>
                      <td className="py-3.5 px-4 font-medium text-[#0F172A]">Sample Candidate A</td>
                      <td className="py-3.5 px-4 w-44">
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono text-xs font-semibold text-[#0F172A] tabular-nums w-10">87.5%</span>
                          <ProgressBar value={87.5} tone="teal" />
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-[#0F172A]">90 / 100</td>
                      <td className="py-3.5 px-4 text-xs font-semibold text-[#0F766E]">Practical Challenge</td>
                      <td className="py-3.5 px-4 text-xs text-[#64748B]">Verbatim PostgreSQL partitioning quote · Page 1</td>
                    </tr>
                    <tr>
                      <td className="py-3.5 px-4 font-medium text-[#0F172A]">Sample Candidate B</td>
                      <td className="py-3.5 px-4 w-44">
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono text-xs font-semibold text-[#0F172A] tabular-nums w-10">68.0%</span>
                          <ProgressBar value={68} tone="blue" />
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-[#0F172A]">74 / 100</td>
                      <td className="py-3.5 px-4 text-xs font-semibold text-[#2563EB]">Technical Review</td>
                      <td className="py-3.5 px-4 text-xs text-[#64748B]">REST API design + GitHub Java repository linked</td>
                    </tr>
                    <tr>
                      <td className="py-3.5 px-4 font-medium text-[#0F172A]">Sample Candidate C</td>
                      <td className="py-3.5 px-4 w-44">
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono text-xs font-semibold text-[#0F172A] tabular-nums w-10">42.0%</span>
                          <ProgressBar value={42} tone="warning" />
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-[#0F172A]">Pending</td>
                      <td className="py-3.5 px-4 text-xs font-semibold text-[#B45309]">Assessment Pending</td>
                      <td className="py-3.5 px-4 text-xs text-[#64748B]">Human review preserved — never auto-rejected</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            {previewTab === 'assessment' && (
              <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-4">
                {[
                  { slot: 'Question 1 · 10 min', title: 'Data Structures & Algorithms', desc: 'Dynamically drawn from the Software Engineering pool based on difficulty rules. Never mixed across disciplines.' },
                  { slot: 'Question 2 · 10 min', title: 'Problem-Solving & Debugging', desc: 'Trace real edge cases, off-by-one bugs, or concurrency pitfalls with autosaved responses and server-authoritative timers.' },
                  { slot: 'Question 3 · 10 min', title: 'OOP, Databases & Systems', desc: 'Structured reasoning backed by consent-based camera check, fullscreen notice, and transparent focus-event logging.' },
                ].map((item) => (
                  <div key={item.slot} className="bg-white border border-[#E5E7EB] rounded-xl p-5">
                    <div className="font-mono text-xs font-medium text-[#2563EB]">{item.slot}</div>
                    <h3 className="mt-2 font-display text-base font-semibold text-[#0F172A]">{item.title}</h3>
                    <p className="mt-2 text-sm text-[#475569] leading-relaxed">{item.desc}</p>
                  </div>
                ))}
              </div>
            )}

            {previewTab === 'challenge' && (
              <div className="mt-5 bg-[#0F172A] text-[#E2E8F0] border border-[#1E293B] rounded-xl p-5 grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2 font-mono text-xs leading-6 overflow-x-auto">
                  <div className="text-[#94A3B8] pb-2 border-b border-[#1E293B] mb-3 flex items-center justify-between">
                    <span>src/TaskService.java</span>
                    <span>90:00 practical workspace · Monaco Editor</span>
                  </div>
                  <pre className="text-[#E2E8F0]">{`public Task createTask(String title, Priority priority) {
  if (title == null || title.trim().isEmpty() || title.length() > 120) {
    throw new IllegalArgumentException("Title must be 1–120 chars");
  }
  return repository.save(new Task(title.trim(), priority));
}`}</pre>
                </div>
                <div className="bg-[#1E293B] rounded-lg p-4 text-xs space-y-2.5">
                  <div className="font-semibold text-white">100-Point Human Review Rubric</div>
                  <div className="flex justify-between text-[#CBD5E1]"><span>Correctness</span><span className="font-mono tabular-nums">25 pts</span></div>
                  <div className="flex justify-between text-[#CBD5E1]"><span>Design & Architecture</span><span className="font-mono tabular-nums">20 pts</span></div>
                  <div className="flex justify-between text-[#CBD5E1]"><span>Code Quality</span><span className="font-mono tabular-nums">15 pts</span></div>
                  <div className="flex justify-between text-[#CBD5E1]"><span>Problem-Solving</span><span className="font-mono tabular-nums">15 pts</span></div>
                  <div className="flex justify-between text-[#CBD5E1]"><span>Testing & Edge Cases</span><span className="font-mono tabular-nums">20 pts</span></div>
                  <div className="flex justify-between text-[#CBD5E1]"><span>Explanation & Clarity</span><span className="font-mono tabular-nums">5 pts</span></div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Dual Ecosystem Bento Grid */}
      <section className="py-20 bg-[#F6F7F9] border-b border-[#E5E7EB]">
        <div className="max-w-[1280px] mx-auto px-6">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0F172A]">
              Two independent portals. One secure hiring backbone.
            </h2>
            <p className="mt-3 text-base text-[#475569]">
              Strict separation ensures applicants never enter company administration—while recruiters see resumes, GitHub work, screening results, and practical code in one unified review flow.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white border border-[#E5E7EB] rounded-2xl p-8 flex flex-col justify-between">
              <div>
                <div className="w-10 h-10 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <h3 className="mt-5 font-display text-2xl font-bold text-[#0F172A]">For Applicants & Engineers</h3>
                <p className="mt-2 text-sm text-[#475569] leading-relaxed">
                  Register with separate email and phone OTP verification (or optional Google Sign-In), build a comprehensive academic & project profile, link public GitHub repositories, apply to verified companies, and demonstrate real skills.
                </p>
                <ul className="mt-5 space-y-2.5 text-sm text-[#334155]">
                  <li className="flex items-start gap-2.5"><CheckCircle2 className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" /> First-year through final-year students welcome</li>
                  <li className="flex items-start gap-2.5"><CheckCircle2 className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" /> Private PDF/DOCX resume vault & public GitHub selector</li>
                  <li className="flex items-start gap-2.5"><CheckCircle2 className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" /> Transparent application status timeline</li>
                </ul>
              </div>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link to="/applicant/register" className="px-4 py-2.5 rounded-lg bg-[#2563EB] text-white text-sm font-medium hover:bg-[#1D4ED8]">
                  Create applicant account
                </Link>
                <Link to="/jobs" className="px-4 py-2.5 rounded-lg border border-[#E5E7EB] text-[#0F172A] text-sm font-medium hover:bg-[#F6F7F9]">
                  Browse open jobs
                </Link>
              </div>
            </div>

            <div className="bg-white border border-[#E5E7EB] rounded-2xl p-8 flex flex-col justify-between">
              <div>
                <div className="w-10 h-10 rounded-lg bg-[#0F172A] text-white flex items-center justify-center">
                  <Building2 className="w-5 h-5" />
                </div>
                <h3 className="mt-5 font-display text-2xl font-bold text-[#0F172A]">For Verified Companies</h3>
                <p className="mt-2 text-sm text-[#475569] leading-relaxed">
                  Corporate-email registration blocks generic public providers, verifies domain ownership via OTP & optional DNS TXT checks, and unlocks AI resume screening, job ad generation, and technical assessment configuration.
                </p>
                <ul className="mt-5 space-y-2.5 text-sm text-[#334155]">
                  <li className="flex items-start gap-2.5"><CheckCircle2 className="w-4 h-4 text-[#0F172A] shrink-0 mt-0.5" /> Only verified companies may publish public vacancies</li>
                  <li className="flex items-start gap-2.5"><CheckCircle2 className="w-4 h-4 text-[#0F172A] shrink-0 mt-0.5" /> Verbatim quote-verified AI resume screening & comparison</li>
                  <li className="flex items-start gap-2.5"><CheckCircle2 className="w-4 h-4 text-[#0F172A] shrink-0 mt-0.5" /> 100-question bank, templates & 100-point rubric reviews</li>
                </ul>
              </div>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link to="/company/register" className="px-4 py-2.5 rounded-lg bg-[#0F172A] text-white text-sm font-medium hover:bg-[#1E293B]">
                  Register your company
                </Link>
                <Link to="/company/login" className="px-4 py-2.5 rounded-lg border border-[#E5E7EB] text-[#0F172A] text-sm font-medium hover:bg-[#F6F7F9]">
                  Company sign in
                </Link>
              </div>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { icon: FileSearch, title: 'Resume Evidence Screening', desc: 'Deterministic backend scores paired with source-verified verbatim excerpts.' },
              { icon: Timer, title: 'Server-Timed Screening', desc: '30-minute dynamic 3-question assessments with autosave and refresh recovery.' },
              { icon: Code2, title: 'Monaco Practical Workspace', desc: '90-minute multi-file coding challenge with sandbox adapter and rubric review.' },
              { icon: Github, title: 'GitHub Portfolio Evidence', desc: 'Public repository selection without requesting passwords or equating stars with skill.' },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div key={card.title} className="bg-white border border-[#E5E7EB] rounded-xl p-5">
                  <Icon className="w-4 h-4 text-[#2563EB]" />
                  <h4 className="mt-3 text-sm font-semibold text-[#0F172A]">{card.title}</h4>
                  <p className="mt-1.5 text-xs text-[#64748B] leading-relaxed">{card.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Engineering Disciplines — Honest Maturity Roadmap */}
      <section className="py-20 bg-white border-b border-[#E5E7EB]">
        <div className="max-w-[1280px] mx-auto px-6">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-bold tracking-tight text-[#0F172A]">
              Engineered for Software first. Architected for every discipline.
            </h2>
            <p className="mt-3 text-sm sm:text-base text-[#475569]">
              Software Engineering runs the complete question bank, dynamic screening, and coding workspace today. Other engineering tracks provide transparent, extensible starter templates without pretending to simulate CAD or hardware.
            </p>
          </div>
          <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {DISCIPLINES.map((d) => (
              <div
                key={d.name}
                className={`border rounded-xl p-5 ${
                  d.primary ? 'border-[#2563EB] bg-[#EFF6FF]/40' : 'border-[#E5E7EB] bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <Layers className={`w-4 h-4 ${d.primary ? 'text-[#2563EB]' : 'text-[#64748B]'}`} />
                  <span className={`text-xs font-medium ${d.primary ? 'text-[#2563EB]' : 'text-[#64748B]'}`}>
                    {d.status}
                  </span>
                </div>
                <h3 className="mt-3 font-display text-base font-semibold text-[#0F172A]">{d.name}</h3>
                <p className="mt-1.5 text-sm text-[#475569] leading-relaxed">{d.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Fairness & Integrity Strip */}
      <section className="py-20 bg-[#0F172A] text-white">
        <div className="max-w-[1280px] mx-auto px-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="flex items-start gap-3.5">
              <ShieldCheck className="w-5 h-5 text-[#60A5FA] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-white">Consent-based monitoring only</h3>
                <p className="mt-1.5 text-sm text-[#94A3B8] leading-relaxed">
                  Explicit camera permission and fullscreen/tab-switch logs act as deterrents—never secret recording, facial recognition, or emotion detection.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3.5">
              <Users className="w-5 h-5 text-[#60A5FA] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-white">Human-reviewed hiring</h3>
                <p className="mt-1.5 text-sm text-[#94A3B8] leading-relaxed">
                  Resumes, assessments, and academic records remain separate evidence streams. No candidate is auto-rejected by AI or college prestige.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3.5">
              <Lock className="w-5 h-5 text-[#60A5FA] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-white">Strict multi-tenant isolation</h3>
                <p className="mt-1.5 text-sm text-[#94A3B8] leading-relaxed">
                  Private resumes, hidden test cases, recruiter notes, and corporate accounts are isolated server-side across PostgreSQL tenants.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}
