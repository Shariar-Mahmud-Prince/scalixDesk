import { Router } from 'express';
import { Prisma, Role } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { validate } from '../middleware/validate';
import { currentUser } from '../middleware/auth';
import { idParam, workLogListQuerySchema, workLogSchema } from '../validation/schemas';
import { badRequest, forbidden, notFound } from '../utils/errors';
import { userSummarySelect } from '../services/dto';
import { accessibleProjectWhere } from '../services/project.service';
import { getDailyUpdateSettings } from '../services/daily-settings.service';
import { getWorkspaceNow } from '../utils/timezone';
import type { AuthUser } from '../types/auth';

const router = Router();

const entryInclude = {
  user: { select: userSummarySelect },
  project: { select: { id: true, name: true } },
  task: { select: { id: true, title: true } },
} satisfies Prisma.WorkLogEntryInclude;

type WorkLogRow = Prisma.WorkLogEntryGetPayload<{ include: typeof entryInclude }>;

function shiftIsoDate(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function decimalHours(value: Prisma.Decimal): number {
  return Number(value.toString());
}

function formatEntry(entry: WorkLogRow) {
  return {
    id: entry.id,
    userId: entry.userId,
    workDate: entry.workDate,
    taskTitle: entry.taskTitle,
    hours: decimalHours(entry.hours),
    projectId: entry.projectId,
    productName: entry.productName,
    notes: entry.notes,
    videoUrl: entry.videoUrl,
    taskUrl: entry.taskUrl,
    taskId: entry.taskId,
    createdAt: entry.createdAt.toISOString(),
    updatedAt: entry.updatedAt.toISOString(),
    user: entry.user,
    project: entry.project,
    task: entry.task,
  };
}

function assertWorkDateInRange(workDate: string, today: string) {
  if (workDate > today) throw badRequest('Work date cannot be in the future');
  const earliest = shiftIsoDate(today, -365);
  if (workDate < earliest) throw badRequest('Work date cannot be more than a year ago');
}

async function loadAccessibleProject(actor: AuthUser, projectId: number) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, ...accessibleProjectWhere(actor) },
    select: { id: true, name: true },
  });
  if (!project) throw forbidden('You do not have access to that project');
  return project;
}

async function resolveEntryFields(actor: AuthUser, body: z.infer<typeof workLogSchema>, today: string) {
  assertWorkDateInRange(body.workDate, today);

  let task: { id: number; title: string; projectId: number | null } | null = null;
  if (body.taskId) {
    task = await prisma.task.findUnique({
      where: { id: body.taskId },
      select: { id: true, title: true, projectId: true },
    });
    if (!task) throw notFound('Task not found');
    if (task.projectId) await loadAccessibleProject(actor, task.projectId);
  }

  let projectId = body.projectId ?? null;
  if (task?.projectId && projectId && projectId !== task.projectId) {
    throw badRequest('That task belongs to a different project');
  }
  if (task?.projectId && !projectId) projectId = task.projectId;

  let productName = body.productName?.trim() ?? '';
  if (projectId) {
    const project = await loadAccessibleProject(actor, projectId);
    productName = project.name;
  } else if (!productName) {
    throw badRequest('Choose a project or enter a product name');
  }

  return {
    workDate: body.workDate,
    taskTitle: body.taskTitle,
    hours: new Prisma.Decimal(body.hours.toFixed(2)),
    projectId,
    productName,
    notes: body.notes ?? null,
    videoUrl: body.videoUrl ?? null,
    taskUrl: body.taskUrl ?? null,
    taskId: task?.id ?? null,
  };
}

async function loadOwnedEntry(actor: AuthUser, id: number) {
  const entry = await prisma.workLogEntry.findUnique({ where: { id }, select: { id: true, userId: true } });
  if (!entry) throw notFound('Work log entry not found');
  if (actor.role !== Role.ADMIN && entry.userId !== actor.id) {
    throw forbidden('You can only change your own work log');
  }
  return entry;
}

router.get(
  '/',
  validate({ query: workLogListQuerySchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const query = req.query as z.infer<typeof workLogListQuerySchema>;
    const settings = await getDailyUpdateSettings();
    const { workDate: today } = getWorkspaceNow(settings.dailyReminderTimezone);

    const to = query.to && query.to <= today ? query.to : today;
    let from = query.from ?? shiftIsoDate(to, -13);
    if (from > to) from = to;

    const scopeUserId = actor.role === Role.ADMIN ? query.userId : actor.id;
    const where: Prisma.WorkLogEntryWhereInput = {
      workDate: { gte: from, lte: to },
      ...(scopeUserId ? { userId: scopeUserId } : {}),
      ...(query.projectId ? { projectId: query.projectId } : {}),
    };

    const [rows, todaySum, mineToday, activeMembers, loggedToday] = await Promise.all([
      prisma.workLogEntry.findMany({
        where,
        include: entryInclude,
        orderBy: [{ workDate: 'desc' }, { id: 'desc' }],
        take: 500,
      }),
      prisma.workLogEntry.aggregate({
        where: {
          workDate: today,
          ...(scopeUserId ? { userId: scopeUserId } : {}),
          ...(query.projectId ? { projectId: query.projectId } : {}),
        },
        _sum: { hours: true },
      }),
      prisma.workLogEntry.count({ where: { userId: actor.id, workDate: today } }),
      actor.role === Role.ADMIN
        ? prisma.user.findMany({ where: { isActive: true, role: Role.USER }, select: { id: true } })
        : Promise.resolve([]),
      actor.role === Role.ADMIN
        ? prisma.workLogEntry.findMany({
            where: { workDate: today },
            select: { userId: true },
            distinct: ['userId'],
          })
        : Promise.resolve([]),
    ]);

    const entries = rows.map(formatEntry);
    const totalHours = Math.round(entries.reduce((sum, entry) => sum + entry.hours, 0) * 100) / 100;
    const activeIds = new Set(activeMembers.map((member) => member.id));
    const submittedTodayCount = loggedToday.filter((row) => activeIds.has(row.userId)).length;

    res.json({
      workDate: today,
      timezone: settings.dailyReminderTimezone,
      from,
      to,
      totalHours,
      todayHours: todaySum._sum.hours ? decimalHours(todaySum._sum.hours) : 0,
      submittedToday: mineToday > 0,
      team:
        actor.role === Role.ADMIN
          ? {
              totalMembers: activeMembers.length,
              submittedTodayCount,
              pendingTodayCount: Math.max(0, activeMembers.length - submittedTodayCount),
            }
          : null,
      entries,
    });
  }),
);

router.post(
  '/',
  validate({ body: workLogSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const body = req.body as z.infer<typeof workLogSchema>;
    const settings = await getDailyUpdateSettings();
    const { workDate: today } = getWorkspaceNow(settings.dailyReminderTimezone);
    const data = await resolveEntryFields(actor, body, today);

    const created = await prisma.workLogEntry.create({
      data: { ...data, userId: actor.id },
      include: entryInclude,
    });

    res.status(201).json({ entry: formatEntry(created) });
  }),
);

router.patch(
  '/:id',
  validate({ params: idParam, body: workLogSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const id = Number(req.params.id);
    await loadOwnedEntry(actor, id);

    const body = req.body as z.infer<typeof workLogSchema>;
    const settings = await getDailyUpdateSettings();
    const { workDate: today } = getWorkspaceNow(settings.dailyReminderTimezone);
    const data = await resolveEntryFields(actor, body, today);

    const updated = await prisma.workLogEntry.update({
      where: { id },
      data,
      include: entryInclude,
    });

    res.json({ entry: formatEntry(updated) });
  }),
);

router.delete(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const id = Number(req.params.id);
    await loadOwnedEntry(actor, id);
    await prisma.workLogEntry.delete({ where: { id } });
    res.json({ ok: true });
  }),
);

export default router;
