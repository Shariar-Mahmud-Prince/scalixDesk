import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderLock } from 'lucide-react';
import { projectsApi, tasksApi, usersApi } from '../../api/client';
import { useUIStore } from '../../store/ui.store';
import { useAuthStore } from '../../store/auth.store';
import { getErrorMessage } from '../../lib/api';
import { PRIORITY_META, STATUS_META, TASK_STATUSES } from '../../lib/format';
import { Modal } from '../ui/Modal';
import { AppDropdown, AssigneePopup } from '../ui/Popups';
import { AttachmentDropzone } from './AttachmentDropzone';
import type { TaskPriority, TaskStatus } from '../../types';

export function AssignTaskModal() {
  const { assignModalOpen, assignPreset, closeAssignModal, pushToast } = useUIStore();
  const currentUser = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();

  const { data: users = [] } = useQuery({
    queryKey: ['users'],
    queryFn: usersApi.list,
    enabled: assignModalOpen,
  });

  const { data: projects = [] } = useQuery({
    queryKey: ['projects'],
    queryFn: projectsApi.list,
    enabled: assignModalOpen,
  });

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignedToId, setAssignedToId] = useState<number | null>(null);
  const [projectId, setProjectId] = useState<string>('');
  const [priority, setPriority] = useState<TaskPriority>('MEDIUM');
  const [status, setStatus] = useState<TaskStatus>('PENDING');
  const [dueDate, setDueDate] = useState('');
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);

  const selectedProjectIdNum = projectId ? Number(projectId) : null;
  const { data: selectedProjectDetail } = useQuery({
    queryKey: ['project', selectedProjectIdNum],
    queryFn: () => projectsApi.get(selectedProjectIdNum!),
    enabled: assignModalOpen && selectedProjectIdNum !== null,
  });

  const activeUsers = users.filter((u) => {
    if (!u.isActive) return false;
    if (selectedProjectDetail) {
      if (u.role === 'ADMIN' || u.id === selectedProjectDetail.createdById) return true;
      return selectedProjectDetail.members.some((m) => m.userId === u.id);
    }
    if (assignPreset.allowedAssigneeIds?.length && projectId) {
      return assignPreset.allowedAssigneeIds.includes(u.id) || u.role === 'ADMIN';
    }
    return true;
  });

  const activeProjects = projects.filter((p) => p.status !== 'ARCHIVED');

  useEffect(() => {
    if (!assignModalOpen) return;
    setTitle('');
    setDescription('');
    setPriority('MEDIUM');
    setStatus(assignPreset.status ?? 'PENDING');
    setDueDate('');
    setQueuedFiles([]);
    setProjectId(assignPreset.projectId ? String(assignPreset.projectId) : '');
    setAssignedToId(assignPreset.assignedToId ?? currentUser?.id ?? null);
  }, [assignModalOpen, assignPreset, currentUser?.id]);

  const mutation = useMutation({
    mutationFn: async (payload: Parameters<typeof tasksApi.create>[0]) => {
      const created = await tasksApi.create(payload);
      if (queuedFiles.length > 0) {
        try {
          await tasksApi.uploadAttachments(created.id, queuedFiles);
        } catch (uploadErr) {
          pushToast('error', `Task created, but screenshot upload failed: ${getErrorMessage(uploadErr)}`);
        }
      }
      return created;
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['board', created.assignedToId] });
      void queryClient.invalidateQueries({ queryKey: ['team-board'] });
      if (created.projectId) {
        void queryClient.invalidateQueries({ queryKey: ['project-tasks', created.projectId] });
        void queryClient.invalidateQueries({ queryKey: ['project', created.projectId] });
      }
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      pushToast('success', `Task assigned to ${created.assignedTo.name}`);
      closeAssignModal();
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to create task')),
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !assignedToId) return;
    mutation.mutate({
      title: title.trim(),
      description: description.trim() || null,
      assignedToId,
      projectId: projectId ? Number(projectId) : null,
      priority,
      status,
      dueDate: dueDate || null,
    });
  };

  const projectOptions = [
    { value: '', label: 'No Project (Team Board)' },
    ...activeProjects.map((p) => ({
      value: String(p.id),
      label: p.name,
      icon: <FolderLock className="h-3.5 w-3.5 text-indigo-500" />,
    })),
  ];

  const priorityOptions = (['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as TaskPriority[]).map((p) => ({
    value: p,
    label: PRIORITY_META[p].label,
    dotClass: PRIORITY_META[p].dot,
  }));

  const statusOptions = TASK_STATUSES.map((st) => ({
    value: st,
    label: STATUS_META[st].label,
    dotClass: STATUS_META[st].dot,
  }));

  return (
    <Modal
      open={assignModalOpen}
      onClose={closeAssignModal}
      title="Assign New Task"
      subtitle="Assign directly to any team member's column or inside an accessible private project space."
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
            Task Title <span className="text-rose-500">*</span>
          </label>
          <input
            type="text"
            required
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Design YouTube thumbnail for Episode 14"
            className="glass-input w-full px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Description</label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Brief, asset links, acceptance criteria..."
            className="glass-input w-full px-3 py-2 text-sm"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Assign To (Member) <span className="text-rose-500">*</span>
            </label>
            <AssigneePopup
              users={activeUsers}
              value={assignedToId}
              onChange={setAssignedToId}
              placeholder="Select team member..."
              className="w-full"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Project Space (Optional)
            </label>
            <AppDropdown
              value={projectId}
              options={projectOptions}
              onChange={setProjectId}
              searchable={activeProjects.length > 5}
              className="w-full"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Priority</label>
            <AppDropdown value={priority} options={priorityOptions} onChange={setPriority} className="w-full" />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Initial Status</label>
            <AppDropdown value={status} options={statusOptions} onChange={setStatus} className="w-full" />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Due Date</label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="glass-input h-9.5 w-full px-3 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
            Screenshots / Photos (Optional)
          </label>
          <AttachmentDropzone
            files={queuedFiles}
            onFilesChange={setQueuedFiles}
            uploading={mutation.isPending && queuedFiles.length > 0}
            enableGlobalPaste={assignModalOpen}
            compact
          />
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200/80 pt-4 dark:border-slate-800">
          <button type="button" onClick={closeAssignModal} className="glass-btn px-3.5 py-2 text-xs font-medium">
            Cancel
          </button>
          <button
            type="submit"
            disabled={mutation.isPending || !title.trim() || !assignedToId}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-500 disabled:opacity-50"
          >
            {mutation.isPending ? 'Assigning...' : 'Assign Task'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
