import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Copy, Plus, Search, Trash2, Upload, Wand2 } from 'lucide-react';
import { AppLayout } from '../components/layout/AppLayout';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  formatDate,
  ProgressBar,
  SkeletonRows,
  StatusText,
} from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';
import { normalizeWeightsTo100 } from '../lib/scoring';
import type { JobCriterion } from '../db/schema';

interface JobSummary {
  id: string;
  title: string;
  department: string;
  employmentType: string;
  workArrangement: string;
  location: string;
  seniority: string;
  status: string;
  isDemo: boolean;
  updatedAt: string;
  createdAt: string;
  hiringManagerName: string | null;
  candidateCount: number;
  screenedCount: number;
  shortlistedCount: number;
}

export function JobsListPage() {
  const { apiFetch, toast, activeWorkspace } = useAuth();
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [deleteTarget, setDeleteTarget] = useState<JobSummary | null>(null);

  const loadJobs = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ jobs: JobSummary[] }>('/api/jobs');
      setJobs(res.jobs || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load jobs.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeWorkspace) void loadJobs();
  }, [activeWorkspace?.workspaceId]);

  const filtered = jobs.filter((j) => {
    const matchQ =
      !query.trim() ||
      j.title.toLowerCase().includes(query.toLowerCase()) ||
      j.department.toLowerCase().includes(query.toLowerCase()) ||
      j.location.toLowerCase().includes(query.toLowerCase());
    const matchStatus = statusFilter === 'all' || j.status === statusFilter;
    return matchQ && matchStatus;
  });

  const handleDuplicate = async (jobId: string) => {
    try {
      await apiFetch(`/api/jobs/${jobId}/duplicate`, { method: 'POST' });
      toast('Job duplicated as draft.', 'success');
      await loadJobs();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Duplicate failed.', 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/jobs/${deleteTarget.id}`, { method: 'DELETE' });
      toast(`Deleted "${deleteTarget.title}".`, 'success');
      setDeleteTarget(null);
      await loadJobs();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  return (
    <AppLayout title="Jobs" breadcrumbs={[{ label: 'Recruitment' }, { label: 'Jobs' }]}>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#101828]">Jobs</h1>
          <p className="mt-1 text-sm text-[#667085]">Manage open vacancies, approved hiring criteria, and candidate pipelines.</p>
        </div>
        <Link
          to="/app/jobs/new"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#4169E1] text-white text-sm font-medium hover:bg-[#3358CC] whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Create new job</span>
        </Link>
      </div>

      <Card className="p-4 mb-5 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#667085] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search jobs by title, department, or location..."
            aria-label="Search jobs"
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#E6EAF0] focus:outline-none focus:border-[#4169E1]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#F5F7FB] rounded-lg" role="group" aria-label="Filter by status">
            {['all', 'active', 'draft', 'paused', 'archived'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === st ? 'bg-white text-[#101828] shadow-xs' : 'text-[#667085] hover:text-[#101828]'
                }`}
              >
                {st.charAt(0).toUpperCase() + st.slice(1)}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#F5F7FB] rounded-lg" role="group" aria-label="View layout">
            {(['table', 'grid'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  viewMode === m ? 'bg-white text-[#101828] shadow-xs' : 'text-[#667085] hover:text-[#101828]'
                }`}
              >
                {m === 'table' ? 'Table' : 'Grid'}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {loading ? (
        <SkeletonRows rows={5} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No matching jobs"
          description="Create a new job opening to extract AI screening criteria and start evaluating resumes."
          action={
            <Link to="/app/jobs/new" className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#4169E1] text-white text-sm font-medium">
              <Plus className="w-4 h-4" />
              <span>Create job</span>
            </Link>
          }
        />
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((job) => (
            <Card key={job.id} className="p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <Link to={`/app/jobs/${job.id}`} className="font-display font-semibold text-base text-[#101828] hover:text-[#4169E1]">
                    {job.title}
                  </Link>
                  <StatusText label={job.status} tone={job.status === 'active' ? 'success' : 'neutral'} />
                </div>
                <p className="text-xs text-[#667085] mt-1">
                  {job.department} · {job.employmentType} · {job.location}
                </p>
                <div className="mt-4 grid grid-cols-3 gap-2 pt-4 border-t border-[#E6EAF0] text-xs">
                  <div>
                    <span className="text-[#667085] block">Applicants</span>
                    <span className="font-mono font-semibold tabular-nums text-[#101828]">{job.candidateCount}</span>
                  </div>
                  <div>
                    <span className="text-[#667085] block">Screened</span>
                    <span className="font-mono font-semibold tabular-nums text-[#101828]">{job.screenedCount}</span>
                  </div>
                  <div>
                    <span className="text-[#667085] block">Shortlisted</span>
                    <span className="font-mono font-semibold tabular-nums text-[#15966A]">{job.shortlistedCount}</span>
                  </div>
                </div>
              </div>
              <div className="mt-5 flex items-center justify-between gap-2">
                <Link to={`/app/jobs/${job.id}/upload`} className="text-xs font-medium text-[#4169E1] hover:underline">
                  Upload resumes
                </Link>
                <Link to={`/app/jobs/${job.id}/screening`} className="text-xs font-medium text-[#101828] hover:text-[#4169E1]">
                  View screening →
                </Link>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm min-w-[780px]">
              <thead className="bg-[#F8FAFC] border-b border-[#E6EAF0] text-xs font-semibold text-[#667085]">
                <tr>
                  <th className="py-3 px-6">Job title</th>
                  <th className="py-3 px-4">Type & Location</th>
                  <th className="py-3 px-4">Candidates</th>
                  <th className="py-3 px-4">Shortlisted</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Updated</th>
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6EAF0]">
                {filtered.map((job) => (
                  <tr key={job.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3.5 px-6">
                      <Link to={`/app/jobs/${job.id}`} className="font-medium text-[#101828] hover:text-[#4169E1]">
                        {job.title}
                      </Link>
                      <div className="text-xs text-[#667085]">
                        {job.department} · {job.seniority}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#667085]">
                      {job.employmentType} · {job.workArrangement} · {job.location}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs tabular-nums">{job.candidateCount}</td>
                    <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-[#15966A]">{job.shortlistedCount}</td>
                    <td className="py-3.5 px-4">
                      <StatusText label={job.status.charAt(0).toUpperCase() + job.status.slice(1)} tone={job.status === 'active' ? 'success' : 'neutral'} />
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#667085] whitespace-nowrap">{formatDate(job.updatedAt)}</td>
                    <td className="py-3.5 px-6 text-right">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          to={`/app/jobs/${job.id}/screening`}
                          className="text-xs font-medium text-[#4169E1] hover:underline mr-2"
                        >
                          Screening
                        </Link>
                        <button
                          type="button"
                          onClick={() => handleDuplicate(job.id)}
                          aria-label={`Duplicate ${job.title}`}
                          className="p-1.5 rounded-md text-[#667085] hover:text-[#101828] hover:bg-[#EEF2F7]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(job)}
                          aria-label={`Delete ${job.title}`}
                          className="p-1.5 rounded-md text-[#667085] hover:text-[#D94B55] hover:bg-[#FEF2F2]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete job opening?"
        description={`This removes "${deleteTarget?.title}" and its associated screening links from this workspace. This action cannot be undone.`}
        confirmLabel="Delete job"
        danger
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </AppLayout>
  );
}

// Multi-step Job Creation Wizard with live Gemini JD Criteria Extraction
export function CreateJobPage() {
  const { apiFetch, toast } = useAuth();
  const navigate = useNavigate();

  const [step, setStep] = useState(1);
  const [title, setTitle] = useState('');
  const [department, setDepartment] = useState('Engineering');
  const [employmentType, setEmploymentType] = useState('Full-time');
  const [workArrangement, setWorkArrangement] = useState('Hybrid');
  const [location, setLocation] = useState('Austin, TX / Remote');
  const [seniority, setSeniority] = useState('Senior');
  const [experienceRange, setExperienceRange] = useState('5+ years');
  const [salaryRange, setSalaryRange] = useState('');
  const [benefits, setBenefits] = useState('');
  const [description, setDescription] = useState('');
  const [responsibilities, setResponsibilities] = useState('');
  const [requiredSkillsText, setRequiredSkillsText] = useState('');
  const [preferredSkillsText, setPreferredSkillsText] = useState('');
  const [criteria, setCriteria] = useState<JobCriterion[]>([]);
  const [isDemoTemplate, setIsDemoTemplate] = useState(false);

  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSampleTemplate = async () => {
    try {
      const res = await apiFetch<{
        template: {
          title: string;
          department: string;
          employmentType: string;
          workArrangement: string;
          location: string;
          seniority: string;
          experienceRange: string;
          description: string;
          responsibilities: string;
          requiredSkills: string[];
          preferredSkills: string[];
        };
      }>('/api/synthetic-job-template');
      const t = res.template;
      setTitle(t.title);
      setDepartment(t.department);
      setEmploymentType(t.employmentType);
      setWorkArrangement(t.workArrangement);
      setLocation(t.location);
      setSeniority(t.seniority);
      setExperienceRange(t.experienceRange);
      setDescription(t.description);
      setResponsibilities(t.responsibilities);
      setRequiredSkillsText(t.requiredSkills.join(', '));
      setPreferredSkillsText(t.preferredSkills.join(', '));
      setIsDemoTemplate(true);
      toast('Loaded Backend Engineer sample JD.', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load sample template.', 'error');
    }
  };

  const handleExtractCriteria = async () => {
    if (!title.trim() || description.trim().length < 30) {
      setError('Enter a job title and at least 30 characters of job description before extracting criteria.');
      return;
    }
    setError(null);
    setAnalyzing(true);
    try {
      const res = await apiFetch<{
        criteria: JobCriterion[];
        requiredSkills: string[];
        preferredSkills: string[];
        experienceRange: string | null;
      }>('/api/jobs/analyze-description', {
        method: 'POST',
        body: JSON.stringify({
          title,
          department,
          seniority,
          description,
          responsibilities,
          requiredSkills: requiredSkillsText.split(',').map((s) => s.trim()).filter(Boolean),
          preferredSkills: preferredSkillsText.split(',').map((s) => s.trim()).filter(Boolean),
        }),
      });
      setCriteria(res.criteria);
      if (res.requiredSkills.length) setRequiredSkillsText(res.requiredSkills.join(', '));
      if (res.preferredSkills.length) setPreferredSkillsText(res.preferredSkills.join(', '));
      if (res.experienceRange) setExperienceRange(res.experienceRange);
      setStep(3);
      toast(`Gemini extracted ${res.criteria.length} reviewable hiring criteria.`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Criteria extraction failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const totalWeight = criteria.reduce((s, c) => s + Number(c.weight || 0), 0);

  const handleSave = async () => {
    if (!title.trim() || description.trim().length < 10) {
      setError('Job title and description are required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const finalCriteria = criteria.length > 0 ? normalizeWeightsTo100(criteria) : [];
      const res = await apiFetch<{ job: { id: string } }>('/api/jobs', {
        method: 'POST',
        body: JSON.stringify({
          title,
          department,
          employmentType,
          workArrangement,
          location,
          seniority,
          experienceRange,
          salaryRange,
          benefits,
          description,
          responsibilities,
          requiredSkills: requiredSkillsText.split(',').map((s) => s.trim()).filter(Boolean),
          preferredSkills: preferredSkillsText.split(',').map((s) => s.trim()).filter(Boolean),
          criteria: finalCriteria,
          status: 'active',
          isDemo: isDemoTemplate,
        }),
      });
      toast('Job created! Next, upload resumes to screen.', 'success');
      navigate(`/app/jobs/${res.job.id}/upload`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save job.');
    } finally {
      setSaving(false);
    }
  };

  const addCustomCriterion = () => {
    setCriteria((prev) => [
      ...prev,
      {
        id: `crit_${Date.now()}`,
        name: 'New criterion',
        category: 'required_skill',
        description: '',
        essential: false,
        weight: 10,
      },
    ]);
  };

  const steps = [
    { id: 1, label: 'Basic info' },
    { id: 2, label: 'Job description' },
    { id: 3, label: 'AI criteria' },
    { id: 4, label: 'Weights & save' },
  ];

  return (
    <AppLayout
      title="Create Job"
      breadcrumbs={[{ label: 'Jobs', to: '/app/jobs' }, { label: 'New job' }]}
    >
      <div className="max-w-4xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#101828]">Create new job opening</h1>
            <p className="mt-1 text-sm text-[#667085]">Define your role, extract criteria with Gemini, and set transparent weights.</p>
          </div>
          <Button variant="secondary" size="sm" onClick={loadSampleTemplate}>
            Load Backend Engineer sample JD
          </Button>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-4 gap-2 mb-6">
          {steps.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStep(s.id)}
              className={`text-left px-3 py-2.5 rounded-lg border text-xs font-medium transition-colors ${
                step === s.id
                  ? 'border-[#4169E1] bg-[#EEF2FF] text-[#4169E1]'
                  : step > s.id
                  ? 'border-[#CBD5E1] bg-white text-[#101828]'
                  : 'border-[#E6EAF0] bg-white text-[#667085]'
              }`}
            >
              <span className="font-mono mr-1.5">0{s.id}</span>
              <span>{s.label}</span>
            </button>
          ))}
        </div>

        {error && (
          <div className="mb-5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#D94B55]">
            {error}
          </div>
        )}

        <Card className="p-6 sm:p-8">
          {step === 1 && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label htmlFor="job-title" className="block text-sm font-medium text-[#172033]">Job title</label>
                  <input id="job-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Senior Backend Engineer" className="mt-1.5 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#4169E1]" />
                </div>
                <div>
                  <label htmlFor="job-dept" className="block text-sm font-medium text-[#172033]">Department</label>
                  <input id="job-dept" value={department} onChange={(e) => setDepartment(e.target.value)} className="mt-1.5 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#4169E1]" />
                </div>
                <div>
                  <label htmlFor="job-type" className="block text-sm font-medium text-[#172033]">Employment type</label>
                  <select id="job-type" value={employmentType} onChange={(e) => setEmploymentType(e.target.value)} className="mt-1.5 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2.5 text-sm bg-white focus:outline-none focus:border-[#4169E1]">
                    <option>Full-time</option>
                    <option>Part-time</option>
                    <option>Contract</option>
                    <option>Internship</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="job-arr" className="block text-sm font-medium text-[#172033]">Work arrangement</label>
                  <select id="job-arr" value={workArrangement} onChange={(e) => setWorkArrangement(e.target.value)} className="mt-1.5 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2.5 text-sm bg-white focus:outline-none focus:border-[#4169E1]">
                    <option>Remote</option>
                    <option>Hybrid</option>
                    <option>On-site</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="job-loc" className="block text-sm font-medium text-[#172033]">Location</label>
                  <input id="job-loc" value={location} onChange={(e) => setLocation(e.target.value)} className="mt-1.5 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#4169E1]" />
                </div>
                <div>
                  <label htmlFor="job-sen" className="block text-sm font-medium text-[#172033]">Seniority</label>
                  <select id="job-sen" value={seniority} onChange={(e) => setSeniority(e.target.value)} className="mt-1.5 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2.5 text-sm bg-white focus:outline-none focus:border-[#4169E1]">
                    <option>Entry</option>
                    <option>Junior</option>
                    <option>Mid-level</option>
                    <option>Senior</option>
                    <option>Staff</option>
                    <option>Lead</option>
                    <option>Manager</option>
                    <option>Director</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end pt-4 border-t border-[#E6EAF0]">
                <Button onClick={() => setStep(2)}>
                  <span>Next: Job description</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div>
                <label htmlFor="job-desc" className="block text-sm font-medium text-[#172033]">Full job description</label>
                <textarea id="job-desc" rows={8} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Paste the full job description, required qualifications, and context..." className="mt-1.5 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#4169E1]" />
              </div>
              <div>
                <label htmlFor="job-resp" className="block text-sm font-medium text-[#172033]">Key responsibilities (optional)</label>
                <textarea id="job-resp" rows={4} value={responsibilities} onChange={(e) => setResponsibilities(e.target.value)} className="mt-1.5 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#4169E1]" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="job-req" className="block text-sm font-medium text-[#172033]">Required skills (comma separated)</label>
                  <input id="job-req" value={requiredSkillsText} onChange={(e) => setRequiredSkillsText(e.target.value)} placeholder="Node.js, TypeScript, PostgreSQL" className="mt-1.5 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#4169E1]" />
                </div>
                <div>
                  <label htmlFor="job-pref" className="block text-sm font-medium text-[#172033]">Preferred skills (comma separated)</label>
                  <input id="job-pref" value={preferredSkillsText} onChange={(e) => setPreferredSkillsText(e.target.value)} placeholder="Go, Redis, OpenTelemetry" className="mt-1.5 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#4169E1]" />
                </div>
                <div>
                  <label htmlFor="job-exp" className="block text-sm font-medium text-[#172033]">Experience range</label>
                  <input id="job-exp" value={experienceRange} onChange={(e) => setExperienceRange(e.target.value)} className="mt-1.5 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#4169E1]" />
                </div>
                <div>
                  <label htmlFor="job-salary" className="block text-sm font-medium text-[#172033]">Salary range (optional)</label>
                  <input id="job-salary" value={salaryRange} onChange={(e) => setSalaryRange(e.target.value)} placeholder="Leave blank if undisclosed" className="mt-1.5 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#4169E1]" />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#E6EAF0]">
                <Button variant="secondary" onClick={() => setStep(1)}>Back</Button>
                <Button onClick={handleExtractCriteria} disabled={analyzing}>
                  <Wand2 className="w-4 h-4" />
                  <span>{analyzing ? 'Analyzing with Gemini...' : 'Extract criteria with Gemini'}</span>
                </Button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#101828]">Review extracted job criteria</h2>
                  <p className="text-xs text-[#667085]">Edit, toggle essential status, remove, or add criteria before approving.</p>
                </div>
                <Button variant="secondary" size="sm" onClick={addCustomCriterion}>
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add criterion</span>
                </Button>
              </div>

              {criteria.length === 0 ? (
                <EmptyState
                  title="No criteria extracted yet"
                  description="Go back to Step 2 and run Gemini criteria extraction, or add criteria manually."
                  action={<Button variant="secondary" onClick={() => setStep(2)}>Back to job description</Button>}
                />
              ) : (
                <div className="divide-y divide-[#E6EAF0] border border-[#E6EAF0] rounded-xl">
                  {criteria.map((c, idx) => (
                    <div key={c.id} className="p-4 flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                      <div className="flex-1 space-y-2 w-full">
                        <input
                          value={c.name}
                          onChange={(e) => {
                            const next = [...criteria];
                            next[idx] = { ...c, name: e.target.value };
                            setCriteria(next);
                          }}
                          aria-label={`Criterion ${idx + 1} name`}
                          className="w-full font-medium text-sm text-[#101828] border border-[#E6EAF0] rounded-md px-2.5 py-1.5"
                        />
                        <input
                          value={c.description}
                          onChange={(e) => {
                            const next = [...criteria];
                            next[idx] = { ...c, description: e.target.value };
                            setCriteria(next);
                          }}
                          aria-label={`Criterion ${idx + 1} description`}
                          placeholder="Evidence expectation..."
                          className="w-full text-xs text-[#667085] border border-[#E6EAF0] rounded-md px-2.5 py-1.5"
                        />
                      </div>
                      <label className="flex items-center gap-1.5 text-xs text-[#172033] whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={c.essential}
                          onChange={(e) => {
                            const next = [...criteria];
                            next[idx] = { ...c, essential: e.target.checked };
                            setCriteria(next);
                          }}
                        />
                        Essential
                      </label>
                      <button
                        type="button"
                        onClick={() => setCriteria((prev) => prev.filter((item) => item.id !== c.id))}
                        aria-label={`Remove ${c.name}`}
                        className="p-1.5 text-[#667085] hover:text-[#D94B55]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between pt-4 border-t border-[#E6EAF0]">
                <Button variant="secondary" onClick={() => setStep(2)}>Back</Button>
                <Button onClick={() => setStep(4)}>
                  <span>Next: Configure weights</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#101828]">Scoring weights</h2>
                  <p className="text-xs text-[#667085]">Weights must sum to 100% for deterministic Resume Evidence Match scoring.</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`font-mono text-sm font-semibold tabular-nums ${Math.round(totalWeight) === 100 ? 'text-[#15966A]' : 'text-[#D94B55]'}`}>
                    Total: {Math.round(totalWeight)}%
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setCriteria(normalizeWeightsTo100(criteria))}
                    disabled={criteria.length === 0}
                  >
                    Normalize to 100%
                  </Button>
                </div>
              </div>

              <div className="divide-y divide-[#E6EAF0] border border-[#E6EAF0] rounded-xl">
                {criteria.map((c, idx) => (
                  <div key={c.id} className="p-4 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#101828]">{c.name}</div>
                      <div className="text-xs text-[#667085]">
                        {c.essential ? 'Essential requirement' : 'Preferred / secondary'} · {c.category.replace('_', ' ')}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={c.weight}
                        onChange={(e) => {
                          const next = [...criteria];
                          next[idx] = { ...c, weight: Math.max(0, Math.min(100, Number(e.target.value) || 0)) };
                          setCriteria(next);
                        }}
                        aria-label={`Weight percentage for ${c.name}`}
                        className="w-20 text-right font-mono text-sm border border-[#E6EAF0] rounded-md px-2 py-1.5"
                      />
                      <span className="text-xs text-[#667085]">%</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-[#E6EAF0]">
                <Button variant="secondary" onClick={() => setStep(3)}>Back</Button>
                <Button onClick={handleSave} disabled={saving}>
                  <span>{saving ? 'Saving job...' : 'Save job & upload resumes'}</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>
    </AppLayout>
  );
}

// Job Detail Workspace
export function JobDetailPage() {
  const { jobId } = useParams();
  const { apiFetch, toast } = useAuth();
  const [job, setJob] = useState<{
    id: string;
    title: string;
    department: string;
    employmentType: string;
    workArrangement: string;
    location: string;
    seniority: string;
    status: string;
    description: string;
    responsibilities: string;
    requiredSkills: string[];
    preferredSkills: string[];
    criteria: JobCriterion[];
    createdAt: string;
  } | null>(null);
  const [counts, setCounts] = useState({ total: 0, screened: 0, failed: 0, shortlisted: 0, strongMatch: 0, review: 0, insufficient: 0 });
  const [tab, setTab] = useState<'overview' | 'criteria' | 'description'>('overview');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!jobId) return;
    apiFetch<{ job: typeof job; counts: typeof counts }>(`/api/jobs/${jobId}`)
      .then((res) => {
        setJob(res.job);
        setCounts(res.counts);
      })
      .catch((err) => toast(err instanceof Error ? err.message : 'Job not found.', 'error'))
      .finally(() => setLoading(false));
  }, [jobId, apiFetch, toast]);

  return (
    <AppLayout
      title={job?.title || 'Job'}
      breadcrumbs={[{ label: 'Jobs', to: '/app/jobs' }, { label: job?.title || 'Details' }]}
    >
      {loading || !job ? (
        <SkeletonRows rows={5} />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#101828]">{job.title}</h1>
              <p className="mt-1 text-sm text-[#667085]">
                {job.department} · {job.employmentType} · {job.workArrangement} · {job.location} · {job.seniority}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                to={`/app/job-generator?jobId=${job.id}`}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#E6EAF0] bg-white text-sm font-medium text-[#172033] hover:bg-[#F8FAFC]"
              >
                <Wand2 className="w-4 h-4" />
                <span>Generate job post</span>
              </Link>
              <Link
                to={`/app/jobs/${job.id}/upload`}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#E6EAF0] bg-white text-sm font-medium text-[#172033] hover:bg-[#F8FAFC]"
              >
                <Upload className="w-4 h-4" />
                <span>Upload resumes</span>
              </Link>
              <Link
                to={`/app/jobs/${job.id}/screening`}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#4169E1] text-white text-sm font-medium hover:bg-[#3358CC]"
              >
                <span>Open screening results</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-white border border-[#E6EAF0] rounded-lg w-fit" role="tablist">
            {(
              [
                { id: 'overview', label: 'Overview' },
                { id: 'criteria', label: `Criteria (${job.criteria.length})` },
                { id: 'description', label: 'Job description' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  tab === t.id ? 'bg-[#101828] text-white' : 'text-[#667085] hover:text-[#101828]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'overview' && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <Card className="p-5">
                <div className="text-xs text-[#667085]">Uploaded resumes</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums">{counts.total}</div>
              </Card>
              <Card className="p-5">
                <div className="text-xs text-[#667085]">Screened</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums">{counts.screened}</div>
                <div className="mt-2">
                  <ProgressBar value={counts.total ? (counts.screened / counts.total) * 100 : 0} tone="blue" />
                </div>
              </Card>
              <Card className="p-5">
                <div className="text-xs text-[#667085]">Strong potential matches</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#15966A]">{counts.strongMatch}</div>
              </Card>
              <Card className="p-5">
                <div className="text-xs text-[#667085]">Shortlisted</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#4169E1]">{counts.shortlisted}</div>
              </Card>
            </div>
          )}

          {tab === 'criteria' && (
            <Card className="overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F8FAFC] border-b border-[#E6EAF0] text-xs font-semibold text-[#667085]">
                  <tr>
                    <th className="py-3 px-6">Criterion</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Priority</th>
                    <th className="py-3 px-6 text-right">Weight</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF0]">
                  {job.criteria.map((c) => (
                    <tr key={c.id}>
                      <td className="py-3.5 px-6">
                        <div className="font-medium text-[#101828]">{c.name}</div>
                        <div className="text-xs text-[#667085] mt-0.5">{c.description}</div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#667085]">{c.category.replace('_', ' ')}</td>
                      <td className="py-3.5 px-4">
                        <StatusText label={c.essential ? 'Essential' : 'Preferred'} tone={c.essential ? 'info' : 'neutral'} />
                      </td>
                      <td className="py-3.5 px-6 text-right font-mono text-sm tabular-nums">{c.weight}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}

          {tab === 'description' && (
            <Card className="p-6 space-y-5">
              <div>
                <h2 className="font-display text-base font-semibold text-[#101828]">Description</h2>
                <p className="mt-2 text-sm text-[#172033] whitespace-pre-wrap leading-relaxed">{job.description}</p>
              </div>
              {job.responsibilities && (
                <div>
                  <h2 className="font-display text-base font-semibold text-[#101828]">Responsibilities</h2>
                  <p className="mt-2 text-sm text-[#172033] whitespace-pre-wrap leading-relaxed">{job.responsibilities}</p>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[#E6EAF0] text-sm">
                <div>
                  <div className="text-xs font-semibold text-[#667085]">Required skills</div>
                  <div className="mt-1 text-[#172033]">{job.requiredSkills.join(' · ') || 'None specified'}</div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#667085]">Preferred skills</div>
                  <div className="mt-1 text-[#172033]">{job.preferredSkills.join(' · ') || 'None specified'}</div>
                </div>
              </div>
            </Card>
          )}
        </div>
      )}
    </AppLayout>
  );
}
