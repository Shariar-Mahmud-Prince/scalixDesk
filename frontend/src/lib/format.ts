import type { ActivityDTO, ProjectStatus, TaskPriority, TaskStatus } from '../types';

export const TASK_STATUSES: TaskStatus[] = ['PENDING', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];

export const STATUS_META: Record<
  TaskStatus,
  { label: string; dot: string; badge: string; selectClass: string; columnAccent: string }
> = {
  PENDING: {
    label: 'Pending',
    dot: 'bg-slate-400',
    badge: 'bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700',
    selectClass: 'bg-slate-100 text-slate-700 ring-slate-200 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700 dark:hover:bg-slate-700',
    columnAccent: 'border-t-slate-400',
  },
  IN_PROGRESS: {
    label: 'In Progress',
    dot: 'bg-blue-500',
    badge: 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200/80 dark:bg-blue-950/70 dark:text-blue-300 dark:ring-blue-800/60',
    selectClass: 'bg-blue-50 text-blue-700 ring-blue-200/80 hover:bg-blue-100/80 dark:bg-blue-950/70 dark:text-blue-300 dark:ring-blue-800/60',
    columnAccent: 'border-t-blue-500',
  },
  IN_REVIEW: {
    label: 'In Review',
    dot: 'bg-amber-500',
    badge: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200/80 dark:bg-amber-950/70 dark:text-amber-300 dark:ring-amber-800/60',
    selectClass: 'bg-amber-50 text-amber-700 ring-amber-200/80 hover:bg-amber-100/80 dark:bg-amber-950/70 dark:text-amber-300 dark:ring-amber-800/60',
    columnAccent: 'border-t-amber-500',
  },
  DONE: {
    label: 'Done',
    dot: 'bg-emerald-500',
    badge: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200/80 dark:bg-emerald-950/70 dark:text-emerald-300 dark:ring-emerald-800/60',
    selectClass: 'bg-emerald-50 text-emerald-700 ring-emerald-200/80 hover:bg-emerald-100/80 dark:bg-emerald-950/70 dark:text-emerald-300 dark:ring-emerald-800/60',
    columnAccent: 'border-t-emerald-500',
  },
};

export const PRIORITY_META: Record<TaskPriority, { label: string; order: number; dot: string; badge: string }> = {
  LOW: {
    label: 'Low',
    order: 1,
    dot: 'bg-slate-400',
    badge: 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
  },
  MEDIUM: {
    label: 'Medium',
    order: 2,
    dot: 'bg-sky-500',
    badge: 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200/80 dark:bg-sky-950/70 dark:text-sky-300 dark:ring-sky-800/60',
  },
  HIGH: {
    label: 'High',
    order: 3,
    dot: 'bg-orange-500',
    badge: 'bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-200/80 dark:bg-orange-950/70 dark:text-orange-300 dark:ring-orange-800/60',
  },
  URGENT: {
    label: 'Urgent',
    order: 4,
    dot: 'bg-rose-500',
    badge: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200/80 dark:bg-rose-950/70 dark:text-rose-300 dark:ring-rose-800/60',
  },
};

export const PROJECT_STATUS_META: Record<ProjectStatus, { label: string; badge: string }> = {
  ACTIVE: {
    label: 'Active',
    badge: 'bg-emerald-500/14 text-emerald-700 ring-1 ring-inset ring-emerald-500/25 dark:bg-emerald-400/15 dark:text-emerald-200',
  },
  COMPLETED: {
    label: 'Completed',
    badge: 'bg-indigo-500/14 text-indigo-700 ring-1 ring-inset ring-indigo-500/25 dark:bg-indigo-400/15 dark:text-indigo-200',
  },
  ARCHIVED: {
    label: 'Archived',
    badge: 'bg-slate-500/12 text-slate-600 ring-1 ring-inset ring-slate-500/20 dark:bg-slate-400/12 dark:text-slate-300',
  },
};

export function partitionDoneTasks<T extends { status: TaskStatus }>(tasks: T[]): { done: T[]; open: T[] } {
  const done: T[] = [];
  const open: T[] = [];
  for (const task of tasks) {
    if (task.status === 'DONE') done.push(task);
    else open.push(task);
  }
  return { done, open };
}

/** Done tasks stay at the top; everything else keeps its board order. */
export function compareTasksDoneFirst<T extends { status: TaskStatus; position: number; id: number }>(a: T, b: T): number {
  const aDone = a.status === 'DONE' ? 0 : 1;
  const bDone = b.status === 'DONE' ? 0 : 1;
  if (aDone !== bDone) return aDone - bDone;
  return a.position - b.position || a.id - b.id;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function isOverdue(dueDate: string | null, status: TaskStatus): boolean {
  if (!dueDate || status === 'DONE') return false;
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  return dueDate < todayKey;
}

/** Deadline is the end of the due date in Asia/Dhaka (midnight at the start of the next day). */
export function dueDateDeadlineMs(dueDate: string): number {
  const [y, m, d] = dueDate.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d + 1, 0, 0, 0) - 6 * 60 * 60 * 1000;
}

/** Hours left until the due date ends. Done tasks have no countdown. */
export function formatHoursLeft(dueDate: string | null, status: TaskStatus, now = Date.now()): string | null {
  if (!dueDate || status === 'DONE') return null;
  const ms = dueDateDeadlineMs(dueDate) - now;
  if (ms >= 0) {
    const hours = Math.floor(ms / 3_600_000);
    if (hours >= 1) return `${hours}h left`;
    const minutes = Math.max(1, Math.ceil(ms / 60_000));
    return `${minutes}m left`;
  }
  const overdueHours = Math.max(1, Math.ceil(-ms / 3_600_000));
  return `${overdueHours}h overdue`;
}

export function formatDueDate(dueDate: string | null): string {
  if (!dueDate) return 'No due date';
  const [y, m, d] = dueDate.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const sec = Math.floor(diffMs / 1000);
  if (sec < 60) return 'just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatActivity(entry: ActivityDTO): string {
  const meta = (entry.metadata ?? {}) as Record<string, unknown>;
  const title = typeof meta.title === 'string' ? `"${meta.title}"` : '';
  const name = typeof meta.name === 'string' ? `"${meta.name}"` : '';

  switch (entry.action) {
    case 'task.created':
      if (meta.bulkCount) return `assigned ${title} to ${meta.bulkCount} team members`;
      return `created task ${title}${meta.assignedToName ? ` for ${meta.assignedToName}` : ''}`;
    case 'task.updated':
      return `updated task ${title}`;
    case 'task.moved': {
      const toStatus = meta.toStatus as TaskStatus | undefined;
      return `changed status of ${title} to ${toStatus ? STATUS_META[toStatus]?.label ?? toStatus : 'another status'}`;
    }
    case 'task.reassigned':
      return meta.count
        ? `reassigned ${meta.count} tasks to ${meta.assignedToName ?? 'a user'}`
        : `reassigned ${title}`;
    case 'task.deleted':
      return `deleted task ${title}`;
    case 'comment.added':
      return `commented on "${meta.taskTitle ?? 'a task'}"`;
    case 'comment.deleted':
      return `removed a comment on "${meta.taskTitle ?? 'a task'}"`;
    case 'project.created':
      return `created project ${name}`;
    case 'project.updated':
      return `updated project ${name}`;
    case 'project.deleted':
      return `deleted project ${name}`;
    case 'project.member_added':
      return `added ${meta.memberName ?? 'a member'} to ${name}`;
    case 'project.member_updated':
      return `updated ${meta.memberName ?? 'a member'}'s role in ${name}`;
    case 'project.member_removed':
      return `removed ${meta.memberName ?? 'a member'} from ${name}`;
    case 'project_sheet.created':
      return `created planning sheet ${title}${meta.projectName ? ` in "${meta.projectName}"` : ''}`;
    case 'project_sheet.deleted':
      return `deleted planning sheet ${title}${meta.projectName ? ` in "${meta.projectName}"` : ''}`;
    case 'user.created':
      return `added team member ${name}`;
    case 'user.updated':
      return `updated user ${name}`;
    case 'user.deleted':
      return `removed user ${name}`;
    case 'settings.updated':
      return 'updated workspace permission settings';
    default:
      return entry.action;
  }
}
