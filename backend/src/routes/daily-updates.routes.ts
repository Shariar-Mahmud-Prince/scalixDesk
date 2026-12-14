import { Router } from 'express';
import { z } from 'zod';
import { NotificationType, Role } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { validate } from '../middleware/validate';
import { currentUser, requireAdmin } from '../middleware/auth';
import { createDailyUpdateSchema, userIdParam } from '../validation/schemas';
import { notFound } from '../utils/errors';
import { userSummarySelect } from '../services/dto';
import { getDailyUpdateSettings } from '../services/daily-settings.service';
import { getWorkspaceNow } from '../utils/timezone';
import { pushService } from '../services/push.service';
import { emailService } from '../services/email.service';
import { logActivity } from '../services/activity.service';

const router = Router();

function formatUpdate(u: {
  id: number;
  userId: number;
  targetUserId: number;
  workDate: string;
  message: string;
  senderRole: Role;
  isReadByAdmin: boolean;
  isReadByUser: boolean;
  createdAt: Date;
  user: {
    id: number;
    name: string;
    email: string;
    role: Role;
    department: string | null;
    designation: string | null;
    avatarColor: string;
    avatarUrl: string | null;
  };
}) {
  return {
    id: u.id,
    userId: u.userId,
    targetUserId: u.targetUserId,
    workDate: u.workDate,
    message: u.message,
    senderRole: u.senderRole,
    isReadByAdmin: u.isReadByAdmin,
    isReadByUser: u.isReadByUser,
    createdAt: u.createdAt.toISOString(),
    sender: u.user,
  };
}

/**
 * Current user's own Daily Work Updates thread + today's submission status.
 * Marks any unread Admin replies as read by the user.
 */
router.get(
  '/my',
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const settings = await getDailyUpdateSettings();
    const { workDate } = getWorkspaceNow(settings.dailyReminderTimezone);

    const [updates, , loggedToday] = await Promise.all([
      prisma.dailyUpdate.findMany({
        where: { targetUserId: actor.id },
        include: { user: { select: userSummarySelect } },
        orderBy: { createdAt: 'asc' },
        take: 300,
      }),
      prisma.dailyUpdate.updateMany({
        where: { targetUserId: actor.id, isReadByUser: false },
        data: { isReadByUser: true },
      }),
      prisma.workLogEntry.count({ where: { userId: actor.id, workDate } }),
    ]);

    const submittedToday = loggedToday > 0;

    res.json({
      workDate,
      timezone: settings.dailyReminderTimezone,
      submittedToday,
      updates: updates.map(formatUpdate),
    });
  }),
);

/**
 * Lightweight badge status for the current user (used by sidebar & mobile tab bar).
 */
router.get(
  '/status',
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const settings = await getDailyUpdateSettings();
    const { workDate } = getWorkspaceNow(settings.dailyReminderTimezone);

    if (actor.role === Role.ADMIN) {
      const [unreadCount, activeUsers, loggedTodayRows] = await Promise.all([
        prisma.dailyUpdate.count({ where: { isReadByAdmin: false, senderRole: Role.USER } }),
        prisma.user.findMany({ where: { isActive: true, role: Role.USER }, select: { id: true } }),
        prisma.workLogEntry.findMany({
          where: { workDate },
          select: { userId: true },
          distinct: ['userId'],
        }),
      ]);
      const activeIds = new Set(activeUsers.map((user) => user.id));
      const submittedCount = loggedTodayRows.filter((row) => activeIds.has(row.userId)).length;
      res.json({
        workDate,
        unreadCount,
        pendingTodayCount: Math.max(0, activeUsers.length - submittedCount),
        submittedToday: true,
      });
      return;
    }

    const [loggedToday, unreadReplies] = await Promise.all([
      prisma.workLogEntry.count({ where: { userId: actor.id, workDate } }),
      prisma.dailyUpdate.count({
        where: { targetUserId: actor.id, isReadByUser: false, senderRole: Role.ADMIN },
      }),
    ]);

    res.json({
      workDate,
      submittedToday: loggedToday > 0,
      unreadCount: unreadReplies,
      pendingTodayCount: loggedToday > 0 ? 0 : 1,
    });
  }),
);

/**
 * User submits a daily work update for today (workspace timezone).
 * Sends a push notification & in-app alert to all active Admins.
 */
router.post(
  '/',
  validate({ body: createDailyUpdateSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const { message } = req.body as z.infer<typeof createDailyUpdateSchema>;
    const settings = await getDailyUpdateSettings();
    const { workDate } = getWorkspaceNow(settings.dailyReminderTimezone);

    const created = await prisma.dailyUpdate.create({
      data: {
        userId: actor.id,
        targetUserId: actor.id,
        workDate,
        message,
        senderRole: Role.USER,
        isReadByAdmin: false,
        isReadByUser: true,
      },
      include: { user: { select: userSummarySelect } },
    });

    const admins = await prisma.user.findMany({
      where: { role: Role.ADMIN, isActive: true, id: { not: actor.id } },
      select: { id: true },
    });

    if (admins.length > 0) {
      const preview = message.length > 120 ? `${message.slice(0, 117)}...` : message;
      pushService.notifyUsersAsync(
        admins.map((a) => a.id),
        {
          type: NotificationType.DAILY_UPDATE,
          title: `Daily Update from ${actor.name}`,
          body: preview,
          channelId: 'scalix_updates_v3',
          data: {
            route: `/team-chat?userId=${actor.id}`,
            userId: String(actor.id),
            workDate,
          },
        },
      );
    }

    res.status(201).json({ update: formatUpdate(created), workDate });
  }),
);

// ============================================================================
// Admin-Only Daily Updates Inbox, Threads, Replies, Nudge & Cleanup
// ============================================================================

/**
 * Admin Chatbox Inbox: lists all active team members (regular users) with their
 * latest update preview, today's submission status, and unread message count.
 */
router.get(
  '/admin/inbox',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const settings = await getDailyUpdateSettings();
    const { workDate } = getWorkspaceNow(settings.dailyReminderTimezone);

    const members = await prisma.user.findMany({
      where: { isActive: true, role: Role.USER },
      select: userSummarySelect,
      orderBy: { name: 'asc' },
    });

    const memberIds = members.map((m) => m.id);
    const [allUpdates, unreadGrouped, loggedToday] = await Promise.all([
      memberIds.length > 0
        ? prisma.dailyUpdate.findMany({
            where: { targetUserId: { in: memberIds } },
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              targetUserId: true,
              workDate: true,
              message: true,
              senderRole: true,
              createdAt: true,
            },
          })
        : Promise.resolve([]),
      memberIds.length > 0
        ? prisma.dailyUpdate.groupBy({
            by: ['targetUserId'],
            where: { targetUserId: { in: memberIds }, isReadByAdmin: false, senderRole: Role.USER },
            _count: { id: true },
          })
        : Promise.resolve([]),
      memberIds.length > 0
        ? prisma.workLogEntry.findMany({
            where: { workDate, userId: { in: memberIds } },
            select: { userId: true },
            distinct: ['userId'],
          })
        : Promise.resolve([]),
    ]);

    const unreadMap = new Map<number, number>(unreadGrouped.map((g) => [g.targetUserId, g._count.id]));
    const latestMap = new Map<number, (typeof allUpdates)[number]>();
    const submittedTodaySet = new Set(loggedToday.map((row) => row.userId));

    for (const row of allUpdates) {
      if (!latestMap.has(row.targetUserId)) {
        latestMap.set(row.targetUserId, row);
      }
    }

    const inbox = members.map((member) => {
      const latest = latestMap.get(member.id) ?? null;
      return {
        user: member,
        submittedToday: submittedTodaySet.has(member.id),
        unreadCount: unreadMap.get(member.id) ?? 0,
        lastMessage: latest
          ? {
              id: latest.id,
              message: latest.message,
              senderRole: latest.senderRole,
              workDate: latest.workDate,
              createdAt: latest.createdAt.toISOString(),
            }
          : null,
      };
    });

    // Sort: unread first, then pending today, then most recent activity, then alphabetical
    inbox.sort((a, b) => {
      if (b.unreadCount !== a.unreadCount) return b.unreadCount - a.unreadCount;
      const aTime = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : 0;
      const bTime = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : 0;
      if (bTime !== aTime) return bTime - aTime;
      return a.user.name.localeCompare(b.user.name);
    });

    res.json({
      workDate,
      timezone: settings.dailyReminderTimezone,
      summary: {
        totalMembers: inbox.length,
        submittedTodayCount: submittedTodaySet.size,
        pendingTodayCount: Math.max(0, inbox.length - submittedTodaySet.size),
        totalUnread: inbox.reduce((sum, item) => sum + item.unreadCount, 0),
      },
      inbox,
    });
  }),
);

/**
 * Admin fetches a specific team member's full chronological update thread
 * and marks all unread messages in that thread as read by Admin.
 */
router.get(
  '/admin/thread/:userId',
  requireAdmin,
  validate({ params: userIdParam }),
  asyncHandler(async (req, res) => {
    const targetUserId = Number(req.params.userId);
    const settings = await getDailyUpdateSettings();
    const { workDate } = getWorkspaceNow(settings.dailyReminderTimezone);

    const targetUser = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: userSummarySelect,
    });
    if (!targetUser) throw notFound('Team member not found');

    const [updates, , loggedToday] = await Promise.all([
      prisma.dailyUpdate.findMany({
        where: { targetUserId },
        include: { user: { select: userSummarySelect } },
        orderBy: { createdAt: 'asc' },
        take: 400,
      }),
      prisma.dailyUpdate.updateMany({
        where: { targetUserId, isReadByAdmin: false },
        data: { isReadByAdmin: true },
      }),
      prisma.workLogEntry.count({ where: { userId: targetUserId, workDate } }),
    ]);

    const submittedToday = loggedToday > 0;

    res.json({
      user: targetUser,
      workDate,
      submittedToday,
      updates: updates.map(formatUpdate),
    });
  }),
);

/**
 * Admin replies inside a team member's Daily Update chat thread.
 * Sends a push notification & in-app alert to that user.
 */
router.post(
  '/admin/reply/:userId',
  requireAdmin,
  validate({ params: userIdParam, body: createDailyUpdateSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const targetUserId = Number(req.params.userId);
    const { message } = req.body as z.infer<typeof createDailyUpdateSchema>;

    const targetUser = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, name: true, isActive: true },
    });
    if (!targetUser) throw notFound('Team member not found');

    const settings = await getDailyUpdateSettings();
    const { workDate } = getWorkspaceNow(settings.dailyReminderTimezone);

    const created = await prisma.dailyUpdate.create({
      data: {
        userId: actor.id,
        targetUserId,
        workDate,
        message,
        senderRole: Role.ADMIN,
        isReadByAdmin: true,
        isReadByUser: false,
      },
      include: { user: { select: userSummarySelect } },
    });

    const preview = message.length > 120 ? `${message.slice(0, 117)}...` : message;
    pushService.notifyUserAsync(targetUserId, {
      type: NotificationType.DAILY_UPDATE,
      title: `Reply from ${actor.name}`,
      body: preview,
      channelId: 'scalix_updates_v3',
      data: { route: '/team-chat', workDate },
    });

    res.status(201).json({ update: formatUpdate(created) });
  }),
);

/**
 * Admin sends an instant Nudge (push notification + email) reminding a user
 * to submit their daily work update.
 */
router.post(
  '/admin/nudge/:userId',
  requireAdmin,
  validate({ params: userIdParam }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const targetUserId = Number(req.params.userId);

    const targetUser = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, name: true, email: true, isActive: true },
    });
    if (!targetUser || !targetUser.isActive) throw notFound('Active team member not found');

    const settings = await getDailyUpdateSettings();
    const title = settings.dailyReminderTitle;
    const body = settings.dailyReminderBody;

    const pushResult = await pushService.sendToUser(targetUser.id, {
      type: NotificationType.DAILY_REMINDER,
      title,
      body,
      channelId: 'scalix_reminders_v3',
      data: { route: '/daily-updates', nudgedBy: actor.name },
    });

    emailService.sendDailyReminderEmail({ name: targetUser.name, email: targetUser.email }, title, body);

    res.json({
      ok: true,
      message: `Reminder nudge sent to ${targetUser.name}`,
      pushSent: pushResult.sent,
    });
  }),
);

/**
 * Admin manual cleanup: immediately deletes DailyUpdate rows older than
 * `dailyRetentionDays` (default 30 days).
 */
router.delete(
  '/admin/cleanup',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const settings = await getDailyUpdateSettings();
    const cutoff = new Date(Date.now() - settings.dailyRetentionDays * 24 * 60 * 60 * 1000);

    const result = await prisma.dailyUpdate.deleteMany({
      where: { createdAt: { lt: cutoff } },
    });

    await logActivity({
      userId: actor.id,
      action: 'settings.updated',
      entityType: 'SETTINGS',
      entityId: 1,
      metadata: { dailyUpdateManualCleanup: true, deletedCount: result.count, retentionDays: settings.dailyRetentionDays },
    });

    res.json({
      ok: true,
      deletedCount: result.count,
      retentionDays: settings.dailyRetentionDays,
    });
  }),
);

export default router;
