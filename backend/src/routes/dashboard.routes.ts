import { Router } from 'express';
import { Prisma, ProjectStatus, Role, TaskStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { validate } from '../middleware/validate';
import { currentUser } from '../middleware/auth';
import { activityQuery } from '../validation/schemas';
import { getAccessibleProjects } from '../services/project.service';
import { findTaskRecords, getViewerContext, presentTasks } from '../services/task.service';
import { userSummarySelect, type ActivityDTO } from '../services/dto';

const router = Router();

function todayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Main Dashboard overview:
 * - My Assigned Tasks (counts + top active tasks)
 * - Tasks I Assigned to Others (counts + recent)
 * - Overdue Tasks (mine)
 * - Active Projects (accessible to current user)
 * - Recent Activity (strictly scoped so private project activity never leaks)
 */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const today = todayUtc();

    const [viewerCtx, accessibleProjects, assignedByStatus, delegatedCount, overdueCount] = await Promise.all([
      getViewerContext(user),
      getAccessibleProjects(user),
      prisma.task.groupBy({
        by: ['status'],
        where: { assignedToId: user.id },
        _count: { _all: true },
      }),
      prisma.task.count({
        where: { createdById: user.id, assignedToId: { not: user.id } },
      }),
      prisma.task.count({
        where: {
          assignedToId: user.id,
          status: { not: TaskStatus.DONE },
          dueDate: { lt: today },
        },
      }),
    ]);

    const statusCounts: Record<TaskStatus, number> = {
      PENDING: 0,
      IN_PROGRESS: 0,
      IN_REVIEW: 0,
      DONE: 0,
    };
    for (const row of assignedByStatus) {
      statusCounts[row.status] = row._count._all;
    }
    const myAssignedTotal = Object.values(statusCounts).reduce((sum, n) => sum + n, 0);
    const activeProjects = accessibleProjects.filter((project) => project.status === ProjectStatus.ACTIVE);

    const accessibleIds = [...viewerCtx.accessibleProjectIds];
    const activityWhere: Prisma.ActivityLogWhereInput =
      user.role === Role.ADMIN
        ? {}
        : {
            OR: [{ projectId: null }, ...(accessibleIds.length > 0 ? [{ projectId: { in: accessibleIds } }] : [])],
          };

    const [myUpcomingRecords, delegatedRecords, recentActivities] = await Promise.all([
      findTaskRecords(
        { assignedToId: user.id, status: { not: TaskStatus.DONE } },
        [{ dueDate: 'asc' }, { priority: 'desc' }, { updatedAt: 'desc' }],
        8,
      ),
      findTaskRecords(
        { createdById: user.id, assignedToId: { not: user.id } },
        [{ updatedAt: 'desc' }],
        8,
      ),
      prisma.activityLog.findMany({
        where: activityWhere,
        include: { user: { select: userSummarySelect } },
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),
    ]);

    const [myUpcomingTasks, delegatedTasks] = await Promise.all([
      presentTasks(user, myUpcomingRecords, viewerCtx),
      presentTasks(user, delegatedRecords, viewerCtx),
    ]);

    const activity: ActivityDTO[] = recentActivities.map((entry) => ({
      id: entry.id,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      projectId: entry.projectId,
      metadata: entry.metadata,
      createdAt: entry.createdAt.toISOString(),
      user: entry.user,
    }));

    res.json({
      stats: {
        myAssignedTotal,
        myAssignedByStatus: statusCounts,
        assignedToOthersCount: delegatedCount,
        overdueCount,
        activeProjectsCount: activeProjects.length,
        totalProjectsCount: accessibleProjects.length,
      },
      myUpcomingTasks,
      delegatedTasks,
      activeProjects: activeProjects.slice(0, 6),
      recentActivity: activity,
    });
  }),
);

router.get(
  '/activity',
  validate({ query: activityQuery }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const { limit, before } = req.query as unknown as z.infer<typeof activityQuery>;
    const viewerCtx = await getViewerContext(user);
    const accessibleIds = [...viewerCtx.accessibleProjectIds];

    const where: Prisma.ActivityLogWhereInput = {};
    if (before) where.id = { lt: before };
    if (user.role !== Role.ADMIN) {
      where.OR = [{ projectId: null }, ...(accessibleIds.length > 0 ? [{ projectId: { in: accessibleIds } }] : [])];
    }

    const rows = await prisma.activityLog.findMany({
      where,
      include: { user: { select: userSummarySelect } },
      orderBy: { id: 'desc' },
      take: limit,
    });

    const activity: ActivityDTO[] = rows.map((entry) => ({
      id: entry.id,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      projectId: entry.projectId,
      metadata: entry.metadata,
      createdAt: entry.createdAt.toISOString(),
      user: entry.user,
    }));

    res.json({ activity });
  }),
);

/**
 * Returns recent notifications relevant to the current user (respecting their
 * notification preferences and private project visibility).
 */
router.get(
  '/notifications',
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const prefs = user.preferences.notifications;

    const [viewerCtx, myTasks] = await Promise.all([
      getViewerContext(user),
      prisma.task.findMany({
        where: { OR: [{ assignedToId: user.id }, { createdById: user.id }] },
        select: { id: true, assignedToId: true, createdById: true },
      }),
    ]);

    const assignedToMeIds = new Set(myTasks.filter((t) => t.assignedToId === user.id).map((t) => t.id));
    const createdByMeIds = new Set(myTasks.filter((t) => t.createdById === user.id).map((t) => t.id));
    const accessibleIds = [...viewerCtx.accessibleProjectIds];

    const where: Prisma.ActivityLogWhereInput = {
      userId: { not: user.id },
      action: { in: ['task.created', 'task.moved', 'comment.added'] },
      ...(user.role !== Role.ADMIN
        ? { OR: [{ projectId: null }, ...(accessibleIds.length > 0 ? [{ projectId: { in: accessibleIds } }] : [])] }
        : {}),
    };

    const rows = await prisma.activityLog.findMany({
      where,
      include: { user: { select: userSummarySelect } },
      orderBy: { createdAt: 'desc' },
      take: 80,
    });

    const notifications = rows
      .filter((entry) => {
        const meta = (entry.metadata ?? {}) as Record<string, unknown>;
        if (entry.action === 'task.created') {
          if (!prefs.taskAssigned) return false;
          const assignedToId = typeof meta.assignedToId === 'number' ? meta.assignedToId : null;
          const bulkIds = Array.isArray(meta.assigneeIds) ? meta.assigneeIds : [];
          return assignedToId === user.id || bulkIds.includes(user.id) || assignedToMeIds.has(entry.entityId);
        }
        if (entry.action === 'task.moved') {
          if (!prefs.statusChanged) return false;
          return createdByMeIds.has(entry.entityId) || assignedToMeIds.has(entry.entityId);
        }
        if (entry.action === 'comment.added') {
          if (!prefs.comments) return false;
          const taskId = typeof meta.taskId === 'number' ? meta.taskId : null;
          return taskId !== null && (assignedToMeIds.has(taskId) || createdByMeIds.has(taskId));
        }
        return false;
      })
      .slice(0, 20)
      .map((entry) => {
        const meta = (entry.metadata ?? {}) as Record<string, unknown>;
        const taskId = entry.action === 'comment.added' && typeof meta.taskId === 'number' ? meta.taskId : entry.entityId;
        return {
          id: entry.id,
          action: entry.action,
          taskId,
          metadata: entry.metadata,
          createdAt: entry.createdAt.toISOString(),
          user: entry.user,
        };
      });

    res.json({ notifications });
  }),
);

/** Global command-palette search across accessible projects, planning sheets, tasks, and users. */
router.get(
  '/search',
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 1) {
      res.json({ projects: [], sheets: [], tasks: [], users: [] });
      return;
    }

    const viewerCtx = await getViewerContext(user);
    const accessibleIds = [...viewerCtx.accessibleProjectIds];

    const projectFilter: Prisma.ProjectWhereInput =
      user.role === Role.ADMIN ? {} : { id: { in: accessibleIds.length > 0 ? accessibleIds : [-1] } };

    const taskScope: Prisma.TaskWhereInput =
      user.role === Role.ADMIN
        ? {}
        : {
            OR: [
              { projectId: null },
              { assignedToId: user.id },
              { createdById: user.id },
              ...(accessibleIds.length > 0 ? [{ projectId: { in: accessibleIds } }] : []),
            ],
          };

    const [projects, sheets, tasks, users] = await Promise.all([
      prisma.project.findMany({
        where: { ...projectFilter, name: { contains: q } },
        select: { id: true, name: true, status: true },
        orderBy: { updatedAt: 'desc' },
        take: 6,
      }),
      prisma.projectSheet.findMany({
        where: {
          projectId: user.role === Role.ADMIN ? undefined : { in: accessibleIds.length > 0 ? accessibleIds : [-1] },
          title: { contains: q },
        },
        select: { id: true, projectId: true, title: true, icon: true, project: { select: { name: true } } },
        orderBy: { updatedAt: 'desc' },
        take: 6,
      }),
      prisma.task.findMany({
        where: { AND: [taskScope, { title: { contains: q } }] },
        select: { id: true, title: true, status: true, priority: true, project: { select: { id: true, name: true } } },
        orderBy: { updatedAt: 'desc' },
        take: 8,
      }),
      prisma.user.findMany({
        where: { isActive: true, OR: [{ name: { contains: q } }, { email: { contains: q } }] },
        select: userSummarySelect,
        orderBy: { name: 'asc' },
        take: 6,
      }),
    ]);

    res.json({
      projects,
      sheets: sheets.map((s) => ({
        id: s.id,
        projectId: s.projectId,
        title: s.title,
        icon: s.icon,
        projectName: s.project.name,
      })),
      tasks,
      users,
    });
  }),
);

export default router;
