import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { NotificationType, Prisma, Role, TaskPriority, TaskStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { validate } from '../middleware/validate';
import { currentUser, requireAdmin } from '../middleware/auth';
import {
  addDependencySchema,
  bulkCreateTaskSchema,
  bulkReassignSchema,
  createCommentSchema,
  createSubtaskSchema,
  createTaskSchema,
  idParam,
  moveTaskSchema,
  setTaskLabelsSchema,
  taskAttachmentParams,
  taskCommentParams,
  taskDependencyParams,
  taskSubtaskParams,
  updateSubtaskSchema,
  updateTaskSchema,
  updateTaskStatusSchema,
} from '../validation/schemas';
import { badRequest, forbidden, notFound } from '../utils/errors';
import { deleteFilesFromDisk, taskAttachmentsUpload } from '../middleware/upload';
import { emailService } from '../services/email.service';
import { pushService } from '../services/push.service';
import { normalizePreferences } from '../types/auth';
import {
  canViewTask,
  findTaskRecord,
  findTaskRecords,
  getViewerContext,
  invalidateForTaskChange,
  nextPosition,
  presentTask,
  presentTasks,
  resolveDropPosition,
} from '../services/task.service';
import { requireProjectAccess, userCanAccessProject } from '../services/project.service';
import { taskInclude, toTaskRecord, userSummarySelect, type CommentDTO } from '../services/dto';
import { logActivity } from '../services/activity.service';

const router = Router();

const STATUS_LABELS: Record<TaskStatus, string> = {
  PENDING: 'Pending',
  IN_PROGRESS: 'In Progress',
  IN_REVIEW: 'In Review',
  DONE: 'Done',
};

function taskRoute(task: { projectId: number | null; assignedToId: number }): string {
  return task.projectId ? `/projects/${task.projectId}` : `/boards/${task.assignedToId}`;
}

function pushTaskAssigned(task: { id: number; title: string; assignedToId: number; projectId: number | null }, actor: { id: number; name: string }): void {
  if (task.assignedToId === actor.id) return;
  prisma.user
    .findUnique({ where: { id: task.assignedToId }, select: { isActive: true, preferences: true } })
    .then((u) => {
      if (!u || !u.isActive) return;
      if (!normalizePreferences(u.preferences).notifications.taskAssigned) return;
      pushService.notifyUserAsync(task.assignedToId, {
        type: NotificationType.TASK_ASSIGNED,
        title: 'New Task Assigned',
        body: `${actor.name} assigned "${task.title}" to you.`,
        channelId: 'scalix_tasks_v3',
        data: { route: taskRoute(task), taskId: String(task.id) },
      });
    })
    .catch(() => {});
}

function pushTaskStatusChanged(
  task: { id: number; title: string; status: TaskStatus; createdById: number; assignedToId: number; projectId: number | null },
  actor: { id: number; name: string },
  fromStatus: TaskStatus,
): void {
  if (task.createdById === actor.id || fromStatus === task.status) return;
  prisma.user
    .findUnique({ where: { id: task.createdById }, select: { isActive: true, preferences: true } })
    .then((u) => {
      if (!u || !u.isActive) return;
      if (!normalizePreferences(u.preferences).notifications.statusChanged) return;
      pushService.notifyUserAsync(task.createdById, {
        type: NotificationType.STATUS_CHANGED,
        title: `Task Moved to ${STATUS_LABELS[task.status]}`,
        body: `${actor.name} updated "${task.title}" to ${STATUS_LABELS[task.status]}.`,
        channelId: 'scalix_tasks_v3',
        data: { route: taskRoute(task), taskId: String(task.id) },
      });
    })
    .catch(() => {});
}

function pushTaskComment(
  task: { id: number; title: string; createdById: number; assignedToId: number; projectId: number | null },
  author: { id: number; name: string },
  content: string,
): void {
  const recipientIds = [...new Set([task.assignedToId, task.createdById])].filter((id) => id !== author.id);
  if (recipientIds.length === 0) return;
  const preview = content.length > 100 ? `${content.slice(0, 97)}...` : content;
  prisma.user
    .findMany({ where: { id: { in: recipientIds }, isActive: true }, select: { id: true, preferences: true } })
    .then((users) => {
      const allowedIds = users.filter((u) => normalizePreferences(u.preferences).notifications.comments).map((u) => u.id);
      if (allowedIds.length === 0) return;
      pushService.notifyUsersAsync(allowedIds, {
        type: NotificationType.COMMENT,
        title: `New Comment on "${task.title}"`,
        body: `${author.name}: ${preview}`,
        channelId: 'scalix_tasks_v3',
        data: { route: taskRoute(task), taskId: String(task.id) },
      });
    })
    .catch(() => {});
}

const listTasksQuery = z.object({
  status: z.nativeEnum(TaskStatus).optional(),
  priority: z.nativeEnum(TaskPriority).optional(),
  assignedToId: z.coerce.number().int().positive().optional(),
  createdById: z.coerce.number().int().positive().optional(),
  projectId: z.coerce.number().int().positive().optional(),
  search: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

/**
 * Lists tasks matching optional filters.
 * Private project tasks the viewer cannot access are excluded (or 403 when querying a
 * private projectId directly as a non-member).
 */
router.get(
  '/',
  validate({ query: listTasksQuery }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const query = req.query as unknown as z.infer<typeof listTasksQuery>;

    if (query.projectId) {
      await requireProjectAccess(query.projectId, user);
    }

    const viewerCtx = await getViewerContext(user);
    const where: Prisma.TaskWhereInput = {};
    if (query.status) where.status = query.status;
    if (query.priority) where.priority = query.priority;
    if (query.assignedToId) where.assignedToId = query.assignedToId;
    if (query.createdById) where.createdById = query.createdById;
    if (query.projectId) where.projectId = query.projectId;
    if (query.search) {
      where.OR = [{ title: { contains: query.search } }, { description: { contains: query.search } }];
    }

    if (user.role !== Role.ADMIN && !query.projectId) {
      const accessibleIds = [...viewerCtx.accessibleProjectIds];
      const visibilityFilter: Prisma.TaskWhereInput = {
        OR: [
          { projectId: null },
          { createdById: user.id },
          { assignedToId: user.id },
          ...(accessibleIds.length > 0 ? [{ projectId: { in: accessibleIds } }] : []),
        ],
      };
      where.AND = [visibilityFilter];
    }

    const records = await findTaskRecords(where, [{ status: 'asc' }, { position: 'asc' }, { updatedAt: 'desc' }], query.limit);
    res.json({ tasks: await presentTasks(user, records, viewerCtx) });
  }),
);

/**
 * Create / assign a task to any active user's column/board.
 * If `projectId` is provided, verifies BOTH the creator (or Admin) AND the target
 * `assignedToId` have access to that project; otherwise returns 403 Forbidden.
 */
router.post(
  '/',
  validate({ body: createTaskSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const body = req.body as z.infer<typeof createTaskSchema>;

    const assignee = await prisma.user.findUnique({ where: { id: body.assignedToId }, select: { id: true, name: true, isActive: true } });
    if (!assignee || !assignee.isActive) throw badRequest('Assignee does not exist or is inactive');

    if (body.projectId) {
      const { project } = await requireProjectAccess(body.projectId, actor);
      if (project.status === 'ARCHIVED') throw badRequest('Cannot create tasks in an archived project');

      const assigneeHasAccess = await userCanAccessProject(body.assignedToId, body.projectId);
      if (!assigneeHasAccess) {
        throw forbidden('Target assignee does not have access to this private project space');
      }
    }

    const position = await nextPosition(body.status);
    const created = await prisma.task.create({
      data: {
        title: body.title,
        description: body.description ?? null,
        status: body.status,
        priority: body.priority,
        dueDate: body.dueDate ?? null,
        assignedToId: body.assignedToId,
        createdById: actor.id,
        projectId: body.projectId ?? null,
        position,
      },
      include: taskInclude,
    });

    const record = toTaskRecord(created);
    await invalidateForTaskChange(null, record);
    await logActivity({
      userId: actor.id,
      action: 'task.created',
      entityType: 'TASK',
      entityId: record.id,
      projectId: record.projectId,
      metadata: { title: record.title, assignedToId: assignee.id, assignedToName: assignee.name },
    });

    const ctx = await getViewerContext(actor);
    emailService.notifyTaskAssigned(record, actor);
    pushTaskAssigned(record, actor);
    res.status(201).json({ task: presentTask(actor, record, ctx.accessibleProjectIds, ctx.settings) });
  }),
);

/** Admin-only bulk task assignment: creates a copy of a task for each selected user. */
router.post(
  '/bulk',
  requireAdmin,
  validate({ body: bulkCreateTaskSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const body = req.body as z.infer<typeof bulkCreateTaskSchema>;
    const uniqueAssigneeIds = [...new Set(body.assigneeIds)];

    const assignees = await prisma.user.findMany({
      where: { id: { in: uniqueAssigneeIds }, isActive: true },
      select: { id: true, name: true },
    });
    if (assignees.length !== uniqueAssigneeIds.length) {
      throw badRequest('One or more selected assignees do not exist or are inactive');
    }

    if (body.projectId) {
      const { project } = await requireProjectAccess(body.projectId, actor);
      if (project.status === 'ARCHIVED') throw badRequest('Cannot create tasks in an archived project');
      for (const assigneeId of uniqueAssigneeIds) {
        const hasAccess = await userCanAccessProject(assigneeId, body.projectId);
        if (!hasAccess) {
          throw forbidden('One or more selected assignees do not have access to this private project space');
        }
      }
    }

    const createdTasks = await prisma.$transaction(async (tx) => {
      let pos = await nextPosition(body.status, tx);
      const results = [];
      for (const assigneeId of uniqueAssigneeIds) {
        const task = await tx.task.create({
          data: {
            title: body.title,
            description: body.description ?? null,
            status: body.status,
            priority: body.priority,
            dueDate: body.dueDate ?? null,
            assignedToId: assigneeId,
            createdById: actor.id,
            projectId: body.projectId ?? null,
            position: pos,
          },
          include: taskInclude,
        });
        pos += 1024;
        results.push(task);
      }
      return results;
    });

    const records = createdTasks.map(toTaskRecord);
    await invalidateForTaskChange(null, { assignedToId: uniqueAssigneeIds[0], projectId: body.projectId ?? null });
    for (const assigneeId of uniqueAssigneeIds.slice(1)) {
      await invalidateForTaskChange(null, { assignedToId: assigneeId, projectId: null });
    }

    await logActivity({
      userId: actor.id,
      action: 'task.created',
      entityType: 'TASK',
      entityId: records[0].id,
      projectId: body.projectId ?? null,
      metadata: { title: body.title, bulkCount: records.length, assigneeIds: uniqueAssigneeIds },
    });

    for (const record of records) {
      emailService.notifyTaskAssigned(record, actor);
      pushTaskAssigned(record, actor);
    }
    res.status(201).json({ tasks: await presentTasks(actor, records) });
  }),
);

/** Admin-only bulk reassignment of existing tasks to another user. */
router.post(
  '/bulk-reassign',
  requireAdmin,
  validate({ body: bulkReassignSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const body = req.body as z.infer<typeof bulkReassignSchema>;

    const recipient = await prisma.user.findUnique({ where: { id: body.assignedToId }, select: { id: true, name: true, isActive: true } });
    if (!recipient || !recipient.isActive) throw badRequest('Assignee does not exist or is inactive');

    const existing = await prisma.task.findMany({
      where: { id: { in: body.taskIds } },
      select: { id: true, assignedToId: true, projectId: true },
    });
    if (existing.length === 0) throw notFound('No matching tasks found');

    await prisma.task.updateMany({
      where: { id: { in: existing.map((t) => t.id) } },
      data: { assignedToId: body.assignedToId },
    });

    const affectedAssignees = new Set<number>([body.assignedToId, ...existing.map((t) => t.assignedToId)]);
    const affectedProjects = new Set<number>(existing.map((t) => t.projectId).filter((id): id is number => id !== null));

    for (const assigneeId of affectedAssignees) {
      await invalidateForTaskChange({ assignedToId: assigneeId, projectId: null }, null);
    }
    for (const projectId of affectedProjects) {
      await invalidateForTaskChange({ assignedToId: body.assignedToId, projectId }, null);
    }

    await logActivity({
      userId: actor.id,
      action: 'task.reassigned',
      entityType: 'TASK',
      entityId: existing[0].id,
      metadata: { count: existing.length, assignedToId: recipient.id, assignedToName: recipient.name },
    });

    res.json({ updatedCount: existing.length });
  }),
);

/** Task detail + comments thread. Enforces strict project privacy (403 for non-members). */
router.get(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const viewer = currentUser(req);
    const taskId = Number(req.params.id);
    const record = await findTaskRecord(taskId);
    if (!record) throw notFound('Task not found');

    const ctx = await getViewerContext(viewer);
    if (!canViewTask(viewer, record, ctx.accessibleProjectIds)) {
      throw forbidden('You do not have permission to view this private project task');
    }

    const [comments, subtasks, dependencies] = await Promise.all([
      prisma.taskComment.findMany({
        where: { taskId },
        include: { user: { select: userSummarySelect } },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.taskSubtask.findMany({
        where: { taskId },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
      }),
      prisma.taskDependency.findMany({
        where: { taskId },
        include: { dependsOn: { select: { id: true, title: true, status: true, priority: true } } },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const commentDTOs: CommentDTO[] = comments.map((comment) => ({
      id: comment.id,
      taskId: comment.taskId,
      content: comment.content,
      createdAt: comment.createdAt.toISOString(),
      user: comment.user,
      canDelete: viewer.role === Role.ADMIN || comment.userId === viewer.id,
    }));

    res.json({
      task: presentTask(viewer, record, ctx.accessibleProjectIds, ctx.settings),
      comments: commentDTOs,
      subtasks: subtasks.map((s) => ({
        id: s.id,
        taskId: s.taskId,
        title: s.title,
        isDone: s.isDone,
        position: s.position,
        createdAt: s.createdAt.toISOString(),
      })),
      dependencies: dependencies.map((d) => ({
        id: d.id,
        taskId: d.taskId,
        dependsOnId: d.dependsOnId,
        dependsOn: d.dependsOn,
        createdAt: d.createdAt.toISOString(),
      })),
    });
  }),
);

/**
 * Full Task Edit handler (mounted on both PUT /api/tasks/:id and PATCH /api/tasks/:id).
 * STRICT RBAC: Only ADMIN can edit task details or reassign tasks. Regular USER receives 403 Forbidden.
 */
const handleAdminTaskEdit: RequestHandler = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const taskId = Number(req.params.id);
  const body = req.body as z.infer<typeof updateTaskSchema>;

  const before = await findTaskRecord(taskId);
  if (!before) throw notFound('Task not found');

  const targetAssigneeId = body.assignedToId ?? before.assignedToId;
  const targetProjectId = body.projectId !== undefined ? body.projectId : before.projectId;

  if (body.assignedToId !== undefined && body.assignedToId !== before.assignedToId) {
    const assignee = await prisma.user.findUnique({ where: { id: body.assignedToId }, select: { id: true, isActive: true } });
    if (!assignee || !assignee.isActive) throw badRequest('Assignee does not exist or is inactive');
  }

  if (body.projectId !== undefined && body.projectId !== null && body.projectId !== before.projectId) {
    const project = await prisma.project.findUnique({ where: { id: body.projectId }, select: { id: true, status: true } });
    if (!project) throw badRequest('Target project does not exist');
    if (project.status === 'ARCHIVED') throw badRequest('Cannot move task into an archived project');
  }

  if (targetProjectId !== null && (body.assignedToId !== undefined || body.projectId !== undefined)) {
    const hasAccess = await userCanAccessProject(targetAssigneeId, targetProjectId);
    if (!hasAccess) {
      throw forbidden('Target assignee does not have access to this private project space');
    }
  }

  const data: Prisma.TaskUpdateInput = {};
  if (body.title !== undefined) data.title = body.title;
  if (body.description !== undefined) data.description = body.description;
  if (body.status !== undefined) {
    data.status = body.status;
    if (body.status !== before.status) {
      data.position = await nextPosition(body.status);
    }
  }
  if (body.priority !== undefined) data.priority = body.priority;
  if (body.dueDate !== undefined) data.dueDate = body.dueDate;
  if (body.assignedToId !== undefined) data.assignedTo = { connect: { id: body.assignedToId } };
  if (body.projectId !== undefined) {
    data.project = body.projectId === null ? { disconnect: true } : { connect: { id: body.projectId } };
  }

  const updated = await prisma.task.update({ where: { id: taskId }, data, include: taskInclude });
  const after = toTaskRecord(updated);

  await invalidateForTaskChange(before, after);
  await logActivity({
    userId: actor.id,
    action: body.assignedToId && body.assignedToId !== before.assignedToId ? 'task.reassigned' : 'task.updated',
    entityType: 'TASK',
    entityId: taskId,
    projectId: after.projectId ?? before.projectId,
    metadata: {
      title: after.title,
      changed: Object.keys(body),
      fromAssigneeId: before.assignedToId,
      toAssigneeId: after.assignedToId,
    },
  });

  const ctx = await getViewerContext(actor);
  res.json({ task: presentTask(actor, after, ctx.accessibleProjectIds, ctx.settings) });
});

router.put('/:id', requireAdmin, validate({ params: idParam, body: updateTaskSchema }), handleAdminTaskEdit);
router.patch('/:id', requireAdmin, validate({ params: idParam, body: updateTaskSchema }), handleAdminTaskEdit);

/**
 * Inline Status Update (`PATCH /api/tasks/:id/status`).
 * STRICT RBAC: Allowed ONLY for the Assigned Member (`task.assignedToId === currentUser.id`)
 * OR ADMIN. Other users receive 403 Forbidden.
 */
router.patch(
  '/:id/status',
  validate({ params: idParam, body: updateTaskStatusSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const taskId = Number(req.params.id);
    const { status } = req.body as z.infer<typeof updateTaskStatusSchema>;

    const before = await findTaskRecord(taskId);
    if (!before) throw notFound('Task not found');

    const isAdmin = actor.role === Role.ADMIN;
    const isAssignee = before.assignedToId === actor.id;
    if (!isAdmin && !isAssignee) {
      throw forbidden('Only the assigned member or an administrator can update task status');
    }

    const updated = await prisma.task.update({
      where: { id: taskId },
      data: { status },
      include: taskInclude,
    });
    const after = toTaskRecord(updated);

    await invalidateForTaskChange(before, after);
    if (before.status !== after.status) {
      await logActivity({
        userId: actor.id,
        action: 'task.moved',
        entityType: 'TASK',
        entityId: taskId,
        projectId: after.projectId,
        metadata: { title: after.title, fromStatus: before.status, toStatus: after.status },
      });
      emailService.notifyTaskStatusChanged(after, actor, before.status);
      pushTaskStatusChanged(after, actor, before.status);
    }

    const ctx = await getViewerContext(actor);
    res.json({ task: presentTask(actor, after, ctx.accessibleProjectIds, ctx.settings) });
  }),
);

/**
 * Move/reorder a task status + position.
 * Allowed for ADMIN or the Assigned Member (`task.assignedToId === actor.id`).
 */
router.patch(
  '/:id/move',
  validate({ params: idParam, body: moveTaskSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const taskId = Number(req.params.id);
    const body = req.body as z.infer<typeof moveTaskSchema>;

    const before = await findTaskRecord(taskId);
    if (!before) throw notFound('Task not found');

    const isAdmin = actor.role === Role.ADMIN;
    const isAssignee = before.assignedToId === actor.id;
    if (!isAdmin && !isAssignee) {
      throw forbidden('Only the assigned member or an administrator can update task status');
    }

    const position = await resolveDropPosition(body.status, body.prevTaskId ?? null, body.nextTaskId ?? null, taskId);
    const updated = await prisma.task.update({
      where: { id: taskId },
      data: { status: body.status, position },
      include: taskInclude,
    });
    const after = toTaskRecord(updated);

    await invalidateForTaskChange(before, after);
    if (before.status !== after.status) {
      await logActivity({
        userId: actor.id,
        action: 'task.moved',
        entityType: 'TASK',
        entityId: taskId,
        projectId: after.projectId,
        metadata: { title: after.title, fromStatus: before.status, toStatus: after.status },
      });
      emailService.notifyTaskStatusChanged(after, actor, before.status);
      pushTaskStatusChanged(after, actor, before.status);
    }

    const ctx = await getViewerContext(actor);
    res.json({ task: presentTask(actor, after, ctx.accessibleProjectIds, ctx.settings) });
  }),
);

/**
 * Delete a task.
 * STRICT RBAC: ADMIN can delete ANY task; USER can ONLY delete tasks where
 * `task.createdById === currentUser.id`.
 */
router.delete(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const taskId = Number(req.params.id);

    const task = await findTaskRecord(taskId);
    if (!task) throw notFound('Task not found');

    const isAdmin = actor.role === Role.ADMIN;
    const isCreator = task.createdById === actor.id;
    if (!isAdmin && !isCreator) {
      throw forbidden('You can only delete tasks that you created');
    }

    const attachments = await prisma.taskAttachment.findMany({
      where: { taskId },
      select: { storedName: true },
    });

    await prisma.task.delete({ where: { id: taskId } });
    await invalidateForTaskChange(task, null);
    await deleteFilesFromDisk(attachments.map((att) => att.storedName));
    await logActivity({
      userId: actor.id,
      action: 'task.deleted',
      entityType: 'TASK',
      entityId: taskId,
      projectId: task.projectId,
      metadata: { title: task.title, assignedToId: task.assignedToId },
    });

    res.status(204).end();
  }),
);

/** Add a comment to a task (viewer must be able to view the task). */
router.post(
  '/:id/comments',
  validate({ params: idParam, body: createCommentSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const taskId = Number(req.params.id);
    const { content } = req.body as z.infer<typeof createCommentSchema>;

    const task = await findTaskRecord(taskId);
    if (!task) throw notFound('Task not found');

    const ctx = await getViewerContext(actor);
    if (!canViewTask(actor, task, ctx.accessibleProjectIds)) {
      throw forbidden('You do not have permission to comment on this task');
    }

    const comment = await prisma.taskComment.create({
      data: { taskId, userId: actor.id, content },
      include: { user: { select: userSummarySelect } },
    });

    await invalidateForTaskChange(task, null);
    await logActivity({
      userId: actor.id,
      action: 'comment.added',
      entityType: 'COMMENT',
      entityId: comment.id,
      projectId: task.projectId,
      metadata: { taskId, taskTitle: task.title },
    });
    emailService.notifyTaskComment(task, actor, content);
    pushTaskComment(task, actor, content);

    const dto: CommentDTO = {
      id: comment.id,
      taskId: comment.taskId,
      content: comment.content,
      createdAt: comment.createdAt.toISOString(),
      user: comment.user,
      canDelete: true,
    };
    res.status(201).json({ comment: dto });
  }),
);

/** Delete a comment (ADMIN or comment author). */
router.delete(
  '/:id/comments/:commentId',
  validate({ params: taskCommentParams }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const taskId = Number(req.params.id);
    const commentId = Number(req.params.commentId);

    const comment = await prisma.taskComment.findFirst({
      where: { id: commentId, taskId },
      include: { task: { select: { assignedToId: true, projectId: true, title: true } } },
    });
    if (!comment) throw notFound('Comment not found');

    if (actor.role !== Role.ADMIN && comment.userId !== actor.id) {
      throw forbidden('You can only delete your own comments');
    }

    await prisma.taskComment.delete({ where: { id: commentId } });
    await invalidateForTaskChange(comment.task, null);
    await logActivity({
      userId: actor.id,
      action: 'comment.deleted',
      entityType: 'COMMENT',
      entityId: commentId,
      projectId: comment.task.projectId,
      metadata: { taskId, taskTitle: comment.task.title },
    });
    res.status(204).end();
  }),
);

/**
 * Upload 1 to 5 photo/screenshot attachments to an existing task.
 * RBAC: Allowed strictly for ADMIN, Task Creator, or Assigned Member (and must have
 * private project access if the task belongs to a project).
 */
router.post(
  '/:id/attachments',
  validate({ params: idParam }),
  taskAttachmentsUpload.array('files', 5),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const taskId = Number(req.params.id);
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];

    const cleanupUploaded = async () => {
      if (files.length > 0) {
        await deleteFilesFromDisk(files.map((f) => f.filename));
      }
    };

    try {
      if (files.length === 0) throw badRequest('Please upload at least one image file');

      const task = await findTaskRecord(taskId);
      if (!task) throw notFound('Task not found');

      const ctx = await getViewerContext(actor);
      if (!canViewTask(actor, task, ctx.accessibleProjectIds)) {
        throw forbidden('You do not have access to this private project task');
      }

      const isAdmin = actor.role === Role.ADMIN;
      const isCreator = task.createdById === actor.id;
      const isAssignee = task.assignedToId === actor.id;
      if (!isAdmin && !isCreator && !isAssignee) {
        throw forbidden('Only an administrator, task creator, or assigned member can upload attachments');
      }

      const created = await prisma.$transaction(
        files.map((file) =>
          prisma.taskAttachment.create({
            data: {
              taskId,
              fileName: file.originalname.slice(0, 255),
              storedName: file.filename,
              fileUrl: `/uploads/tasks/${file.filename}`,
              mimeType: file.mimetype,
              fileSize: file.size,
              uploadedById: actor.id,
            },
            include: { uploadedBy: { select: userSummarySelect } },
          }),
        ),
      );

      await invalidateForTaskChange(task, null);

      const attachments = created.map(({ storedName: _storedName, ...att }) => ({
        ...att,
        createdAt: att.createdAt.toISOString(),
        canDelete: true,
      }));
      res.status(201).json({ attachments });
    } catch (err) {
      await cleanupUploaded();
      throw err;
    }
  }),
);

/**
 * Delete a single task attachment (DB row + physical file from `/uploads/tasks/`).
 * RBAC: Strictly ADMIN, Task Creator, or the user who uploaded that attachment.
 */
router.delete(
  '/:id/attachments/:attachmentId',
  validate({ params: taskAttachmentParams }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const taskId = Number(req.params.id);
    const attachmentId = Number(req.params.attachmentId);

    const attachment = await prisma.taskAttachment.findFirst({
      where: { id: attachmentId, taskId },
      include: { task: { select: { createdById: true, assignedToId: true, projectId: true } } },
    });
    if (!attachment) throw notFound('Attachment not found');

    const isAdmin = actor.role === Role.ADMIN;
    const isTaskCreator = attachment.task.createdById === actor.id;
    const isUploader = attachment.uploadedById === actor.id;
    if (!isAdmin && !isTaskCreator && !isUploader) {
      throw forbidden('Only an administrator, task creator, or uploader can delete this attachment');
    }

    await prisma.taskAttachment.delete({ where: { id: attachmentId } });
    await deleteFilesFromDisk([attachment.storedName]);
    await invalidateForTaskChange(attachment.task, null);
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Task Subtasks
// ---------------------------------------------------------------------------

router.post(
  '/:id/subtasks',
  validate({ params: idParam, body: createSubtaskSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const taskId = Number(req.params.id);
    const record = await findTaskRecord(taskId);
    if (!record) throw notFound('Task not found');

    const ctx = await getViewerContext(actor);
    if (!canViewTask(actor, record, ctx.accessibleProjectIds)) {
      throw forbidden('You do not have access to this task');
    }

    const { title } = req.body as z.infer<typeof createSubtaskSchema>;
    const count = await prisma.taskSubtask.count({ where: { taskId } });
    const created = await prisma.taskSubtask.create({
      data: { taskId, title, position: count },
    });

    await invalidateForTaskChange(record, null);
    res.status(201).json({
      subtask: {
        id: created.id,
        taskId: created.taskId,
        title: created.title,
        isDone: created.isDone,
        position: created.position,
        createdAt: created.createdAt.toISOString(),
      },
    });
  }),
);

router.patch(
  '/:id/subtasks/:subtaskId',
  validate({ params: taskSubtaskParams, body: updateSubtaskSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const taskId = Number(req.params.id);
    const subtaskId = Number(req.params.subtaskId);
    const record = await findTaskRecord(taskId);
    if (!record) throw notFound('Task not found');

    const ctx = await getViewerContext(actor);
    if (!canViewTask(actor, record, ctx.accessibleProjectIds)) {
      throw forbidden('You do not have access to this task');
    }

    const existing = await prisma.taskSubtask.findFirst({ where: { id: subtaskId, taskId } });
    if (!existing) throw notFound('Subtask not found');

    const body = req.body as z.infer<typeof updateSubtaskSchema>;
    const updated = await prisma.taskSubtask.update({
      where: { id: subtaskId },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.isDone !== undefined ? { isDone: body.isDone } : {}),
      },
    });

    await invalidateForTaskChange(record, null);
    res.json({
      subtask: {
        id: updated.id,
        taskId: updated.taskId,
        title: updated.title,
        isDone: updated.isDone,
        position: updated.position,
        createdAt: updated.createdAt.toISOString(),
      },
    });
  }),
);

router.delete(
  '/:id/subtasks/:subtaskId',
  validate({ params: taskSubtaskParams }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const taskId = Number(req.params.id);
    const subtaskId = Number(req.params.subtaskId);
    const record = await findTaskRecord(taskId);
    if (!record) throw notFound('Task not found');

    const ctx = await getViewerContext(actor);
    if (!canViewTask(actor, record, ctx.accessibleProjectIds)) {
      throw forbidden('You do not have access to this task');
    }

    const existing = await prisma.taskSubtask.findFirst({ where: { id: subtaskId, taskId } });
    if (!existing) throw notFound('Subtask not found');

    await prisma.taskSubtask.delete({ where: { id: subtaskId } });
    await invalidateForTaskChange(record, null);
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Task Dependencies (Blocked By)
// ---------------------------------------------------------------------------

router.post(
  '/:id/dependencies',
  validate({ params: idParam, body: addDependencySchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const taskId = Number(req.params.id);
    const { dependsOnId } = req.body as z.infer<typeof addDependencySchema>;
    if (taskId === dependsOnId) throw badRequest('A task cannot depend on itself');

    const [record, depRecord] = await Promise.all([findTaskRecord(taskId), findTaskRecord(dependsOnId)]);
    if (!record) throw notFound('Task not found');
    if (!depRecord) throw notFound('Blocking task not found');

    const ctx = await getViewerContext(actor);
    if (!canViewTask(actor, record, ctx.accessibleProjectIds) || !canViewTask(actor, depRecord, ctx.accessibleProjectIds)) {
      throw forbidden('You do not have access to one of these tasks');
    }

    // Prevent direct reverse cycle
    const reverse = await prisma.taskDependency.findUnique({
      where: { taskId_dependsOnId: { taskId: dependsOnId, dependsOnId: taskId } },
    });
    if (reverse) throw badRequest('Circular dependency is not allowed');

    const created = await prisma.taskDependency.upsert({
      where: { taskId_dependsOnId: { taskId, dependsOnId } },
      update: {},
      create: { taskId, dependsOnId },
      include: { dependsOn: { select: { id: true, title: true, status: true, priority: true } } },
    });

    await invalidateForTaskChange(record, null);
    res.status(201).json({
      dependency: {
        id: created.id,
        taskId: created.taskId,
        dependsOnId: created.dependsOnId,
        dependsOn: created.dependsOn,
        createdAt: created.createdAt.toISOString(),
      },
    });
  }),
);

router.delete(
  '/:id/dependencies/:dependsOnId',
  validate({ params: taskDependencyParams }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const taskId = Number(req.params.id);
    const dependsOnId = Number(req.params.dependsOnId);
    const record = await findTaskRecord(taskId);
    if (!record) throw notFound('Task not found');

    const ctx = await getViewerContext(actor);
    if (!canViewTask(actor, record, ctx.accessibleProjectIds)) {
      throw forbidden('You do not have access to this task');
    }

    await prisma.taskDependency.deleteMany({ where: { taskId, dependsOnId } });
    await invalidateForTaskChange(record, null);
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Task Labels Assignment
// ---------------------------------------------------------------------------

router.put(
  '/:id/labels',
  validate({ params: idParam, body: setTaskLabelsSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const taskId = Number(req.params.id);
    const { labelIds } = req.body as z.infer<typeof setTaskLabelsSchema>;
    const record = await findTaskRecord(taskId);
    if (!record) throw notFound('Task not found');

    const ctx = await getViewerContext(actor);
    if (!canViewTask(actor, record, ctx.accessibleProjectIds)) {
      throw forbidden('You do not have access to this task');
    }

    const uniqueIds = [...new Set(labelIds)];
    if (uniqueIds.length > 0) {
      const validCount = await prisma.taskLabel.count({ where: { id: { in: uniqueIds } } });
      if (validCount !== uniqueIds.length) throw badRequest('One or more labels do not exist');
    }

    await prisma.$transaction([
      prisma.taskLabelLink.deleteMany({ where: { taskId } }),
      ...(uniqueIds.length > 0
        ? [prisma.taskLabelLink.createMany({ data: uniqueIds.map((labelId) => ({ taskId, labelId })) })]
        : []),
    ]);

    const refreshed = await findTaskRecord(taskId);
    await invalidateForTaskChange(record, refreshed);
    res.json({
      task: refreshed ? presentTask(actor, refreshed, ctx.accessibleProjectIds, ctx.settings) : null,
    });
  }),
);

export default router;
