import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Plus, ShieldAlert, Users } from 'lucide-react';
import { boardsApi, tasksApi } from '../api/client';
import { useAuthStore } from '../store/auth.store';
import { useUIStore } from '../store/ui.store';
import { getErrorMessage } from '../lib/api';
import { STATUS_META } from '../lib/format';
import { Avatar } from '../components/ui/Avatar';
import { TaskFilterBar, type TaskFilters, type ViewMode } from '../components/tasks/TaskFilterBar';
import { MemberBoardView } from '../components/tasks/MemberBoardView';
import { TaskTableView } from '../components/tasks/TaskTableView';
import { TaskCalendarView } from '../components/tasks/TaskCalendarView';
import type { TaskStatus, TaskView, UserSummary } from '../types';
import { descriptionToPlain } from '../components/editor/model';

export function UserBoardPage() {
  const { userId } = useParams();
  const boardUserId = Number(userId);
  const currentUser = useAuthStore((s) => s.user);
  const allowAssigneeStatusUpdate = useAuthStore((s) => s.settings.allowAssigneeStatusUpdate);
  const { openAssignModal, openTaskDrawer, pushToast } = useUIStore();
  const queryClient = useQueryClient();

  const defaultView = useAuthStore((s) => s.user?.preferences?.defaultView ?? 'board');
  const [viewMode, setViewMode] = useState<ViewMode>(defaultView);
  const [filters, setFilters] = useState<TaskFilters>({
    search: '',
    status: 'ALL',
    priority: 'ALL',
    createdById: 'ALL',
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['board', boardUserId],
    queryFn: () => boardsApi.get(boardUserId),
    enabled: Number.isInteger(boardUserId) && boardUserId > 0,
  });

  const statusMutation = useMutation({
    mutationFn: ({ taskId, status }: { taskId: number; status: TaskStatus }) => tasksApi.updateStatus(taskId, status),
    onMutate: async ({ taskId, status }) => {
      await queryClient.cancelQueries({ queryKey: ['board', boardUserId] });
      const previous = queryClient.getQueryData<{ boardOwner: unknown; tasks: TaskView[] }>(['board', boardUserId]);
      if (previous) {
        queryClient.setQueryData(['board', boardUserId], {
          ...previous,
          tasks: previous.tasks.map((t) => (t.id === taskId ? { ...t, status } : t)),
        });
      }
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(['board', boardUserId], ctx.previous);
      pushToast('error', getErrorMessage(err, 'Failed to update status'));
    },
    onSuccess: (updated) => {
      pushToast('success', `Status updated to ${STATUS_META[updated.status].label}`);
    },
    onSettled: (_res, _err, vars) => {
      const task = data?.tasks.find((t) => t.id === vars.taskId);
      void queryClient.invalidateQueries({ queryKey: ['board', boardUserId] });
      void queryClient.invalidateQueries({ queryKey: ['team-board'] });
      if (task?.projectId) {
        void queryClient.invalidateQueries({ queryKey: ['project-tasks', task.projectId] });
        void queryClient.invalidateQueries({ queryKey: ['project', task.projectId] });
      }
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (task: TaskView) => tasksApi.delete(task.id),
    onSuccess: (_res, task) => {
      void queryClient.invalidateQueries({ queryKey: ['board', boardUserId] });
      void queryClient.invalidateQueries({ queryKey: ['team-board'] });
      if (task.projectId) {
        void queryClient.invalidateQueries({ queryKey: ['project-tasks', task.projectId] });
        void queryClient.invalidateQueries({ queryKey: ['project', task.projectId] });
      }
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      pushToast('success', 'Task deleted');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to delete task')),
  });

  const tasks = data?.tasks ?? [];

  const creators = useMemo(() => {
    const map = new Map<number, UserSummary>();
    for (const t of tasks) {
      if (t.createdBy) map.set(t.createdBy.id, t.createdBy);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (filters.status !== 'ALL' && t.status !== filters.status) return false;
      if (filters.priority !== 'ALL' && t.priority !== filters.priority) return false;
      if (filters.createdById !== 'ALL' && t.createdById !== filters.createdById) return false;
      if (q) {
        const hay = `${t.title} ${descriptionToPlain(t.description)} ${t.project?.name ?? ''} ${t.createdBy?.name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, filters]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="glass-panel h-20 animate-pulse" />
        <div className="glass-column h-96 max-w-2xl animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="glass-panel flex flex-col items-center justify-center p-12 text-center">
        <ShieldAlert className="h-10 w-10 text-rose-500" />
        <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">Board unavailable</h2>
        <p className="mt-1 text-xs text-slate-500">{getErrorMessage(error, 'This user board could not be found.')}</p>
      </div>
    );
  }

  const { boardOwner } = data;
  const isOwnBoard = currentUser?.id === boardOwner.id;

  const handleDelete = (task: TaskView) => {
    if (!window.confirm(`Delete task "${task.title}"? This cannot be undone.`)) return;
    deleteMutation.mutate(task);
  };

  return (
    <div className="space-y-5">
      {/* Board Header */}
      <div className="glass-panel flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="flex items-center gap-3.5">
          <Avatar name={boardOwner.name} color={boardOwner.avatarColor} avatarUrl={boardOwner.avatarUrl} size="lg" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">
                {boardOwner.name}
                {isOwnBoard && (
                  <span className="ml-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-300">(My Board)</span>
                )}
              </h1>
              {boardOwner.role === 'ADMIN' && (
                <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 uppercase dark:text-amber-200">
                  Admin
                </span>
              )}
              {!boardOwner.isActive && (
                <span className="rounded-md bg-slate-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 uppercase dark:text-slate-300">
                  Inactive
                </span>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              {boardOwner.department && (
                <span className="rounded-md bg-white/70 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-white/10 dark:text-slate-200">
                  {boardOwner.department}
                </span>
              )}
              {boardOwner.designation && <span>{boardOwner.designation}</span>}
              <span>· {tasks.length} task{tasks.length === 1 ? '' : 's'}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/team"
            className="glass-btn inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold"
          >
            <Users className="h-3.5 w-3.5" />
            All Members
          </Link>
          {currentUser?.role !== 'ADMIN' && (
            <span className="inline-flex items-center gap-1 rounded-lg border border-white/60 bg-white/40 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 backdrop-blur-md dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
              <Lock className="h-3 w-3" />
              {isOwnBoard && allowAssigneeStatusUpdate ? 'You can update task status' : 'Read-only status'}
            </span>
          )}
          {boardOwner.isActive && (
            <button
              type="button"
              onClick={() => openAssignModal({ assignedToId: boardOwner.id })}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/25 hover:from-indigo-500 hover:to-violet-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Assign Task to {boardOwner.name.split(' ')[0]}
            </button>
          )}
        </div>
      </div>

      {/* Filters & View Toggle */}
      <TaskFilterBar
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        filters={filters}
        onFiltersChange={setFilters}
        creators={creators}
        presetKey={`board-${boardUserId}`}
        totalCount={tasks.length}
        filteredCount={filteredTasks.length}
      />

      {/* Member Board Column OR Member-Grouped Table */}
      {viewMode === 'calendar' ? (
        <TaskCalendarView tasks={filteredTasks} onSelectTask={(task) => openTaskDrawer(task.id)} />
      ) : viewMode === 'board' ? (
        <MemberBoardView
          members={[boardOwner]}
          tasks={filteredTasks}
          onSelectTask={(task) => openTaskDrawer(task.id)}
          onStatusChange={(task, status) => statusMutation.mutate({ taskId: task.id, status })}
          canAddTasks={boardOwner.isActive}
          onAddTaskForMember={() => openAssignModal({ assignedToId: boardOwner.id })}
        />
      ) : (
        <TaskTableView
          members={[boardOwner]}
          tasks={filteredTasks}
          onSelectTask={(task) => openTaskDrawer(task.id)}
          onStatusChange={(task, status) => statusMutation.mutate({ taskId: task.id, status })}
          onDeleteTask={handleDelete}
          canAddTasks={boardOwner.isActive}
          onAddTaskForMember={() => openAssignModal({ assignedToId: boardOwner.id })}
        />
      )}
    </div>
  );
}
