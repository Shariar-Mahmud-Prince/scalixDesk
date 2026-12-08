/**
 * Timezone-aware workday helpers using built-in `Intl.DateTimeFormat`.
 */

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export interface WorkspaceNow {
  /** YYYY-MM-DD in the target timezone */
  workDate: string;
  /** 24-hour HH:mm in the target timezone */
  hhmm: string;
  /** 0 = Sunday .. 6 = Saturday */
  dayOfWeek: number;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function getWorkspaceNow(timeZone: string = 'Asia/Dhaka', date: Date = new Date()): WorkspaceNow {
  const safeTz = isValidTimeZone(timeZone) ? timeZone : 'UTC';
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';

  const year = get('year');
  const month = get('month');
  const day = get('day');
  let hour = get('hour');
  if (hour === '24') hour = '00';
  const minute = get('minute');
  const weekday = get('weekday');

  return {
    workDate: `${year}-${month}-${day}`,
    hhmm: `${hour}:${minute}`,
    dayOfWeek: WEEKDAY_MAP[weekday] ?? date.getUTCDay(),
  };
}

/**
 * True only when reminders are enabled, the workspace-local weekday is a configured
 * working day, and the workspace-local clock matches the configured HH:mm.
 */
export function matchesDailyReminderWindow(
  now: WorkspaceNow,
  settings: { dailyReminderEnabled: boolean; dailyReminderDays: number[]; dailyReminderTime: string },
): boolean {
  if (!settings.dailyReminderEnabled) return false;
  if (!settings.dailyReminderDays.includes(now.dayOfWeek)) return false;
  return now.hhmm === settings.dailyReminderTime;
}
