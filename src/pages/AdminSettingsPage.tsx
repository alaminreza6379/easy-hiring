import React, { useEffect, useState } from 'react';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { AppLayout } from '../components/layout/AppLayout';
import { Button, Card, ConfirmDialog, formatDateTime, StatusText } from '../components/common/Ui';
import { useAuth } from '../context/AuthContext';
import { hasPermission, ROLE_LABELS, ROLE_PERMISSIONS, WORKSPACE_ROLES } from '../lib/constants';
import type { PlatformRecord } from '../lib/platforms';

type SettingsTab =
  | 'workspace'
  | 'team'
  | 'roles'
  | 'ai'
  | 'platforms'
  | 'data'
  | 'audit';

export function AdminSettingsPage() {
  const { apiFetch, activeWorkspace, refreshSession, toast } = useAuth();
  const [tab, setTab] = useState<SettingsTab>('workspace');
  const role = activeWorkspace?.role ?? 'REVIEWER';

  // Workspace profile
  const [wsName, setWsName] = useState('');
  const [wsCountry, setWsCountry] = useState('');
  const [wsType, setWsType] = useState('');
  const [wsWebsite, setWsWebsite] = useState('');
  const [wsIndustry, setWsIndustry] = useState('');
  const [retentionDays, setRetentionDays] = useState(180);
  const [strongThreshold, setStrongThreshold] = useState(75);
  const [reviewThreshold, setReviewThreshold] = useState(50);
  const [questionCount, setQuestionCount] = useState(6);

  // Team & invitations
  const [members, setMembers] = useState<
    { id: string; fullName: string | null; email: string; role: string; status: string; lastActiveAt: string }[]
  >([]);
  const [invitations, setInvitations] = useState<
    { id: string; invitedEmail: string; role: string; expiresAt: string; acceptedAt: string | null }[]
  >([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('RECRUITER');
  const [generatedInviteUrl, setGeneratedInviteUrl] = useState<string | null>(null);

  // Platforms
  const [platforms, setPlatforms] = useState<PlatformRecord[]>([]);
  const [newPlatformName, setNewPlatformName] = useState('');
  const [newPlatformUrl, setNewPlatformUrl] = useState('');

  // Usage & Audit
  const [usage, setUsage] = useState<{
    modelConfigured: string;
    screeningRuns: number;
    evaluationsCompleted: number;
    jobAdsGenerated: number;
    failedAnalyses: number;
    storedResumes: number;
    storedBytes: number;
  } | null>(null);
  const [auditLogs, setAuditLogs] = useState<
    { id: string; eventType: string; resourceType: string; createdAt: string; actorName: string | null; actorEmail: string | null }[]
  >([]);
  const [resetOpen, setResetOpen] = useState(false);

  useEffect(() => {
    if (!activeWorkspace) return;
    setWsName(activeWorkspace.name);
    setWsCountry(activeWorkspace.country);
    setWsType(activeWorkspace.organizationType);
    setWsWebsite(activeWorkspace.website || '');
    setWsIndustry(activeWorkspace.industry || '');
    setRetentionDays(activeWorkspace.settings?.retentionDays ?? 180);
    setStrongThreshold(activeWorkspace.settings?.strongMatchThreshold ?? 75);
    setReviewThreshold(activeWorkspace.settings?.reviewMatchThreshold ?? 50);
    setQuestionCount(activeWorkspace.settings?.interviewQuestionCount ?? 6);
  }, [activeWorkspace]);

  const loadTabData = async (current: SettingsTab) => {
    if (!activeWorkspace) return;
    try {
      if (current === 'team') {
        const m = await apiFetch<{ members: typeof members }>('/api/admin/members');
        setMembers(m.members || []);
        if (hasPermission(role, 'canManageTeam')) {
          const inv = await apiFetch<{ invitations: typeof invitations }>('/api/admin/invitations');
          setInvitations(inv.invitations || []);
        }
      } else if (current === 'platforms') {
        const p = await apiFetch<{ platforms: PlatformRecord[] }>('/api/platforms');
        setPlatforms(p.platforms || []);
      } else if (current === 'ai' || current === 'data') {
        const u = await apiFetch<NonNullable<typeof usage>>('/api/admin/usage');
        setUsage(u);
      } else if (current === 'audit' && hasPermission(role, 'canViewAuditLogs')) {
        const l = await apiFetch<{ logs: typeof auditLogs }>('/api/admin/audit-logs');
        setAuditLogs(l.logs || []);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load settings.', 'error');
    }
  };

  useEffect(() => {
    void loadTabData(tab);
  }, [tab, activeWorkspace?.workspaceId]);

  const saveWorkspaceSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace) return;
    try {
      await apiFetch(`/api/workspaces/${activeWorkspace.workspaceId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: wsName,
          country: wsCountry,
          organizationType: wsType,
          website: wsWebsite || null,
          industry: wsIndustry || null,
          settings: {
            retentionDays,
            strongMatchThreshold: strongThreshold,
            reviewMatchThreshold: reviewThreshold,
            interviewQuestionCount: questionCount,
          },
        }),
      });
      await refreshSession();
      toast('Workspace settings saved.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save settings.', 'error');
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ inviteUrl: string }>('/api/admin/invitations', {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });
      setGeneratedInviteUrl(res.inviteUrl);
      setInviteEmail('');
      toast('Single-use invitation link generated.', 'success');
      await loadTabData('team');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to create invitation.', 'error');
    }
  };

  const handleAddPlatform = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/platforms', {
        method: 'POST',
        body: JSON.stringify({ name: newPlatformName, officialUrl: newPlatformUrl }),
      });
      setNewPlatformName('');
      setNewPlatformUrl('');
      toast('Added publishing platform to directory.', 'success');
      await loadTabData('platforms');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Invalid platform details.', 'error');
    }
  };

  const handleResetDemo = async () => {
    try {
      const res = await apiFetch<{ removedCandidates: number }>('/api/admin/reset-demo', {
        method: 'POST',
      });
      setResetOpen(false);
      toast(`Removed ${res.removedCandidates} synthetic demo candidate record(s).`, 'success');
      await loadTabData('data');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Reset failed.', 'error');
    }
  };

  const navItems: { id: SettingsTab; label: string; group: string }[] = [
    { id: 'workspace', label: 'Workspace Profile', group: 'General' },
    { id: 'team', label: 'Team & Invitations', group: 'Access' },
    { id: 'roles', label: 'Roles & Permissions', group: 'Access' },
    { id: 'platforms', label: 'Platform Directory', group: 'Recruitment' },
    { id: 'ai', label: 'AI & Screening Defaults', group: 'Configuration' },
    { id: 'data', label: 'Data & Retention', group: 'Data' },
    { id: 'audit', label: 'Audit Logs', group: 'Security' },
  ];

  return (
    <AppLayout title="Workspace Settings" breadcrumbs={[{ label: 'Administration' }, { label: 'Settings' }]}>
      <div className="mb-6">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#101828]">Workspace administration</h1>
        <p className="mt-1 text-sm text-[#667085]">Manage organization details, team permissions, screening defaults, retention, and audit trails.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <Card className="lg:col-span-3 p-3 space-y-1">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                tab === item.id ? 'bg-[#EEF2FF] text-[#4169E1]' : 'text-[#667085] hover:bg-[#F5F7FB] hover:text-[#101828]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </Card>

        <div className="lg:col-span-9 space-y-6">
          {tab === 'workspace' && (
            <Card className="p-6">
              <h2 className="font-display text-lg font-semibold text-[#101828] mb-5">Workspace profile</h2>
              <form onSubmit={saveWorkspaceSettings} className="space-y-4 max-w-xl">
                <div>
                  <label htmlFor="ws-name" className="block text-sm font-medium text-[#172033]">Organization name</label>
                  <input id="ws-name" value={wsName} onChange={(e) => setWsName(e.target.value)} className="mt-1 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2 text-sm" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="ws-type" className="block text-sm font-medium text-[#172033]">Organization type</label>
                    <input id="ws-type" value={wsType} onChange={(e) => setWsType(e.target.value)} className="mt-1 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2 text-sm" />
                  </div>
                  <div>
                    <label htmlFor="ws-country" className="block text-sm font-medium text-[#172033]">Country</label>
                    <input id="ws-country" value={wsCountry} onChange={(e) => setWsCountry(e.target.value)} className="mt-1 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2 text-sm" />
                  </div>
                  <div>
                    <label htmlFor="ws-industry" className="block text-sm font-medium text-[#172033]">Industry</label>
                    <input id="ws-industry" value={wsIndustry} onChange={(e) => setWsIndustry(e.target.value)} className="mt-1 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2 text-sm" />
                  </div>
                  <div>
                    <label htmlFor="ws-site" className="block text-sm font-medium text-[#172033]">Website</label>
                    <input id="ws-site" value={wsWebsite} onChange={(e) => setWsWebsite(e.target.value)} placeholder="https://" className="mt-1 w-full rounded-lg border border-[#E6EAF0] px-3.5 py-2 text-sm" />
                  </div>
                </div>
                <div className="pt-2">
                  <Button type="submit" disabled={!hasPermission(role, 'canManageWorkspace')}>
                    Save changes
                  </Button>
                </div>
              </form>
            </Card>
          )}

          {tab === 'team' && (
            <div className="space-y-6">
              <Card className="p-6">
                <h2 className="font-display text-lg font-semibold text-[#101828] mb-4">Team members</h2>
                <div className="divide-y divide-[#E6EAF0]">
                  {members.map((m) => (
                    <div key={m.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                      <div>
                        <div className="font-medium text-[#101828]">{m.fullName || m.email}</div>
                        <div className="text-xs text-[#667085]">{m.email}</div>
                      </div>
                      <div className="flex items-center gap-3">
                        <StatusText label={ROLE_LABELS[m.role as keyof typeof ROLE_LABELS] || m.role} tone="info" />
                        <StatusText label={m.status} tone={m.status === 'active' ? 'success' : 'danger'} />
                      </div>
                    </div>
                  ))}
                </div>
              </Card>

              {hasPermission(role, 'canManageTeam') && (
                <Card className="p-6 space-y-4">
                  <h2 className="font-display text-lg font-semibold text-[#101828]">Invite member</h2>
                  <p className="text-xs text-[#667085]">
                    Creates an expiring single-use token bound to the invited email address (stored as a SHA-256 hash). Email delivery is not configured, so copy and share the generated URL directly.
                  </p>
                  <form onSubmit={handleInvite} className="flex flex-col sm:flex-row gap-3">
                    <input
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="colleague@company.com"
                      aria-label="Invited email address"
                      className="flex-1 rounded-lg border border-[#E6EAF0] px-3.5 py-2 text-sm"
                    />
                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value)}
                      aria-label="Invited role"
                      className="rounded-lg border border-[#E6EAF0] bg-white px-3 py-2 text-sm"
                    >
                      <option value="ADMIN">HR Administrator</option>
                      <option value="RECRUITER">Recruiter</option>
                      <option value="HIRING_MANAGER">Hiring Manager</option>
                      <option value="REVIEWER">Reviewer</option>
                    </select>
                    <Button type="submit">Create invite link</Button>
                  </form>

                  {generatedInviteUrl && (
                    <div className="rounded-lg bg-[#F8FAFC] border border-[#E6EAF0] p-3 flex items-center justify-between gap-2 text-xs">
                      <code className="truncate text-[#172033]">{generatedInviteUrl}</code>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={async () => {
                          await navigator.clipboard.writeText(generatedInviteUrl);
                          toast('Copied invite link.', 'success');
                        }}
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </Button>
                    </div>
                  )}

                  {invitations.length > 0 && (
                    <div className="pt-3 border-t border-[#E6EAF0] divide-y divide-[#E6EAF0] text-xs">
                      {invitations.map((inv) => (
                        <div key={inv.id} className="py-2 flex items-center justify-between">
                          <span className="text-[#172033]">{inv.invitedEmail} · {inv.role}</span>
                          <span className="text-[#667085]">{inv.acceptedAt ? 'Accepted' : `Expires ${formatDateTime(inv.expiresAt)}`}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              )}
            </div>
          )}

          {tab === 'roles' && (
            <Card className="p-6 overflow-x-auto">
              <h2 className="font-display text-lg font-semibold text-[#101828] mb-4">Roles & permission matrix</h2>
              <table className="w-full text-left text-xs min-w-[600px]">
                <thead className="border-b border-[#E6EAF0] text-[#667085]">
                  <tr>
                    <th className="py-2.5 pr-4">Role</th>
                    <th className="py-2.5 px-3">Manage Jobs</th>
                    <th className="py-2.5 px-3">Run Screening</th>
                    <th className="py-2.5 px-3">Move Pipeline</th>
                    <th className="py-2.5 px-3">Manage Team</th>
                    <th className="py-2.5 px-3">Audit Logs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF0]">
                  {WORKSPACE_ROLES.map((r) => {
                    const p = ROLE_PERMISSIONS[r];
                    return (
                      <tr key={r}>
                        <td className="py-3 pr-4 font-semibold text-[#101828]">{ROLE_LABELS[r]}</td>
                        <td className="py-3 px-3">{p.canManageJobs ? 'Yes' : '—'}</td>
                        <td className="py-3 px-3">{p.canRunScreening ? 'Yes' : '—'}</td>
                        <td className="py-3 px-3">{p.canChangePipeline ? 'Yes' : '—'}</td>
                        <td className="py-3 px-3">{p.canManageTeam ? 'Yes' : '—'}</td>
                        <td className="py-3 px-3">{p.canViewAuditLogs ? 'Yes' : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          )}

          {tab === 'platforms' && (
            <Card className="p-6 space-y-5">
              <h2 className="font-display text-lg font-semibold text-[#101828]">Publishing platform directory</h2>
              <div className="divide-y divide-[#E6EAF0]">
                {platforms.map((p) => (
                  <div key={p.id} className="py-3 flex items-start justify-between gap-3 text-sm">
                    <div>
                      <div className="font-medium text-[#101828]">{p.name}</div>
                      <div className="text-xs text-[#667085]">{p.officialUrl} · Markets: {p.supportedMarkets.join(', ')}</div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/platforms/${p.id}`, { method: 'DELETE' });
                        await loadTabData('platforms');
                      }}
                      aria-label={`Remove ${p.name}`}
                      className="text-[#667085] hover:text-[#D94B55] p-1"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
              {hasPermission(role, 'canManageWorkspace') && (
                <form onSubmit={handleAddPlatform} className="pt-4 border-t border-[#E6EAF0] flex flex-col sm:flex-row gap-3">
                  <input required value={newPlatformName} onChange={(e) => setNewPlatformName(e.target.value)} placeholder="Platform name" className="rounded-lg border border-[#E6EAF0] px-3 py-2 text-sm flex-1" />
                  <input required type="url" value={newPlatformUrl} onChange={(e) => setNewPlatformUrl(e.target.value)} placeholder="https://..." className="rounded-lg border border-[#E6EAF0] px-3 py-2 text-sm flex-1" />
                  <Button type="submit" size="sm">
                    <Plus className="w-4 h-4" />
                    <span>Add</span>
                  </Button>
                </form>
              )}
            </Card>
          )}

          {tab === 'ai' && (
            <Card className="p-6 space-y-5">
              <h2 className="font-display text-lg font-semibold text-[#101828]">AI screening defaults & usage</h2>
              {usage && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 border-b border-[#E6EAF0]">
                  <div><div className="text-xs text-[#667085]">Screening runs</div><div className="font-mono text-xl font-semibold tabular-nums">{usage.screeningRuns}</div></div>
                  <div><div className="text-xs text-[#667085]">Evaluations</div><div className="font-mono text-xl font-semibold tabular-nums">{usage.evaluationsCompleted}</div></div>
                  <div><div className="text-xs text-[#667085]">Job ads generated</div><div className="font-mono text-xl font-semibold tabular-nums">{usage.jobAdsGenerated}</div></div>
                  <div><div className="text-xs text-[#667085]">Failed analyses</div><div className="font-mono text-xl font-semibold tabular-nums text-[#D94B55]">{usage.failedAnalyses}</div></div>
                </div>
              )}
              <form onSubmit={saveWorkspaceSettings} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="ai-strong" className="block text-xs font-medium text-[#172033]">Strong match threshold (%)</label>
                  <input id="ai-strong" type="number" min={50} max={95} value={strongThreshold} onChange={(e) => setStrongThreshold(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-[#E6EAF0] px-3 py-2 text-sm font-mono" />
                </div>
                <div>
                  <label htmlFor="ai-review" className="block text-xs font-medium text-[#172033]">Review threshold (%)</label>
                  <input id="ai-review" type="number" min={20} max={80} value={reviewThreshold} onChange={(e) => setReviewThreshold(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-[#E6EAF0] px-3 py-2 text-sm font-mono" />
                </div>
                <div>
                  <label htmlFor="ai-qs" className="block text-xs font-medium text-[#172033]">Interview questions count</label>
                  <input id="ai-qs" type="number" min={3} max={12} value={questionCount} onChange={(e) => setQuestionCount(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-[#E6EAF0] px-3 py-2 text-sm font-mono" />
                </div>
                <div className="sm:col-span-3">
                  <Button type="submit" size="sm">Save screening defaults</Button>
                </div>
              </form>
            </Card>
          )}

          {tab === 'data' && (
            <Card className="p-6 space-y-5">
              <h2 className="font-display text-lg font-semibold text-[#101828]">Resume storage & retention</h2>
              {usage && (
                <div className="text-sm text-[#667085]">
                  Stored private resumes: <strong className="font-mono text-[#101828] tabular-nums">{usage.storedResumes}</strong> ({(usage.storedBytes / 1024).toFixed(1)} KB)
                </div>
              )}
              <form onSubmit={saveWorkspaceSettings} className="max-w-xs space-y-3">
                <label htmlFor="ret-days" className="block text-sm font-medium text-[#172033]">Retention period (days)</label>
                <input id="ret-days" type="number" min={7} max={3650} value={retentionDays} onChange={(e) => setRetentionDays(Number(e.target.value))} className="w-full rounded-lg border border-[#E6EAF0] px-3 py-2 text-sm font-mono" />
                <Button type="submit" size="sm">Save retention policy</Button>
              </form>
              <div className="pt-5 border-t border-[#E6EAF0]">
                <h3 className="text-sm font-semibold text-[#101828]">Synthetic demo data</h3>
                <p className="text-xs text-[#667085] mt-1">Remove only sample jobs and candidates marked DEMO. Your real uploaded records remain untouched.</p>
                <Button variant="danger" size="sm" className="mt-3" onClick={() => setResetOpen(true)}>
                  Reset demo records
                </Button>
              </div>
            </Card>
          )}

          {tab === 'audit' && (
            <Card className="p-6">
              <h2 className="font-display text-lg font-semibold text-[#101828] mb-4">Audit logs</h2>
              {!hasPermission(role, 'canViewAuditLogs') ? (
                <p className="text-sm text-[#667085]">Only Workspace Owners and HR Administrators can view audit logs.</p>
              ) : auditLogs.length === 0 ? (
                <p className="text-sm text-[#667085]">No audit events recorded yet.</p>
              ) : (
                <div className="divide-y divide-[#E6EAF0] text-sm">
                  {auditLogs.map((l) => (
                    <div key={l.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-medium text-[#101828]">{l.eventType}</span>
                        <span className="text-xs text-[#667085] ml-2">{l.resourceType}</span>
                      </div>
                      <div className="text-xs text-[#667085]">
                        {l.actorName || l.actorEmail || 'System'} · {formatDateTime(l.createdAt)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={resetOpen}
        title="Reset demo records?"
        description="This permanently deletes only synthetic DEMO jobs, candidate profiles, and demo PDFs in this workspace."
        confirmLabel="Reset demo data"
        danger
        onConfirm={handleResetDemo}
        onCancel={() => setResetOpen(false)}
      />
    </AppLayout>
  );
}
