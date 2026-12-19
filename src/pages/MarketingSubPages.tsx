import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { MarketingLayout } from '../components/layout/MarketingLayout';
import { Button } from '../components/common/Ui';

export function FeaturesPage() {
  const modules = [
    { title: 'AI Job Criteria Extraction', desc: 'Paste any job description and let Gemini extract essential and preferred requirements with editable criterion weights totaling 100%.' },
    { title: 'Batch PDF & DOCX Ingestion', desc: 'Validate real file signatures, detect duplicate uploads by SHA-256 hash, extract text page by page, and store originals privately.' },
    { title: 'Evidence-Backed Screening Engine', desc: 'Structured criterion-by-criterion evaluations with verbatim quote checking, Evidence Coverage percentage, and deterministic backend scoring.' },
    { title: 'Candidate Comparison Matrix', desc: 'Select two to four candidates and compare skills, verified evidence, and unverified requirements side by side.' },
    { title: 'Pipeline & Interview Guides', desc: 'Move applicants across eight customizable hiring stages via Kanban or accessible menus, and generate tailored interview questions.' },
    { title: 'Job Ad Generator & Channel Directory', desc: 'Generate role ads in four distinct styles without fabricated benefits or compensation, paired with configurable platform recommendations.' },
  ];

  return (
    <MarketingLayout>
      <section className="bg-white py-16 sm:py-20 border-b border-[#E6EAF0]">
        <div className="max-w-[1280px] mx-auto px-6">
          <h1 className="font-display text-4xl font-bold tracking-tight text-[#101828]">Features built for evidence-based hiring</h1>
          <p className="mt-4 text-base text-[#667085] max-w-2xl">
            EasyHiring connects job intake, resume parsing, transparent screening, team collaboration, and recruitment copy in one focused workspace.
          </p>
          <div className="mt-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {modules.map((m, idx) => (
              <div key={m.title} className="border border-[#E6EAF0] rounded-xl p-6 bg-white">
                <div className="font-mono text-xs text-[#4169E1] tabular-nums">0{idx + 1}</div>
                <h2 className="mt-2 font-display text-lg font-semibold text-[#101828]">{m.title}</h2>
                <p className="mt-2 text-sm text-[#667085] leading-relaxed">{m.desc}</p>
              </div>
            ))}
          </div>
          <div className="mt-12">
            <Link to="/signup" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#4169E1] text-white text-sm font-semibold hover:bg-[#3358CC]">
              <span>Get started</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}

export function HowItWorksPage() {
  const steps = [
    { n: 'Step 1', t: 'Create your vacancy & approve criteria', d: 'Add role metadata and your job description. EasyHiring calls Gemini to propose measurable criteria and lets you adjust every requirement and weight before saving.' },
    { n: 'Step 2', t: 'Upload PDF or DOCX resumes', d: 'Files are checked for valid format signatures, hashed for duplicates, stored privately, and parsed into structured candidate profiles—or test instantly with five generated synthetic Backend Engineer PDFs.' },
    { n: 'Step 3', t: 'Run persistent AI screening', d: 'Each resume is minimized for PII and treated as untrusted data. Gemini returns criterion statuses and short verbatim quotes; the backend validates every quote and calculates the Resume Evidence Match score.' },
    { n: 'Step 4', t: 'Compare, interview, and shortlist', d: 'Inspect full candidate profiles, compare 2–4 applicants side by side, generate role-specific interview questions to verify gaps, and advance candidates through the pipeline.' },
    { n: 'Step 5', t: 'Draft and prepare your job advertisement', d: 'Generate a publish-ready post in corporate, startup, concise, or technical tone, review missing-info warnings, and browse matching job platforms.' },
  ];

  return (
    <MarketingLayout>
      <section className="bg-white py-16 sm:py-20">
        <div className="max-w-3xl mx-auto px-6">
          <h1 className="font-display text-4xl font-bold tracking-tight text-[#101828]">How EasyHiring works</h1>
          <p className="mt-4 text-base text-[#667085]">From first job description to shortlist in one auditable workflow.</p>
          <div className="mt-12 space-y-8">
            {steps.map((s) => (
              <div key={s.n} className="border-t border-[#E6EAF0] pt-6">
                <div className="text-xs font-semibold text-[#4169E1]">{s.n}</div>
                <h2 className="mt-1 font-display text-xl font-semibold text-[#101828]">{s.t}</h2>
                <p className="mt-2 text-sm text-[#667085] leading-relaxed">{s.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}

export function SecurityPage() {
  return (
    <MarketingLayout>
      <section className="bg-white py-16 sm:py-20">
        <div className="max-w-3xl mx-auto px-6 space-y-10">
          <div>
            <h1 className="font-display text-4xl font-bold tracking-tight text-[#101828]">Security and responsible AI</h1>
            <p className="mt-4 text-base text-[#667085] leading-relaxed">
              Candidate documents contain personal data. EasyHiring applies practical security and privacy controls throughout the storage, extraction, and evaluation pipeline.
            </p>
          </div>
          {[
            { title: 'Private file storage and path isolation', body: 'Uploaded PDF and DOCX resumes are stored in a private server directory partitioned by workspace, job, and candidate ID. Files are streamed only after server-side session and workspace authorization.' },
            { title: 'Server-side role enforcement', body: 'Every API route validates the caller’s Firebase Auth ID token, active workspace membership, and role permissions (Owner, Admin, Recruiter, Hiring Manager, Reviewer).' },
            { title: 'Prompt-injection defense & PII minimization', body: 'Resumes are wrapped as untrusted data blocks with explicit instructions to ignore embedded commands. Candidate names, email addresses, and phone numbers are stripped from evaluation prompts.' },
            { title: 'No fabricated certifications or compliance claims', body: 'EasyHiring documents the exact technical controls implemented today and leaves formal legal/regulatory assessments to each customer organization.' },
          ].map((item) => (
            <div key={item.title} className="border-t border-[#E6EAF0] pt-6">
              <h2 className="font-display text-xl font-semibold text-[#101828]">{item.title}</h2>
              <p className="mt-2 text-sm text-[#667085] leading-relaxed">{item.body}</p>
            </div>
          ))}
        </div>
      </section>
    </MarketingLayout>
  );
}

export function AboutPage() {
  return (
    <MarketingLayout>
      <section className="bg-white py-16 sm:py-20">
        <div className="max-w-3xl mx-auto px-6 space-y-6">
          <h1 className="font-display text-4xl font-bold tracking-tight text-[#101828]">About EasyHiring</h1>
          <p className="text-base text-[#667085] leading-relaxed">
            EasyHiring was designed for recruiting agencies, growing startups, SMB HR teams, and founders who want faster resume screening without losing transparency or human judgment.
          </p>
          <p className="text-base text-[#667085] leading-relaxed">
            Our core principle is simple: AI should help reviewers locate relevant evidence, surface gaps worth asking about in interviews, and organize hiring decisions—never replace thoughtful human evaluation.
          </p>
          <div className="pt-4">
            <Link to="/signup" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#4169E1] text-white text-sm font-semibold hover:bg-[#3358CC]">
              <span>Create your workspace</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}

export function ContactPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.includes('@') || message.trim().length < 10) {
      setError('Please enter your name, a valid work email, and a short message.');
      return;
    }
    setError('');
    setSubmitted(true);
  };

  return (
    <MarketingLayout>
      <section className="bg-white py-16 sm:py-20">
        <div className="max-w-xl mx-auto px-6">
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#101828]">Contact EasyHiring</h1>
          <p className="mt-3 text-sm text-[#667085]">
            Share your hiring workflow questions or workspace setup needs.
          </p>
          {submitted ? (
            <div className="mt-8 border border-[#E6EAF0] rounded-xl p-6 bg-[#F8FAFC] flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-[#15966A] shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-sm text-[#101828]">Message recorded</div>
                <p className="mt-1 text-sm text-[#667085]">Thank you, {name}. Our inquiry preview received your note for demo review (email delivery is not configured in this environment).</p>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-8 space-y-4">
              <div>
                <label htmlFor="contact-name" className="block text-sm font-medium text-[#172033]">Full name</label>
                <input id="contact-name" value={name} onChange={(e) => setName(e.target.value)} className="mt-1.5 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#4169E1]" />
              </div>
              <div>
                <label htmlFor="contact-email" className="block text-sm font-medium text-[#172033]">Work email</label>
                <input id="contact-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1.5 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#4169E1]" />
              </div>
              <div>
                <label htmlFor="contact-msg" className="block text-sm font-medium text-[#172033]">Message</label>
                <textarea id="contact-msg" rows={4} value={message} onChange={(e) => setMessage(e.target.value)} className="mt-1.5 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#4169E1]" />
              </div>
              {error && <p className="text-xs text-[#D94B55]">{error}</p>}
              <Button type="submit">Send inquiry</Button>
            </form>
          )}
        </div>
      </section>
    </MarketingLayout>
  );
}
