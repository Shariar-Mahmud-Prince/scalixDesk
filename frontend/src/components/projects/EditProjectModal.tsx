import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { projectsApi } from '../../api/client';
import { useUIStore } from '../../store/ui.store';
import { getErrorMessage } from '../../lib/api';
import { Modal } from '../ui/Modal';
import { AppDropdown } from '../ui/Popups';
import type { ProjectDetail, ProjectStatus } from '../../types';

interface EditProjectModalProps {
  open: boolean;
  onClose: () => void;
  project: ProjectDetail;
}

const PROJECT_STATUS_OPTIONS = [
  { value: 'ACTIVE' as ProjectStatus, label: 'Active', dotClass: 'bg-emerald-500' },
  { value: 'COMPLETED' as ProjectStatus, label: 'Completed', dotClass: 'bg-indigo-500' },
  { value: 'ARCHIVED' as ProjectStatus, label: 'Archived (Read-only)', dotClass: 'bg-slate-400' },
];

export function EditProjectModal({ open, onClose, project }: EditProjectModalProps) {
  const pushToast = useUIStore((s) => s.pushToast);
  const queryClient = useQueryClient();

  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? '');
  const [status, setStatus] = useState<ProjectStatus>(project.status);

  useEffect(() => {
    if (!open) return;
    setName(project.name);
    setDescription(project.description ?? '');
    setStatus(project.status);
  }, [open, project]);

  const mutation = useMutation({
    mutationFn: () =>
      projectsApi.update(project.id, {
        name: name.trim(),
        description: description.trim() || null,
        status,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['project', project.id] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      pushToast('success', 'Project updated');
      onClose();
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to update project')),
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    mutation.mutate();
  };

  return (
    <Modal open={open} onClose={onClose} title="Edit Project Space" size="md">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Project Name</label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="glass-input w-full px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Description</label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="glass-input w-full px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Status</label>
          <AppDropdown value={status} options={PROJECT_STATUS_OPTIONS} onChange={setStatus} className="w-full" />
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200/80 pt-4 dark:border-slate-800">
          <button type="button" onClick={onClose} className="glass-btn px-3.5 py-2 text-xs font-medium">
            Cancel
          </button>
          <button
            type="submit"
            disabled={mutation.isPending || !name.trim()}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {mutation.isPending ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
