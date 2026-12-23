import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FolderKanban,
  FolderPlus,
  Plus,
  Send,
  Users,
} from 'lucide-react';
import { dashboardApi } from '../api/client';
import { useAuthStore } from '../store/auth.store';
import { useUIStore } from '../store/ui.store';
import { compareTasksDoneFirst, formatActivity, formatDueDate, formatRelativeTime, isOverdue, partitionDoneTasks } from '../lib/format';
import { DueCountdown } from '../components/tasks/DueCountdown';
import { Avatar } from '../components/ui/Avatar';
import { QueryError } from '../components/ui/QueryError';
import { PriorityBadge, ProjectStatusBadge, StatusBadge } from '../components/ui/Badge';

export function DashboardPage() {
  const user = useAuthStore((s) => s.user);
  const [delegatedDoneOpen, setDelegatedDoneOpen] = useState(false);
  const { openAssignModal, setNewProjectModalOpen, openTaskDrawer } = useUIStore();

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['dashboard'],
    queryFn: dashboardApi.get,
  });

  if (isError && !data) {
    return <QueryError title="Unable to load your dashboard" onRetry={() => void refetch()} retrying={isFetching} />;
  }

  if (isLoading || !data) {
    return (
      <div className="space-y-6">
        <div className="glass-panel h-16 w-72 animate-pulse" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="glass-panel h-28 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const { stats, myUpcomingTasks, delegatedTasks, activeProjects, recentActivity } = data;
  const sortedDelegated = [...delegatedTasks].sort(compareTasksDoneFirst);
  const { done: delegatedDone, open: delegatedOpen } = partitionDoneTasks(sortedDelegated);
  const visibleDelegated = delegatedDoneOpen ? sortedDelegated : delegatedOpen;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="glass-panel flex flex-wrap items-center justify-between gap-4 p-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Welcome back, {user?.name.split(' ')[0]}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {[user?.department, user?.designation].filter(Boolean).join(' · ') || 'Team Workspace Overview'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link to="/team" className="glass-btn inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold">
            <Users className="h-3.5 w-3.5" />
            Team Board
          </Link>
          <button
            type="button"
            onClick={() => setNewProjectModalOpen(true)}
            className="glass-btn inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            New Project
          </button>
          <button
            type="button"
            onClick={() => openAssignModal()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/25 hover:from-indigo-500 hover:to-violet-500"
          >
            <Plus className="h-3.5 w-3.5" />
            Assign Task
          </button>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          to={user ? `/boards/${user.id}` : '/'}
          className="glass-panel group p-4 transition hover:border-indigo-400/60 hover:bg-white/75 dark:hover:bg-slate-900/75"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">My Assigned Tasks</span>
            <span className="rounded-xl bg-indigo-500/15 p-2 text-indigo-600 dark:bg-indigo-400/20 dark:text-indigo-300">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{stats.myAssignedTotal}</p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {stats.myAssignedByStatus.PENDING} pending · {stats.myAssignedByStatus.IN_PROGRESS} in progress · {stats.myAssignedByStatus.IN_REVIEW} in review · {stats.myAssignedByStatus.DONE} done
          </p>
        </Link>

        <div className="glass-panel p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Assigned to Others</span>
            <span className="rounded-xl bg-sky-500/15 p-2 text-sky-600 dark:bg-sky-400/20 dark:text-sky-300">
              <Send className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{stats.assignedToOthersCount}</p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Cross-member tasks you created</p>
        </div>

        <Link
          to={user ? `/boards/${user.id}` : '/'}
          className="glass-panel p-4 transition hover:border-rose-400/60 hover:bg-white/75 dark:hover:bg-slate-900/75"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Overdue Tasks</span>
            <span className="rounded-xl bg-rose-500/15 p-2 text-rose-600 dark:bg-rose-400/20 dark:text-rose-300">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <p
            className={`mt-2 text-2xl font-bold ${
              stats.overdueCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'
            }`}
          >
            {stats.overdueCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Past due date &amp; not completed</p>
        </Link>

        <div className="glass-panel p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Active Projects</span>
            <span className="rounded-xl bg-emerald-500/15 p-2 text-emerald-600 dark:bg-emerald-400/20 dark:text-emerald-300">
              <FolderKanban className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{stats.activeProjectsCount}</p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {stats.totalProjectsCount} total accessible space{stats.totalProjectsCount === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {/* Main 2-column content */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* My Upcoming Tasks */}
          <section className="glass-panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/60 px-4 py-3 dark:border-white/10">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">My Open Tasks</h2>
              {user && (
                <Link
                  to={`/boards/${user.id}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-300"
                >
                  Open my board
                  <ArrowRight className="h-3 w-3" />
                </Link>
              )}
            </div>
            <div className="divide-y divide-slate-200/50 dark:divide-white/[0.08]">
              {myUpcomingTasks.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  All caught up! No open tasks assigned to you.
                </p>
              ) : (
                myUpcomingTasks.map((task) => {
                  const overdue = isOverdue(task.dueDate, task.status);
                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => openTaskDrawer(task.id)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-white/50 dark:hover:bg-white/[0.05]"
                    >
                      <div className="min-w-0 flex-1">
                        <p
                          className={`truncate text-xs font-semibold ${
                            task.status === 'DONE'
                              ? 'text-slate-500 line-through decoration-2 decoration-slate-500 dark:text-slate-400'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {task.title}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          {task.createdBy && <span>By {task.createdBy.name}</span>}
                          {task.project && (
                            <span className="rounded bg-indigo-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-200">
                              {task.project.name}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <PriorityBadge priority={task.priority} />
                        <StatusBadge status={task.status} />
                        {task.dueDate && (
                          <span
                            className={`hidden text-[11px] sm:inline ${
                              overdue ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <span className="inline-flex items-center gap-1">
                              {formatDueDate(task.dueDate)}
                              <DueCountdown dueDate={task.dueDate} status={task.status} />
                            </span>
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          {/* Tasks I Assigned to Others */}
          <section className="glass-panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/60 px-4 py-3 dark:border-white/10">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Tasks I Assigned to Others</h2>
              <button
                type="button"
                onClick={() => openAssignModal()}
                className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-300"
              >
                + Assign another
              </button>
            </div>
            <div className="divide-y divide-slate-200/50 dark:divide-white/[0.08]">
              {delegatedTasks.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  You haven&apos;t assigned tasks to other team members yet.
                </p>
              ) : (
                <>
                {delegatedDone.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDelegatedDoneOpen((open) => !open)}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-xs font-semibold text-slate-500 dark:text-slate-400"
                    aria-expanded={delegatedDoneOpen}
                  >
                    {delegatedDoneOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                    <span className="line-through decoration-slate-400">Done</span>
                    <span className="rounded-full bg-slate-500/10 px-1.5 py-0.5 text-[10px]">{delegatedDone.length}</span>
                  </button>
                )}
                {visibleDelegated.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => openTaskDrawer(task.id)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-white/50 dark:hover:bg-white/[0.05]"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <Avatar
                        name={task.assignedTo.name}
                        color={task.assignedTo.avatarColor}
                        avatarUrl={task.assignedTo.avatarUrl}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p
                          className={`truncate text-xs font-semibold ${
                            task.status === 'DONE'
                              ? 'text-slate-500 line-through decoration-2 decoration-slate-500 dark:text-slate-400'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {task.title}
                        </p>
                        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                          Assigned to {task.assignedTo.name}
                          {task.assignedTo.designation ? ` · ${task.assignedTo.designation}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <PriorityBadge priority={task.priority} />
                      <StatusBadge status={task.status} />
                    </div>
                  </button>
                ))}
                </>
              )}
            </div>
          </section>

          {/* Active Projects */}
          <section className="glass-panel p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Active Project Spaces</h2>
              <button
                type="button"
                onClick={() => setNewProjectModalOpen(true)}
                className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-300"
              >
                + New Project
              </button>
            </div>
            {activeProjects.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">No active project spaces yet.</p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {activeProjects.map((project) => {
                  const pct = project.taskCount > 0 ? Math.round((project.doneTaskCount / project.taskCount) * 100) : 0;
                  return (
                    <Link
                      key={project.id}
                      to={`/projects/${project.id}`}
                      className="glass-card p-3.5 hover:border-indigo-400/60 hover:bg-white/90 dark:hover:bg-slate-800/75"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="truncate text-xs font-bold text-slate-900 dark:text-white">{project.name}</h3>
                        <ProjectStatusBadge status={project.status} />
                      </div>
                      {project.description && (
                        <p className="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                          {project.description}
                        </p>
                      )}
                      <div className="mt-3">
                        <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span>
                            {project.doneTaskCount}/{project.taskCount} tasks done
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Users className="h-3 w-3" />
                            {project.memberCount}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-900/10 dark:bg-white/10">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Recent Activity */}
        <section className="glass-panel h-fit overflow-hidden">
          <div className="flex items-center gap-2 border-b border-white/60 px-4 py-3 dark:border-white/10">
            <Clock className="h-4 w-4 text-indigo-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Recent Activity</h2>
          </div>
          <div className="divide-y divide-slate-200/50 dark:divide-white/[0.08]">
            {recentActivity.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">No workspace activity yet.</p>
            ) : (
              recentActivity.map((item) => (
                <div key={item.id} className="flex items-start gap-2.5 px-4 py-3">
                  {item.user ? (
                    <Avatar
                      name={item.user.name}
                      color={item.user.avatarColor}
                      avatarUrl={item.user.avatarUrl}
                      size="xs"
                      className="mt-0.5"
                    />
                  ) : (
                    <span className="mt-1 h-5 w-5 rounded-full bg-slate-300/60 dark:bg-white/10" />
                  )}
                  <div className="min-w-0 flex-1 text-xs">
                    <p className="leading-5 text-slate-700 dark:text-slate-200">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {item.user?.name ?? 'System'}
                      </span>{' '}
                      {formatActivity(item)}
                    </p>
                    <p className="text-[10px] text-slate-400">{formatRelativeTime(item.createdAt)}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
