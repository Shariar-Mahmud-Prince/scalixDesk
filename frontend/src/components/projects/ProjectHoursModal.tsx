import { useQuery } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import { projectsApi } from '../../api/client';
import { Modal } from '../ui/Modal';
import { Avatar } from '../ui/Avatar';
import { useUIStore } from '../../store/ui.store';
import type { ProjectDetail } from '../../types';

interface ProjectHoursModalProps {
  open: boolean;
  onClose: () => void;
  project: ProjectDetail;
}

export function ProjectHoursModal({ open, onClose, project }: ProjectHoursModalProps) {
  const { openTaskDrawer } = useUIStore();
  const hoursQuery = useQuery({
    queryKey: ['project-hours', project.id],
    queryFn: () => projectsApi.getHours(project.id),
    enabled: open,
  });

  const data = hoursQuery.data;

  return (
    <Modal open={open} onClose={onClose} title={`Logged Hours — ${project.name}`} size="lg">
      {hoursQuery.isLoading ? (
        <div className="space-y-2 py-4">
          <div className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
          <div className="h-24 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
        </div>
      ) : !data || data.entryCount === 0 ? (
        <div className="py-8 text-center">
          <Clock className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-xs text-slate-500">No daily work hours have been logged for this project yet.</p>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex items-center justify-between rounded-xl border border-indigo-200/70 bg-indigo-50/70 px-4 py-3 dark:border-indigo-500/30 dark:bg-indigo-500/10">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
                Total Logged Effort
              </p>
              <p className="text-2xl font-bold text-slate-900 dark:text-white">{data.totalHours}h</p>
            </div>
            <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-slate-600 shadow-2xs dark:bg-slate-900 dark:text-slate-300">
              {data.entryCount} work log{data.entryCount === 1 ? '' : 's'}
            </span>
          </div>

          <div>
            <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">By Team Member</h4>
            <div className="space-y-1.5">
              {data.byMember.map((row) => {
                const pct = data.totalHours > 0 ? Math.round((row.hours / data.totalHours) * 100) : 0;
                return (
                  <div
                    key={row.user.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Avatar
                        name={row.user.name}
                        color={row.user.avatarColor}
                        avatarUrl={row.user.avatarUrl}
                        size="xs"
                      />
                      <span className="truncate font-semibold text-slate-800 dark:text-slate-100">{row.user.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-slate-400">{pct}%</span>
                      <span className="font-bold text-indigo-600 dark:text-indigo-300">{row.hours}h</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">By Task / Item</h4>
            <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
              {data.byTask.map((row, idx) => (
                <div
                  key={`${row.taskId ?? row.taskTitle}-${idx}`}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                >
                  {row.taskId ? (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        openTaskDrawer(row.taskId!);
                      }}
                      className="truncate text-left font-medium text-indigo-600 hover:underline dark:text-indigo-300"
                    >
                      #{row.taskId} {row.taskTitle}
                    </button>
                  ) : (
                    <span className="truncate font-medium text-slate-700 dark:text-slate-200">{row.taskTitle}</span>
                  )}
                  <span className="shrink-0 font-bold text-slate-800 dark:text-slate-100">{row.hours}h</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
