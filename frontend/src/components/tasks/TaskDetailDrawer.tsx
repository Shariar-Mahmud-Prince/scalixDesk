import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Folder, FolderLock, Image as ImageIcon, Lock, Pencil, Send, ShieldAlert, Trash2, X } from 'lucide-react';
import { projectsApi, tasksApi, usersApi } from '../../api/client';
import { useUIStore } from '../../store/ui.store';
import { getErrorMessage, resolveMediaUrl } from '../../lib/api';
import { formatDueDate, formatRelativeTime, isOverdue, PRIORITY_META, STATUS_META, TASK_STATUSES } from '../../lib/format';
import { DueCountdown } from './DueCountdown';
import { Avatar } from '../ui/Avatar';
import { InlineStatusSelect, PriorityBadge } from '../ui/Badge';
import { AppDropdown, AssigneePopup } from '../ui/Popups';
import { ImageLightbox } from '../ui/ImageLightbox';
import { AttachmentDropzone } from './AttachmentDropzone';
import { TaskExtrasPanel } from './TaskExtrasPanel';
import { NotionEditor } from '../editor/NotionEditor';
import { RichDescription } from '../editor/RichDescription';
import type { TaskAttachmentDTO, TaskPriority, TaskStatus } from '../../types';

export function TaskDetailDrawer() {
  const { activeTaskId, closeTaskDrawer, pushToast } = useUIStore();
  const queryClient = useQueryClient();

  const [isEditing, setIsEditing] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  // Edit form fields (Admin only)
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignedToId, setAssignedToId] = useState<number | null>(null);
  const [projectId, setProjectId] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('MEDIUM');
  const [status, setStatus] = useState<TaskStatus>('PENDING');
  const [dueDate, setDueDate] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['task', activeTaskId],
    queryFn: () => tasksApi.get(activeTaskId!),
    enabled: activeTaskId !== null,
  });

  const { data: users = [] } = useQuery({
    queryKey: ['users'],
    queryFn: usersApi.list,
    enabled: activeTaskId !== null && isEditing,
  });

  const { data: projects = [] } = useQuery({
    queryKey: ['projects'],
    queryFn: projectsApi.list,
    enabled: activeTaskId !== null && isEditing,
  });

  useEffect(() => {
    setIsEditing(false);
    setConfirmDelete(false);
    setCommentText('');
    setLightboxIndex(null);
  }, [activeTaskId]);

  useEffect(() => {
    if (!data?.task) return;
    const t = data.task;
    setTitle(t.title);
    setDescription(t.description ?? '');
    setAssignedToId(t.assignedToId);
    setProjectId(t.projectId ? String(t.projectId) : '');
    setPriority(t.priority);
    setStatus(t.status);
    setDueDate(t.dueDate ?? '');
  }, [data?.task]);

  useEffect(() => {
    if (activeTaskId === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && lightboxIndex === null) closeTaskDrawer();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTaskId, lightboxIndex, closeTaskDrawer]);

  const invalidateTaskRelated = (
    assigneeIds: Array<number | null | undefined>,
    projectIds: Array<number | null | undefined>,
  ) => {
    if (activeTaskId) void queryClient.invalidateQueries({ queryKey: ['task', activeTaskId] });
    for (const id of new Set(assigneeIds.filter((x): x is number => typeof x === 'number'))) {
      void queryClient.invalidateQueries({ queryKey: ['board', id] });
    }
    for (const id of new Set(projectIds.filter((x): x is number => typeof x === 'number'))) {
      void queryClient.invalidateQueries({ queryKey: ['project-tasks', id] });
      void queryClient.invalidateQueries({ queryKey: ['project', id] });
    }
    void queryClient.invalidateQueries({ queryKey: ['team-board'] });
    void queryClient.invalidateQueries({ queryKey: ['projects'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const updateMutation = useMutation({
    mutationFn: (payload: Parameters<typeof tasksApi.update>[1]) => tasksApi.update(activeTaskId!, payload),
    onSuccess: (updated) => {
      invalidateTaskRelated([data?.task.assignedToId, updated.assignedToId], [data?.task.projectId, updated.projectId]);
      setIsEditing(false);
      pushToast('success', 'Task updated');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to update task')),
  });

  const statusMutation = useMutation({
    mutationFn: (nextStatus: TaskStatus) => tasksApi.updateStatus(activeTaskId!, nextStatus),
    onSuccess: (updated) => {
      invalidateTaskRelated([updated.assignedToId], [updated.projectId]);
      pushToast('success', `Status updated to ${STATUS_META[updated.status].label}`);
      if (updated.status === 'DONE') closeTaskDrawer();
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to update status')),
  });

  const deleteMutation = useMutation({
    mutationFn: () => tasksApi.delete(activeTaskId!),
    onSuccess: () => {
      invalidateTaskRelated([data?.task.assignedToId], [data?.task.projectId]);
      pushToast('success', 'Task deleted');
      closeTaskDrawer();
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to delete task')),
  });

  const addCommentMutation = useMutation({
    mutationFn: (content: string) => tasksApi.addComment(activeTaskId!, content),
    onSuccess: () => {
      setCommentText('');
      invalidateTaskRelated([data?.task.assignedToId], [data?.task.projectId]);
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to add comment')),
  });

  const deleteCommentMutation = useMutation({
    mutationFn: (commentId: number) => tasksApi.deleteComment(activeTaskId!, commentId),
    onSuccess: () => {
      invalidateTaskRelated([data?.task.assignedToId], [data?.task.projectId]);
      pushToast('success', 'Comment removed');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to delete comment')),
  });

  const uploadAttachmentsMutation = useMutation({
    mutationFn: (files: File[]) => tasksApi.uploadAttachments(activeTaskId!, files),
    onSuccess: (added) => {
      invalidateTaskRelated([data?.task.assignedToId], [data?.task.projectId]);
      pushToast('success', `Uploaded ${added.length} screenshot${added.length === 1 ? '' : 's'}`);
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to upload screenshots')),
  });

  const deleteAttachmentMutation = useMutation({
    mutationFn: (attachment: TaskAttachmentDTO) => tasksApi.deleteAttachment(activeTaskId!, attachment.id),
    onSuccess: () => {
      setLightboxIndex(null);
      invalidateTaskRelated([data?.task.assignedToId], [data?.task.projectId]);
      pushToast('success', 'Attachment deleted from disk');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to delete attachment')),
  });

  if (activeTaskId === null) return null;

  const task = data?.task;
  const comments = data?.comments ?? [];

  const handleEditSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !assignedToId) return;
    updateMutation.mutate({
      title: title.trim(),
      description: description.trim() || null,
      assignedToId,
      projectId: projectId ? Number(projectId) : null,
      priority,
      status,
      dueDate: dueDate || null,
    });
  };

  const handleCommentSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    addCommentMutation.mutate(commentText.trim());
  };

  const editableUsers = users.filter((u) => u.isActive || u.id === task?.assignedToId);
  const projectOptions = [
    { value: '', label: 'No Project' },
    ...projects
      .filter((p) => p.status !== 'ARCHIVED' || p.id === task?.projectId)
      .map((p) => ({
        value: String(p.id),
        label: p.name,
        icon: <FolderLock className="h-3.5 w-3.5 text-indigo-500" />,
      })),
  ];
  const statusOptions = TASK_STATUSES.map((st) => ({
    value: st,
    label: STATUS_META[st].label,
    dotClass: STATUS_META[st].dot,
  }));
  const priorityOptions = (['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as TaskPriority[]).map((p) => ({
    value: p,
    label: PRIORITY_META[p].label,
    dotClass: PRIORITY_META[p].dot,
  }));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 backdrop-blur-xs sm:items-stretch sm:justify-end"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeTaskDrawer();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Task details"
    >
      <div className="glass-modal animate-sheet sm:animate-none pb-safe flex max-h-[92vh] w-full max-w-xl flex-col rounded-t-2xl border-b-0 sm:h-full sm:max-h-none sm:rounded-l-2xl sm:rounded-tr-none sm:border-y-0 sm:border-r-0">
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">TASK-{activeTaskId}</span>
            {task && !task.permissions.canEdit && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <Lock className="h-3 w-3" />
                {task.permissions.canUpdateStatus ? 'Status Editable' : 'Read-only'}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {task?.permissions.canEdit && !isEditing && (
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className="glass-btn inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </button>
            )}
            {task?.permissions.canDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            )}
            <button
              type="button"
              onClick={closeTaskDrawer}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
              aria-label="Close drawer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Delete confirmation bar */}
        {confirmDelete && task?.permissions.canDelete && (
          <div className="flex items-center justify-between gap-3 border-b border-rose-200 bg-rose-50 px-5 py-3 text-xs dark:border-rose-900/50 dark:bg-rose-950/40">
            <span className="font-medium text-rose-800 dark:text-rose-200">
              Permanently delete this task and all its comments?
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-md px-2.5 py-1 font-medium text-slate-600 hover:bg-white dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate()}
                className="rounded-md bg-rose-600 px-2.5 py-1 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {deleteMutation.isPending ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5">
          {isLoading ? (
            <div className="space-y-3">
              <div className="h-6 w-2/3 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-24 animate-pulse rounded bg-slate-100 dark:bg-slate-800/60" />
            </div>
          ) : error || !task ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-rose-200 bg-rose-50 p-6 text-center dark:border-rose-900/60 dark:bg-rose-950/30">
              <ShieldAlert className="h-8 w-8 text-rose-500" />
              <p className="mt-2 text-sm font-semibold text-rose-800 dark:text-rose-200">Unable to load task</p>
              <p className="mt-1 text-xs text-rose-600 dark:text-rose-300">
                {getErrorMessage(error, 'Task not found or access denied.')}
              </p>
            </div>
          ) : isEditing && task.permissions.canEdit ? (
            <form onSubmit={handleEditSubmit} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="glass-input w-full px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Description</label>
                <NotionEditor value={description} onChange={setDescription} />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Assigned To</label>
                  <AssigneePopup users={editableUsers} value={assignedToId} onChange={setAssignedToId} className="w-full" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Project Space</label>
                  <AppDropdown value={projectId} options={projectOptions} onChange={setProjectId} className="w-full" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Status</label>
                  <AppDropdown size="sm" value={status} options={statusOptions} onChange={setStatus} className="w-full" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Priority</label>
                  <AppDropdown size="sm" value={priority} options={priorityOptions} onChange={setPriority} className="w-full" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Due Date</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="glass-input h-8 w-full px-2.5 text-xs"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button type="button" onClick={() => setIsEditing(false)} className="glass-btn px-3 py-1.5 text-xs font-medium">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updateMutation.isPending}
                  className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-6">
              <div>
                <h2
                  className={`text-lg font-bold ${
                    task.status === 'DONE'
                      ? 'text-slate-500 line-through decoration-2 decoration-slate-500 dark:text-slate-400'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {task.title}
                </h2>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <InlineStatusSelect
                    status={task.status}
                    canUpdate={task.permissions.canUpdateStatus}
                    disabled={statusMutation.isPending}
                    onChange={(nextStatus) => statusMutation.mutate(nextStatus)}
                  />
                  <PriorityBadge priority={task.priority} />
                  {task.project && (
                    <Link
                      to={`/projects/${task.project.id}`}
                      onClick={closeTaskDrawer}
                      className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-200"
                    >
                      <Folder className="h-3 w-3" />
                      {task.project.name}
                    </Link>
                  )}
                </div>
              </div>

              {!task.permissions.canEdit && (
                <div className="flex items-start gap-2 rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>
                    Task title, description, priority, due date, and assignee are Admin-only.
                    {task.permissions.canUpdateStatus ? ' As the assigned member, you can update the status pill above.' : ''}
                    {task.permissions.canDelete ? ' Because you created this task, you may delete it.' : ''}
                  </span>
                </div>
              )}

              {/* Metadata Grid */}
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/50">
                <div>
                  <span className="text-[11px] font-medium text-slate-400 uppercase">Assigned To</span>
                  <Link
                    to={`/boards/${task.assignedTo.id}`}
                    onClick={closeTaskDrawer}
                    className="mt-1 flex items-center gap-2 hover:text-indigo-600"
                  >
                    <Avatar
                      name={task.assignedTo.name}
                      color={task.assignedTo.avatarColor}
                      avatarUrl={task.assignedTo.avatarUrl}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-800 dark:text-slate-100">{task.assignedTo.name}</p>
                      <p className="truncate text-[11px] text-slate-500">
                        {[task.assignedTo.department, task.assignedTo.designation].filter(Boolean).join(' · ') || 'No department'}
                      </p>
                    </div>
                  </Link>
                </div>

                <div>
                  <span className="text-[11px] font-medium text-slate-400 uppercase">Assigned By</span>
                  {task.createdBy ? (
                    <Link
                      to={`/boards/${task.createdBy.id}`}
                      onClick={closeTaskDrawer}
                      className="mt-1 flex items-center gap-2 hover:text-indigo-600"
                    >
                      <Avatar
                        name={task.createdBy.name}
                        color={task.createdBy.avatarColor}
                        avatarUrl={task.createdBy.avatarUrl}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-800 dark:text-slate-100">{task.createdBy.name}</p>
                        <p className="truncate text-[11px] text-slate-500">{task.createdBy.designation || task.createdBy.role}</p>
                      </div>
                    </Link>
                  ) : (
                    <p className="mt-1 text-slate-400">—</p>
                  )}
                </div>

                <div>
                  <span className="text-[11px] font-medium text-slate-400 uppercase">Due Date</span>
                  <p
                    className={`mt-1 inline-flex items-center gap-1.5 font-semibold ${
                      isOverdue(task.dueDate, task.status)
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <Calendar className="h-3.5 w-3.5" />
                    {formatDueDate(task.dueDate)}
                    <DueCountdown dueDate={task.dueDate} status={task.status} />
                  </p>
                </div>

                <div>
                  <span className="text-[11px] font-medium text-slate-400 uppercase">Created</span>
                  <p className="mt-1 font-medium text-slate-700 dark:text-slate-200">{formatRelativeTime(task.createdAt)}</p>
                </div>
              </div>

              {/* Description */}
              <div>
                <h3 className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  Description
                </h3>
                <div className="mt-2 rounded-xl border border-slate-200/80 bg-white p-3.5 text-sm leading-6 text-slate-700 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-200">
                  <RichDescription value={task.description} />
                </div>
              </div>

              {/* Labels, Subtasks & Dependencies */}
              <TaskExtrasPanel
                task={task}
                subtasks={data.subtasks ?? []}
                dependencies={data.dependencies ?? []}
                onInvalidate={() => invalidateTaskRelated([task.assignedToId], [task.projectId])}
              />

              {/* Screenshots & Photos Gallery */}
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                    <ImageIcon className="h-3.5 w-3.5 text-indigo-500" />
                    Screenshots &amp; Photos ({task.attachments?.length ?? 0})
                  </h3>
                </div>

                {task.attachments && task.attachments.length > 0 && (
                  <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {task.attachments.map((att, idx) => (
                      <div
                        key={att.id}
                        className="group relative overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50 transition hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-950"
                      >
                        <button
                          type="button"
                          onClick={() => setLightboxIndex(idx)}
                          className="block w-full text-left focus:outline-none"
                        >
                          <img
                            src={resolveMediaUrl(att.fileUrl) ?? ''}
                            alt={att.fileName}
                            className="h-28 w-full object-cover transition duration-200 group-hover:scale-[1.03]"
                          />
                        </button>

                        {att.canDelete && (
                          <button
                            type="button"
                            disabled={deleteAttachmentMutation.isPending}
                            onClick={() => {
                              if (window.confirm(`Delete "${att.fileName}" permanently?`)) {
                                deleteAttachmentMutation.mutate(att);
                              }
                            }}
                            className="absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/75 text-white opacity-0 transition group-hover:opacity-100 hover:bg-rose-600 focus:opacity-100"
                            title="Delete attachment"
                            aria-label={`Delete ${att.fileName}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}

                        <div className="border-t border-slate-200/70 bg-white px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900">
                          <p className="truncate text-[11px] font-medium text-slate-700 dark:text-slate-200">
                            {att.fileName}
                          </p>
                          <p className="truncate text-[10px] text-slate-400">
                            {att.uploadedBy.name} · {formatRelativeTime(att.createdAt)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {task.permissions.canUploadAttachment && (
                  <div className="mt-3">
                    <AttachmentDropzone
                      onImmediateUpload={(newFiles) => uploadAttachmentsMutation.mutate(newFiles)}
                      uploading={uploadAttachmentsMutation.isPending}
                      enableGlobalPaste={!isEditing && lightboxIndex === null}
                      compact
                    />
                  </div>
                )}
              </div>

              {/* Comments Thread */}
              <div>
                <h3 className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  Comments ({comments.length})
                </h3>
                <div className="mt-3 space-y-3">
                  {comments.length === 0 ? (
                    <p className="text-xs text-slate-400">No comments yet. Start the discussion below.</p>
                  ) : (
                    comments.map((comment) => (
                      <div
                        key={comment.id}
                        className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Avatar
                              name={comment.user.name}
                              color={comment.user.avatarColor}
                              avatarUrl={comment.user.avatarUrl}
                              size="xs"
                            />
                            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                              {comment.user.name}
                            </span>
                            <span className="text-[11px] text-slate-400">{formatRelativeTime(comment.createdAt)}</span>
                          </div>
                          {comment.canDelete && (
                            <button
                              type="button"
                              onClick={() => deleteCommentMutation.mutate(comment.id)}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                              title="Delete comment"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                        <p className="mt-2 text-xs leading-5 whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                          {comment.content}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Add Comment Footer */}
        {task && !isEditing && task.permissions.canComment && (
          <form
            onSubmit={handleCommentSubmit}
            className="flex items-center gap-2 border-t border-slate-200/80 bg-slate-50/80 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60"
          >
            <input
              type="text"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Write a comment..."
              className="glass-input flex-1 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={addCommentMutation.isPending || !commentText.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              Post
            </button>
          </form>
        )}
      </div>

      {/* Fullscreen Lightbox Modal */}
      <ImageLightbox
        attachments={task?.attachments ?? []}
        activeIndex={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onChangeIndex={setLightboxIndex}
        onDelete={(att) => {
          if (window.confirm(`Delete "${att.fileName}" permanently?`)) {
            deleteAttachmentMutation.mutate(att);
          }
        }}
      />
    </div>
  );
}
