import { Suspense, useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Capacitor } from '@capacitor/core';
import {
  Bell,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  FileText,
  FolderKanban,
  FolderLock,
  KeyRound,
  LayoutDashboard,
  Layers,
  Menu,
  MessageSquareText,
  Moon,
  Plus,
  Search,
  Settings,
  Shield,
  Sun,
  UserCircle2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  authApi,
  dailyUpdatesApi,
  notificationsApi,
  profileApi,
  projectsApi,
  usersApi,
  workspaceApi,
} from '../../api/client';
import { useAuthStore } from '../../store/auth.store';
import { resolveIsDark, useUIStore } from '../../store/ui.store';
import { resolveMediaUrl } from '../../lib/api';
import { triggerHaptic } from '../../lib/mobile';
import { cleanupNativePushOnLogout, syncNotificationsToNativeDrawer } from '../../mobile/pushNotifications';
import { Avatar } from '../ui/Avatar';
import { NotificationBellPopup, ProfileMenuPopup } from '../ui/Popups';
import { AssignTaskModal } from '../tasks/AssignTaskModal';
import { TaskDetailDrawer } from '../tasks/TaskDetailDrawer';
import { CreateProjectModal } from '../projects/CreateProjectModal';
import { ChangePasswordModal } from '../auth/ChangePasswordModal';
import { CommandPalette } from './CommandPalette';
import { useRealtimeSync } from '../../lib/realtime';
import type { PersistedNotificationDTO, UserDTO } from '../../types';

export function AppLayout() {
  const user = useAuthStore((s) => s.user);
  const workspace = useAuthStore((s) => s.workspace);
  const setWorkspace = useAuthStore((s) => s.setWorkspace);
  const updateUser = useAuthStore((s) => s.updateUser);
  const clearSession = useAuthStore((s) => s.clearSession);

  const {
    theme,
    toggleTheme,
    mobileSidebarOpen,
    setMobileSidebarOpen,
    openAssignModal,
    openTaskDrawer,
    setNewProjectModalOpen,
  } = useUIStore();

  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const [boardSearch, setBoardSearch] = useState('');
  const [collapsedDepts, setCollapsedDepts] = useState<Record<string, boolean>>({});
  const [expandedProjects, setExpandedProjects] = useState<Record<number, boolean>>({});
  const [projectsSheetOpen, setProjectsSheetOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  useRealtimeSync();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const { data: users = [] } = useQuery({
    queryKey: ['users'],
    queryFn: usersApi.list,
  });

  const { data: projects = [] } = useQuery({
    queryKey: ['projects'],
    queryFn: projectsApi.list,
  });

  const { data: workspaceData } = useQuery({
    queryKey: ['workspace-settings'],
    queryFn: workspaceApi.getSettings,
    staleTime: 5 * 60_000,
  });

  const isNative = Capacitor.isNativePlatform();

  const { data: notifData } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => notificationsApi.list({ limit: 30 }),
    refetchInterval: isNative ? 12_000 : 20_000,
    refetchIntervalInBackground: isNative,
  });

  const { data: dailyStatus } = useQuery({
    queryKey: ['daily-updates-status'],
    queryFn: dailyUpdatesApi.getStatus,
    refetchInterval: isNative ? 15_000 : 30_000,
    refetchIntervalInBackground: isNative,
  });

  const notifications = notifData?.notifications ?? [];
  const unreadNotifCount = notifData?.unreadCount ?? 0;

  // Bridge any newly arrived server notifications (Daily Updates, Replies, Reminders, Task alerts)
  // directly into the Android/iOS system notification drawer with sound & vibration.
  useEffect(() => {
    if (!isNative || !user?.id || !notifData?.notifications?.length) return;
    void syncNotificationsToNativeDrawer(notifData.notifications, user.id);
  }, [isNative, user?.id, notifData]);

  const markReadMutation = useMutation({
    mutationFn: (id: number) => notificationsApi.markRead(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const handleOpenNotification = (notif: PersistedNotificationDTO) => {
    if (!notif.isRead) markReadMutation.mutate(notif.id);
    const taskId = notif.data?.taskId ? Number(notif.data.taskId) : null;
    if (taskId && Number.isInteger(taskId)) {
      openTaskDrawer(taskId);
      return;
    }
    const route = notif.data?.route;
    if (route) {
      navigate(route);
      return;
    }
    navigate('/notifications');
  };

  const activeWorkspace = workspaceData ?? workspace;
  useEffect(() => {
    if (workspaceData && workspaceData.updatedAt !== workspace.updatedAt) {
      setWorkspace(workspaceData);
    }
  }, [workspaceData, workspace.updatedAt, setWorkspace]);

  const themePrefMutation = useMutation({
    mutationFn: (nextTheme: 'light' | 'dark') => profileApi.updatePreferences({ theme: nextTheme }),
    onSuccess: ({ user: updated }) => updateUser(updated),
  });

  const handleToggleTheme = () => {
    const next = resolveIsDark(theme) ? 'light' : 'dark';
    toggleTheme();
    themePrefMutation.mutate(next);
  };

  const groupedUsers = useMemo(() => {
    const query = boardSearch.trim().toLowerCase();
    const active = users.filter((u) => {
      if (!u.isActive) return false;
      if (!query) return true;
      return (
        u.name.toLowerCase().includes(query) ||
        (u.department ?? '').toLowerCase().includes(query) ||
        (u.designation ?? '').toLowerCase().includes(query)
      );
    });
    const groups = new Map<string, UserDTO[]>();
    for (const u of active) {
      const dept = u.department || 'General';
      const list = groups.get(dept) ?? [];
      list.push(u);
      groups.set(dept, list);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [users, boardSearch]);

  const handleLogout = async () => {
    try {
      await cleanupNativePushOnLogout();
      await authApi.logout();
    } catch {
      // clear locally regardless
    }
    clearSession();
    queryClient.clear();
    navigate('/login', { replace: true });
  };

  const toggleDept = (dept: string) => {
    setCollapsedDepts((prev) => ({ ...prev, [dept]: !prev[dept] }));
  };

  const isDark = resolveIsDark(theme);

  const mobilePageTitle = useMemo(() => {
    const p = location.pathname;
    if (p === '/') return 'Dashboard';
    if (p.startsWith('/team')) return 'Team Board';
    if (p.startsWith('/boards/')) return 'Member Board';
    if (p.startsWith('/projects/')) return 'Project Space';
    if (p.startsWith('/daily-updates')) return 'Daily Updates';
    if (p.startsWith('/team-chat')) return 'Team Chat';
    if (p.startsWith('/notifications')) return 'Alerts';
    if (p.startsWith('/settings')) return 'Settings';
    if (p.startsWith('/admin')) return 'Admin Panel';
    if (p.startsWith('/secret-space')) return 'Secret Space';
    return activeWorkspace.workspaceName;
  }, [location.pathname, activeWorkspace.workspaceName]);

  const updatesBadgeCount =
    user?.role === 'ADMIN'
      ? dailyStatus?.pendingTodayCount ?? 0
      : dailyStatus && !dailyStatus.submittedToday
        ? 1
        : 0;
  const chatBadgeCount = dailyStatus?.unreadCount ?? 0;

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
      isActive
        ? 'bg-indigo-50 text-indigo-700 font-semibold dark:bg-indigo-950/70 dark:text-indigo-200'
        : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white'
    }`;

  const sidebarContent = (
    <div className="glass-sidebar flex h-full flex-col">
      {/* Dynamic Workspace Brand */}
      <div className="flex h-14 items-center justify-between border-b border-slate-200/80 px-4 dark:border-slate-800">
        <div className="flex min-w-0 items-center gap-2.5">
          {activeWorkspace.logoUrl ? (
            <img
              src={resolveMediaUrl(activeWorkspace.logoUrl) ?? ''}
              alt={activeWorkspace.workspaceName}
              className="h-8 w-8 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5 dark:border-slate-700 dark:bg-slate-950"
            />
          ) : (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
              <Layers className="h-4 w-4" />
            </div>
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight text-slate-900 dark:text-white">
              {activeWorkspace.workspaceName}
            </p>
            <p className="text-[10px] font-medium text-slate-400">Team Workspace</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileSidebarOpen(false)}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Quick Assign Button */}
      <div className="p-3">
        <button
          type="button"
          onClick={() => {
            setMobileSidebarOpen(false);
            openAssignModal();
          }}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-500"
        >
          <Plus className="h-3.5 w-3.5" />
          Assign Task
        </button>
      </div>

      {/* Scrollable Navigation */}
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        <div className="space-y-0.5">
          <NavLink to="/" end onClick={() => setMobileSidebarOpen(false)} className={navLinkClass}>
            <LayoutDashboard className="h-4 w-4 shrink-0" />
            Dashboard
          </NavLink>
          <NavLink to="/team" onClick={() => setMobileSidebarOpen(false)} className={navLinkClass}>
            <Users className="h-4 w-4 shrink-0" />
            Team Board
          </NavLink>
          {user && (
            <NavLink to={`/boards/${user.id}`} onClick={() => setMobileSidebarOpen(false)} className={navLinkClass}>
              <Avatar name={user.name} color={user.avatarColor} avatarUrl={user.avatarUrl} size="xs" />
              <span className="truncate">My Board</span>
            </NavLink>
          )}
          <NavLink to="/daily-updates" onClick={() => setMobileSidebarOpen(false)} className={navLinkClass}>
            <ClipboardList className="h-4 w-4 shrink-0" />
            <span className="flex-1 truncate">Daily Updates</span>
            {updatesBadgeCount > 0 && (
              <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {updatesBadgeCount}
              </span>
            )}
          </NavLink>
          <NavLink to="/team-chat" onClick={() => setMobileSidebarOpen(false)} className={navLinkClass}>
            <MessageSquareText className="h-4 w-4 shrink-0" />
            <span className="flex-1 truncate">Team Chat</span>
            {chatBadgeCount > 0 && (
              <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {chatBadgeCount}
              </span>
            )}
          </NavLink>
          <NavLink to="/notifications" onClick={() => setMobileSidebarOpen(false)} className={navLinkClass}>
            <Bell className="h-4 w-4 shrink-0" />
            <span className="flex-1 truncate">Notifications</span>
            {unreadNotifCount > 0 && (
              <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
              </span>
            )}
          </NavLink>
          <NavLink to="/settings" onClick={() => setMobileSidebarOpen(false)} className={navLinkClass}>
            <Settings className="h-4 w-4 shrink-0" />
            Settings
          </NavLink>
          {user?.role === 'ADMIN' && (
            <>
              <NavLink to="/admin" onClick={() => setMobileSidebarOpen(false)} className={navLinkClass}>
                <Shield className="h-4 w-4 shrink-0 text-amber-500" />
                Admin Panel
              </NavLink>
              <NavLink to="/secret-space" onClick={() => setMobileSidebarOpen(false)} className={navLinkClass}>
                <KeyRound className="h-4 w-4 shrink-0 text-indigo-500" />
                Secret Space
              </NavLink>
            </>
          )}
        </div>

        {/* Private Project Spaces */}
        <div>
          <div className="mb-1.5 flex items-center justify-between px-2">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Project Spaces
            </span>
            <button
              type="button"
              onClick={() => {
                setMobileSidebarOpen(false);
                setNewProjectModalOpen(true);
              }}
              className="rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-300"
              title="New Private Project"
              aria-label="New Private Project"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-0.5">
            {projects.length === 0 ? (
              <button
                type="button"
                onClick={() => setNewProjectModalOpen(true)}
                className="w-full rounded-lg border border-dashed border-slate-200 px-2.5 py-2 text-left text-[11px] text-slate-500 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-800 dark:text-slate-400"
              >
                + Create your first project
              </button>
            ) : (
              projects.map((project) => {
                const isProjectRoute = location.pathname === `/projects/${project.id}`;
                const tabParam = isProjectRoute ? new URLSearchParams(location.search).get('tab') : null;
                const isPlanningRoute = tabParam === 'sheets';
                const isFinanceRoute = tabParam === 'finance';
                const canViewFinance = user?.role === 'ADMIN' || project.myRole === 'OWNER';
                const isExpanded =
                  expandedProjects[project.id] !== undefined
                    ? expandedProjects[project.id]
                    : isProjectRoute || projects.length <= 3;
                return (
                  <div key={project.id} className="space-y-0.5">
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        aria-label={isExpanded ? `Collapse ${project.name}` : `Expand ${project.name}`}
                        onClick={() =>
                          setExpandedProjects((prev) => ({ ...prev, [project.id]: !isExpanded }))
                        }
                        className="flex h-7 w-5 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                      </button>
                      <NavLink
                        to={`/projects/${project.id}`}
                        onClick={() => setMobileSidebarOpen(false)}
                        className={() => `min-w-0 flex-1 ${navLinkClass({ isActive: isProjectRoute && !isPlanningRoute && !isFinanceRoute })}`}
                      >
                        <FolderLock className="h-3.5 w-3.5 shrink-0 opacity-75" />
                        <span className="flex-1 truncate">{project.name}</span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {project.taskCount}
                        </span>
                      </NavLink>
                    </div>
                    {isExpanded && (
                      <>
                        <NavLink
                          to={`/projects/${project.id}?tab=sheets`}
                          onClick={() => setMobileSidebarOpen(false)}
                          className={() =>
                            `ml-5 flex items-center gap-2 rounded-lg border-l border-slate-200/80 py-1.5 pr-2.5 pl-3 text-xs font-medium transition dark:border-slate-800 ${
                              isPlanningRoute
                                ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200'
                                : 'text-slate-500 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-white'
                            }`
                          }
                        >
                          <FileText className="h-3.5 w-3.5 shrink-0 opacity-75" />
                          <span className="flex-1 truncate">Planning</span>
                          {(project.sheetCount ?? 0) > 0 && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {project.sheetCount}
                            </span>
                          )}
                        </NavLink>
                        {canViewFinance && (
                          <NavLink
                            to={`/projects/${project.id}?tab=finance`}
                            onClick={() => setMobileSidebarOpen(false)}
                            className={() =>
                              `ml-5 flex items-center gap-2 rounded-lg border-l border-slate-200/80 py-1.5 pr-2.5 pl-3 text-xs font-medium transition dark:border-slate-800 ${
                                isFinanceRoute
                                  ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200'
                                  : 'text-slate-500 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-white'
                              }`
                            }
                          >
                            <Wallet className="h-3.5 w-3.5 shrink-0 opacity-75" />
                            <span className="flex-1 truncate">Finance</span>
                          </NavLink>
                        )}
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Team Member Boards grouped by Department */}
        <div>
          <div className="mb-1.5 flex items-center justify-between px-2">
            <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Member Boards ({users.filter((u) => u.isActive).length})
            </span>
          </div>

          <div className="relative mb-2 px-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3 w-3 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={boardSearch}
              onChange={(e) => setBoardSearch(e.target.value)}
              placeholder="Filter team..."
              className="glass-input h-7 w-full pr-2 pl-7 text-[11px]"
            />
          </div>

          <div className="space-y-2">
            {groupedUsers.map(([dept, deptUsers]) => {
              const collapsed = Boolean(collapsedDepts[dept]);
              return (
                <div key={dept}>
                  <button
                    type="button"
                    onClick={() => toggleDept(dept)}
                    className="flex w-full items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  >
                    {collapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                    <span className="truncate">{dept}</span>
                    <span className="ml-auto text-[10px] font-normal opacity-75">{deptUsers.length}</span>
                  </button>
                  {!collapsed && (
                    <div className="mt-0.5 space-y-0.5 pl-1">
                      {deptUsers.map((member) => (
                        <NavLink
                          key={member.id}
                          to={`/boards/${member.id}`}
                          onClick={() => setMobileSidebarOpen(false)}
                          className={navLinkClass}
                        >
                          <Avatar name={member.name} color={member.avatarColor} avatarUrl={member.avatarUrl} size="xs" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate leading-4">{member.name}</p>
                            {member.designation && (
                              <p className="truncate text-[10px] leading-3.5 text-slate-400 dark:text-slate-500">
                                {member.designation}
                              </p>
                            )}
                          </div>
                        </NavLink>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </nav>

      {/* Bottom-Left Profile Card with Floating ProfileMenuPopup */}
      {user && (
        <div className="border-t border-slate-200/80 p-2.5 dark:border-slate-800">
          <ProfileMenuPopup
            user={user}
            isDark={isDark}
            onOpenSettings={() => {
              setMobileSidebarOpen(false);
              navigate('/settings');
            }}
            onToggleTheme={handleToggleTheme}
            onLogout={handleLogout}
          />
        </div>
      )}
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 dark:bg-slate-950">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 lg:block">{sidebarContent}</aside>

      {/* Mobile sidebar drawer */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-slate-950/40 backdrop-blur-xs lg:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileSidebarOpen(false);
          }}
        >
          <aside className="pt-safe pb-safe w-72 max-w-[85vw]">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Content Area + Top Header */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="pt-safe flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 bg-white/95 px-3 backdrop-blur-md sm:px-6 dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 lg:hidden">
              {activeWorkspace.logoUrl ? (
                <img
                  src={resolveMediaUrl(activeWorkspace.logoUrl) ?? ''}
                  alt={activeWorkspace.workspaceName}
                  className="h-7 w-7 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5 dark:border-slate-700"
                />
              ) : (
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
                  <Layers className="h-3.5 w-3.5" />
                </span>
              )}
              <span className="truncate text-sm font-bold text-slate-900 dark:text-white">{mobilePageTitle}</span>
            </div>
            <p className="hidden text-xs font-medium text-slate-500 lg:block dark:text-slate-400">
              {activeWorkspace.workspaceName} · Project Management
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              title="Command Palette (Ctrl+K)"
              aria-label="Open command palette"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 text-xs font-medium text-slate-500 shadow-2xs transition hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Search...</span>
              <kbd className="hidden rounded border border-slate-200 bg-slate-100 px-1 py-0.5 font-sans text-[10px] font-semibold text-slate-500 md:inline dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                Ctrl K
              </kbd>
            </button>

            <button
              type="button"
              onClick={handleToggleTheme}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200/80 bg-white text-slate-600 shadow-2xs transition hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label="Toggle theme"
            >
              {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-slate-600" />}
            </button>

            <NotificationBellPopup
              notifications={notifications}
              unreadCount={unreadNotifCount}
              onSelectNotification={handleOpenNotification}
              onMarkAllRead={() => markAllReadMutation.mutate()}
              onViewAll={() => navigate('/notifications')}
            />

            <button
              type="button"
              onClick={() => openAssignModal()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-500 sm:px-3"
              aria-label="Assign Task"
            >
              <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span className="hidden sm:inline">Assign Task</span>
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-3 pb-24 sm:p-6 sm:pb-24 lg:pb-6">
          <div className="mx-auto max-w-[1520px]">
            <Suspense fallback={<div role="status" className="glass-panel p-8 text-center text-sm text-slate-500">Loading page…</div>}>
              <Outlet />
            </Suspense>
          </div>
        </main>

        {/* Native-App Sticky Mobile Bottom Tab Bar (< 1024px) */}
        <nav
          aria-label="Mobile Navigation"
          className="pb-safe fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200/90 bg-white/95 backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-slate-900/95"
        >
          <NavLink
            to="/team"
            onClick={() => triggerHaptic()}
            className={({ isActive }) =>
              `flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-0.5 px-0.5 text-[10px] font-semibold transition ${
                isActive || location.pathname.startsWith('/boards/')
                  ? 'text-indigo-600 dark:text-indigo-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`
            }
          >
            <Users className="h-5 w-5 shrink-0" />
            <span className="max-w-full truncate">Boards</span>
          </NavLink>

          <button
            type="button"
            onClick={() => {
              triggerHaptic();
              setProjectsSheetOpen(true);
            }}
            className={`flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-0.5 px-0.5 text-[10px] font-semibold transition ${
              location.pathname.startsWith('/projects/')
                ? 'text-indigo-600 dark:text-indigo-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <FolderKanban className="h-5 w-5 shrink-0" />
            <span className="max-w-full truncate">Projects</span>
          </button>

          <NavLink
            to="/daily-updates"
            onClick={() => triggerHaptic()}
            className={({ isActive }) =>
              `relative flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-0.5 px-0.5 text-[10px] font-semibold transition ${
                isActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400'
              }`
            }
          >
            <span className="relative">
              <ClipboardList className="h-5 w-5 shrink-0" />
              {updatesBadgeCount > 0 && (
                <span className="absolute -top-1 -right-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-indigo-600 px-1 text-[9px] font-bold text-white">
                  {updatesBadgeCount}
                </span>
              )}
            </span>
            <span className="max-w-full truncate">Updates</span>
          </NavLink>

          <NavLink
            to="/team-chat"
            onClick={() => triggerHaptic()}
            className={({ isActive }) =>
              `relative flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-0.5 px-0.5 text-[10px] font-semibold transition ${
                isActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400'
              }`
            }
          >
            <span className="relative">
              <MessageSquareText className="h-5 w-5 shrink-0" />
              {chatBadgeCount > 0 && (
                <span className="absolute -top-1 -right-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-indigo-600 px-1 text-[9px] font-bold text-white">
                  {chatBadgeCount > 9 ? '9+' : chatBadgeCount}
                </span>
              )}
            </span>
            <span className="max-w-full truncate">Chat</span>
          </NavLink>

          <NavLink
            to="/settings"
            onClick={() => triggerHaptic()}
            className={({ isActive }) =>
              `flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-0.5 px-0.5 text-[10px] font-semibold transition ${
                isActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400'
              }`
            }
          >
            <UserCircle2 className="h-5 w-5 shrink-0" />
            <span className="max-w-full truncate">Profile</span>
          </NavLink>
        </nav>
      </div>

      {/* Mobile Projects Bottom Sheet */}
      {projectsSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 backdrop-blur-xs lg:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setProjectsSheetOpen(false);
          }}
        >
          <div className="glass-modal animate-sheet pb-safe flex max-h-[80vh] w-full flex-col overflow-hidden rounded-t-2xl">
            <div className="flex justify-center pt-2.5 pb-1">
              <span className="h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Private Project Spaces</h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setProjectsSheetOpen(false);
                    setNewProjectModalOpen(true);
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 text-xs font-semibold text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New
                </button>
                <button
                  type="button"
                  onClick={() => setProjectsSheetOpen(false)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="space-y-1 overflow-y-auto p-3">
              {projects.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">No project spaces yet.</p>
              ) : (
                projects.map((p) => (
                  <div
                    key={p.id}
                    className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl px-2 py-1.5 transition hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setProjectsSheetOpen(false);
                        navigate(`/projects/${p.id}`);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 px-1 py-1 text-left"
                    >
                      <FolderLock className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <span className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">{p.name}</span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {p.taskCount}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProjectsSheetOpen(false);
                        navigate(`/projects/${p.id}?tab=sheets`);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-200"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Planning
                    </button>
                    {(user?.role === 'ADMIN' || p.myRole === 'OWNER') && (
                      <button
                        type="button"
                        onClick={() => {
                          setProjectsSheetOpen(false);
                          navigate(`/projects/${p.id}?tab=finance`);
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-200"
                      >
                        <Wallet className="h-3.5 w-3.5" />
                        Finance
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Global Overlays */}
      <AssignTaskModal />
      <TaskDetailDrawer />
      <CreateProjectModal />
      <ChangePasswordModal />
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </div>
  );
}
