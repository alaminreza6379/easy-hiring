import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  Briefcase,
  Building2,
  ChevronDown,
  ClipboardCheck,
  Code2,
  Compass,
  FileSpreadsheet,
  FileText,
  Inbox,
  KanbanSquare,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareCode,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ScanSearch,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { BrandMark } from '../common/BrandMark';
import { Avatar } from '../common/Ui';
import { useAuth } from '../../context/AuthContext';
import { hasPermission, ROLE_LABELS } from '../../lib/constants';

interface NavGroup {
  label: string;
  items: {
    to: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    visible?: boolean;
  }[];
}

export function AppLayout({
  children,
  title,
  breadcrumbs,
  actions,
}: {
  children: React.ReactNode;
  title?: string;
  breadcrumbs?: { label: string; to?: string }[];
  actions?: React.ReactNode;
}) {
  const { user, workspaces, activeWorkspace, switchWorkspace, signOut } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [wsOpen, setWsOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const role = activeWorkspace?.role ?? 'REVIEWER';

  const groups: NavGroup[] = [
    {
      label: 'Overview',
      items: [
        { to: '/app/dashboard', label: 'Dashboard', icon: LayoutDashboard, visible: true },
        { to: '/company/dashboard', label: 'Company Portal', icon: Building2, visible: true },
      ],
    },
    {
      label: 'Portal & Assessments',
      items: [
        { to: '/company/applications', label: 'Applications', icon: Inbox, visible: true },
        { to: '/company/assessments', label: 'Assessments', icon: ClipboardCheck, visible: true },
        { to: '/company/question-bank', label: 'Question Bank', icon: BookOpen, visible: true },
      ],
    },
    {
      label: 'Recruitment',
      items: [
        { to: '/app/jobs', label: 'Jobs', icon: Briefcase, visible: true },
        { to: '/app/pipeline', label: 'Pipeline', icon: KanbanSquare, visible: true },
        { to: '/app/talent-pool', label: 'Talent Pool', icon: Users, visible: true },
        { to: '/app/screening', label: 'Screening Runs', icon: ScanSearch, visible: true },
        {
          to: '/app/job-generator',
          label: 'Job Generator',
          icon: FileText,
          visible: hasPermission(role, 'canGenerateAds'),
        },
      ],
    },
    {
      label: 'Intelligence',
      items: [
        { to: '/app/talent-intelligence', label: 'Talent Intelligence', icon: Compass, visible: true },
        { to: '/app/code-intelligence', label: 'Code Intelligence', icon: Code2, visible: true },
        { to: '/app/code-understanding', label: 'Code Understanding', icon: MessageSquareCode, visible: true },
        { to: '/app/recruitment-auditor', label: 'Recruitment Auditor', icon: ShieldCheck, visible: true },
      ],
    },
    {
      label: 'Insights',
      items: [
        { to: '/app/analytics', label: 'Analytics', icon: BarChart3, visible: true },
        {
          to: '/app/reports',
          label: 'Reports',
          icon: FileSpreadsheet,
          visible: hasPermission(role, 'canExportReports'),
        },
      ],
    },
    {
      label: 'Administration',
      items: [
        {
          to: '/app/settings',
          label: 'Workspace Settings',
          icon: Settings,
          visible: hasPermission(role, 'canManageWorkspace') || hasPermission(role, 'canManageTeam'),
        },
      ],
    },
  ];

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#101828] text-[#CBD5E1]">
      <div className="h-[68px] px-4 flex items-center justify-between border-b border-[#1E293B]">
        <Link to="/app/dashboard" className="flex items-center gap-2.5 text-white font-display font-bold text-base truncate">
          <BrandMark className="w-6 h-6 shrink-0" dark />
          {!collapsed && <span className="truncate">EasyHiring</span>}
        </Link>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden lg:inline-flex p-1.5 rounded-md text-[#94A3B8] hover:text-white hover:bg-[#1E293B]"
        >
          {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-md text-[#94A3B8] hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {!collapsed && activeWorkspace && (
        <div className="px-3 pt-4 pb-2 relative">
          <button
            type="button"
            onClick={() => setWsOpen((o) => !o)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#16233A] border border-[#24344D] text-left hover:border-[#4169E1] transition-colors"
            aria-expanded={wsOpen}
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">{activeWorkspace.name}</div>
              <div className="text-[11px] text-[#94A3B8] truncate">{ROLE_LABELS[activeWorkspace.role]}</div>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
          </button>

          {wsOpen && (
            <div className="absolute left-3 right-3 mt-1.5 bg-[#16233A] border border-[#24344D] rounded-lg shadow-xl z-30 py-1">
              {workspaces.map((ws) => (
                <button
                  key={ws.workspaceId}
                  type="button"
                  onClick={() => {
                    switchWorkspace(ws.workspaceId);
                    setWsOpen(false);
                  }}
                  className={`w-full px-3 py-2 text-left text-xs hover:bg-[#1E2F4B] flex items-center justify-between ${
                    ws.workspaceId === activeWorkspace.workspaceId ? 'text-white font-semibold' : 'text-[#CBD5E1]'
                  }`}
                >
                  <span className="truncate">{ws.name}</span>
                  <span className="text-[10px] text-[#94A3B8] ml-2 shrink-0">{ws.role}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setWsOpen(false);
                  navigate('/app/settings?tab=workspace');
                }}
                className="w-full px-3 py-2 text-left text-xs text-[#6D8EFF] hover:bg-[#1E2F4B] border-t border-[#24344D] mt-1"
              >
                Manage workspace
              </button>
            </div>
          )}
        </div>
      )}

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6" aria-label="Workspace navigation">
        {groups.map((group) => {
          const visibleItems = group.items.filter((i) => i.visible !== false);
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.label}>
              {!collapsed && (
                <div className="px-3 mb-2 text-[11px] font-semibold tracking-wider text-[#64748B]">
                  {group.label}
                </div>
              )}
              <ul className="space-y-1">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const active =
                    location.pathname === item.to ||
                    (item.to !== '/app/dashboard' && location.pathname.startsWith(item.to + '/'));
                  return (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        onClick={() => setMobileOpen(false)}
                        title={collapsed ? item.label : undefined}
                        className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-[#4169E1] text-white'
                            : 'text-[#CBD5E1] hover:bg-[#16233A] hover:text-white'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-[#1E293B] p-3">
        <button
          type="button"
          onClick={handleSignOut}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-[#CBD5E1] hover:bg-[#16233A] hover:text-white transition-colors"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {!collapsed && <span>Sign out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F7FB] text-[#172033]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-[width] duration-200 ${
          collapsed ? 'w-[72px]' : 'w-[248px]'
        }`}
      >
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-[#101828]/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-[264px] max-w-[85vw] h-full z-10">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-[68px] bg-white border-b border-[#E6EAF0] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-[#667085] hover:bg-[#F5F7FB]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              {breadcrumbs && breadcrumbs.length > 0 ? (
                <nav className="flex items-center gap-1.5 text-sm text-[#667085] truncate" aria-label="Breadcrumb">
                  {breadcrumbs.map((bc, idx) => (
                    <React.Fragment key={bc.label}>
                      {idx > 0 && <span aria-hidden="true">/</span>}
                      {bc.to ? (
                        <Link to={bc.to} className="hover:text-[#101828] whitespace-nowrap">
                          {bc.label}
                        </Link>
                      ) : (
                        <span className="text-[#101828] font-medium truncate">{bc.label}</span>
                      )}
                    </React.Fragment>
                  ))}
                </nav>
              ) : (
                <span className="font-display font-semibold text-[#101828] text-base truncate block">
                  {title || 'EasyHiring'}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {actions}
            {!actions && hasPermission(role, 'canManageJobs') && (
              <Link
                to="/app/jobs/new"
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#4169E1] text-white text-sm font-medium hover:bg-[#3358CC] transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Create job</span>
              </Link>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setProfileOpen((o) => !o)}
                aria-label="Account menu"
                aria-expanded={profileOpen}
                className="flex items-center gap-2 p-1 rounded-full hover:bg-[#F5F7FB] transition-colors"
              >
                <Avatar name={user?.fullName || user?.email} src={user?.avatarUrl} size="sm" />
              </button>
              {profileOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-white border border-[#E6EAF0] rounded-xl shadow-lg py-2 z-40">
                  <div className="px-4 py-2 border-b border-[#E6EAF0]">
                    <div className="text-sm font-semibold text-[#101828] truncate">
                      {user?.fullName || 'Workspace User'}
                    </div>
                    <div className="text-xs text-[#667085] truncate">{user?.email}</div>
                  </div>
                  <Link
                    to="/app/settings"
                    onClick={() => setProfileOpen(false)}
                    className="block px-4 py-2 text-sm text-[#172033] hover:bg-[#F5F7FB]"
                  >
                    Workspace settings
                  </Link>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="w-full text-left px-4 py-2 text-sm text-[#D94B55] hover:bg-[#FEF2F2]"
                  >
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1480px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
