import cron, { type ScheduledTask } from 'node-cron';
import { NotificationType, Role } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { redis } from '../lib/redis';
import { logger } from '../lib/logger';
import { getDailyUpdateSettings } from '../services/daily-settings.service';
import { getWorkspaceNow, matchesDailyReminderWindow } from '../utils/timezone';
import { pushService } from '../services/push.service';
import { emailService } from '../services/email.service';

const memoryReminderLocks = new Set<string>();

/**
 * Acquire a 24-hour per-day distributed lock so missing-update reminders fire
 * strictly once per workday even across multi-process / clustered deployments.
 */
async function acquireDailyReminderLock(workDate: string): Promise<boolean> {
  const key = `cron:daily-reminder:${workDate}`;
  if (redis.status === 'ready') {
    try {
      const result = await redis.set(key, '1', 'EX', 86400, 'NX');
      return result === 'OK';
    } catch (err) {
      logger.warn('Redis lock failed for daily reminder; falling back to memory lock', {
        message: (err as Error).message,
      });
    }
  }
  if (memoryReminderLocks.has(key)) return false;
  memoryReminderLocks.add(key);
  // Keep memory set bounded
  if (memoryReminderLocks.size > 14) {
    const first = memoryReminderLocks.values().next().value;
    if (first) memoryReminderLocks.delete(first);
  }
  return true;
}

export async function runMissingDailyUpdateCheck(): Promise<{ triggered: boolean; notifiedCount: number }> {
  const settings = await getDailyUpdateSettings();
  if (!settings.dailyReminderEnabled) return { triggered: false, notifiedCount: 0 };

  const now = getWorkspaceNow(settings.dailyReminderTimezone);
  if (
    !matchesDailyReminderWindow(now, {
      dailyReminderEnabled: settings.dailyReminderEnabled,
      dailyReminderDays: settings.dailyReminderDays,
      dailyReminderTime: settings.dailyReminderTime,
    })
  ) {
    return { triggered: false, notifiedCount: 0 };
  }

  const acquired = await acquireDailyReminderLock(now.workDate);
  if (!acquired) return { triggered: false, notifiedCount: 0 };

  const [activeUsers, submittedRows] = await Promise.all([
    prisma.user.findMany({
      where: { isActive: true, role: Role.USER },
      select: { id: true, name: true, email: true },
    }),
    prisma.dailyUpdate.findMany({
      where: { workDate: now.workDate, senderRole: Role.USER },
      select: { targetUserId: true },
      distinct: ['targetUserId'],
    }),
  ]);

  const submittedIds = new Set(submittedRows.map((r) => r.targetUserId));
  const missingUsers = activeUsers.filter((u) => !submittedIds.has(u.id));

  for (const user of missingUsers) {
    await pushService
      .sendToUser(user.id, {
        type: NotificationType.DAILY_REMINDER,
        title: settings.dailyReminderTitle,
        body: settings.dailyReminderBody,
        channelId: 'scalix_reminders_v3',
        data: { route: '/daily-updates', workDate: now.workDate },
      })
      .catch((err) => logger.warn('Daily reminder push failed', { userId: user.id, message: (err as Error).message }));

    emailService.sendDailyReminderEmail(
      { name: user.name, email: user.email },
      settings.dailyReminderTitle,
      settings.dailyReminderBody,
    );
  }

  logger.info('Daily update missing-submission reminders dispatched', {
    workDate: now.workDate,
    timezone: settings.dailyReminderTimezone,
    notifiedCount: missingUsers.length,
  });

  return { triggered: true, notifiedCount: missingUsers.length };
}

export async function runDailyUpdateAutoCleanup(): Promise<{ skipped: boolean; deletedCount: number }> {
  const settings = await getDailyUpdateSettings();
  if (!settings.dailyAutoDeleteEnabled) {
    return { skipped: true, deletedCount: 0 };
  }

  const cutoff = new Date(Date.now() - settings.dailyRetentionDays * 24 * 60 * 60 * 1000);
  const result = await prisma.dailyUpdate.deleteMany({
    where: { createdAt: { lt: cutoff } },
  });

  if (result.count > 0) {
    logger.info('Auto-cleaned expired daily work updates', {
      deletedCount: result.count,
      retentionDays: settings.dailyRetentionDays,
    });
  }

  return { skipped: false, deletedCount: result.count };
}

class DailyUpdateScheduler {
  private reminderJob: ScheduledTask | null = null;
  private cleanupJob: ScheduledTask | null = null;

  start(): void {
    if (this.reminderJob || this.cleanupJob) return;

    // Check every minute against workspace timezone & configured reminder time
    this.reminderJob = cron.schedule('* * * * *', () => {
      runMissingDailyUpdateCheck().catch((err) => {
        logger.warn('Daily reminder scheduler tick failed', { message: (err as Error).message });
      });
    });

    // Run daily at 03:00 server time for 30-day (configurable) auto-cleanup
    this.cleanupJob = cron.schedule('0 3 * * *', () => {
      runDailyUpdateAutoCleanup().catch((err) => {
        logger.warn('Daily update auto-cleanup job failed', { message: (err as Error).message });
      });
    });

    logger.info('Daily update reminder & auto-cleanup scheduler started');
  }

  stop(): void {
    this.reminderJob?.stop();
    this.cleanupJob?.stop();
    this.reminderJob = null;
    this.cleanupJob = null;
  }
}

export const dailyUpdateScheduler = new DailyUpdateScheduler();
