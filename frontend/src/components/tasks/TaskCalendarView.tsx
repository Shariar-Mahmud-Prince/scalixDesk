import { useMemo, useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import type { TaskView } from '../../types';
import { PRIORITY_META, STATUS_META } from '../../lib/format';
import { Avatar } from '../ui/Avatar';

interface TaskCalendarViewProps {
  tasks: TaskView[];
  onSelectTask: (task: TaskView) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function isoKey(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function TaskCalendarView({ tasks, onSelectTask }: TaskCalendarViewProps) {
  const now = new Date();
  const [cursor, setCursor] = useState({ year: now.getFullYear(), month: now.getMonth() });

  const todayKey = isoKey(now.getFullYear(), now.getMonth(), now.getDate());

  const { cells, tasksByDate, unscheduled } = useMemo(() => {
    const firstDay = new Date(cursor.year, cursor.month, 1);
    const startWeekday = firstDay.getDay();
    const daysInMonth = new Date(cursor.year, cursor.month + 1, 0).getDate();
    const totalCells = Math.ceil((startWeekday + daysInMonth) / 7) * 7;

    const gridCells: Array<{ key: string; day: number; inMonth: boolean }> = [];
    for (let i = 0; i < totalCells; i += 1) {
      const date = new Date(cursor.year, cursor.month, 1 - startWeekday + i);
      gridCells.push({
        key: isoKey(date.getFullYear(), date.getMonth(), date.getDate()),
        day: date.getDate(),
        inMonth: date.getMonth() === cursor.month,
      });
    }

    const byDate = new Map<string, TaskView[]>();
    const noDate: TaskView[] = [];
    for (const task of tasks) {
      if (!task.dueDate) {
        noDate.push(task);
        continue;
      }
      const key = task.dueDate.slice(0, 10);
      const list = byDate.get(key) ?? [];
      list.push(task);
      byDate.set(key, list);
    }

    return { cells: gridCells, tasksByDate: byDate, unscheduled: noDate };
  }, [cursor, tasks]);

  const monthLabel = new Date(cursor.year, cursor.month, 1).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });

  const shiftMonth = (delta: number) => {
    const next = new Date(cursor.year, cursor.month + delta, 1);
    setCursor({ year: next.getFullYear(), month: next.getMonth() });
  };

  return (
    <div className="space-y-4">
      <div className="glass-panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <CalendarIcon className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">{monthLabel}</h3>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCursor({ year: now.getFullYear(), month: now.getMonth() })}
              className="glass-btn px-2.5 py-1 text-xs font-semibold"
            >
              Today
            </button>
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => shiftMonth(-1)}
              className="glass-btn p-1.5"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => shiftMonth(1)}
              className="glass-btn p-1.5"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 border-b border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60">
          {WEEKDAYS.map((day) => (
            <div
              key={day}
              className="px-2 py-2 text-center text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
            >
              {day}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7">
          {cells.map((cell) => {
            const dayTasks = tasksByDate.get(cell.key) ?? [];
            const isToday = cell.key === todayKey;
            return (
              <div
                key={cell.key}
                className={`min-h-[108px] border-b border-r border-slate-200/70 p-1.5 dark:border-slate-800/80 ${
                  cell.inMonth ? 'bg-white dark:bg-slate-900/70' : 'bg-slate-50/70 opacity-60 dark:bg-slate-950/50'
                }`}
              >
                <div className="mb-1 flex items-center justify-between">
                  <span
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold ${
                      isToday
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {cell.day}
                  </span>
                  {dayTasks.length > 0 && (
                    <span className="text-[10px] font-semibold text-slate-400">{dayTasks.length}</span>
                  )}
                </div>

                <div className="space-y-1">
                  {dayTasks.slice(0, 3).map((task) => (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => onSelectTask(task)}
                      title={`${task.title} (${STATUS_META[task.status].label} · ${PRIORITY_META[task.priority].label})`}
                      className={`flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-[11px] font-medium transition hover:brightness-95 ${STATUS_META[task.status].badge}`}
                    >
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${PRIORITY_META[task.priority].dot}`} />
                      <span className="min-w-0 flex-1 truncate">{task.title}</span>
                      <Avatar
                        name={task.assignedTo.name}
                        color={task.assignedTo.avatarColor}
                        avatarUrl={task.assignedTo.avatarUrl}
                        size="xs"
                        className="hidden sm:inline-flex"
                      />
                    </button>
                  ))}
                  {dayTasks.length > 3 && (
                    <p className="px-1 text-[10px] font-medium text-slate-400">+{dayTasks.length - 3} more</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {unscheduled.length > 0 && (
        <div className="glass-panel p-3.5">
          <p className="mb-2 text-xs font-bold text-slate-700 dark:text-slate-200">
            Unscheduled Tasks ({unscheduled.length})
          </p>
          <div className="flex flex-wrap gap-2">
            {unscheduled.map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={() => onSelectTask(task)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
              >
                <span className={`h-2 w-2 rounded-full ${STATUS_META[task.status].dot}`} />
                <span className="max-w-[200px] truncate">{task.title}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
