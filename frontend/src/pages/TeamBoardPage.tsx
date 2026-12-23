import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, ShieldAlert, Users } from 'lucide-react';
import { boardsApi, labelsApi, tasksApi } from '../api/client';
import { useAuthStore } from '../store/auth.store';
import { useUIStore } from '../store/ui.store';
import { getErrorMessage } from '../lib/api';
import { STATUS_META } from '../lib/format';
import { TaskFilterBar, type TaskFilters, type ViewMode } from '../components/tasks/TaskFilterBar';
import { MemberBoardView } from '../components/tasks/MemberBoardView';
import { TaskTableView } from '../components/tasks/TaskTableView';
import { TaskCalendarView } from '../components/tasks/TaskCalendarView';
import type { TaskStatus, TaskView, UserDTO, UserSummary } from '../types';
import { descriptionToPlain } from '../components/editor/model';

/**
 * Main Team Board View (`/team`):
 * Displays one vertical frosted glass column per active team member, filterable by
 * department, status, priority, creator, and search, with Board + Member-Grouped Table views.
 */
export function TeamBoardPage() {
  const currentUser = useAuthStore((s) => s.user);
  const { openAssignModal, openTaskDrawer, pushToast } = useUIStore();
  const queryClient = useQueryClient();

  const defaultView = useAuthStore((s) => s.user?.preferences?.defaultView ?? 'board');
  const [viewMode, setViewMode] = useState<ViewMode>(defaultView);
  const [filters, setFilters] = useState<TaskFilters>({
    search: '',
    status: 'ALL',
    priority: 'ALL',
    createdById: 'ALL',
    department: 'ALL',
    labelId: 'ALL',
  });

  const { data: labels = [] } = useQuery({
    queryKey: ['labels', 'all'],
    queryFn: () => labelsApi.list(),
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['team-board'],
    queryFn: boardsApi.getAll,
  });

  const statusMutation = useMutation({
    mutationFn: ({ taskId, status }: { taskId: number; status: TaskStatus }) => tasksApi.updateStatus(taskId, status),
    onMutate: async ({ taskId, status }) => {
      await queryClient.cancelQueries({ queryKey: ['team-board'] });
      const previous = queryClient.getQueryData<{ members: UserDTO[]; tasks: TaskView[] }>(['team-board']);
      if (previous) {
        queryClient.setQueryData(['team-board'], {
          ...previous,
          tasks: previous.tasks.map((t) => (t.id === taskId ? { ...t, status } : t)),
        });
      }
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(['team-board'], ctx.previous);
      pushToast('error', getErrorMessage(err, 'Failed to update task status'));
    },
    onSuccess: (updated) => {
      pushToast('success', `Status updated to ${STATUS_META[updated.status].label}`);
    },
    onSettled: (_data, _err, vars) => {
      const task = data?.tasks.find((t) => t.id === vars.taskId);
      void queryClient.invalidateQueries({ queryKey: ['team-board'] });
      if (task) {
        void queryClient.invalidateQueries({ queryKey: ['board', task.assignedToId] });
        if (task.projectId) {
          void queryClient.invalidateQueries({ queryKey: ['project-tasks', task.projectId] });
          void queryClient.invalidateQueries({ queryKey: ['project', task.projectId] });
        }
      }
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
  });

  const reassignMutation = useMutation({
    mutationFn: ({ task, targetMemberId }: { task: TaskView; targetMemberId: number }) =>
      tasksApi.update(task.id, { assignedToId: targetMemberId }),
    onMutate: async ({ task, targetMemberId }) => {
      await queryClient.cancelQueries({ queryKey: ['team-board'] });
      const previous = queryClient.getQueryData<{ members: UserDTO[]; tasks: TaskView[] }>(['team-board']);
      const targetMember = previous?.members.find((m) => m.id === targetMemberId);
      if (previous && targetMember) {
        queryClient.setQueryData(['team-board'], {
          ...previous,
          tasks: previous.tasks.map((t) =>
            t.id === task.id ? { ...t, assignedToId: targetMemberId, assignedTo: targetMember } : t,
          ),
        });
      }
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(['team-board'], ctx.previous);
      pushToast('error', getErrorMessage(err, 'Failed to reassign task'));
    },
    onSuccess: (updated) => {
      pushToast('success', `Reassigned to ${updated.assignedTo.name}`);
    },
    onSettled: (_res, _err, { task, targetMemberId }) => {
      void queryClient.invalidateQueries({ queryKey: ['team-board'] });
      void queryClient.invalidateQueries({ queryKey: ['board', task.assignedToId] });
      void queryClient.invalidateQueries({ queryKey: ['board', targetMemberId] });
      if (task.projectId) void queryClient.invalidateQueries({ queryKey: ['project-tasks', task.projectId] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (task: TaskView) => tasksApi.delete(task.id),
    onSuccess: (_res, task) => {
      void queryClient.invalidateQueries({ queryKey: ['team-board'] });
      void queryClient.invalidateQueries({ queryKey: ['board', task.assignedToId] });
      if (task.projectId) {
        void queryClient.invalidateQueries({ queryKey: ['project-tasks', task.projectId] });
        void queryClient.invalidateQueries({ queryKey: ['project', task.projectId] });
      }
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      pushToast('success', 'Task deleted');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to delete task')),
  });

  const members = data?.members ?? [];
  const tasks = data?.tasks ?? [];

  const departments = useMemo(
    () => [...new Set(members.map((m) => m.department).filter(Boolean) as string[])].sort(),
    [members],
  );

  const visibleMembers = useMemo(() => {
    if (!filters.department || filters.department === 'ALL') return members;
    return members.filter((m) => m.department === filters.department);
  }, [members, filters.department]);

  const creators = useMemo(() => {
    const map = new Map<number, UserSummary>();
    for (const t of tasks) {
      if (t.createdBy) map.set(t.createdBy.id, t.createdBy);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [tasks]);

  const visibleMemberIds = useMemo(() => new Set(visibleMembers.map((m) => m.id)), [visibleMembers]);

  const filteredTasks = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (!visibleMemberIds.has(t.assignedToId)) return false;
      if (filters.status !== 'ALL' && t.status !== filters.status) return false;
      if (filters.priority !== 'ALL' && t.priority !== filters.priority) return false;
      if (filters.createdById !== 'ALL' && t.createdById !== filters.createdById) return false;
      if (filters.labelId && filters.labelId !== 'ALL') {
        if (!(t.labels ?? []).some((l) => l.id === filters.labelId)) return false;
      }
      if (q) {
        const hay = `${t.title} ${descriptionToPlain(t.description)} ${t.project?.name ?? ''} ${t.assignedTo.name} ${t.createdBy?.name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, filters, visibleMemberIds]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="glass-panel h-20 animate-pulse" />
        <div className="flex gap-4 overflow-hidden">
          {[1, 2, 3].map((i) => (
            <div key={i} className="glass-column h-96 w-80 shrink-0 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="glass-panel flex flex-col items-center justify-center p-12 text-center">
        <ShieldAlert className="h-10 w-10 text-rose-500" />
        <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">Unable to load Team Board</h2>
        <p className="mt-1 text-xs text-slate-500">{getErrorMessage(error)}</p>
      </div>
    );
  }

  const handleDelete = (task: TaskView) => {
    if (!window.confirm(`Delete task "${task.title}"? This cannot be undone.`)) return;
    deleteMutation.mutate(task);
  };

  return (
    <div className="space-y-5">
      {/* Team Board Header */}
      <div className="glass-panel flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-sky-500 text-white shadow-md shadow-indigo-500/25">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">Main Team Board</h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {visibleMembers.length} active member{visibleMembers.length === 1 ? '' : 's'} · {filteredTasks.length} task
              {filteredTasks.length === 1 ? '' : 's'}
              {currentUser?.role === 'ADMIN' ? ' · Drag cards across columns to reassign (Admin)' : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => openAssignModal()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/25 transition hover:from-indigo-500 hover:to-violet-500"
        >
          <Plus className="h-3.5 w-3.5" />
          Assign Task
        </button>
      </div>

      {/* Filters + Board/Table/Calendar Switcher */}
      <TaskFilterBar
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        filters={filters}
        onFiltersChange={setFilters}
        creators={creators}
        departments={departments}
        labels={labels}
        presetKey="team-board"
        totalCount={tasks.length}
        filteredCount={filteredTasks.length}
      />

      {viewMode === 'calendar' ? (
        <TaskCalendarView tasks={filteredTasks} onSelectTask={(task) => openTaskDrawer(task.id)} />
      ) : viewMode === 'board' ? (
        <MemberBoardView
          members={visibleMembers}
          tasks={filteredTasks}
          onSelectTask={(task) => openTaskDrawer(task.id)}
          onStatusChange={(task, status) => statusMutation.mutate({ taskId: task.id, status })}
          onAddTaskForMember={(member) => openAssignModal({ assignedToId: member.id })}
          onReassignTask={
            currentUser?.role === 'ADMIN'
              ? (task, targetMemberId) => reassignMutation.mutate({ task, targetMemberId })
              : undefined
          }
        />
      ) : (
        <TaskTableView
          members={visibleMembers}
          tasks={filteredTasks}
          onSelectTask={(task) => openTaskDrawer(task.id)}
          onStatusChange={(task, status) => statusMutation.mutate({ taskId: task.id, status })}
          onDeleteTask={handleDelete}
          onAddTaskForMember={(member) => openAssignModal({ assignedToId: member.id })}
        />
      )}
    </div>
  );
}
