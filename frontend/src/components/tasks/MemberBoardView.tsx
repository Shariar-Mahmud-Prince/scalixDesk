import { useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { Calendar, ChevronDown, ChevronRight, FolderLock, GripVertical, Image as ImageIcon, Lock, MessageSquare, Plus } from 'lucide-react';
import type { TaskStatus, TaskView, UserSummary } from '../../types';
import { compareTasksDoneFirst, formatDueDate, isOverdue, partitionDoneTasks } from '../../lib/format';
import { DueCountdown } from './DueCountdown';
import { resolveMediaUrl } from '../../lib/api';
import { InlineStatusSelect, PriorityBadge } from '../ui/Badge';
import { Avatar } from '../ui/Avatar';
import { useAuthStore } from '../../store/auth.store';

interface MemberBoardViewProps {
  members: UserSummary[];
  tasks: TaskView[];
  onSelectTask: (task: TaskView) => void;
  onStatusChange: (task: TaskView, nextStatus: TaskStatus) => void;
  onAddTaskForMember?: (member: UserSummary) => void;
  onReassignTask?: (task: TaskView, targetMemberId: number) => void;
  canAddTasks?: boolean;
}

function MemberTaskCardBody({
  task,
  compact,
  onStatusChange,
  dragHandleProps,
}: {
  task: TaskView;
  compact: boolean;
  onStatusChange?: (task: TaskView, nextStatus: TaskStatus) => void;
  dragHandleProps?: Record<string, unknown>;
}) {
  const overdue = isOverdue(task.dueDate, task.status);

  if (task.isMasked) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300/80 bg-white/40 p-3.5 text-slate-500 backdrop-blur-md dark:border-white/15 dark:bg-slate-900/40 dark:text-slate-400">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium">
            <FolderLock className="h-3.5 w-3.5 text-slate-400" />
            Private Project Task
          </span>
          <PriorityBadge priority={task.priority} />
        </div>
        <p className="mt-1.5 text-[11px] leading-4 text-slate-400 dark:text-slate-500">
          Hidden because you are not a member of this private project space.
        </p>
        <div className="mt-2.5 flex items-center justify-between text-[11px]">
          <InlineStatusSelect status={task.status} canUpdate={false} onChange={() => undefined} />
          {task.dueDate && (
            <span className={`inline-flex items-center gap-1 ${overdue ? 'font-medium text-rose-600 dark:text-rose-400' : ''}`}>
              {formatDueDate(task.dueDate)}
              <DueCountdown dueDate={task.dueDate} status={task.status} />
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`glass-card group hover:border-indigo-300 hover:shadow-md dark:hover:border-indigo-500/60 ${
        compact ? 'p-2.5' : 'p-3.5'
      }`}
    >
      {/* Top row: Priority + Project + Drag/Lock */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <PriorityBadge priority={task.priority} />
          {task.project && (
            <span className="inline-flex max-w-[140px] items-center truncate rounded-md bg-indigo-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-500/20 dark:bg-indigo-400/15 dark:text-indigo-200">
              <span className="truncate">{task.project.name}</span>
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!task.permissions.canEdit && (
            <span
              title="Task details are Admin-only"
              className="inline-flex items-center rounded bg-slate-500/10 p-1 text-slate-400 dark:bg-white/10"
            >
              <Lock className="h-2.5 w-2.5" />
            </span>
          )}
          {task.permissions.canReassign && dragHandleProps && (
            <button
              type="button"
              {...dragHandleProps}
              onClick={(e) => e.stopPropagation()}
              className="cursor-grab rounded p-0.5 text-slate-400 hover:bg-slate-500/10 hover:text-slate-700 active:cursor-grabbing dark:hover:bg-white/10 dark:hover:text-white"
              aria-label="Drag to reassign to another member"
              title="Admin: drag to reassign to another member"
            >
              <GripVertical className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Title */}
      <h4
        className={`mt-2 line-clamp-2 text-sm leading-5 font-semibold ${
          task.status === 'DONE'
            ? 'text-slate-500 line-through decoration-2 decoration-slate-500 dark:text-slate-400'
            : 'text-slate-900 group-hover:text-indigo-600 dark:text-white dark:group-hover:text-indigo-300'
        }`}
      >
        {task.title}
      </h4>

      {/* Labels & Subtask progress pills */}
      {((task.labels && task.labels.length > 0) || (task.subtaskCount ?? 0) > 0) && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {(task.labels ?? []).slice(0, 3).map((label) => (
            <span
              key={label.id}
              style={{ backgroundColor: `${label.color}1a`, color: label.color }}
              className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
            >
              {label.name}
            </span>
          ))}
          {(task.subtaskCount ?? 0) > 0 && (
            <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              ☑ {task.subtaskDoneCount ?? 0}/{task.subtaskCount}
            </span>
          )}
        </div>
      )}

      {/* Compact Screenshot Thumbnail Strip */}
      {task.attachments && task.attachments.length > 0 && !compact && (
        <div className="mt-2.5 flex items-center gap-1.5">
          {task.attachments.slice(0, 3).map((att) => (
            <img
              key={att.id}
              src={resolveMediaUrl(att.fileUrl) ?? ''}
              alt={att.fileName}
              className="h-11 w-14 rounded-md border border-slate-200/80 object-cover dark:border-slate-700"
            />
          ))}
          {task.attachments.length > 3 && (
            <span className="flex h-11 w-11 items-center justify-center rounded-md border border-slate-200/80 bg-slate-50 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              +{task.attachments.length - 3}
            </span>
          )}
        </div>
      )}

      {/* Inline Status Dropdown Badge */}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <InlineStatusSelect
          status={task.status}
          canUpdate={task.permissions.canUpdateStatus}
          onChange={(nextStatus) => onStatusChange?.(task, nextStatus)}
        />
        {task.dueDate && (
          <span
            className={`inline-flex items-center gap-1 text-[11px] font-medium ${
              overdue ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Calendar className="h-3 w-3" />
            {formatDueDate(task.dueDate)}
            <DueCountdown dueDate={task.dueDate} status={task.status} />
          </span>
        )}
      </div>

      {/* Footer: Assigned By + Comments */}
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-200/60 pt-2 text-[11px] text-slate-500 dark:border-white/10 dark:text-slate-400">
        {task.createdBy ? (
          <span className="inline-flex min-w-0 items-center gap-1.5" title={`Assigned by ${task.createdBy.name}`}>
            <Avatar
              name={task.createdBy.name}
              color={task.createdBy.avatarColor}
              avatarUrl={task.createdBy.avatarUrl}
              size="xs"
            />
            <span className="truncate text-[11px]">
              By <strong className="font-medium text-slate-700 dark:text-slate-200">{task.createdBy.name}</strong>
            </span>
          </span>
        ) : (
          <span />
        )}

        <div className="flex shrink-0 items-center gap-2">
          {task.attachments && task.attachments.length > 0 && (
            <span
              title={`${task.attachments.length} screenshot(s) attached`}
              className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            >
              <ImageIcon className="h-3 w-3 text-indigo-500" />
              {task.attachments.length}
            </span>
          )}
          {task.commentCount > 0 && (
            <span className="inline-flex items-center gap-1 text-slate-400 dark:text-slate-500">
              <MessageSquare className="h-3 w-3" />
              {task.commentCount}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function DraggableMemberTaskCard({
  task,
  compact,
  onSelect,
  onStatusChange,
  enableReassignDrag,
}: {
  task: TaskView;
  compact: boolean;
  onSelect: (task: TaskView) => void;
  onStatusChange: (task: TaskView, nextStatus: TaskStatus) => void;
  enableReassignDrag: boolean;
}) {
  const canDrag = enableReassignDrag && task.permissions.canReassign && !task.isMasked;
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `task-${task.id}`,
    disabled: !canDrag,
    data: { task },
  });

  const style = transform
    ? {
        transform: CSS.Translate.toString(transform),
        opacity: isDragging ? 0.35 : 1,
      }
    : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={() => {
        if (!task.isMasked) onSelect(task);
      }}
      className={task.isMasked ? 'cursor-default' : 'cursor-pointer'}
    >
      <MemberTaskCardBody
        task={task}
        compact={compact}
        onStatusChange={onStatusChange}
        dragHandleProps={canDrag ? { ...attributes, ...listeners } : undefined}
      />
    </div>
  );
}

function MemberColumn({
  member,
  tasks,
  compact,
  onSelectTask,
  onStatusChange,
  onAddTask,
  enableReassignDrag,
  singleColumnMode,
}: {
  member: UserSummary;
  tasks: TaskView[];
  compact: boolean;
  onSelectTask: (task: TaskView) => void;
  onStatusChange: (task: TaskView, nextStatus: TaskStatus) => void;
  onAddTask?: (member: UserSummary) => void;
  enableReassignDrag: boolean;
  singleColumnMode: boolean;
}) {
  const [doneExpanded, setDoneExpanded] = useState(false);
  const { done: doneTasks, open: openTasks } = partitionDoneTasks(tasks);
  const { setNodeRef, isOver } = useDroppable({
    id: `member-${member.id}`,
    data: { memberId: member.id },
  });

  const doneCount = tasks.filter((t) => t.status === 'DONE').length;

  return (
    <div
      ref={setNodeRef}
      data-member-col={member.id}
      className={`glass-column flex flex-col transition ${
        singleColumnMode
          ? 'w-full max-w-2xl'
          : 'w-[86vw] max-w-[340px] shrink-0 snap-center sm:w-[330px] lg:w-[340px]'
      } ${isOver ? 'ring-2 ring-indigo-500/70' : ''}`}
    >
      {/* Member Column Header */}
      <div className="flex items-start justify-between gap-2.5 border-b border-white/60 p-3.5 dark:border-white/10">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar name={member.name} color={member.avatarColor} avatarUrl={member.avatarUrl} size="md" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">{member.name}</h3>
              <span className="shrink-0 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[11px] font-bold text-indigo-700 dark:bg-indigo-400/20 dark:text-indigo-200">
                {tasks.length}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              {member.department && (
                <span className="rounded bg-white/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-white/10 dark:text-slate-300">
                  {member.department}
                </span>
              )}
              {member.designation && <span className="truncate">{member.designation}</span>}
              {tasks.length > 0 && (
                <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                  · {doneCount}/{tasks.length} done
                </span>
              )}
            </div>
          </div>
        </div>

        {onAddTask && (
          <button
            type="button"
            onClick={() => onAddTask(member)}
            className="glass-btn inline-flex shrink-0 items-center gap-1 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:text-indigo-600 dark:text-indigo-300"
            title={`Add task for ${member.name}`}
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
        )}
      </div>

      {/* Task Cards Stack */}
      <div className="flex min-h-[260px] flex-1 flex-col gap-2.5 p-3">
        {tasks.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300/70 bg-white/25 p-6 text-center dark:border-white/10 dark:bg-white/[0.02]">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">No tasks assigned</p>
            {onAddTask && (
              <button
                type="button"
                onClick={() => onAddTask(member)}
                className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                <Plus className="h-3.5 w-3.5" />
                Assign first task
              </button>
            )}
          </div>
        ) : (
          <>
            {doneTasks.length > 0 && (
              <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white/40 dark:border-white/10 dark:bg-white/[0.03]">
                <button
                  type="button"
                  onClick={() => setDoneExpanded((open) => !open)}
                  className="flex w-full items-center gap-2 px-2.5 py-2 text-left text-xs font-semibold text-slate-500 dark:text-slate-400"
                  aria-expanded={doneExpanded}
                >
                  {doneExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                  <span className="line-through decoration-slate-400">Done</span>
                  <span className="rounded-full bg-slate-500/10 px-1.5 py-0.5 text-[10px]">{doneTasks.length}</span>
                </button>
                {doneExpanded && (
                  <div className="flex flex-col gap-2.5 px-2.5 pb-2.5">
                    {doneTasks.map((task) => (
                      <DraggableMemberTaskCard
                        key={task.id}
                        task={task}
                        compact={compact}
                        onSelect={onSelectTask}
                        onStatusChange={onStatusChange}
                        enableReassignDrag={enableReassignDrag}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
            {openTasks.map((task) => (
              <DraggableMemberTaskCard
                key={task.id}
                task={task}
                compact={compact}
                onSelect={onSelectTask}
                onStatusChange={onStatusChange}
                enableReassignDrag={enableReassignDrag}
              />
            ))}
          </>
        )}
      </div>

      {/* Column Bottom + Add Task button */}
      {onAddTask && (
        <div className="border-t border-white/50 p-2.5 dark:border-white/10">
          <button
            type="button"
            onClick={() => onAddTask(member)}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-indigo-400/40 bg-indigo-500/[0.06] py-2 text-xs font-semibold text-indigo-700 transition hover:border-indigo-500/70 hover:bg-indigo-500/15 dark:border-indigo-400/30 dark:bg-indigo-400/10 dark:text-indigo-200 dark:hover:bg-indigo-400/20"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Task
          </button>
        </div>
      )}
    </div>
  );
}

export function MemberBoardView({
  members,
  tasks,
  onSelectTask,
  onStatusChange,
  onAddTaskForMember,
  onReassignTask,
  canAddTasks = true,
}: MemberBoardViewProps) {
  const [activeTask, setActiveTask] = useState<TaskView | null>(null);
  const [focusedMemberId, setFocusedMemberId] = useState<number | null>(members[0]?.id ?? null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const compact = useAuthStore((s) => s.user?.preferences?.compactMode ?? false);

  const scrollToMember = (memberId: number) => {
    setFocusedMemberId(memberId);
    const el = trackRef.current?.querySelector<HTMLElement>(`[data-member-col="${memberId}"]`);
    el?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  };

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const tasksByMember = useMemo(() => {
    const map = new Map<number, TaskView[]>();
    for (const m of members) map.set(m.id, []);
    for (const task of tasks) {
      const list = map.get(task.assignedToId);
      if (list) list.push(task);
    }
    for (const list of map.values()) {
      list.sort(compareTasksDoneFirst);
    }
    return map;
  }, [members, tasks]);

  const enableReassignDrag = Boolean(onReassignTask) && members.length > 1;

  const handleDragStart = (event: DragStartEvent) => {
    const task = event.active.data.current?.task as TaskView | undefined;
    if (task && task.permissions.canReassign) setActiveTask(task);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveTask(null);
    if (!over || !onReassignTask) return;

    const task = active.data.current?.task as TaskView | undefined;
    if (!task || !task.permissions.canReassign) return;

    const overId = String(over.id);
    if (!overId.startsWith('member-')) return;
    const targetMemberId = Number(overId.replace('member-', ''));
    if (!Number.isInteger(targetMemberId) || targetMemberId === task.assignedToId) return;

    onReassignTask(task, targetMemberId);
  };

  if (members.length === 0) {
    return (
      <div className="glass-panel p-12 text-center text-sm text-slate-500 dark:text-slate-400">
        No team members match the current filter.
      </div>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      {/* Mobile Member Avatar Pill Bar (< lg) for 1-tap column jump */}
      {members.length > 1 && (
        <div className="no-scrollbar -mx-1 mb-3 flex items-center gap-2 overflow-x-auto px-1 py-0.5 lg:hidden">
          {members.map((member) => {
            const count = (tasksByMember.get(member.id) ?? []).length;
            const isSelected = focusedMemberId === member.id;
            return (
              <button
                key={member.id}
                type="button"
                onClick={() => scrollToMember(member.id)}
                className={`inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                  isSelected
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-2xs dark:border-indigo-400 dark:bg-indigo-950/70 dark:text-indigo-200'
                    : 'border-slate-200/80 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                }`}
              >
                <Avatar name={member.name} color={member.avatarColor} avatarUrl={member.avatarUrl} size="xs" />
                <span className="max-w-[110px] truncate">{member.name.split(' ')[0]}</span>
                <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div ref={trackRef} className="flex snap-x snap-mandatory items-start gap-4 overflow-x-auto pb-4 lg:snap-none">
        {members.map((member) => (
          <MemberColumn
            key={member.id}
            member={member}
            tasks={tasksByMember.get(member.id) ?? []}
            compact={compact}
            onSelectTask={onSelectTask}
            onStatusChange={onStatusChange}
            onAddTask={canAddTasks && onAddTaskForMember ? onAddTaskForMember : undefined}
            enableReassignDrag={enableReassignDrag}
            singleColumnMode={members.length === 1}
          />
        ))}
      </div>

      <DragOverlay>
        {activeTask ? (
          <div className="w-[310px] rotate-1 opacity-95">
            <MemberTaskCardBody task={activeTask} compact={compact} />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
