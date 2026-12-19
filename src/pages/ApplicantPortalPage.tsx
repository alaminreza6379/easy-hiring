import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell,
  Briefcase,
  Code2,
  Compass,
  ExternalLink,
  FileText,
  Github,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { BrandMark } from '../components/common/BrandMark';
import { Button, ProgressBar } from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';
import {
  APPLICATION_STATUS_LABELS,
  ENGINEERING_DISCIPLINES,
  MIN_PROJECT_NOTE_LENGTH,
} from '../lib/ecosystem';

type TabKey =
  | 'overview'
  | 'explore'
  | 'applications'
  | 'assessments'
  | 'challenges'
  | 'portfolio'
  | 'academic'
  | 'notifications'
  | 'settings';

export function ApplicantPortalPage({ defaultTab = 'overview' }: { defaultTab?: TabKey }) {
  const { user, apiFetch, signOut, toast } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState<TabKey>(defaultTab);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [meData, setMeData] = useState<any>(null);
  const [applications, setApplications] = useState<any[]>([]);
  const [assessData, setAssessData] = useState<any>({ templates: [], challenges: [], sessions: [], results: [], submissions: [] });
  const [publicJobs, setPublicJobs] = useState<any[]>([]);

  // Form states
  const [profileDraft, setProfileDraft] = useState<any>({});
  const [eduDraft, setEduDraft] = useState({ institution: '', discipline: 'Software Engineering', degree: '', yearOfStudy: 'Final Year', graduationYear: '2026', overallScore: '', scoreType: 'CGPA / 10' });
  const [skillInput, setSkillInput] = useState('');
  const [skillProf, setSkillProf] = useState<'Beginner' | 'Intermediate' | 'Advanced'>('Intermediate');
  const [projDraft, setProjDraft] = useState({ title: '', description: '', technologies: '', repoUrl: '' });
  const [ghUser, setGhUser] = useState('');
  const [ghLoading, setGhLoading] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [me, apps, avail, pub] = await Promise.all([
        apiFetch<any>('/api/applicants/me'),
        apiFetch<any>('/api/applicants/me/applications'),
        apiFetch<any>('/api/assessments/available'),
        fetch('/api/public/jobs').then((r) => r.json()).catch(() => ({ jobs: [] })),
      ]);
      setMeData(me);
      setProfileDraft(me.profile || {});
      setApplications(apps.applications || []);
      setAssessData(avail);
      setPublicJobs(pub.jobs || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load applicant dashboard.', 'error');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, toast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/applicants/me', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: profileDraft.fullName,
          phone: profileDraft.phone,
          country: profileDraft.country,
          city: profileDraft.city,
          headline: profileDraft.headline,
          summary: profileDraft.summary,
          discipline: profileDraft.discipline,
          college: profileDraft.college,
          currentAcademicYear: profileDraft.currentAcademicYear,
          graduationYear: profileDraft.graduationYear ? Number(profileDraft.graduationYear) : null,
          linkedinUrl: profileDraft.linkedinUrl || '',
          portfolioUrl: profileDraft.portfolioUrl || '',
        }),
      });
      toast('Profile saved.', 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Save failed.', 'error');
    }
  };

  const handleUploadResume = async (file: File) => {
    try {
      const formData = new FormData();
      formData.append('file', file);
      await apiFetch('/api/applicants/me/resume', { method: 'POST', body: formData });
      toast('Resume uploaded and parsed privately.', 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Resume upload failed.', 'error');
    }
  };

  const handleConnectGithub = async () => {
    if (!ghUser.trim()) return;
    setGhLoading(true);
    try {
      await apiFetch('/api/applicants/me/github/connect', {
        method: 'POST',
        body: JSON.stringify({ username: ghUser.trim() }),
      });
      toast('GitHub public repositories synced!', 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'GitHub connection failed.', 'error');
    } finally {
      setGhLoading(false);
    }
  };

  const toggleRepo = async (repoId: string, nextVal: boolean) => {
    await apiFetch(`/api/applicants/me/github/repos/${repoId}`, {
      method: 'PATCH',
      body: JSON.stringify({ selectedForPortfolio: nextVal }),
    });
    await loadAll();
  };

  const handleAddEdu = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/applicants/me/education', {
        method: 'POST',
        body: JSON.stringify({ ...eduDraft, graduationYear: eduDraft.graduationYear ? Number(eduDraft.graduationYear) : null }),
      });
      setEduDraft({ institution: '', discipline: 'Software Engineering', degree: '', yearOfStudy: 'Final Year', graduationYear: '2026', overallScore: '', scoreType: 'CGPA / 10' });
      toast('Academic entry added (marked self-reported / unverified).', 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not add academic record.', 'error');
    }
  };

  const handleAddSkill = async () => {
    if (!skillInput.trim()) return;
    await apiFetch('/api/applicants/me/skills', {
      method: 'POST',
      body: JSON.stringify({ skillName: skillInput.trim(), proficiency: skillProf }),
    });
    setSkillInput('');
    await loadAll();
  };

  const handleAddProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (projDraft.description.trim().length < MIN_PROJECT_NOTE_LENGTH) {
      toast(
        `Please add a brief note (at least ${MIN_PROJECT_NOTE_LENGTH} characters) describing what you worked on.`,
        'error',
      );
      return;
    }
    try {
      await apiFetch('/api/applicants/me/projects', {
        method: 'POST',
        body: JSON.stringify({
          title: projDraft.title,
          description: projDraft.description.trim(),
          technologies: projDraft.technologies.split(',').map((s) => s.trim()).filter(Boolean),
          repoUrl: projDraft.repoUrl,
        }),
      });
      setProjDraft({ title: '', description: '', technologies: '', repoUrl: '' });
      toast('Project added to portfolio.', 'success');
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not add project.', 'error');
    }
  };

  const startPracticalChallenge = async (challengeId: string) => {
    try {
      const res = await apiFetch<{ submission: { id: string } }>(`/api/challenges/${challengeId}/start`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      navigate(`/applicant/challenges/${res.submission.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not start challenge.', 'error');
    }
  };

  const navItems: { id: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'explore', label: 'Explore Jobs', icon: Compass },
    { id: 'applications', label: 'My Applications', icon: Briefcase },
    { id: 'assessments', label: 'Assessments', icon: FileText },
    { id: 'challenges', label: 'Coding Challenges', icon: Code2 },
    { id: 'portfolio', label: 'My Portfolio', icon: Github },
    { id: 'academic', label: 'Academic Profile', icon: GraduationCap },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'settings', label: 'Account Settings', icon: Settings },
  ];

  const firstName = (meData?.profile?.fullName || user?.fullName || 'Engineer').split(' ')[0];
  const recommendedJobs = publicJobs.filter((j) =>
    meData?.profile?.discipline ? j.discipline === meData.profile.discipline : true,
  );

  const sidebar = (
    <div className="flex flex-col h-full bg-white border-r border-[#E5E7EB]">
      <div className="h-[68px] px-5 flex items-center justify-between border-b border-[#E5E7EB]">
        <Link to="/" className="flex items-center gap-2 font-display font-bold text-[#0F172A]">
          <BrandMark className="w-6 h-6" />
          <span>EasyHiring</span>
        </Link>
        <button type="button" onClick={() => setMobileOpen(false)} className="lg:hidden p-1 text-[#64748B]">
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-[#2563EB]">
        Applicant Portal
      </div>
      <nav className="flex-1 overflow-y-auto px-3 space-y-0.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setMobileOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors text-left ${
                active ? 'bg-[#EFF6FF] text-[#2563EB]' : 'text-[#475569] hover:bg-[#F6F7F9] hover:text-[#0F172A]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>
      <div className="p-3 border-t border-[#E5E7EB]">
        <button
          type="button"
          onClick={async () => {
            await signOut();
            navigate('/');
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-[#475569] hover:bg-[#F6F7F9]"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F6F7F9] text-[#0F172A]">
      <aside className="hidden lg:block w-[248px] shrink-0 sticky top-0 h-screen">{sidebar}</aside>
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-[#0F172A]/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-[264px] h-full z-10">{sidebar}</aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-[68px] bg-white border-b border-[#E5E7EB] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setMobileOpen(true)} className="lg:hidden p-2 rounded-lg hover:bg-[#F6F7F9]">
              <Menu className="w-5 h-5" />
            </button>
            <span className="font-display font-semibold text-[#0F172A]">
              {navItems.find((n) => n.id === tab)?.label}
            </span>
          </div>
          <Link to="/jobs" className="text-sm font-medium text-[#2563EB] hover:underline whitespace-nowrap">
            Public Jobs Board
          </Link>
        </header>

        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {loading ? (
            <div className="text-sm text-[#64748B]">Loading your applicant dashboard...</div>
          ) : (
            <>
              {tab === 'overview' && (
                <div className="space-y-6">
                  <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0F172A]">
                      Welcome back, {firstName}.
                    </h1>
                    <p className="mt-1 text-sm text-[#475569]">
                      Your next engineering opportunity could be one assessment away.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white border border-[#E5E7EB] rounded-xl p-5">
                      <div className="text-xs text-[#64748B]">Profile completion</div>
                      <div className="mt-1 font-display text-2xl font-bold tabular-nums">{meData?.stats?.profileCompletion ?? 0}%</div>
                      <div className="mt-2"><ProgressBar value={meData?.stats?.profileCompletion ?? 0} tone="blue" /></div>
                    </div>
                    <div className="bg-white border border-[#E5E7EB] rounded-xl p-5">
                      <div className="text-xs text-[#64748B]">Total applications</div>
                      <div className="mt-1 font-display text-2xl font-bold tabular-nums">{meData?.stats?.totalApplications ?? 0}</div>
                    </div>
                    <div className="bg-white border border-[#E5E7EB] rounded-xl p-5">
                      <div className="text-xs text-[#64748B]">Assessments pending</div>
                      <div className="mt-1 font-display text-2xl font-bold tabular-nums">{meData?.stats?.assessmentsPending ?? 0}</div>
                    </div>
                    <div className="bg-white border border-[#E5E7EB] rounded-xl p-5">
                      <div className="text-xs text-[#64748B]">Assessments completed</div>
                      <div className="mt-1 font-display text-2xl font-bold tabular-nums">{meData?.stats?.assessmentsCompleted ?? 0}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="bg-white border border-[#E5E7EB] rounded-xl p-6">
                      <div className="flex items-center justify-between mb-4">
                        <h2 className="font-display font-semibold text-[#0F172A]">Recommended for {meData?.profile?.discipline}</h2>
                        <button type="button" onClick={() => setTab('explore')} className="text-xs text-[#2563EB] hover:underline">View all</button>
                      </div>
                      <div className="space-y-3">
                        {recommendedJobs.slice(0, 3).map((j) => (
                          <Link key={j.id} to={`/jobs/${j.id}`} className="block border border-[#E5E7EB] hover:border-[#2563EB] rounded-lg p-3.5 transition-colors">
                            <div className="font-semibold text-sm text-[#0F172A]">{j.title}</div>
                            <div className="text-xs text-[#64748B] mt-0.5">{j.companyName} · {j.location} · {j.workArrangement}</div>
                          </Link>
                        ))}
                        {recommendedJobs.length === 0 && <p className="text-xs text-[#64748B]">No open roles in this discipline yet.</p>}
                      </div>
                      <p className="mt-3 text-[11px] text-[#64748B]">Recommendations are based strictly on declared discipline—never a claim of guaranteed fit.</p>
                    </div>

                    <div className="bg-white border border-[#E5E7EB] rounded-xl p-6">
                      <h2 className="font-display font-semibold text-[#0F172A] mb-4">Recent updates</h2>
                      <div className="space-y-3">
                        {(meData?.notifications || []).slice(0, 4).map((n: any) => (
                          <div key={n.id} className="border-b border-[#E5E7EB] last:border-0 pb-2.5 last:pb-0">
                            <div className="text-sm font-medium text-[#0F172A]">{n.title}</div>
                            <div className="text-xs text-[#64748B] mt-0.5">{n.message}</div>
                          </div>
                        ))}
                        {(meData?.notifications || []).length === 0 && (
                          <p className="text-xs text-[#64748B]">No updates yet. Apply to a verified company or try an assessment.</p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {tab === 'explore' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-xl font-bold">Open Verified Roles</h2>
                    <Link to="/jobs" className="text-sm text-[#2563EB] hover:underline">Open full filter view</Link>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {publicJobs.map((j) => (
                      <Link key={j.id} to={`/jobs/${j.id}`} className="bg-white border border-[#E5E7EB] hover:border-[#2563EB] rounded-xl p-5">
                        <div className="font-semibold text-[#0F172A]">{j.title}</div>
                        <div className="text-xs text-[#2563EB] mt-0.5">{j.companyName} · Verified</div>
                        <div className="text-xs text-[#64748B] mt-2">{j.discipline} · {j.location} ({j.workArrangement})</div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {tab === 'applications' && (
                <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-[#E5E7EB] font-display font-semibold">My Applications</div>
                  {applications.length === 0 ? (
                    <div className="p-8 text-center text-sm text-[#64748B]">
                      You have not applied to any roles yet. <Link to="/jobs" className="text-[#2563EB] underline">Browse open jobs</Link>.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E5E7EB]">
                      {applications.map((app) => (
                        <div key={app.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <div className="font-semibold text-sm text-[#0F172A]">{app.jobTitle}</div>
                            <div className="text-xs text-[#64748B] mt-0.5">
                              {app.companyName} · Applied {new Date(app.appliedAt).toLocaleDateString()}
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-xs font-semibold text-[#2563EB]">
                              {APPLICATION_STATUS_LABELS[app.status] || app.status}
                            </span>
                            {app.assessmentTemplateId && app.status === 'assessment_pending' && (
                              <Link
                                to={`/applicant/assessments/start/${app.assessmentTemplateId}?jobId=${app.jobId}&applicationId=${app.id}`}
                                className="px-3 py-1.5 rounded-lg bg-[#0F172A] text-white text-xs font-medium"
                              >
                                Start screening
                              </Link>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === 'assessments' && (
                <div className="space-y-6">
                  <div>
                    <h2 className="font-display text-xl font-bold">30-Minute Screening Assessments</h2>
                    <p className="text-sm text-[#475569] mt-1">Questions are selected dynamically from the matching discipline only. Software Engineering has the full live bank today.</p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {(assessData.templates || []).map((t: any) => (
                      <div key={t.id} className="bg-white border border-[#E5E7EB] rounded-xl p-5 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-[#2563EB] font-medium">{t.discipline}</span>
                            <span className="text-[#64748B]">{t.maturityStatus === 'full' ? 'Full engine' : 'Extensible template'}</span>
                          </div>
                          <h3 className="mt-2 font-display font-semibold text-[#0F172A]">{t.assessmentName}</h3>
                          <p className="mt-1.5 text-xs text-[#64748B]">{t.description}</p>
                        </div>
                        <div className="mt-4 pt-3 border-t border-[#E5E7EB] flex items-center justify-between">
                          <span className="font-mono text-xs text-[#475569]">{Math.round(t.durationSeconds / 60)} min · {t.questionCount} questions</span>
                          <Link
                            to={`/applicant/assessments/start/${t.id}`}
                            className="px-3 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-medium hover:bg-[#1D4ED8]"
                          >
                            Launch session
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>

                  {(assessData.results || []).length > 0 && (
                    <div className="bg-white border border-[#E5E7EB] rounded-xl p-5">
                      <h3 className="font-display font-semibold mb-3">Completed Results</h3>
                      <div className="space-y-2">
                        {assessData.results.map((r: any) => (
                          <Link key={r.id} to={`/applicant/assessments/session/${r.sessionId}`} className="flex items-center justify-between border border-[#E5E7EB] rounded-lg px-4 py-2.5 hover:border-[#2563EB]">
                            <span className="text-sm">Completed {new Date(r.evaluatedAt).toLocaleString()}</span>
                            <span className="font-mono text-sm font-semibold tabular-nums">
                              {r.totalScore}/{r.maxScore} ({r.percentage}%){r.needsHumanReview ? ' · Review pending' : ''}
                            </span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === 'challenges' && (
                <div className="space-y-6">
                  <div>
                    <h2 className="font-display text-xl font-bold">Practical Engineering Challenges</h2>
                    <p className="text-sm text-[#475569] mt-1">Multi-file Monaco coding workspace for Software Engineering (90 min) and structured briefs for other engineering disciplines.</p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {(assessData.challenges || []).map((c: any) => (
                      <div key={c.id} className="bg-white border border-[#E5E7EB] rounded-xl p-5 flex flex-col justify-between">
                        <div>
                          <div className="text-xs text-[#2563EB] font-medium">{c.discipline} · {c.submissionFormat === 'code_workspace' ? 'Monaco Workspace' : 'Structured Brief'}</div>
                          <h3 className="mt-1.5 font-display font-semibold text-[#0F172A]">{c.title}</h3>
                          <p className="mt-1.5 text-xs text-[#64748B]">{c.description}</p>
                        </div>
                        <div className="mt-4 pt-3 border-t border-[#E5E7EB] flex items-center justify-between">
                          <span className="font-mono text-xs text-[#475569]">{Math.round(c.durationSeconds / 60)} min</span>
                          <Button size="sm" onClick={() => startPracticalChallenge(c.id)}>Open workspace</Button>
                        </div>
                      </div>
                    ))}
                  </div>
                  {(assessData.submissions || []).length > 0 && (
                    <div className="bg-white border border-[#E5E7EB] rounded-xl p-5">
                      <h3 className="font-display font-semibold mb-3">Your Submissions</h3>
                      <div className="space-y-2">
                        {assessData.submissions.map((s: any) => (
                          <Link key={s.id} to={`/applicant/challenges/${s.id}`} className="flex items-center justify-between border border-[#E5E7EB] rounded-lg px-4 py-2.5 hover:border-[#2563EB]">
                            <span className="text-sm">Started {new Date(s.startedAt).toLocaleString()}</span>
                            <span className="text-xs font-semibold uppercase text-[#2563EB]">{s.status}</span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === 'portfolio' && (
                <div className="space-y-6">
                  {/* Resume */}
                  <div className="bg-white border border-[#E5E7EB] rounded-xl p-6">
                    <h2 className="font-display font-semibold text-[#0F172A]">Resume Vault (Private)</h2>
                    <p className="text-xs text-[#64748B] mt-1">PDF or DOCX up to 10 MB. Stored privately and never exposed via public URLs.</p>
                    <div className="mt-4 flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2563EB] text-white text-sm font-medium cursor-pointer hover:bg-[#1D4ED8]">
                        <Upload className="w-4 h-4" />
                        <span>{meData?.profile?.resumeFilename ? 'Replace resume' : 'Upload resume'}</span>
                        <input
                          type="file"
                          accept=".pdf,.docx"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleUploadResume(f);
                          }}
                        />
                      </label>
                      {meData?.profile?.resumeFilename && (
                        <>
                          <span className="text-sm text-[#0F172A] font-medium">{meData.profile.resumeFilename}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch('/api/applicants/me/resume', { method: 'DELETE' });
                              toast('Resume deleted.', 'info');
                              await loadAll();
                            }}
                            className="inline-flex items-center gap-1 text-xs text-[#DC2626] hover:underline"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Delete
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* GitHub Integration */}
                  <div className="bg-white border border-[#E5E7EB] rounded-xl p-6">
                    <div className="flex items-center gap-2">
                      <Github className="w-5 h-5" />
                      <h2 className="font-display font-semibold text-[#0F172A]">GitHub Portfolio (Public API)</h2>
                    </div>
                    <p className="text-xs text-[#64748B] mt-1">
                      Connect your public GitHub username—EasyHiring never asks for your GitHub password. Star counts are never equated to engineering competence.
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2 items-center">
                      <div className="flex gap-2 flex-1 max-w-md min-w-[240px]">
                        <input
                          value={ghUser}
                          onChange={(e) => setGhUser(e.target.value)}
                          placeholder={meData?.github?.githubUsername || 'github-username'}
                          className="flex-1 px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]"
                        />
                        <Button onClick={handleConnectGithub} disabled={ghLoading}>
                          {ghLoading ? 'Syncing...' : meData?.github ? 'Re-sync' : 'Connect GitHub'}
                        </Button>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={async () => {
                          try {
                            const res = await fetch('/api/auth/github/url?includePrivate=false', { credentials: 'include' });
                            const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
                            if (!res.ok || !body.url) {
                              toast(body.error || 'GitHub OAuth is not configured yet. You can still sync your public GitHub username.', 'info');
                              return;
                            }
                            const popup = window.open(body.url, 'easyhiring_gh_oauth_applicant', 'width=640,height=720');
                            if (!popup) {
                              toast('Allow popups to authorize GitHub OAuth (read-only).', 'error');
                              return;
                            }
                            const onMsg = (ev: MessageEvent) => {
                              if (ev.origin !== window.location.origin) return;
                              if (ev.data?.type === 'OAUTH_AUTH_SUCCESS' && ev.data?.provider === 'github') {
                                window.removeEventListener('message', onMsg);
                                toast('GitHub OAuth connected (read-only).', 'success');
                              }
                            };
                            window.addEventListener('message', onMsg);
                          } catch {
                            toast('Unable to start GitHub OAuth flow.', 'error');
                          }
                        }}
                      >
                        OAuth Read-Only
                      </Button>
                      <Link
                        to="/applicant/code-understanding"
                        className="text-xs font-medium text-[#2563EB] hover:underline ml-1"
                      >
                        Code Understanding Checks →
                      </Link>
                    </div>
                    {(meData?.githubRepos || []).length > 0 && (
                      <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-3">
                        {meData.githubRepos.map((repo: any) => (
                          <div key={repo.id} className={`border rounded-lg p-3.5 ${repo.selectedForPortfolio ? 'border-[#2563EB] bg-[#EFF6FF]/40' : 'border-[#E5E7EB]'}`}>
                            <div className="flex items-start justify-between gap-2">
                              <a href={repo.repoUrl} target="_blank" rel="noreferrer" className="text-sm font-semibold text-[#0F172A] hover:underline inline-flex items-center gap-1">
                                {repo.repoName} <ExternalLink className="w-3 h-3" />
                              </a>
                              <label className="text-xs inline-flex items-center gap-1 cursor-pointer">
                                <input type="checkbox" checked={repo.selectedForPortfolio} onChange={(e) => toggleRepo(repo.id, e.target.checked)} />
                                <span>Display</span>
                              </label>
                            </div>
                            <p className="mt-1 text-xs text-[#64748B] line-clamp-2">{repo.description || 'No description provided.'}</p>
                            <div className="mt-2 flex items-center justify-between gap-2">
                              <span className="text-[11px] font-mono text-[#475569]">
                                {repo.primaryLanguage || 'Code'} · {repo.starsCount} stars
                              </span>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await apiFetch('/api/code-intelligence/submissions/github', {
                                      method: 'POST',
                                      credentials: 'include',
                                      body: JSON.stringify({
                                        repoUrl: repo.repoUrl,
                                        sourceType: 'github_public_url',
                                        consentGranted: true,
                                        retentionDays: 90,
                                        autoAnalyze: true,
                                      }),
                                    });
                                    toast(`Analyzed ${repo.repoName} for engineering evidence.`, 'success');
                                  } catch (err) {
                                    toast(err instanceof Error ? err.message : 'Code analysis failed.', 'error');
                                  }
                                }}
                                className="text-[11px] font-semibold text-[#2563EB] hover:underline"
                              >
                                Analyze code
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Skills & Projects */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="bg-white border border-[#E5E7EB] rounded-xl p-6">
                      <h2 className="font-display font-semibold mb-3">Skills</h2>
                      <div className="flex gap-2 mb-4">
                        <input value={skillInput} onChange={(e) => setSkillInput(e.target.value)} placeholder="e.g. PostgreSQL" className="flex-1 px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
                        <select value={skillProf} onChange={(e) => setSkillProf(e.target.value as any)} className="px-2 py-2 text-xs rounded-lg border border-[#E5E7EB]">
                          <option value="Beginner">Beginner</option>
                          <option value="Intermediate">Intermediate</option>
                          <option value="Advanced">Advanced</option>
                        </select>
                        <Button size="sm" onClick={handleAddSkill}>Add</Button>
                      </div>
                      <div className="space-y-2">
                        {(meData?.skills || []).map((s: any) => (
                          <div key={s.id} className="flex items-center justify-between text-sm border-b border-[#E5E7EB] pb-1.5">
                            <span>{s.skillName} <span className="text-xs text-[#64748B]">· {s.proficiency}</span></span>
                            <button type="button" onClick={async () => { await apiFetch(`/api/applicants/me/skills/${s.id}`, { method: 'DELETE' }); await loadAll(); }} className="text-xs text-[#DC2626]">Remove</button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="bg-white border border-[#E5E7EB] rounded-xl p-6">
                      <h2 className="font-display font-semibold mb-1">Previously Made Projects (Required)</h2>
                      <p className="text-xs text-[#64748B] mb-3">
                        Add at least one project with a brief note ({MIN_PROJECT_NOTE_LENGTH}+ characters) explaining what you worked on and built. Recruiters and AI review these notes alongside your full resume.
                      </p>
                      <form onSubmit={handleAddProject} className="space-y-2.5 mb-4">
                        <input required value={projDraft.title} onChange={(e) => setProjDraft((p) => ({ ...p, title: e.target.value }))} placeholder="Project title" className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
                        <textarea required minLength={MIN_PROJECT_NOTE_LENGTH} rows={3} value={projDraft.description} onChange={(e) => setProjDraft((p) => ({ ...p, description: e.target.value }))} placeholder="Brief note about what you worked on, your role, architecture, and key results..." className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
                        <input value={projDraft.technologies} onChange={(e) => setProjDraft((p) => ({ ...p, technologies: e.target.value }))} placeholder="Tech stack (comma-separated)" className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
                        <input value={projDraft.repoUrl} onChange={(e) => setProjDraft((p) => ({ ...p, repoUrl: e.target.value }))} placeholder="Repository or demo link (optional)" className="w-full px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
                        <Button type="submit" size="sm">Add project</Button>
                      </form>
                      <div className="space-y-2.5">
                        {(meData?.projects || []).map((p: any) => (
                          <div key={p.id} className="border border-[#E5E7EB] rounded-lg p-3 text-sm">
                            <div className="flex items-start justify-between gap-2">
                              <div className="font-semibold">{p.title}</div>
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiFetch(`/api/applicants/me/projects/${p.id}`, { method: 'DELETE' });
                                  await loadAll();
                                }}
                                className="text-xs text-[#DC2626] shrink-0"
                              >
                                Remove
                              </button>
                            </div>
                            <div className="text-xs text-[#64748B] mt-0.5">{p.description}</div>
                            {Array.isArray(p.technologies) && p.technologies.length > 0 && (
                              <div className="text-[11px] font-mono text-[#475569] mt-1">
                                {p.technologies.join(' · ')}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {tab === 'academic' && (
                <div className="space-y-6">
                  <div className="bg-white border border-[#E5E7EB] rounded-xl p-6">
                    <h2 className="font-display font-semibold">Academic Information (Self-Reported)</h2>
                    <p className="text-xs text-[#64748B] mt-1">
                      First-year through final-year undergraduates are welcome. Grades entered here are marked unverified unless supporting documentation is checked, and EasyHiring does not penalize candidates for college name alone.
                    </p>
                    <form onSubmit={handleAddEdu} className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input required value={eduDraft.institution} onChange={(e) => setEduDraft((p) => ({ ...p, institution: e.target.value }))} placeholder="University / College" className="px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
                      <select value={eduDraft.discipline} onChange={(e) => setEduDraft((p) => ({ ...p, discipline: e.target.value }))} className="px-3 py-2 text-sm rounded-lg border border-[#E5E7EB] bg-white">
                        {ENGINEERING_DISCIPLINES.map((d) => <option key={d} value={d}>{d}</option>)}
                      </select>
                      <input required value={eduDraft.degree} onChange={(e) => setEduDraft((p) => ({ ...p, degree: e.target.value }))} placeholder="Degree (e.g. B.Tech)" className="px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
                      <input value={eduDraft.yearOfStudy} onChange={(e) => setEduDraft((p) => ({ ...p, yearOfStudy: e.target.value }))} placeholder="Current year (e.g. First Year)" className="px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
                      <input value={eduDraft.overallScore} onChange={(e) => setEduDraft((p) => ({ ...p, overallScore: e.target.value }))} placeholder="CGPA or % (optional)" className="px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
                      <input value={eduDraft.graduationYear} onChange={(e) => setEduDraft((p) => ({ ...p, graduationYear: e.target.value }))} placeholder="Graduation year" className="px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
                      <div className="sm:col-span-2">
                        <Button type="submit" size="sm">Add education entry</Button>
                      </div>
                    </form>
                  </div>

                  <div className="space-y-3">
                    {(meData?.education || []).map((ed: any) => (
                      <div key={ed.id} className="bg-white border border-[#E5E7EB] rounded-xl p-5 flex items-start justify-between">
                        <div>
                          <div className="font-semibold text-[#0F172A]">{ed.degree} — {ed.institution}</div>
                          <div className="text-xs text-[#475569] mt-0.5">{ed.discipline} · {ed.yearOfStudy} · Class of {ed.graduationYear || 'N/A'}</div>
                          <div className="text-xs text-[#64748B] mt-1">
                            {ed.overallScore ? `${ed.overallScore} (${ed.scoreType})` : 'No grade entered'} ·{' '}
                            <span className="font-medium text-[#B45309]">{ed.verified ? 'Verified' : 'Self-reported (unverified)'}</span>
                          </div>
                        </div>
                        <button type="button" onClick={async () => { await apiFetch(`/api/applicants/me/education/${ed.id}`, { method: 'DELETE' }); await loadAll(); }} className="text-xs text-[#DC2626]">Delete</button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {tab === 'notifications' && (
                <div className="bg-white border border-[#E5E7EB] rounded-xl divide-y divide-[#E5E7EB]">
                  {(meData?.notifications || []).length === 0 ? (
                    <div className="p-8 text-sm text-[#64748B]">You have no notifications yet.</div>
                  ) : (
                    meData.notifications.map((n: any) => (
                      <div key={n.id} className="px-6 py-4 flex items-start justify-between gap-4">
                        <div>
                          <div className="font-medium text-sm text-[#0F172A]">{n.title}</div>
                          <div className="text-xs text-[#64748B] mt-0.5">{n.message}</div>
                        </div>
                        <span className="text-[11px] text-[#94A3B8] shrink-0">{new Date(n.createdAt).toLocaleDateString()}</span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === 'settings' && (
                <form onSubmit={handleSaveProfile} className="bg-white border border-[#E5E7EB] rounded-xl p-6 space-y-4 max-w-2xl">
                  <div className="flex items-center gap-2 font-display font-semibold">
                    <User className="w-4 h-4" /> Personal Information & Profile Settings
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input value={profileDraft.fullName || ''} onChange={(e) => setProfileDraft((p: any) => ({ ...p, fullName: e.target.value }))} placeholder="Full name" className="px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
                    <input value={profileDraft.phone || ''} onChange={(e) => setProfileDraft((p: any) => ({ ...p, phone: e.target.value }))} placeholder="Phone" className="px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
                    <input value={profileDraft.headline || ''} onChange={(e) => setProfileDraft((p: any) => ({ ...p, headline: e.target.value }))} placeholder="Headline" className="sm:col-span-2 px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
                    <textarea rows={3} value={profileDraft.summary || ''} onChange={(e) => setProfileDraft((p: any) => ({ ...p, summary: e.target.value }))} placeholder="Professional summary..." className="sm:col-span-2 px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
                    <select value={profileDraft.discipline || 'Software Engineering'} onChange={(e) => setProfileDraft((p: any) => ({ ...p, discipline: e.target.value }))} className="px-3 py-2 text-sm rounded-lg border border-[#E5E7EB] bg-white">
                      {ENGINEERING_DISCIPLINES.map((d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                    <input value={profileDraft.college || ''} onChange={(e) => setProfileDraft((p: any) => ({ ...p, college: e.target.value }))} placeholder="College / University" className="px-3 py-2 text-sm rounded-lg border border-[#E5E7EB]" />
                  </div>
                  <Button type="submit">Save profile</Button>
                </form>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
