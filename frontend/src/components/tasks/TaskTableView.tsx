import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Eye, FolderLock, Image as ImageIcon, Lock, Plus, Trash2 } from 'lucide-react';
import type { TaskStatus, TaskView, UserSummary } from '../../types';
import { compareTasksDoneFirst, formatDueDate, isOverdue, partitionDoneTasks } from '../../lib/format';
import { DueCountdown } from './DueCountdown';
import { InlineStatusSelect, PriorityBadge } from '../ui/Badge';
import { Avatar } from '../ui/Avatar';
import { useAuthStore } from '../../store/auth.store';

interface TaskTableViewProps {
  members: UserSummary[];
  tasks: TaskView[];
  onSelectTask: (task: TaskView) => void;
  onStatusChange: (task: TaskView, nextStatus: TaskStatus) => void;
  onDeleteTask: (task: TaskView) => void;
  onAddTaskForMember?: (member: UserSummary) => void;
  canAddTasks?: boolean;
}

/**
 * Member-grouped Table View (Monday.com / ClickUp style).
 * Collapsible glass sections per member with inline Status selector and a quick
 * `+ Assign task to [Member Name]` action row at the bottom of every group.
 */
export function TaskTableView({
  members,
  tasks,
  onSelectTask,
  onStatusChange,
  onDeleteTask,
  onAddTaskForMember,
  canAddTasks = true,
}: TaskTableViewProps) {
  const [collapsedIds, setCollapsedIds] = useState<Record<number, boolean>>({});
  const [doneExpandedIds, setDoneExpandedIds] = useState<Record<number, boolean>>({});
  const compact = useAuthStore((s) => s.user?.preferences?.compactMode ?? false);
  const cellPad = compact ? 'px-3.5 py-2' : 'px-4 py-3';

  const toggleGroup = (memberId: number) => {
    setCollapsedIds((prev) => ({ ...prev, [memberId]: !prev[memberId] }));
  };

  const tasksByMember = useMemo(() => {
    const map = new Map<number, TaskView[]>();
    for (const m of members) map.set(m.id, []);
    for (const task of tasks) {
      const list = map.get(task.assignedToId);
      if (list) list.push(task);
    }
    return map;
  }, [members, tasks]);

  if (members.length === 0) {
    return (
      <div className="glass-panel p-12 text-center text-sm text-slate-500 dark:text-slate-400">
        No team members match the current filter.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {members.map((member) => {
        const memberTasks = [...(tasksByMember.get(member.id) ?? [])].sort(compareTasksDoneFirst);
        const { done: doneTasks, open: openTasks } = partitionDoneTasks(memberTasks);
        const doneExpanded = Boolean(doneExpandedIds[member.id]);
        const collapsed = Boolean(collapsedIds[member.id]);
        const doneCount = memberTasks.filter((t) => t.status === 'DONE').length;

        return (
          <section key={member.id} className="glass-panel overflow-hidden">
            {/* Collapsible Member Group Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/60 bg-white/40 px-4 py-3 dark:border-white/10 dark:bg-white/[0.03]">
              <button
                type="button"
                onClick={() => toggleGroup(member.id)}
                className="flex min-w-0 items-center gap-2.5 text-left"
              >
                <span className="rounded-md p-0.5 text-slate-500 transition hover:bg-white/60 dark:text-slate-400 dark:hover:bg-white/10">
                  {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </span>
                <Avatar name={member.name} color={member.avatarColor} avatarUrl={member.avatarUrl} size="sm" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">{member.name}</h3>
                    {member.department && (
                      <span className="rounded-md bg-white/70 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-white/10 dark:text-slate-300">
                        {member.department}
                      </span>
                    )}
                    {member.designation && (
                      <span className="text-xs text-slate-500 dark:text-slate-400">{member.designation}</span>
                    )}
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-2">
                <span className="rounded-full bg-indigo-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-400/20 dark:text-indigo-200">
                  {memberTasks.length} task{memberTasks.length === 1 ? '' : 's'}
                </span>
                {memberTasks.length > 0 && (
                  <span className="hidden rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 sm:inline dark:bg-emerald-400/15 dark:text-emerald-200">
                    {doneCount} done
                  </span>
                )}
              </div>
            </div>

            {!collapsed && (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200/60 text-left text-xs dark:divide-white/10">
                  <thead className="bg-white/30 text-[11px] tracking-wider text-slate-500 uppercase dark:bg-slate-950/30 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Task Title</th>
                      <th className="px-4 py-2.5 font-semibold">Status</th>
                      <th className="px-4 py-2.5 font-semibold">Priority</th>
                      <th className="px-4 py-2.5 font-semibold">Assigned By</th>
                      <th className="px-4 py-2.5 font-semibold">Project</th>
                      <th className="px-4 py-2.5 font-semibold">Due Date</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/50 dark:divide-white/[0.07]">
                    {memberTasks.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-5 text-center text-xs text-slate-400 dark:text-slate-500">
                          No tasks assigned to {member.name}.
                        </td>
                      </tr>
                    ) : (
                      <>
                      {doneTasks.length > 0 && (
                        <tr className="bg-slate-500/[0.04] dark:bg-white/[0.03]">
                          <td colSpan={7} className="p-0">
                            <button
                              type="button"
                              onClick={() => setDoneExpandedIds((prev) => ({ ...prev, [member.id]: !prev[member.id] }))}
                              className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-xs font-semibold text-slate-500 dark:text-slate-400"
                              aria-expanded={doneExpanded}
                            >
                              {doneExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                              <span className="line-through decoration-slate-400">Done</span>
                              <span className="rounded-full bg-slate-500/10 px-1.5 py-0.5 text-[10px]">{doneTasks.length}</span>
                            </button>
                          </td>
                        </tr>
                      )}
                      {[...(doneExpanded ? [...doneTasks, ...openTasks] : openTasks)].map((task) => {
                        const overdue = isOverdue(task.dueDate, task.status);
                        return (
                          <tr
                            key={task.id}
                            onClick={() => {
                              if (!task.isMasked) onSelectTask(task);
                            }}
                            className={`transition ${
                              task.isMasked
                                ? 'bg-slate-500/[0.04] text-slate-400'
                                : 'cursor-pointer hover:bg-white/55 dark:hover:bg-white/[0.05]'
                            }`}
                          >
                            <td className={`max-w-[280px] ${cellPad} font-medium text-slate-900 dark:text-slate-100`}>
                              {task.isMasked ? (
                                <span className="inline-flex items-center gap-1.5 text-slate-500 italic dark:text-slate-400">
                                  <FolderLock className="h-3.5 w-3.5 shrink-0" />
                                  Private Project Task
                                </span>
                              ) : (
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`truncate font-semibold ${
                                      task.status === 'DONE' ? 'text-slate-500 line-through decoration-2 decoration-slate-500 dark:text-slate-400' : ''
                                    }`}
                                  >
                                    {task.title}
                                  </span>
                                  {task.attachments && task.attachments.length > 0 && (
                                    <span
                                      title={`${task.attachments.length} image(s) attached`}
                                      className="inline-flex shrink-0 items-center gap-0.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                                    >
                                      <ImageIcon className="h-2.5 w-2.5" />
                                      {task.attachments.length}
                                    </span>
                                  )}
                                  {!task.permissions.canEdit && (
                                    <span title="Details editable by Admin only" className="shrink-0 text-slate-400">
                                      <Lock className="h-3 w-3" />
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>

                            <td className="px-4 py-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <InlineStatusSelect
                                status={task.status}
                                canUpdate={task.permissions.canUpdateStatus && !task.isMasked}
                                onChange={(nextStatus) => onStatusChange(task, nextStatus)}
                              />
                            </td>

                            <td className="px-4 py-3 whitespace-nowrap">
                              <PriorityBadge priority={task.priority} />
                            </td>

                            <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                              {task.createdBy ? (
                                <div className="flex items-center gap-1.5">
                                  <Avatar
                                    name={task.createdBy.name}
                                    color={task.createdBy.avatarColor}
                                    avatarUrl={task.createdBy.avatarUrl}
                                    size="xs"
                                  />
                                  <span>{task.createdBy.name}</span>
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>

                            <td className="px-4 py-3 whitespace-nowrap">
                              {task.project ? (
                                <span className="rounded-md bg-indigo-500/12 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-200">
                                  {task.project.name}
                                </span>
                              ) : task.isMasked ? (
                                <span className="text-slate-400">Private</span>
                              ) : (
                                <span className="text-slate-400">Board</span>
                              )}
                            </td>

                            <td className="px-4 py-3 whitespace-nowrap">
                              <span
                                className={
                                  overdue
                                    ? 'font-semibold text-rose-600 dark:text-rose-400'
                                    : 'text-slate-600 dark:text-slate-300'
                                }
                              >
                                <span className="inline-flex items-center gap-1.5">
                                  {formatDueDate(task.dueDate)}
                                  <DueCountdown dueDate={task.dueDate} status={task.status} />
                                </span>
                              </span>
                            </td>

                            <td className="px-4 py-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center justify-end gap-1">
                                {!task.isMasked && (
                                  <button
                                    type="button"
                                    onClick={() => onSelectTask(task)}
                                    className="rounded-md p-1.5 text-slate-500 hover:bg-white/70 hover:text-indigo-600 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-indigo-300"
                                    title="View task details"
                                  >
                                    <Eye className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {task.permissions.canDelete && (
                                  <button
                                    type="button"
                                    onClick={() => onDeleteTask(task)}
                                    className="rounded-md p-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                                    title="Delete task"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      </>
                    )}

                    {/* Quick "+ Assign task to [Member Name]" action row */}
                    {canAddTasks && onAddTaskForMember && (
                      <tr className="bg-indigo-500/[0.03] dark:bg-indigo-400/[0.04]">
                        <td colSpan={7} className="p-0">
                          <button
                            type="button"
                            onClick={() => onAddTaskForMember(member)}
                            className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-xs font-semibold text-indigo-600 transition hover:bg-indigo-500/10 dark:text-indigo-300 dark:hover:bg-indigo-400/15"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Assign task to {member.name}
                          </button>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
