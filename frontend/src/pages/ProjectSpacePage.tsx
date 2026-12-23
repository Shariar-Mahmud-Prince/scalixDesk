import { lazy, Suspense, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, FileText, FolderLock, Kanban, Pencil, Plus, ShieldAlert, Trash2, Users, Wallet } from 'lucide-react';
import axios from 'axios';
import { labelsApi, projectsApi, tasksApi } from '../api/client';
import { useAuthStore } from '../store/auth.store';
import { useUIStore } from '../store/ui.store';
import { getErrorMessage } from '../lib/api';
import { STATUS_META } from '../lib/format';
import { Avatar } from '../components/ui/Avatar';
import { ProjectStatusBadge } from '../components/ui/Badge';
import { TaskFilterBar, type TaskFilters, type ViewMode } from '../components/tasks/TaskFilterBar';
import { MemberBoardView } from '../components/tasks/MemberBoardView';
import { TaskTableView } from '../components/tasks/TaskTableView';
import { TaskCalendarView } from '../components/tasks/TaskCalendarView';
import { QueryError } from '../components/ui/QueryError';
import { ProjectMembersModal } from '../components/projects/ProjectMembersModal';
import { EditProjectModal } from '../components/projects/EditProjectModal';
import { ProjectHoursModal } from '../components/projects/ProjectHoursModal';
import type { TaskStatus, TaskView, UserSummary } from '../types';
import { descriptionToPlain } from '../components/editor/model';

const ProjectSheetsView = lazy(() =>
  import('../components/projects/ProjectSheetsView').then((m) => ({ default: m.ProjectSheetsView })),
);
const ProjectFinanceView = lazy(() =>
  import('../components/projects/ProjectFinanceView').then((m) => ({ default: m.ProjectFinanceView })),
);

type ProjectTab = 'tasks' | 'sheets' | 'finance';

export function ProjectSpacePage() {
  const { id } = useParams();
  const projectId = Number(id);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const currentUser = useAuthStore((s) => s.user);
  const { openAssignModal, openTaskDrawer, pushToast } = useUIStore();

  const rawTab = searchParams.get('tab');
  const activeTab: ProjectTab = rawTab === 'sheets' ? 'sheets' : rawTab === 'finance' ? 'finance' : 'tasks';
  const rawSheetParam = Number(searchParams.get('sheet'));
  const selectedSheetId = Number.isInteger(rawSheetParam) && rawSheetParam > 0 ? rawSheetParam : null;

  const setActiveTab = (tab: ProjectTab) => {
    const next = new URLSearchParams(searchParams);
    if (tab === 'tasks') {
      next.delete('tab');
      next.delete('sheet');
    } else if (tab === 'finance') {
      next.set('tab', 'finance');
      next.delete('sheet');
    } else {
      next.set('tab', 'sheets');
    }
    setSearchParams(next, { replace: true });
  };

  const setSelectedSheetId = (sheetId: number | null) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', 'sheets');
    if (sheetId) next.set('sheet', String(sheetId));
    else next.delete('sheet');
    setSearchParams(next, { replace: true });
  };

  const defaultView = useAuthStore((s) => s.user?.preferences?.defaultView ?? 'board');
  const [viewMode, setViewMode] = useState<ViewMode>(defaultView);
  const [membersOpen, setMembersOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [hoursOpen, setHoursOpen] = useState(false);
  const [filters, setFilters] = useState<TaskFilters>({
    search: '',
    status: 'ALL',
    priority: 'ALL',
    createdById: 'ALL',
    labelId: 'ALL',
  });

  const projectQuery = useQuery({
    queryKey: ['project', projectId],
    queryFn: () => projectsApi.get(projectId),
    enabled: Number.isInteger(projectId) && projectId > 0,
    retry: (count, err) => {
      if (axios.isAxiosError(err) && (err.response?.status === 403 || err.response?.status === 404)) return false;
      return count < 1;
    },
  });

  const tasksQuery = useQuery({
    queryKey: ['project-tasks', projectId],
    queryFn: () => projectsApi.getTasks(projectId),
    enabled: projectQuery.isSuccess,
  });

  const labelsQuery = useQuery({
    queryKey: ['labels', projectId],
    queryFn: () => labelsApi.list(projectId),
    enabled: projectQuery.isSuccess,
  });

  const statusMutation = useMutation({
    mutationFn: ({ taskId, status }: { taskId: number; status: TaskStatus }) => tasksApi.updateStatus(taskId, status),
    onMutate: async ({ taskId, status }) => {
      await queryClient.cancelQueries({ queryKey: ['project-tasks', projectId] });
      const previous = queryClient.getQueryData<TaskView[]>(['project-tasks', projectId]);
      if (previous) {
        queryClient.setQueryData(
          ['project-tasks', projectId],
          previous.map((t) => (t.id === taskId ? { ...t, status } : t)),
        );
      }
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(['project-tasks', projectId], ctx.previous);
      pushToast('error', getErrorMessage(err, 'Failed to update status'));
    },
    onSuccess: (updated) => {
      pushToast('success', `Status updated to ${STATUS_META[updated.status].label}`);
    },
    onSettled: (_res, _err, vars) => {
      const task = tasksQuery.data?.find((t) => t.id === vars.taskId);
      void queryClient.invalidateQueries({ queryKey: ['project-tasks', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['project', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['team-board'] });
      if (task) void queryClient.invalidateQueries({ queryKey: ['board', task.assignedToId] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const reassignMutation = useMutation({
    mutationFn: ({ task, targetMemberId }: { task: TaskView; targetMemberId: number }) =>
      tasksApi.update(task.id, { assignedToId: targetMemberId }),
    onMutate: async ({ task, targetMemberId }) => {
      await queryClient.cancelQueries({ queryKey: ['project-tasks', projectId] });
      const previous = queryClient.getQueryData<TaskView[]>(['project-tasks', projectId]);
      const targetUser = projectQuery.data?.members.find((m) => m.userId === targetMemberId)?.user;
      if (previous && targetUser) {
        queryClient.setQueryData(
          ['project-tasks', projectId],
          previous.map((t) => (t.id === task.id ? { ...t, assignedToId: targetMemberId, assignedTo: targetUser } : t)),
        );
      }
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(['project-tasks', projectId], ctx.previous);
      pushToast('error', getErrorMessage(err, 'Failed to reassign task'));
    },
    onSuccess: (updated) => {
      pushToast('success', `Reassigned to ${updated.assignedTo.name}`);
    },
    onSettled: (_res, _err, { task, targetMemberId }) => {
      void queryClient.invalidateQueries({ queryKey: ['project-tasks', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['board', task.assignedToId] });
      void queryClient.invalidateQueries({ queryKey: ['board', targetMemberId] });
      void queryClient.invalidateQueries({ queryKey: ['team-board'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const deleteTaskMutation = useMutation({
    mutationFn: (task: TaskView) => tasksApi.delete(task.id),
    onSuccess: (_res, task) => {
      void queryClient.invalidateQueries({ queryKey: ['project-tasks', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['project', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['board', task.assignedToId] });
      void queryClient.invalidateQueries({ queryKey: ['team-board'] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      pushToast('success', 'Task deleted');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to delete task')),
  });

  const deleteProjectMutation = useMutation({
    mutationFn: () => projectsApi.delete(projectId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['team-board'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      pushToast('success', 'Project deleted');
      navigate('/', { replace: true });
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to delete project')),
  });

  const tasks = tasksQuery.data ?? [];

  // Columns strictly for users with access to this Project (Creator + added Project Members)
  const projectMembers = useMemo<UserSummary[]>(() => {
    const project = projectQuery.data;
    if (!project) return [];
    const seen = new Map<number, UserSummary>();
    seen.set(project.createdBy.id, project.createdBy);
    for (const m of project.members) {
      seen.set(m.user.id, m.user);
    }
    return [...seen.values()];
  }, [projectQuery.data]);

  const allowedAssigneeIds = useMemo(() => projectMembers.map((m) => m.id), [projectMembers]);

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
      if (filters.labelId && filters.labelId !== 'ALL') {
        if (!(t.labels ?? []).some((l) => l.id === filters.labelId)) return false;
      }
      if (q) {
        const hay = `${t.title} ${descriptionToPlain(t.description)} ${t.assignedTo.name} ${t.createdBy?.name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, filters]);

  if (projectQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="glass-panel h-24 animate-pulse" />
        <div className="flex gap-4 overflow-hidden">
          {[1, 2, 3].map((i) => (
            <div key={i} className="glass-column h-96 w-80 shrink-0 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (projectQuery.isError || !projectQuery.data) {
    const isForbidden = axios.isAxiosError(projectQuery.error) && projectQuery.error.response?.status === 403;
    return (
      <div className="glass-panel flex flex-col items-center justify-center p-12 text-center">
        <ShieldAlert className="h-10 w-10 text-rose-500" />
        <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
          {isForbidden ? '403 — Private Project Access Denied' : 'Project Not Found'}
        </h2>
        <p className="mt-1 max-w-md text-xs text-slate-500">
          {isForbidden
            ? 'This is a private project space. Only the project creator, invited project members, and administrators can access it.'
            : getErrorMessage(projectQuery.error, 'This project space does not exist.')}
        </p>
        <Link
          to="/"
          className="mt-4 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500"
        >
          Back to Dashboard
        </Link>
      </div>
    );
  }

  const project = projectQuery.data;
  const pct = project.taskCount > 0 ? Math.round((project.doneTaskCount / project.taskCount) * 100) : 0;

  const handleDeleteTask = (task: TaskView) => {
    if (!window.confirm(`Delete task "${task.title}"?`)) return;
    deleteTaskMutation.mutate(task);
  };

  const handleDeleteProject = () => {
    if (!window.confirm(`Permanently delete "${project.name}" and all tasks inside it?`)) return;
    deleteProjectMutation.mutate();
  };

  return (
    <div className="space-y-5">
      {/* Project Glass Header */}
      <div className="glass-panel p-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-600 dark:bg-indigo-400/20 dark:text-indigo-300">
                <FolderLock className="h-4 w-4" />
              </div>
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">{project.name}</h1>
              <ProjectStatusBadge status={project.status} />
            </div>
            {project.description && (
              <p className="mt-1.5 max-w-2xl text-xs leading-5 text-slate-600 dark:text-slate-300">
                {project.description}
              </p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-2">
                <div className="flex -space-x-1.5">
                  {projectMembers.slice(0, 6).map((m) => (
                    <Avatar
                      key={m.id}
                      name={m.name}
                      color={m.avatarColor}
                      avatarUrl={m.avatarUrl}
                      size="xs"
                      className="ring-2 ring-white dark:ring-slate-900"
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setMembersOpen(true)}
                  className="text-xs font-medium text-slate-700 hover:text-indigo-600 dark:text-slate-200 dark:hover:text-indigo-300"
                >
                  {projectMembers.length} member{projectMembers.length === 1 ? '' : 's'}
                </button>
              </div>
              <div className="flex items-center gap-2">
                <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-900/10 dark:bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="text-[11px] font-medium">
                  {project.doneTaskCount}/{project.taskCount} done ({pct}%)
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setHoursOpen(true)}
              className="glass-btn inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold"
            >
              <Clock className="h-3.5 w-3.5 text-indigo-500" />
              Hours
            </button>
            <button
              type="button"
              onClick={() => setMembersOpen(true)}
              className="glass-btn inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold"
            >
              <Users className="h-3.5 w-3.5" />
              Members
            </button>
            {project.permissions.canEdit && (
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="glass-btn inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </button>
            )}
            {project.permissions.canDelete && (
              <button
                type="button"
                onClick={handleDeleteProject}
                disabled={deleteProjectMutation.isPending}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-600 backdrop-blur-md hover:bg-rose-500/20 dark:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            )}
            {project.permissions.canCreateTasks && (
              <button
                type="button"
                onClick={() => openAssignModal({ projectId: project.id, allowedAssigneeIds })}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/25 hover:from-indigo-500 hover:to-violet-500"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Project Task
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Project Workspace Tabs: Tasks vs Planning Sheets */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Project sections"
          className="inline-flex rounded-xl border border-slate-200/80 bg-white p-1 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'tasks'}
            onClick={() => setActiveTab('tasks')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              activeTab === 'tasks'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <Kanban className="h-3.5 w-3.5" />
            Tasks
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                activeTab === 'tasks'
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {project.taskCount}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'sheets'}
            onClick={() => setActiveTab('sheets')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              activeTab === 'sheets'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            Planning
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                activeTab === 'sheets'
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {project.sheetCount ?? 0}
            </span>
          </button>

          {project.permissions.canEdit && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'finance'}
              onClick={() => setActiveTab('finance')}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                activeTab === 'finance'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Wallet className="h-3.5 w-3.5" />
              Finance &amp; Payroll
            </button>
          )}
        </div>
      </div>

      {activeTab === 'finance' ? (
        <Suspense fallback={<div className="glass-panel h-96 animate-pulse" />}>
          <ProjectFinanceView project={project} />
        </Suspense>
      ) : activeTab === 'sheets' ? (
        <Suspense fallback={<div className="glass-panel h-96 animate-pulse" />}>
          <ProjectSheetsView
            project={project}
            selectedSheetId={selectedSheetId}
            onSelectSheet={setSelectedSheetId}
          />
        </Suspense>
      ) : (
        <>
          {/* Filters & View Toggle */}
          <TaskFilterBar
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            filters={filters}
            onFiltersChange={setFilters}
            creators={creators}
            labels={labelsQuery.data ?? []}
            presetKey={`project-${project.id}`}
            totalCount={tasks.length}
            filteredCount={filteredTasks.length}
          />

          {/* Member-Column Board OR Member-Grouped Table OR Calendar */}
          {tasksQuery.isLoading ? (
            <div className="glass-panel h-64 animate-pulse" />
          ) : tasksQuery.isError && !tasksQuery.data ? (
            <QueryError title="Unable to load project tasks" onRetry={() => void tasksQuery.refetch()} retrying={tasksQuery.isFetching} />
          ) : viewMode === 'calendar' ? (
            <TaskCalendarView tasks={filteredTasks} onSelectTask={(task) => openTaskDrawer(task.id)} />
          ) : viewMode === 'board' ? (
            <MemberBoardView
              members={projectMembers}
              tasks={filteredTasks}
              onSelectTask={(task) => openTaskDrawer(task.id)}
              onStatusChange={(task, status) => statusMutation.mutate({ taskId: task.id, status })}
              canAddTasks={project.permissions.canCreateTasks}
              onAddTaskForMember={(member) =>
                openAssignModal({
                  assignedToId: member.id,
                  projectId: project.id,
                  allowedAssigneeIds,
                })
              }
              onReassignTask={
                currentUser?.role === 'ADMIN'
                  ? (task, targetMemberId) => reassignMutation.mutate({ task, targetMemberId })
                  : undefined
              }
            />
          ) : (
            <TaskTableView
              members={projectMembers}
              tasks={filteredTasks}
              onSelectTask={(task) => openTaskDrawer(task.id)}
              onStatusChange={(task, status) => statusMutation.mutate({ taskId: task.id, status })}
              onDeleteTask={handleDeleteTask}
              canAddTasks={project.permissions.canCreateTasks}
              onAddTaskForMember={(member) =>
                openAssignModal({
                  assignedToId: member.id,
                  projectId: project.id,
                  allowedAssigneeIds,
                })
              }
            />
          )}
        </>
      )}

      <ProjectMembersModal open={membersOpen} onClose={() => setMembersOpen(false)} project={project} />
      <EditProjectModal open={editOpen} onClose={() => setEditOpen(false)} project={project} />
      <ProjectHoursModal open={hoursOpen} onClose={() => setHoursOpen(false)} project={project} />
    </div>
  );
}
