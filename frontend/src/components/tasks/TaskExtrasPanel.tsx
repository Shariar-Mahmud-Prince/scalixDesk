import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Link2, ListChecks, Plus, Tag, Trash2, X } from 'lucide-react';
import { labelsApi, tasksApi } from '../../api/client';
import { getErrorMessage } from '../../lib/api';
import { STATUS_META } from '../../lib/format';
import { useUIStore } from '../../store/ui.store';
import type { TaskDependencyDTO, TaskSubtaskDTO, TaskView } from '../../types';

const LABEL_COLORS = ['#6366f1', '#ec4899', '#f59e0b', '#10b981', '#0ea5e9', '#ef4444', '#8b5cf6', '#64748b'];

interface TaskExtrasPanelProps {
  task: TaskView;
  subtasks: TaskSubtaskDTO[];
  dependencies: TaskDependencyDTO[];
  onInvalidate: () => void;
}

export function TaskExtrasPanel({ task, subtasks, dependencies, onInvalidate }: TaskExtrasPanelProps) {
  const queryClient = useQueryClient();
  const { pushToast, openTaskDrawer } = useUIStore();

  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [depInput, setDepInput] = useState('');
  const [labelPickerOpen, setLabelPickerOpen] = useState(false);
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState(LABEL_COLORS[0]);

  const { data: availableLabels = [] } = useQuery({
    queryKey: ['labels', task.projectId ?? 'all'],
    queryFn: () => labelsApi.list(task.projectId ?? undefined),
  });

  const addSubtaskMutation = useMutation({
    mutationFn: (title: string) => tasksApi.addSubtask(task.id, title),
    onSuccess: () => {
      setNewSubtaskTitle('');
      onInvalidate();
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to add subtask')),
  });

  const toggleSubtaskMutation = useMutation({
    mutationFn: ({ subtaskId, isDone }: { subtaskId: number; isDone: boolean }) =>
      tasksApi.updateSubtask(task.id, subtaskId, { isDone }),
    onSuccess: () => onInvalidate(),
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to update subtask')),
  });

  const deleteSubtaskMutation = useMutation({
    mutationFn: (subtaskId: number) => tasksApi.deleteSubtask(task.id, subtaskId),
    onSuccess: () => onInvalidate(),
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to delete subtask')),
  });

  const addDepMutation = useMutation({
    mutationFn: (dependsOnId: number) => tasksApi.addDependency(task.id, dependsOnId),
    onSuccess: () => {
      setDepInput('');
      onInvalidate();
      pushToast('success', 'Dependency added');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to add dependency')),
  });

  const removeDepMutation = useMutation({
    mutationFn: (dependsOnId: number) => tasksApi.removeDependency(task.id, dependsOnId),
    onSuccess: () => onInvalidate(),
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to remove dependency')),
  });

  const setLabelsMutation = useMutation({
    mutationFn: (labelIds: number[]) => tasksApi.setLabels(task.id, labelIds),
    onSuccess: () => onInvalidate(),
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to update labels')),
  });

  const createLabelMutation = useMutation({
    mutationFn: () =>
      labelsApi.create({
        name: newLabelName.trim(),
        color: newLabelColor,
        projectId: task.projectId ?? null,
      }),
    onSuccess: (created) => {
      setNewLabelName('');
      void queryClient.invalidateQueries({ queryKey: ['labels'] });
      const currentIds = (task.labels ?? []).map((l) => l.id);
      setLabelsMutation.mutate([...currentIds, created.id]);
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to create label')),
  });

  const assignedLabelIds = new Set((task.labels ?? []).map((l) => l.id));
  const doneCount = subtasks.filter((s) => s.isDone).length;
  const pct = subtasks.length > 0 ? Math.round((doneCount / subtasks.length) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* Labels */}
      <div>
        <div className="flex items-center justify-between">
          <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
            <Tag className="h-3.5 w-3.5 text-indigo-500" />
            Labels
          </h3>
          <button
            type="button"
            onClick={() => setLabelPickerOpen((open) => !open)}
            className="text-xs font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
          >
            {labelPickerOpen ? 'Done' : '+ Manage'}
          </button>
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5">
          {(task.labels ?? []).length === 0 ? (
            <span className="text-xs text-slate-400">No labels assigned</span>
          ) : (
            (task.labels ?? []).map((label) => (
              <span
                key={label.id}
                style={{ backgroundColor: `${label.color}1a`, color: label.color, borderColor: `${label.color}40` }}
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold"
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: label.color }} />
                {label.name}
                {labelPickerOpen && (
                  <button
                    type="button"
                    onClick={() =>
                      setLabelsMutation.mutate((task.labels ?? []).filter((l) => l.id !== label.id).map((l) => l.id))
                    }
                    className="ml-0.5 hover:opacity-75"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))
          )}
        </div>

        {labelPickerOpen && (
          <div className="mt-2.5 space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            {availableLabels.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {availableLabels.map((label) => {
                  const active = assignedLabelIds.has(label.id);
                  return (
                    <button
                      key={label.id}
                      type="button"
                      onClick={() => {
                        const next = active
                          ? (task.labels ?? []).filter((l) => l.id !== label.id).map((l) => l.id)
                          : [...(task.labels ?? []).map((l) => l.id), label.id];
                        setLabelsMutation.mutate(next);
                      }}
                      style={
                        active
                          ? { backgroundColor: label.color, color: '#fff', borderColor: label.color }
                          : { borderColor: `${label.color}55`, color: label.color }
                      }
                      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition"
                    >
                      {active && <Check className="h-3 w-3" />}
                      {label.name}
                    </button>
                  );
                })}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newLabelName.trim() || createLabelMutation.isPending) return;
                createLabelMutation.mutate();
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="text"
                value={newLabelName}
                maxLength={50}
                onChange={(e) => setNewLabelName(e.target.value)}
                placeholder="New label name (e.g. Bug, Client)"
                className="glass-input h-8 min-w-[150px] flex-1 px-2.5 text-xs"
              />
              <div className="flex items-center gap-1">
                {LABEL_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Color ${c}`}
                    onClick={() => setNewLabelColor(c)}
                    style={{ backgroundColor: c }}
                    className={`h-4 w-4 rounded-full transition ${
                      newLabelColor === c ? 'ring-2 ring-slate-900 ring-offset-1 dark:ring-white' : ''
                    }`}
                  />
                ))}
              </div>
              <button
                type="submit"
                disabled={!newLabelName.trim() || createLabelMutation.isPending}
                className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                Create
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Subtasks */}
      <div>
        <div className="flex items-center justify-between">
          <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
            <ListChecks className="h-3.5 w-3.5 text-indigo-500" />
            Subtasks ({doneCount}/{subtasks.length})
          </h3>
          {subtasks.length > 0 && <span className="text-[11px] font-semibold text-slate-500">{pct}%</span>}
        </div>

        {subtasks.length > 0 && (
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
        )}

        <div className="mt-2 space-y-1.5">
          {subtasks.map((sub) => (
            <div
              key={sub.id}
              className="group flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950/60"
            >
              <button
                type="button"
                onClick={() => toggleSubtaskMutation.mutate({ subtaskId: sub.id, isDone: !sub.isDone })}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                    sub.isDone
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {sub.isDone && <Check className="h-3 w-3" />}
                </span>
                <span className={sub.isDone ? 'text-slate-400 line-through' : 'text-slate-700 dark:text-slate-200'}>
                  {sub.title}
                </span>
              </button>
              <button
                type="button"
                aria-label="Delete subtask"
                onClick={() => deleteSubtaskMutation.mutate(sub.id)}
                className="text-slate-400 opacity-0 transition hover:text-rose-500 group-hover:opacity-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newSubtaskTitle.trim() || addSubtaskMutation.isPending) return;
              addSubtaskMutation.mutate(newSubtaskTitle.trim());
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              value={newSubtaskTitle}
              maxLength={255}
              onChange={(e) => setNewSubtaskTitle(e.target.value)}
              placeholder="Add a subtask..."
              className="glass-input h-8 flex-1 px-2.5 text-xs"
            />
            <button
              type="submit"
              disabled={!newSubtaskTitle.trim() || addSubtaskMutation.isPending}
              className="glass-btn inline-flex h-8 items-center gap-1 px-2.5 text-xs font-semibold disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>
          </form>
        </div>
      </div>

      {/* Dependencies (Blocked By) */}
      <div>
        <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
          <Link2 className="h-3.5 w-3.5 text-indigo-500" />
          Blocked By ({dependencies.length})
        </h3>

        <div className="mt-2 space-y-1.5">
          {dependencies.map((dep) => (
            <div
              key={dep.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950/60"
            >
              <button
                type="button"
                onClick={() => openTaskDrawer(dep.dependsOn.id)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-indigo-600"
              >
                <span className={`h-2 w-2 shrink-0 rounded-full ${STATUS_META[dep.dependsOn.status].dot}`} />
                <span className="truncate font-medium">#{dep.dependsOn.id} {dep.dependsOn.title}</span>
              </button>
              <button
                type="button"
                aria-label="Remove dependency"
                onClick={() => removeDepMutation.mutate(dep.dependsOnId)}
                className="text-slate-400 hover:text-rose-500"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const idNum = Number(depInput.replace(/^#/, '').trim());
              if (!Number.isInteger(idNum) || idNum <= 0 || addDepMutation.isPending) return;
              addDepMutation.mutate(idNum);
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              value={depInput}
              onChange={(e) => setDepInput(e.target.value)}
              placeholder="Link blocking task ID (e.g. 42)"
              className="glass-input h-8 flex-1 px-2.5 text-xs"
            />
            <button
              type="submit"
              disabled={!depInput.trim() || addDepMutation.isPending}
              className="glass-btn inline-flex h-8 items-center gap-1 px-2.5 text-xs font-semibold disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Link
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
