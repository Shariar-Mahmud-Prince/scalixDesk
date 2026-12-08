import { useEffect, useState } from 'react';
import type { TaskStatus } from '../../types';
import { formatHoursLeft } from '../../lib/format';

export function DueCountdown({ dueDate, status }: { dueDate: string | null; status: TaskStatus }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const label = formatHoursLeft(dueDate, status, now);
  if (!label) return null;
  const overdue = label.endsWith('overdue');

  return (
    <span
      className={`font-semibold tabular-nums ${overdue ? 'text-rose-600 dark:text-rose-400' : 'text-indigo-700 dark:text-indigo-300'}`}
      title="Hours left until the end of the due date (Asia/Dhaka)"
    >
      {label}
    </span>
  );
}
