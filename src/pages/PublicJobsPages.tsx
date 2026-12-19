import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  BadgeCheck,
  Briefcase,
  Clock,
  Code2,
  MapPin,
  Search,
} from 'lucide-react';
import { MarketingLayout } from '../components/layout/MarketingLayout';
import { Button } from '../components/common/Ui';
import {
  countProjectsWithNotes,
  ENGINEERING_DISCIPLINES,
  getApplicantProfileMissingFields,
} from '../lib/ecosystem';
import { useAuth } from '../context/AuthContext';

interface PublicJobItem {
  id: string;
  title: string;
  department: string;
  discipline: string;
  employmentType: string;
  workArrangement: string;
  location: string;
  seniority: string;
  description: string;
  responsibilities?: string;
  requiredSkills: string[];
  preferredSkills: string[];
  experienceRange: string | null;
  salaryRange: string | null;
  benefits?: string | null;
  applicationDeadline: string | null;
  assessmentTemplateId: string | null;
  practicalChallengeId: string | null;
  minEducation: string | null;
  eligibilityNotes: string | null;
  isDemo: boolean;
  companyName: string;
  companyIndustry: string;
  companyWebsite?: string;
  companySize?: string;
  companyCountry?: string;
  companyVerificationStatus: string;
}

export function PublicJobsListPage() {
  const [jobs, setJobs] = useState<PublicJobItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [discipline, setDiscipline] = useState('');
  const [workArrangement, setWorkArrangement] = useState('');
  const [employmentType, setEmploymentType] = useState('');

  useEffect(() => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (discipline) params.set('discipline', discipline);
    if (workArrangement) params.set('workArrangement', workArrangement);
    if (employmentType) params.set('employmentType', employmentType);

    setLoading(true);
    fetch(`/api/public/jobs?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => setJobs(d.jobs || []))
      .catch(() => setJobs([]))
      .finally(() => setLoading(false));
  }, [q, discipline, workArrangement, employmentType]);

  return (
    <MarketingLayout>
      <section className="bg-[#F6F7F9] border-b border-[#E5E7EB] py-12">
        <div className="max-w-[1280px] mx-auto px-6">
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0F172A]">
            Explore verified opportunities
          </h1>
          <p className="mt-2 text-base text-[#475569] max-w-2xl">
            Every public vacancy listed below belongs to a verified company account. Roles transparently state whether a screening assessment or practical challenge is part of the process.
          </p>

          <div className="mt-7 grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="relative md:col-span-1">
              <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-3" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search title, skill, company..."
                className="w-full pl-9 pr-3 py-2.5 text-sm bg-white rounded-lg border border-[#E5E7EB]"
              />
            </div>
            <select value={discipline} onChange={(e) => setDiscipline(e.target.value)} className="px-3 py-2.5 text-sm bg-white rounded-lg border border-[#E5E7EB]">
              <option value="">All disciplines</option>
              {ENGINEERING_DISCIPLINES.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select value={workArrangement} onChange={(e) => setWorkArrangement(e.target.value)} className="px-3 py-2.5 text-sm bg-white rounded-lg border border-[#E5E7EB]">
              <option value="">Any work mode</option>
              <option value="Remote">Remote</option>
              <option value="Hybrid">Hybrid</option>
              <option value="Onsite">Onsite</option>
            </select>
            <select value={employmentType} onChange={(e) => setEmploymentType(e.target.value)} className="px-3 py-2.5 text-sm bg-white rounded-lg border border-[#E5E7EB]">
              <option value="">Full-time & Internship</option>
              <option value="Full-time">Full-time</option>
              <option value="Internship">Internship</option>
            </select>
          </div>
        </div>
      </section>

      <section className="py-12 max-w-[1280px] mx-auto px-6">
        {loading ? (
          <div className="text-sm text-[#64748B]">Loading verified opportunities...</div>
        ) : jobs.length === 0 ? (
          <div className="border border-[#E5E7EB] rounded-2xl p-10 text-center bg-white">
            <Briefcase className="w-8 h-8 text-[#94A3B8] mx-auto" />
            <h2 className="mt-3 font-display text-lg font-semibold text-[#0F172A]">No matching verified jobs found</h2>
            <p className="mt-1 text-sm text-[#64748B]">Try clearing one or more filters to browse open roles.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {jobs.map((job) => (
              <Link
                key={job.id}
                to={`/jobs/${job.id}`}
                className="block bg-white border border-[#E5E7EB] hover:border-[#2563EB] rounded-2xl p-6 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#0F172A]">{job.title}</h2>
                    <div className="mt-1 flex items-center gap-1.5 text-sm text-[#475569]">
                      <span>{job.companyName}</span>
                      <BadgeCheck className="w-4 h-4 text-[#2563EB] shrink-0" aria-label="Verified company" />
                    </div>
                  </div>
                  <span className="text-xs font-medium text-[#475569] shrink-0">{job.employmentType}</span>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#64748B]">
                  <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {job.location} · {job.workArrangement}</span>
                  <span>{job.discipline}</span>
                  {job.experienceRange && <span>{job.experienceRange}</span>}
                </div>

                <p className="mt-3 text-sm text-[#475569] line-clamp-2">{job.description}</p>

                <div className="mt-4 pt-4 border-t border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-[#0F172A] font-medium">
                    <Code2 className="w-3.5 h-3.5 text-[#2563EB]" />
                    {job.assessmentTemplateId ? 'Screening assessment included' : 'Resume review'}
                    {job.practicalChallengeId ? ' + Practical challenge' : ''}
                  </span>
                  {job.applicationDeadline && (
                    <span className="inline-flex items-center gap-1 text-[#64748B]">
                      <Clock className="w-3.5 h-3.5" />
                      Due {new Date(job.applicationDeadline).toLocaleDateString()}
                    </span>
                  )}
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </MarketingLayout>
  );
}

export function PublicJobDetailPage() {
  const { jobId } = useParams();
  const { user, apiFetch, toast } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<{
    job: PublicJobItem;
    assessment: { id: string; assessmentName: string; durationSeconds: number; questionCount: number; maturityStatus: string } | null;
    practicalChallenge: { id: string; title: string; durationSeconds: number; submissionFormat: string } | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [coverNote, setCoverNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profileGate, setProfileGate] = useState<{
    checked: boolean;
    completion: number;
    isComplete: boolean;
    missingFields: string[];
  }>({ checked: false, completion: 100, isComplete: true, missingFields: [] });

  useEffect(() => {
    fetch(`/api/public/jobs/${jobId}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.job) setData(d);
      })
      .finally(() => setLoading(false));
  }, [jobId]);

  useEffect(() => {
    if (!user) {
      setProfileGate({ checked: false, completion: 100, isComplete: true, missingFields: [] });
      return;
    }
    apiFetch<{
      profile: {
        fullName?: string | null;
        phone?: string | null;
        summary?: string | null;
        discipline?: string | null;
        college?: string | null;
        resumeFilename?: string | null;
      };
      education: unknown[];
      skills: unknown[];
      projects: Array<{ description?: string | null }>;
      github: unknown | null;
    }>('/api/applicants/me')
      .then((me) => {
        const res = getApplicantProfileMissingFields({
          fullName: me.profile?.fullName,
          phone: me.profile?.phone,
          summary: me.profile?.summary,
          discipline: me.profile?.discipline,
          college: me.profile?.college,
          resumeFilename: me.profile?.resumeFilename,
          educationCount: me.education?.length ?? 0,
          skillsCount: me.skills?.length ?? 0,
          projectsCount: me.projects?.length ?? 0,
          projectsWithDescriptionCount: countProjectsWithNotes(me.projects || []),
          githubConnected: Boolean(me.github),
        });
        setProfileGate({ checked: true, ...res });
      })
      .catch(() => {
        setProfileGate({ checked: false, completion: 100, isComplete: true, missingFields: [] });
      });
  }, [user, apiFetch]);

  const handleApply = async () => {
    if (!user) {
      navigate('/applicant/login');
      return;
    }
    setError(null);
    setApplying(true);
    try {
      await apiFetch(`/api/jobs/${jobId}/apply`, {
        method: 'POST',
        body: JSON.stringify({ coverNote, eligibilityConfirmed: confirmed }),
      });
      setApplied(true);
      toast('Application submitted successfully!', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit application.');
    } finally {
      setApplying(false);
    }
  };

  return (
    <MarketingLayout>
      <div className="max-w-[1120px] mx-auto px-6 py-10">
        <Link to="/jobs" className="inline-flex items-center gap-1.5 text-sm text-[#475569] hover:text-[#0F172A]">
          <ArrowLeft className="w-4 h-4" /> Back to opportunities
        </Link>

        {loading ? (
          <div className="mt-8 text-sm text-[#64748B]">Loading role details...</div>
        ) : !data ? (
          <div className="mt-8 bg-white border border-[#E5E7EB] rounded-2xl p-8">Vacancy not found.</div>
        ) : (
          <div className="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-6">
              <div>
                <div className="flex items-center gap-2 text-sm text-[#2563EB] font-medium">
                  <span>{data.job.companyName}</span>
                  <BadgeCheck className="w-4 h-4" />
                  <span className="text-xs text-[#64748B]">Verified company</span>
                </div>
                <h1 className="mt-2 font-display text-3xl font-bold text-[#0F172A]">{data.job.title}</h1>
                <div className="mt-3 flex flex-wrap gap-4 text-sm text-[#475569]">
                  <span>{data.job.location} ({data.job.workArrangement})</span>
                  <span>{data.job.employmentType}</span>
                  <span>{data.job.discipline}</span>
                </div>
              </div>

              <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 space-y-5">
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#0F172A]">About the role</h2>
                  <p className="mt-2 text-sm text-[#475569] leading-relaxed">{data.job.description}</p>
                </div>
                {data.job.responsibilities && (
                  <div>
                    <h2 className="font-display text-lg font-semibold text-[#0F172A]">Responsibilities</h2>
                    <p className="mt-2 text-sm text-[#475569] leading-relaxed">{data.job.responsibilities}</p>
                  </div>
                )}
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#0F172A]">Required skills</h2>
                  <p className="mt-2 text-sm text-[#0F172A]">{(data.job.requiredSkills || []).join(' · ')}</p>
                </div>
                {data.job.minEducation && (
                  <div>
                    <h2 className="font-display text-lg font-semibold text-[#0F172A]">Eligibility & Education</h2>
                    <p className="mt-2 text-sm text-[#475569]">{data.job.minEducation}</p>
                    {data.job.eligibilityNotes && <p className="mt-1 text-xs text-[#64748B]">{data.job.eligibilityNotes}</p>}
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-4">
              <div className="bg-[#F6F7F9] border border-[#E5E7EB] rounded-2xl p-6 space-y-4">
                <h2 className="font-display text-lg font-semibold text-[#0F172A]">Assessment stages</h2>
                {data.assessment ? (
                  <div className="bg-white border border-[#E5E7EB] rounded-xl p-4 text-sm">
                    <div className="font-semibold text-[#0F172A]">{data.assessment.assessmentName}</div>
                    <div className="text-xs text-[#64748B] mt-1">
                      {Math.round(data.assessment.durationSeconds / 60)} min · {data.assessment.questionCount} questions
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#64748B]">No automated screening attached.</p>
                )}
                {data.practicalChallenge && (
                  <div className="bg-white border border-[#E5E7EB] rounded-xl p-4 text-sm">
                    <div className="font-semibold text-[#0F172A]">{data.practicalChallenge.title}</div>
                    <div className="text-xs text-[#64748B] mt-1">
                      {Math.round(data.practicalChallenge.durationSeconds / 60)} min practical challenge
                    </div>
                  </div>
                )}

                {applied ? (
                  <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl p-4 text-sm text-[#065F46]">
                    Application received! Open your{' '}
                    <Link to="/applicant/dashboard" className="underline font-semibold">Applicant Dashboard</Link> to start any pending assessment.
                  </div>
                ) : (
                  <div className="space-y-3 pt-2 border-t border-[#E5E7EB]">
                    {user && profileGate.checked && !profileGate.isComplete && (
                      <div className="rounded-xl bg-[#FFFBEB] border border-[#FDE68A] p-3.5 text-xs text-[#92400E] space-y-2">
                        <div className="font-semibold">
                          Complete your profile to apply ({profileGate.completion}% done)
                        </div>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {profileGate.missingFields.map((f) => (
                            <li key={f}>{f}</li>
                          ))}
                        </ul>
                        <Link
                          to="/applicant/profile"
                          className="inline-block font-semibold text-[#1D4ED8] hover:underline pt-0.5"
                        >
                          Complete Profile →
                        </Link>
                      </div>
                    )}
                    <textarea
                      rows={3}
                      value={coverNote}
                      onChange={(e) => setCoverNote(e.target.value)}
                      placeholder="Optional note or links to relevant projects..."
                      className="w-full px-3 py-2 text-sm bg-white rounded-lg border border-[#E5E7EB]"
                    />
                    <label className="flex items-start gap-2 text-xs text-[#475569] cursor-pointer">
                      <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5" />
                      <span>I confirm my profile details are accurate and understand assessments are human-reviewed.</span>
                    </label>
                    {error && <div className="text-xs text-[#DC2626]">{error}</div>}
                    <Button
                      onClick={handleApply}
                      disabled={
                        applying ||
                        (Boolean(user) && (!confirmed || (profileGate.checked && !profileGate.isComplete)))
                      }
                      className="w-full bg-[#2563EB] hover:bg-[#1D4ED8]"
                    >
                      {!user
                        ? 'Sign in to Apply'
                        : profileGate.checked && !profileGate.isComplete
                        ? 'Complete Profile to Apply'
                        : applying
                        ? 'Submitting...'
                        : 'Apply Now'}
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </MarketingLayout>
  );
}
