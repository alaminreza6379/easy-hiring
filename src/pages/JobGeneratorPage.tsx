import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Copy, Download, ExternalLink, Printer, Wand2 } from 'lucide-react';
import { AppLayout } from '../components/layout/AppLayout';
import { Button, Card, StatusText } from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';
import type { PlatformRecommendation } from '../lib/platforms';

interface SavedAd {
  id: string;
  jobId: string | null;
  title: string;
  content: string;
  style: string;
  status: string;
  missingInfoWarnings: string[];
  updatedAt: string;
}

interface JobOption {
  id: string;
  title: string;
  department: string;
  location: string;
  employmentType: string;
  workArrangement: string;
  seniority: string;
  experienceRange: string;
  description: string;
  responsibilities: string;
  requiredSkills: string[];
  salaryRange: string;
  benefits: string;
}

export function JobGeneratorPage() {
  const { apiFetch, activeWorkspace, toast } = useAuth();
  const [searchParams] = useSearchParams();
  const prefilledJobIdRef = useRef<string | null>(null);
  const [jobs, setJobs] = useState<JobOption[]>([]);
  const [savedAds, setSavedAds] = useState<SavedAd[]>([]);
  const [selectedJobId, setSelectedJobId] = useState('');

  const [jobTitle, setJobTitle] = useState('Senior Backend Engineer');
  const [companyName, setCompanyName] = useState('');
  const [department, setDepartment] = useState('Engineering');
  const [location, setLocation] = useState('Austin, TX / Remote');
  const [employmentType, setEmploymentType] = useState('Full-time');
  const [workArrangement, setWorkArrangement] = useState('Hybrid');
  const [experience, setExperience] = useState('5+ years');
  const [skills, setSkills] = useState('Node.js, TypeScript, PostgreSQL, Docker, Kubernetes');
  const [description, setDescription] = useState('');
  const [responsibilities, setResponsibilities] = useState('');
  const [salary, setSalary] = useState('');
  const [benefits, setBenefits] = useState('');
  const [style, setStyle] = useState<'corporate' | 'startup' | 'concise' | 'technical'>('technical');
  const [budgetPreference, setBudgetPreference] = useState<'any' | 'free_low' | 'standard'>('any');

  const [activeAd, setActiveAd] = useState<SavedAd | null>(null);
  const [editorContent, setEditorContent] = useState('');
  const [generating, setGenerating] = useState(false);
  const [refining, setRefining] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [recommendations, setRecommendations] = useState<PlatformRecommendation[]>([]);

  useEffect(() => {
    if (!activeWorkspace) return;
    setCompanyName(activeWorkspace.name);
    Promise.all([
      apiFetch<{ jobs: JobOption[] }>('/api/jobs'),
      apiFetch<{ ads: SavedAd[] }>('/api/job-ads'),
    ])
      .then(([jRes, aRes]) => {
        setJobs(jRes.jobs || []);
        setSavedAds(aRes.ads || []);
      })
      .catch(() => {});
  }, [activeWorkspace?.workspaceId, apiFetch]);

  const handleImportJob = (id: string) => {
    setSelectedJobId(id);
    const found = jobs.find((j) => j.id === id);
    if (!found) return;
    setJobTitle(found.title);
    setDepartment(found.department);
    setLocation(found.location);
    setEmploymentType(found.employmentType);
    setWorkArrangement(found.workArrangement);
    setExperience(found.experienceRange || '');
    setSkills((found.requiredSkills || []).join(', '));
    setDescription(found.description || '');
    setResponsibilities(found.responsibilities || '');
    setSalary(found.salaryRange || '');
    setBenefits(found.benefits || '');
  };

  useEffect(() => {
    const queryJobId = searchParams.get('jobId');
    if (queryJobId && jobs.length > 0 && prefilledJobIdRef.current !== queryJobId) {
      const found = jobs.find((j) => j.id === queryJobId);
      if (found) {
        prefilledJobIdRef.current = queryJobId;
        handleImportJob(queryJobId);
      }
    }
  }, [jobs, searchParams]);

  const fetchRecommendations = async () => {
    try {
      const res = await apiFetch<{ recommendations: PlatformRecommendation[] }>(
        '/api/job-generator/recommend-platforms',
        {
          method: 'POST',
          body: JSON.stringify({
            country: activeWorkspace?.country || 'United States',
            department,
            seniority: jobTitle.toLowerCase().includes('senior') ? 'Senior' : 'Mid-level',
            workArrangement,
            companyType: activeWorkspace?.organizationType || 'Startup',
            isTechnical: /engineer|developer|data|backend|frontend/i.test(jobTitle),
            employmentType,
            budget: budgetPreference,
          }),
        },
      );
      setRecommendations(res.recommendations || []);
    } catch {
      // ignore non-critical recommendation error
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobTitle.trim()) return;
    setGenerating(true);
    try {
      const res = await apiFetch<{ ad: SavedAd }>('/api/job-generator/generate', {
        method: 'POST',
        body: JSON.stringify({
          jobId: selectedJobId || null,
          jobTitle,
          companyName,
          department,
          location,
          employmentType,
          workArrangement,
          experience,
          skills,
          description,
          responsibilities,
          salary,
          benefits,
          style,
        }),
      });
      setActiveAd(res.ad);
      setEditorContent(res.ad.content);
      setSavedAds((prev) => [res.ad, ...prev]);
      toast('Generated publish-ready job advertisement.', 'success');
      await fetchRecommendations();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Generation failed.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleRefine = async (
    action: 'improve' | 'shorten' | 'tone_corporate' | 'tone_startup' | 'tone_concise' | 'tone_technical',
  ) => {
    if (editorContent.trim().length < 20) return;
    setRefining(true);
    try {
      const res = await apiFetch<{ content: string }>('/api/job-generator/refine', {
        method: 'POST',
        body: JSON.stringify({ content: editorContent, action }),
      });
      setEditorContent(res.content);
      toast('Advertisement updated.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Refinement failed.', 'error');
    } finally {
      setRefining(false);
    }
  };

  const handleSaveAd = async (status: 'draft' | 'approved') => {
    if (!activeAd) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ ad: SavedAd }>(`/api/job-ads/${activeAd.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ content: editorContent, status }),
      });
      setActiveAd(res.ad);
      setSavedAds((prev) => prev.map((a) => (a.id === res.ad.id ? res.ad : a)));
      toast(status === 'approved' ? 'Job advertisement approved for publishing.' : 'Draft saved.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(editorContent);
    setCopied(true);
    toast('Copied advertisement to clipboard.', 'success');
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadTxt = () => {
    const blob = new Blob([editorContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(jobTitle || 'job-ad').toLowerCase().replace(/\s+/g, '-')}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <AppLayout title="Job Generator" breadcrumbs={[{ label: 'Recruitment' }, { label: 'Job generator' }]}>
      <div className="mb-6">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#101828]">AI job advertisement generator</h1>
        <p className="mt-1 text-sm text-[#667085]">
          Generate accurate, publish-ready job posts strictly from supplied details and discover suitable publishing platforms.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Form */}
        <Card className="xl:col-span-5 p-6">
          <form onSubmit={handleGenerate} className="space-y-4">
            {jobs.length > 0 && (
              <div>
                <label htmlFor="import-job" className="block text-xs font-semibold text-[#667085]">Import from existing job</label>
                <select
                  id="import-job"
                  value={selectedJobId}
                  onChange={(e) => handleImportJob(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E6EAF0] bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select a job (optional)</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>{j.title}</option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="ad-title" className="block text-xs font-medium text-[#172033]">Job title</label>
                <input id="ad-title" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} className="mt-1 w-full rounded-lg border border-[#E6EAF0] px-3 py-2 text-sm" required />
              </div>
              <div>
                <label htmlFor="ad-company" className="block text-xs font-medium text-[#172033]">Company</label>
                <input id="ad-company" value={companyName} onChange={(e) => setCompanyName(e.target.value)} className="mt-1 w-full rounded-lg border border-[#E6EAF0] px-3 py-2 text-sm" />
              </div>
              <div>
                <label htmlFor="ad-dept" className="block text-xs font-medium text-[#172033]">Department</label>
                <input id="ad-dept" value={department} onChange={(e) => setDepartment(e.target.value)} className="mt-1 w-full rounded-lg border border-[#E6EAF0] px-3 py-2 text-sm" />
              </div>
              <div>
                <label htmlFor="ad-loc" className="block text-xs font-medium text-[#172033]">Location</label>
                <input id="ad-loc" value={location} onChange={(e) => setLocation(e.target.value)} className="mt-1 w-full rounded-lg border border-[#E6EAF0] px-3 py-2 text-sm" />
              </div>
              <div>
                <label htmlFor="ad-exp" className="block text-xs font-medium text-[#172033]">Experience</label>
                <input id="ad-exp" value={experience} onChange={(e) => setExperience(e.target.value)} className="mt-1 w-full rounded-lg border border-[#E6EAF0] px-3 py-2 text-sm" />
              </div>
              <div>
                <label htmlFor="ad-style" className="block text-xs font-medium text-[#172033]">Tone / Style</label>
                <select id="ad-style" value={style} onChange={(e) => setStyle(e.target.value as typeof style)} className="mt-1 w-full rounded-lg border border-[#E6EAF0] bg-white px-3 py-2 text-sm">
                  <option value="corporate">Professional corporate</option>
                  <option value="startup">Startup-friendly</option>
                  <option value="concise">Concise job-board</option>
                  <option value="technical">Technical role format</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="ad-skills" className="block text-xs font-medium text-[#172033]">Skills</label>
              <input id="ad-skills" value={skills} onChange={(e) => setSkills(e.target.value)} className="mt-1 w-full rounded-lg border border-[#E6EAF0] px-3 py-2 text-sm" />
            </div>

            <div>
              <label htmlFor="ad-desc" className="block text-xs font-medium text-[#172033]">Job description context</label>
              <textarea id="ad-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Paste raw role details or leave blank to use fields above..." className="mt-1 w-full rounded-lg border border-[#E6EAF0] px-3 py-2 text-sm" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="ad-sal" className="block text-xs font-medium text-[#172033]">Salary (optional)</label>
                <input id="ad-sal" value={salary} onChange={(e) => setSalary(e.target.value)} placeholder="Do not invent" className="mt-1 w-full rounded-lg border border-[#E6EAF0] px-3 py-2 text-sm" />
              </div>
              <div>
                <label htmlFor="ad-ben" className="block text-xs font-medium text-[#172033]">Benefits (optional)</label>
                <input id="ad-ben" value={benefits} onChange={(e) => setBenefits(e.target.value)} placeholder="Do not invent" className="mt-1 w-full rounded-lg border border-[#E6EAF0] px-3 py-2 text-sm" />
              </div>
            </div>

            <Button type="submit" disabled={generating} className="w-full">
              <Wand2 className="w-4 h-4" />
              <span>{generating ? 'Generating with Gemini...' : 'Generate job advertisement'}</span>
            </Button>
          </form>

          {savedAds.length > 0 && (
            <div className="mt-6 pt-5 border-t border-[#E6EAF0]">
              <div className="text-xs font-semibold text-[#667085] mb-2">Saved drafts</div>
              <ul className="space-y-1.5">
                {savedAds.slice(0, 6).map((ad) => (
                  <li key={ad.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveAd(ad);
                        setEditorContent(ad.content);
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg text-xs hover:bg-[#F5F7FB] flex items-center justify-between gap-2"
                    >
                      <span className="font-medium text-[#101828] truncate">{ad.title}</span>
                      <StatusText label={ad.status} tone={ad.status === 'approved' ? 'success' : 'neutral'} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        {/* Right: Editor & Platform Recommendations */}
        <div className="xl:col-span-7 space-y-6">
          <Card className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="font-display text-base font-semibold text-[#101828]">
                  {activeAd ? activeAd.title : 'Advertisement editor'}
                </h2>
                {activeAd && (
                  <div className="text-xs text-[#667085] mt-0.5">
                    Style: {activeAd.style} · Status: {activeAd.status}
                  </div>
                )}
              </div>
              {editorContent && (
                <div className="flex flex-wrap items-center gap-2 no-print">
                  <Button variant="secondary" size="sm" onClick={handleCopy}>
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </Button>
                  <Button variant="secondary" size="sm" onClick={handleDownloadTxt}>
                    <Download className="w-3.5 h-3.5" />
                    <span>TXT</span>
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => window.print()}>
                    <Printer className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </Button>
                </div>
              )}
            </div>

            {activeAd && activeAd.missingInfoWarnings?.length > 0 && (
              <div className="mb-4 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] px-4 py-3 text-xs text-[#92400E]">
                <strong>Missing information flagged (not fabricated):</strong> {activeAd.missingInfoWarnings.join(' · ')}
              </div>
            )}

            {editorContent && (
              <div className="flex flex-wrap items-center gap-2 mb-3 no-print">
                <Button variant="ghost" size="sm" disabled={refining} onClick={() => handleRefine('improve')}>Improve writing</Button>
                <Button variant="ghost" size="sm" disabled={refining} onClick={() => handleRefine('shorten')}>Shorten</Button>
                <Button variant="ghost" size="sm" disabled={refining} onClick={() => handleRefine('tone_startup')}>Startup tone</Button>
                <Button variant="ghost" size="sm" disabled={refining} onClick={() => handleRefine('tone_corporate')}>Corporate tone</Button>
              </div>
            )}

            <textarea
              rows={14}
              value={editorContent}
              onChange={(e) => setEditorContent(e.target.value)}
              placeholder="Generated advertisement content will appear here for editing and approval..."
              aria-label="Job advertisement editor"
              className="w-full rounded-lg border border-[#E6EAF0] px-4 py-3 text-sm leading-relaxed font-sans focus:outline-none focus:border-[#4169E1]"
            />

            {activeAd && (
              <div className="mt-4 flex items-center justify-end gap-3 no-print">
                <Button variant="secondary" size="sm" disabled={saving} onClick={() => handleSaveAd('draft')}>
                  Save draft
                </Button>
                <Button size="sm" disabled={saving} onClick={() => handleSaveAd('approved')}>
                  Approve for publishing
                </Button>
              </div>
            )}
          </Card>

          <Card className="p-6">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
              <div>
                <h2 className="font-display text-base font-semibold text-[#101828]">Recommended publishing channels</h2>
                <p className="text-xs text-[#667085]">
                  Suggestions based on role category, location, seniority, employment type, and budget. No ads are auto-published without an external integration.
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={fetchRecommendations} className="shrink-0">
                Refresh matches
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5 pb-4 border-b border-[#E6EAF0]">
              <div>
                <label htmlFor="rec-emp-type" className="block text-[11px] font-medium text-[#667085]">Employment type</label>
                <select
                  id="rec-emp-type"
                  value={employmentType}
                  onChange={(e) => setEmploymentType(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E6EAF0] bg-white px-3 py-1.5 text-xs"
                >
                  <option>Full-time</option>
                  <option>Part-time</option>
                  <option>Contract</option>
                  <option>Internship</option>
                </select>
              </div>
              <div>
                <label htmlFor="rec-budget" className="block text-[11px] font-medium text-[#667085]">Budget preference</label>
                <select
                  id="rec-budget"
                  value={budgetPreference}
                  onChange={(e) => setBudgetPreference(e.target.value as 'any' | 'free_low' | 'standard')}
                  className="mt-1 w-full rounded-lg border border-[#E6EAF0] bg-white px-3 py-1.5 text-xs"
                >
                  <option value="any">Any budget (balanced reach)</option>
                  <option value="free_low">Free or low-budget first</option>
                  <option value="standard">Paid / standard hiring budget</option>
                </select>
              </div>
            </div>

            {recommendations.length === 0 ? (
              <p className="text-sm text-[#667085]">Generate an advertisement or click Refresh matches to view suitable channels.</p>
            ) : (
              <div className="divide-y divide-[#E6EAF0]">
                {recommendations.map((rec) => (
                  <div key={rec.platform.id} className="py-4 first:pt-0 last:pb-0 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-sm text-[#101828]">{rec.platform.name}</span>
                          <span className="text-[11px] text-[#667085]">· Recommendation only</span>
                        </div>
                        <p className="mt-1 text-xs text-[#172033]"><span className="font-medium">Why suitable:</span> {rec.reasons.join(' · ')}</p>
                      </div>
                      <a
                        href={rec.platform.officialUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#4169E1] hover:underline whitespace-nowrap shrink-0"
                      >
                        <span>Visit site</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                    <p className="text-xs text-[#667085]"><span className="font-medium text-[#172033]">Target audience:</span> {rec.audience}</p>
                    <p className="text-xs text-[#667085]"><span className="font-medium text-[#172033]">Suggested format:</span> {rec.suggestedPostingFormat}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs">
                      <div className="rounded-lg bg-[#F8FAFC] border border-[#E6EAF0] p-2.5">
                        <div className="font-semibold text-[#15966A] mb-1">Advantages</div>
                        <ul className="space-y-0.5 text-[#172033] list-disc pl-4">
                          {(rec.advantages || []).map((adv, idx) => (
                            <li key={idx}>{adv}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="rounded-lg bg-[#F8FAFC] border border-[#E6EAF0] p-2.5">
                        <div className="font-semibold text-[#B87718] mb-1">Limitations</div>
                        <ul className="space-y-0.5 text-[#172033] list-disc pl-4">
                          {(rec.limitations || []).map((lim, idx) => (
                            <li key={idx}>{lim}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                    {rec.pricingNote && (
                      <p className="text-[11px] text-[#667085]">
                        <span className="font-medium text-[#172033]">Pricing note:</span> {rec.pricingNote}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </AppLayout>
  );
}
