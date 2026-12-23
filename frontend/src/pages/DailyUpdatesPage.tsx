import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QueryError } from '../components/ui/QueryError';
import { CheckCircle2, Clock, Clapperboard, Download, ExternalLink, MessageSquareText, Pencil, Plus, Trash2 } from 'lucide-react';
import { boardsApi, projectsApi, usersApi, workLogsApi } from '../api/client';
import { Modal } from '../components/ui/Modal';
import { Avatar } from '../components/ui/Avatar';
import { useAuthStore } from '../store/auth.store';
import { useUIStore } from '../store/ui.store';
import { getErrorMessage } from '../lib/api';
import type { ProjectListItem, TaskView, WorkLogEntryDTO, WorkLogWritePayload } from '../types';

function formatLogDate(workDate: string): string {
  const [y, m, d] = workDate.split('-').map(Number);
  if (!y || !m || !d) return workDate;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function formatHours(hours: number): string {
  const rounded = Math.round(hours * 100) / 100;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, '');
  return `${text}h`;
}

function linkHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Open';
  }
}

function isQuarterHour(value: number): boolean {
  return Number.isFinite(value) && value >= 0.25 && value <= 24 && Math.abs(value * 4 - Math.round(value * 4)) < 1e-6;
}

interface FormState {
  workDate: string;
  taskTitle: string;
  hours: string;
  projectMode: number | 'custom' | '';
  productName: string;
  notes: string;
  videoUrl: string;
  taskUrl: string;
  taskId: number | null;
  taskQuery: string;
}

function emptyForm(today: string): FormState {
  return {
    workDate: today,
    taskTitle: '',
    hours: '1',
    projectMode: '',
    productName: '',
    notes: '',
    videoUrl: '',
    taskUrl: '',
    taskId: null,
    taskQuery: '',
  };
}

function formFromEntry(entry: WorkLogEntryDTO): FormState {
  return {
    workDate: entry.workDate,
    taskTitle: entry.taskTitle,
    hours: String(entry.hours),
    projectMode: entry.projectId ?? 'custom',
    productName: entry.projectId ? '' : entry.productName,
    notes: entry.notes ?? '',
    videoUrl: entry.videoUrl ?? '',
    taskUrl: entry.taskUrl ?? '',
    taskId: entry.taskId,
    taskQuery: '',
  };
}

function toPayload(form: FormState): WorkLogWritePayload {
  return {
    workDate: form.workDate,
    taskTitle: form.taskTitle.trim(),
    hours: Number(form.hours),
    projectId: typeof form.projectMode === 'number' ? form.projectMode : null,
    productName: form.projectMode === 'custom' ? form.productName.trim() : null,
    notes: form.notes.trim() || null,
    videoUrl: form.videoUrl.trim() || null,
    taskUrl: form.taskUrl.trim() || null,
    taskId: form.taskId,
  };
}

function VideoLink({ url }: { url: string | null }) {
  if (!url) return <span className="text-xs text-slate-400">—</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-300"
    >
      <Clapperboard className="h-3.5 w-3.5" />
      {linkHost(url)}
    </a>
  );
}

function TaskLink({ entry, onOpenTask }: { entry: WorkLogEntryDTO; onOpenTask: (taskId: number) => void }) {
  if (entry.taskUrl) {
    return (
      <a
        href={entry.taskUrl}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-300"
      >
        <ExternalLink className="h-3.5 w-3.5" />
        {linkHost(entry.taskUrl)}
      </a>
    );
  }
  if (entry.taskId) {
    return (
      <button
        type="button"
        onClick={() => onOpenTask(entry.taskId!)}
        className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-300"
      >
        <ExternalLink className="h-3.5 w-3.5" />
        Board task
      </button>
    );
  }
  return <span className="text-xs text-slate-400">—</span>;
}

export function DailyUpdatesPage() {
  const [searchParams] = useSearchParams();
  const legacyUserId = searchParams.get('userId');
  const user = useAuthStore((s) => s.user);
  const pushToast = useUIStore((s) => s.pushToast);
  const openTaskDrawer = useUIStore((s) => s.openTaskDrawer);
  const queryClient = useQueryClient();
  const isAdmin = user?.role === 'ADMIN';

  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [memberId, setMemberId] = useState<number | ''>('');
  const [projectFilter, setProjectFilter] = useState<number | ''>('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<WorkLogEntryDTO | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm(''));
  const [formError, setFormError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const logsQuery = useQuery({
    queryKey: ['work-logs', from, to, memberId, projectFilter],
    queryFn: () =>
      workLogsApi.list({
        from: from || undefined,
        to: to || undefined,
        userId: memberId || undefined,
        projectId: projectFilter || undefined,
      }),
  });

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: projectsApi.list,
  });

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: usersApi.list,
    enabled: isAdmin,
  });

  const boardsQuery = useQuery({
    queryKey: ['boards'],
    queryFn: boardsApi.getAll,
    enabled: formOpen,
  });

  const today = logsQuery.data?.workDate ?? '';
  const entries = logsQuery.data?.entries ?? [];
  const projects = projectsQuery.data ?? [];

  useEffect(() => {
    if (!formOpen) return;
    setForm(editing ? formFromEntry(editing) : emptyForm(today));
    setFormError('');
  }, [formOpen, editing, today]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['work-logs'] });
    void queryClient.invalidateQueries({ queryKey: ['daily-updates-status'] });
    void queryClient.invalidateQueries({ queryKey: ['daily-updates-admin-inbox'] });
    void queryClient.invalidateQueries({ queryKey: ['daily-updates-my'] });
    void queryClient.invalidateQueries({ queryKey: ['daily-updates-admin-thread'] });
  };

  const saveMutation = useMutation({
    mutationFn: (payload: WorkLogWritePayload) =>
      editing ? workLogsApi.update(editing.id, payload) : workLogsApi.create(payload),
    onSuccess: () => {
      setFormOpen(false);
      setEditing(null);
      invalidate();
      pushToast('success', editing ? 'Work log updated' : 'Work log added');
    },
    onError: (err) => setFormError(getErrorMessage(err, 'Could not save this row')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => workLogsApi.remove(id),
    onSuccess: () => {
      setConfirmDeleteId(null);
      invalidate();
      pushToast('success', 'Work log removed');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Could not delete this row')),
  });

  const myTasks = useMemo(() => {
    const q = form.taskQuery.trim().toLowerCase();
    return (boardsQuery.data?.tasks ?? [])
      .filter((task) => !task.isMasked && task.assignedToId === user?.id)
      .filter((task) => !q || task.title.toLowerCase().includes(q))
      .slice(0, 8);
  }, [boardsQuery.data?.tasks, form.taskQuery, user?.id]);

  if (legacyUserId) {
    return <Navigate to={`/team-chat?userId=${legacyUserId}`} replace />;
  }

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (entry: WorkLogEntryDTO) => {
    setEditing(entry);
    setConfirmDeleteId(null);
    setFormOpen(true);
  };

  const applyTask = (task: TaskView) => {
    setForm((prev) => ({
      ...prev,
      taskId: task.id,
      taskTitle: task.title,
      projectMode: task.projectId ?? prev.projectMode,
      productName: task.projectId ? '' : prev.productName,
      taskQuery: '',
    }));
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const hours = Number(form.hours);
    if (!form.workDate) {
      setFormError('Choose a date');
      return;
    }
    if (today && form.workDate > today) {
      setFormError('Work date cannot be in the future');
      return;
    }
    if (!form.taskTitle.trim()) {
      setFormError('Add a task name');
      return;
    }
    if (!isQuarterHour(hours)) {
      setFormError('Hours must be between 0.25 and 24, in 15-minute steps');
      return;
    }
    if (form.projectMode === '') {
      setFormError('Choose a project or switch to another product');
      return;
    }
    if (form.projectMode === 'custom' && !form.productName.trim()) {
      setFormError('Enter a product or project name');
      return;
    }
    const urlPattern = /^https?:\/\/\S+$/i;
    if (form.videoUrl.trim() && !urlPattern.test(form.videoUrl.trim())) {
      setFormError('Video link must start with http:// or https://');
      return;
    }
    if (form.taskUrl.trim() && !urlPattern.test(form.taskUrl.trim())) {
      setFormError('Task link must start with http:// or https://');
      return;
    }
    setFormError('');
    const payload = toPayload(form);
    if (payload.taskId && payload.projectId) {
      const linked = (boardsQuery.data?.tasks ?? []).find((task) => task.id === payload.taskId);
      if (linked?.projectId && linked.projectId !== payload.projectId) payload.taskId = null;
    }
    if (payload.taskId && !payload.projectId) {
      const linked = (boardsQuery.data?.tasks ?? []).find((task) => task.id === payload.taskId);
      if (linked?.projectId) payload.taskId = null;
    }
    saveMutation.mutate(payload);
  };

  const canEdit = (entry: WorkLogEntryDTO) => isAdmin || entry.userId === user?.id;
  const rangeLabel = logsQuery.data ? `${formatLogDate(logsQuery.data.from)} – ${formatLogDate(logsQuery.data.to)}` : 'Last 14 days';

  const handleExportCsv = () => {
    const csvEscape = (v: string | number | null | undefined) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ['Date', 'Member', 'Project / Product', 'Task', 'Hours', 'Notes', 'Video URL', 'Task URL'];
    const rows = entries.map((e) => [
      e.workDate,
      e.user.name,
      e.project?.name ?? e.productName,
      e.taskTitle,
      e.hours,
      e.notes ?? '',
      e.videoUrl ?? '',
      e.taskUrl ?? '',
    ]);
    const csv = [header, ...rows].map((row) => row.map(csvEscape).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `work-logs-${logsQuery.data?.from ?? 'export'}-to-${logsQuery.data?.to ?? 'now'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">Daily Updates</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            One row per piece of work. {rangeLabel}
            {logsQuery.data ? ` · ${logsQuery.data.timezone}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {entries.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          )}
          <Link
            to="/team-chat"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <MessageSquareText className="h-3.5 w-3.5" />
            Team Chat
          </Link>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white shadow-xs hover:bg-indigo-500"
          >
            <Plus className="h-3.5 w-3.5" />
            Add row
          </button>
        </div>
      </div>

      {logsQuery.data && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
            (isAdmin ? (logsQuery.data.team?.pendingTodayCount ?? 0) === 0 : logsQuery.data.submittedToday)
              ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-100'
              : 'border-amber-200 bg-amber-50/90 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {(isAdmin ? (logsQuery.data.team?.pendingTodayCount ?? 0) === 0 : logsQuery.data.submittedToday) ? (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Clock className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
            )}
            <div>
              <p className="text-sm font-semibold">
                {isAdmin && logsQuery.data.team
                  ? `${logsQuery.data.team.submittedTodayCount}/${logsQuery.data.team.totalMembers} members logged today`
                  : logsQuery.data.submittedToday
                    ? "Today's work is logged"
                    : "You haven't logged today's work yet"}
              </p>
              <p className="text-xs opacity-80">
                {formatHours(logsQuery.data.todayHours)} today · {logsQuery.data.workDate}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          From
          <input
            type="date"
            value={from || logsQuery.data?.from || ''}
            max={to || logsQuery.data?.to || today || undefined}
            onChange={(event) => {
              setFrom(event.target.value);
              if (!to && logsQuery.data?.to) setTo(logsQuery.data.to);
            }}
            className="glass-input mt-1 h-9 w-full px-2 text-xs"
          />
        </label>
        <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          To
          <input
            type="date"
            value={to || logsQuery.data?.to || ''}
            min={from || logsQuery.data?.from || undefined}
            max={today || undefined}
            onChange={(event) => {
              setTo(event.target.value);
              if (!from && logsQuery.data?.from) setFrom(logsQuery.data.from);
            }}
            className="glass-input mt-1 h-9 w-full px-2 text-xs"
          />
        </label>
        <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          Product / Project
          <select
            value={projectFilter}
            onChange={(event) => setProjectFilter(event.target.value ? Number(event.target.value) : '')}
            className="glass-input mt-1 h-9 w-full px-2 text-xs"
          >
            <option value="">All</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        {isAdmin && (
          <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Member
            <select
              value={memberId}
              onChange={(event) => setMemberId(event.target.value ? Number(event.target.value) : '')}
              className="glass-input mt-1 h-9 w-full px-2 text-xs"
            >
              <option value="">Everyone</option>
              {(usersQuery.data ?? [])
                .filter((member) => member.isActive)
                .map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
            </select>
          </label>
        )}
      </div>

      <div className="glass-panel overflow-hidden">
        {logsQuery.isLoading ? (
          <p className="px-4 py-12 text-center text-xs text-slate-400">Loading work log...</p>
        ) : logsQuery.isError && !logsQuery.data ? (
          <QueryError title="Unable to load work logs" onRetry={() => void logsQuery.refetch()} retrying={logsQuery.isFetching} />
        ) : entries.length === 0 ? (
          <div className="px-4 py-14 text-center">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">No rows in this range</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Add a row for each task you worked on.</p>
            <button
              type="button"
              onClick={openCreate}
              className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              Add row
            </button>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[880px] text-left text-sm">
                <thead className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Date</th>
                    {isAdmin && <th className="px-4 py-2.5">Member</th>}
                    <th className="px-4 py-2.5">Task</th>
                    <th className="px-4 py-2.5">Hours</th>
                    <th className="px-4 py-2.5">Product / Project</th>
                    <th className="px-4 py-2.5">Video</th>
                    <th className="px-4 py-2.5">Task link</th>
                    <th className="px-4 py-2.5 text-right"> </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {entries.map((entry) => (
                    <tr key={entry.id} className="align-top">
                      <td className="px-4 py-3 whitespace-nowrap text-xs font-medium text-slate-600 dark:text-slate-300">
                        {formatLogDate(entry.workDate)}
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <Avatar name={entry.user.name} color={entry.user.avatarColor} avatarUrl={entry.user.avatarUrl} size="xs" />
                            <span className="text-xs font-medium text-slate-800 dark:text-slate-100">{entry.user.name}</span>
                          </div>
                        </td>
                      )}
                      <td className="px-4 py-3">
                        {entry.taskId ? (
                          <button
                            type="button"
                            onClick={() => openTaskDrawer(entry.taskId!)}
                            className="text-left text-sm font-semibold text-slate-900 hover:text-indigo-600 dark:text-white dark:hover:text-indigo-300"
                          >
                            {entry.taskTitle}
                          </button>
                        ) : (
                          <p className="text-sm font-semibold text-slate-900 dark:text-white">{entry.taskTitle}</p>
                        )}
                        {entry.notes && <p className="mt-0.5 max-w-sm text-xs text-slate-500 dark:text-slate-400">{entry.notes}</p>}
                      </td>
                      <td className="px-4 py-3 text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                        {formatHours(entry.hours)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-200">{entry.productName}</td>
                      <td className="px-4 py-3">
                        <VideoLink url={entry.videoUrl} />
                      </td>
                      <td className="px-4 py-3">
                        <TaskLink entry={entry} onOpenTask={openTaskDrawer} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <RowActions
                          entry={entry}
                          canEdit={canEdit(entry)}
                          confirming={confirmDeleteId === entry.id}
                          deleting={deleteMutation.isPending}
                          onEdit={() => openEdit(entry)}
                          onAskDelete={() => setConfirmDeleteId(entry.id)}
                          onCancelDelete={() => setConfirmDeleteId(null)}
                          onDelete={() => deleteMutation.mutate(entry.id)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/50">
                    <td className="px-4 py-3 text-xs font-semibold text-slate-500" colSpan={isAdmin ? 3 : 2}>
                      Total in this view
                    </td>
                    <td className="px-4 py-3 text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatHours(logsQuery.data?.totalHours ?? 0)}
                    </td>
                    <td colSpan={4} />
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
              {entries.map((entry) => (
                <article key={entry.id} className="space-y-2 px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-semibold text-slate-400">{formatLogDate(entry.workDate)}</p>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">{entry.taskTitle}</p>
                      {isAdmin && <p className="text-[11px] text-slate-500">{entry.user.name}</p>}
                    </div>
                    <p className="text-sm font-bold tabular-nums text-slate-900 dark:text-white">{formatHours(entry.hours)}</p>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{entry.productName}</p>
                  {entry.notes && <p className="text-xs text-slate-500 dark:text-slate-400">{entry.notes}</p>}
                  {(entry.videoUrl || entry.taskUrl || entry.taskId) && (
                    <div className="flex flex-wrap gap-3">
                      {entry.videoUrl && <VideoLink url={entry.videoUrl} />}
                      {(entry.taskUrl || entry.taskId) && <TaskLink entry={entry} onOpenTask={openTaskDrawer} />}
                    </div>
                  )}
                  <RowActions
                    entry={entry}
                    canEdit={canEdit(entry)}
                    confirming={confirmDeleteId === entry.id}
                    deleting={deleteMutation.isPending}
                    onEdit={() => openEdit(entry)}
                    onAskDelete={() => setConfirmDeleteId(entry.id)}
                    onCancelDelete={() => setConfirmDeleteId(null)}
                    onDelete={() => deleteMutation.mutate(entry.id)}
                  />
                </article>
              ))}
              <p className="px-4 py-3 text-xs font-semibold text-slate-500">
                Total in this view: {formatHours(logsQuery.data?.totalHours ?? 0)}
              </p>
            </div>
          </>
        )}
      </div>

      <Modal
        open={formOpen}
        onClose={() => {
          if (saveMutation.isPending) return;
          setFormOpen(false);
          setEditing(null);
        }}
        title={editing ? 'Edit work row' : 'Add work row'}
        subtitle="Date, task, hours, and where the work belongs. Links are optional."
        size="lg"
      >
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Date
              <input
                type="date"
                required
                max={today || undefined}
                value={form.workDate}
                onChange={(event) => setForm((prev) => ({ ...prev, workDate: event.target.value }))}
                className="glass-input mt-1 h-10 w-full px-3 text-sm"
              />
            </label>
            <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Work hours
              <input
                type="number"
                required
                min={0.25}
                max={24}
                step={0.25}
                value={form.hours}
                onChange={(event) => setForm((prev) => ({ ...prev, hours: event.target.value }))}
                className="glass-input mt-1 h-10 w-full px-3 text-sm"
              />
              <span className="mt-1 block font-normal">15-minute steps, from 0.25 to 24.</span>
            </label>
          </div>

          <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Task
            <input
              type="text"
              required
              maxLength={255}
              value={form.taskTitle}
              onChange={(event) => setForm((prev) => ({ ...prev, taskTitle: event.target.value }))}
              placeholder="What you worked on"
              className="glass-input mt-1 h-10 w-full px-3 text-sm"
            />
          </label>

          {user && (
            <div>
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Link a board task</p>
              <input
                type="text"
                value={form.taskQuery}
                onChange={(event) => setForm((prev) => ({ ...prev, taskQuery: event.target.value }))}
                placeholder="Search your tasks"
                className="glass-input mt-1 h-9 w-full px-3 text-xs"
              />
              {myTasks.length > 0 && (
                <div className="mt-1 max-h-32 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700">
                  {myTasks.map((task) => (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => applyTask(task)}
                      className={`block w-full px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 ${
                        form.taskId === task.id ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-200' : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {task.title}
                      {task.project ? <span className="text-slate-400"> · {task.project.name}</span> : null}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Product / Project
              <select
                value={form.projectMode === 'custom' ? 'custom' : form.projectMode === '' ? '' : String(form.projectMode)}
                onChange={(event) => {
                  const value = event.target.value;
                  setForm((prev) => ({
                    ...prev,
                    projectMode: value === 'custom' ? 'custom' : value ? Number(value) : '',
                  }));
                }}
                className="glass-input mt-1 h-10 w-full px-3 text-sm"
              >
                <option value="">Select a project</option>
                {projects.map((project: ProjectListItem) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
                <option value="custom">Other product</option>
              </select>
            </label>
            {form.projectMode === 'custom' && (
              <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Product name
                <input
                  type="text"
                  maxLength={150}
                  value={form.productName}
                  onChange={(event) => setForm((prev) => ({ ...prev, productName: event.target.value }))}
                  placeholder="Client or product"
                  className="glass-input mt-1 h-10 w-full px-3 text-sm"
                />
              </label>
            )}
          </div>

          <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Notes
            <textarea
              rows={2}
              maxLength={1000}
              value={form.notes}
              onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))}
              placeholder="Short summary of what changed"
              className="glass-input mt-1 w-full resize-none px-3 py-2 text-sm"
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Summary video link
              <input
                type="url"
                value={form.videoUrl}
                onChange={(event) => setForm((prev) => ({ ...prev, videoUrl: event.target.value }))}
                placeholder="https://www.loom.com/share/..."
                className="glass-input mt-1 h-10 w-full px-3 text-sm"
              />
            </label>
            <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Task link
              <input
                type="url"
                value={form.taskUrl}
                onChange={(event) => setForm((prev) => ({ ...prev, taskUrl: event.target.value }))}
                placeholder="https://github.com/.../issues/1"
                className="glass-input mt-1 h-10 w-full px-3 text-sm"
              />
            </label>
          </div>

          {formError && <p className="text-xs font-medium text-rose-600 dark:text-rose-300">{formError}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setEditing(null);
              }}
              className="inline-flex h-9 items-center rounded-lg px-3 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="inline-flex h-9 items-center rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {saveMutation.isPending ? 'Saving...' : editing ? 'Save changes' : 'Add row'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function RowActions({
  entry,
  canEdit,
  confirming,
  deleting,
  onEdit,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: {
  entry: WorkLogEntryDTO;
  canEdit: boolean;
  confirming: boolean;
  deleting: boolean;
  onEdit: () => void;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
}) {
  if (!canEdit) return null;
  if (confirming) {
    return (
      <div className="inline-flex items-center gap-1">
        <button
          type="button"
          disabled={deleting}
          onClick={onDelete}
          className="rounded-md bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
        >
          Delete
        </button>
        <button type="button" onClick={onCancelDelete} className="rounded-md px-2 py-1 text-[11px] font-semibold text-slate-500">
          Cancel
        </button>
      </div>
    );
  }
  return (
    <div className="inline-flex items-center gap-1">
      <button
        type="button"
        onClick={onEdit}
        aria-label={`Edit ${entry.taskTitle}`}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
      >
        <Pencil className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={onAskDelete}
        aria-label={`Delete ${entry.taskTitle}`}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
