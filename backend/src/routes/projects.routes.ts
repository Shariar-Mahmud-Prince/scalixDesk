import { Router } from 'express';
import { z } from 'zod';
import { ProjectMemberRole } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { validate } from '../middleware/validate';
import { currentUser } from '../middleware/auth';
import {
  addMemberSchema,
  createProjectSchema,
  createProjectSheetSchema,
  createSheetCommentSchema,
  idParam,
  projectMemberParams,
  projectSheetCommentParams,
  projectSheetParams,
  projectSheetRevisionParams,
  updateMemberSchema,
  updateProjectSchema,
  updateProjectSheetSchema,
} from '../validation/schemas';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors';
import { getAccessibleProjects, requireProjectAccess, toProjectDetail } from '../services/project.service';
import {
  computeProjectSheetPermissions,
  extractMentionedUserIds,
  listProjectSheets,
  listSheetComments,
  listSheetRevisions,
  maybeSaveRevisionSnapshot,
  notifySheetMentions,
  projectSheetInclude,
  toProjectSheetDTO,
  validateSheetParent,
} from '../services/project-sheet.service';
import { getProjectTaskRecords, presentTasks } from '../services/task.service';
import { invalidate } from '../services/invalidation';
import { logActivity } from '../services/activity.service';
import { deleteFilesFromDisk, sheetImageUpload } from '../middleware/upload';
import { realtime } from '../services/realtime.service';
import { userSummarySelect } from '../services/dto';

const router = Router();

/** Lists ONLY projects the user created or is a member of (ADMIN sees all). */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ projects: await getAccessibleProjects(currentUser(req)) });
  }),
);

router.post(
  '/',
  validate({ body: createProjectSchema }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const body = req.body as z.infer<typeof createProjectSchema>;

    const memberIds = [...new Set(body.memberIds.filter((id) => id !== user.id))];
    if (memberIds.length > 0) {
      const found = await prisma.user.count({ where: { id: { in: memberIds }, isActive: true } });
      if (found !== memberIds.length) throw badRequest('One or more selected members do not exist or are inactive');
    }

    const project = await prisma.project.create({
      data: {
        name: body.name,
        description: body.description,
        status: body.status,
        createdById: user.id,
        members: {
          create: [
            { userId: user.id, role: ProjectMemberRole.OWNER },
            ...memberIds.map((userId) => ({ userId, role: ProjectMemberRole.MEMBER })),
          ],
        },
      },
    });

    await invalidate.projects();
    await logActivity({ userId: user.id, action: 'project.created', entityType: 'PROJECT', entityId: project.id, projectId: project.id, metadata: { name: project.name } });
    const { project: full, myRole, permissions } = await requireProjectAccess(project.id, user);
    res.status(201).json({ project: await toProjectDetail(full, myRole, permissions) });
  }),
);

router.get(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { project, myRole, permissions } = await requireProjectAccess(Number(req.params.id), currentUser(req));
    res.json({ project: await toProjectDetail(project, myRole, permissions) });
  }),
);

router.patch(
  '/:id',
  validate({ params: idParam, body: updateProjectSchema }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const { permissions } = await requireProjectAccess(projectId, user);
    if (!permissions.canEdit) throw forbidden('Only the project owner or an administrator can edit this project');

    const body = req.body as z.infer<typeof updateProjectSchema>;
    const updated = await prisma.project.update({
      where: { id: projectId },
      data: { name: body.name, description: body.description, status: body.status },
    });

    await invalidate.projects({ projectIds: [projectId], affectsTaskViews: Boolean(body.name || body.status) });
    await logActivity({ userId: user.id, action: 'project.updated', entityType: 'PROJECT', entityId: projectId, projectId, metadata: { name: updated.name, changed: Object.keys(body) } });

    const refreshed = await requireProjectAccess(projectId, user);
    res.json({ project: await toProjectDetail(refreshed.project, refreshed.myRole, refreshed.permissions) });
  }),
);

router.delete(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const { project, permissions } = await requireProjectAccess(projectId, user);
    if (!permissions.canDelete) throw forbidden('Only the project creator or an administrator can delete this project');

    const [assignees, attachments] = await Promise.all([
      prisma.task.findMany({ where: { projectId }, select: { assignedToId: true }, distinct: ['assignedToId'] }),
      prisma.taskAttachment.findMany({ where: { task: { projectId } }, select: { storedName: true } }),
    ]);
    await prisma.project.delete({ where: { id: projectId } });

    // Remove every cascaded task screenshot file from disk so zero orphans remain
    await deleteFilesFromDisk(attachments.map((att) => att.storedName));
    await invalidate.projects({ projectIds: [projectId] });
    await invalidate.tasks({ assigneeIds: assignees.map((row) => row.assignedToId) });
    await logActivity({ userId: user.id, action: 'project.deleted', entityType: 'PROJECT', entityId: projectId, projectId, metadata: { name: project.name } });
    res.status(204).end();
  }),
);

router.get(
  '/:id/tasks',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    await requireProjectAccess(projectId, user);
    const records = await getProjectTaskRecords(projectId);
    res.json({ tasks: await presentTasks(user, records) });
  }),
);

router.post(
  '/:id/members',
  validate({ params: idParam, body: addMemberSchema }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const { project, permissions } = await requireProjectAccess(projectId, user);
    if (!permissions.canManageMembers) throw forbidden('Only the project owner or an administrator can manage members');

    const body = req.body as z.infer<typeof addMemberSchema>;
    const member = await prisma.user.findUnique({ where: { id: body.userId } });
    if (!member || !member.isActive) throw badRequest('User does not exist or is inactive');
    if (project.members.some((existing) => existing.userId === body.userId)) throw conflict('User is already a member of this project');

    await prisma.projectMember.create({ data: { projectId, userId: body.userId, role: body.role } });
    await invalidate.projects({ projectIds: [projectId] });
    await logActivity({ userId: user.id, action: 'project.member_added', entityType: 'PROJECT', entityId: projectId, projectId, metadata: { name: project.name, memberId: member.id, memberName: member.name, role: body.role } });

    const refreshed = await requireProjectAccess(projectId, user);
    res.status(201).json({ project: await toProjectDetail(refreshed.project, refreshed.myRole, refreshed.permissions) });
  }),
);

router.patch(
  '/:id/members/:userId',
  validate({ params: projectMemberParams, body: updateMemberSchema }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const memberUserId = Number(req.params.userId);
    const { project, permissions } = await requireProjectAccess(projectId, user);
    if (!permissions.canManageMembers) throw forbidden('Only the project owner or an administrator can manage members');
    if (memberUserId === project.createdById) throw badRequest('The project creator is always an owner');

    const membership = project.members.find((member) => member.userId === memberUserId);
    if (!membership) throw notFound('Member not found in this project');

    const { role } = req.body as z.infer<typeof updateMemberSchema>;
    await prisma.projectMember.update({ where: { id: membership.id }, data: { role } });
    await invalidate.projects({ projectIds: [projectId] });
    await logActivity({ userId: user.id, action: 'project.member_updated', entityType: 'PROJECT', entityId: projectId, projectId, metadata: { name: project.name, memberId: memberUserId, memberName: membership.user.name, role } });

    const refreshed = await requireProjectAccess(projectId, user);
    res.json({ project: await toProjectDetail(refreshed.project, refreshed.myRole, refreshed.permissions) });
  }),
);

router.delete(
  '/:id/members/:userId',
  validate({ params: projectMemberParams }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const memberUserId = Number(req.params.userId);
    const { project, permissions } = await requireProjectAccess(projectId, user);
    if (!permissions.canManageMembers) throw forbidden('Only the project owner or an administrator can manage members');
    if (memberUserId === project.createdById) throw badRequest('The project creator cannot be removed');

    const membership = project.members.find((member) => member.userId === memberUserId);
    if (!membership) throw notFound('Member not found in this project');

    await prisma.projectMember.delete({ where: { id: membership.id } });
    await invalidate.projects({ projectIds: [projectId] });
    await logActivity({ userId: user.id, action: 'project.member_removed', entityType: 'PROJECT', entityId: projectId, projectId, metadata: { name: project.name, memberId: memberUserId, memberName: membership.user.name } });

    if (memberUserId === user.id && user.role !== 'ADMIN') {
      res.status(204).end();
      return;
    }
    const refreshed = await requireProjectAccess(projectId, user);
    res.json({ project: await toProjectDetail(refreshed.project, refreshed.myRole, refreshed.permissions) });
  }),
);

// ---------------------------------------------------------------------------
// Project Hours Rollup (from Daily Work Log Entries)
// ---------------------------------------------------------------------------

router.get(
  '/:id/hours',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    await requireProjectAccess(projectId, user);

    const entries = await prisma.workLogEntry.findMany({
      where: { projectId },
      include: {
        user: { select: userSummarySelect },
        task: { select: { id: true, title: true, status: true } },
      },
      orderBy: [{ workDate: 'desc' }, { createdAt: 'desc' }],
    });

    let totalHours = 0;
    const byMemberMap = new Map<number, { user: (typeof entries)[number]['user']; hours: number; entryCount: number }>();
    const byTaskMap = new Map<string, { taskId: number | null; taskTitle: string; hours: number; entryCount: number }>();

    for (const entry of entries) {
      const h = Number(entry.hours.toString());
      totalHours += h;

      const memberAgg = byMemberMap.get(entry.userId) ?? { user: entry.user, hours: 0, entryCount: 0 };
      memberAgg.hours += h;
      memberAgg.entryCount += 1;
      byMemberMap.set(entry.userId, memberAgg);

      const taskKey = entry.taskId ? `task:${entry.taskId}` : `title:${entry.taskTitle.toLowerCase()}`;
      const taskAgg = byTaskMap.get(taskKey) ?? {
        taskId: entry.taskId,
        taskTitle: entry.task?.title ?? entry.taskTitle,
        hours: 0,
        entryCount: 0,
      };
      taskAgg.hours += h;
      taskAgg.entryCount += 1;
      byTaskMap.set(taskKey, taskAgg);
    }

    res.json({
      totalHours: Math.round(totalHours * 100) / 100,
      entryCount: entries.length,
      byMember: [...byMemberMap.values()]
        .map((m) => ({ ...m, hours: Math.round(m.hours * 100) / 100 }))
        .sort((a, b) => b.hours - a.hours),
      byTask: [...byTaskMap.values()]
        .map((t) => ({ ...t, hours: Math.round(t.hours * 100) / 100 }))
        .sort((a, b) => b.hours - a.hours),
    });
  }),
);

// ---------------------------------------------------------------------------
// Project Planning Sheets (Notion-like documents within a project)
// ---------------------------------------------------------------------------

router.get(
  '/:id/sheets',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const { project, myRole } = await requireProjectAccess(projectId, user);
    const sheets = await listProjectSheets(projectId, user, project, myRole);
    res.json({ sheets });
  }),
);

router.post(
  '/:id/sheets/upload-image',
  validate({ params: idParam }),
  sheetImageUpload.single('image'),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const { project } = await requireProjectAccess(projectId, user);
    if (project.status === 'ARCHIVED') {
      throw forbidden('Cannot upload images to an archived project');
    }
    if (!req.file) throw badRequest('No image file uploaded');
    res.status(201).json({
      imageUrl: `/uploads/sheets/${req.file.filename}`,
      fileName: req.file.originalname,
    });
  }),
);

router.post(
  '/:id/sheets',
  validate({ params: idParam, body: createProjectSheetSchema }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const { project, myRole } = await requireProjectAccess(projectId, user);
    if (project.status === 'ARCHIVED') {
      throw forbidden('Cannot create planning sheets in an archived project');
    }

    const body = req.body as z.infer<typeof createProjectSheetSchema>;
    await validateSheetParent(projectId, body.parentId);

    const created = await prisma.projectSheet.create({
      data: {
        projectId,
        parentId: body.parentId ?? null,
        title: body.title,
        icon: body.icon,
        content: body.content,
        isPinned: body.isPinned,
        createdById: user.id,
        updatedById: user.id,
      },
      include: projectSheetInclude,
    });

    await invalidate.projects({ projectIds: [projectId] });
    realtime.emit('sheets.changed', { projectId, sheetId: created.id, actorId: user.id });
    await logActivity({
      userId: user.id,
      action: 'project_sheet.created',
      entityType: 'PROJECT_SHEET',
      entityId: created.id,
      projectId,
      metadata: { title: created.title, projectName: project.name },
    });

    res.status(201).json({ sheet: toProjectSheetDTO(created, user, project, myRole) });
  }),
);

router.get(
  '/:id/sheets/:sheetId',
  validate({ params: projectSheetParams }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const sheetId = Number(req.params.sheetId);
    const { project, myRole } = await requireProjectAccess(projectId, user);

    const sheet = await prisma.projectSheet.findFirst({
      where: { id: sheetId, projectId },
      include: projectSheetInclude,
    });
    if (!sheet) throw notFound('Planning sheet not found');

    res.json({ sheet: toProjectSheetDTO(sheet, user, project, myRole) });
  }),
);

router.patch(
  '/:id/sheets/:sheetId',
  validate({ params: projectSheetParams, body: updateProjectSheetSchema }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const sheetId = Number(req.params.sheetId);
    const { project, myRole } = await requireProjectAccess(projectId, user);

    const existing = await prisma.projectSheet.findFirst({
      where: { id: sheetId, projectId },
      include: projectSheetInclude,
    });
    if (!existing) throw notFound('Planning sheet not found');

    const perms = computeProjectSheetPermissions(user, project, myRole, existing);
    if (!perms.canEdit) {
      throw forbidden(
        project.status === 'ARCHIVED'
          ? 'Archived project plans are read-only'
          : 'Only the creator of this plan can edit or modify it',
      );
    }

    const body = req.body as z.infer<typeof updateProjectSheetSchema>;

    // Optimistic concurrency guard: warn when another teammate saved a newer version
    if (body.expectedUpdatedAt && !body.force) {
      const expectedMs = new Date(body.expectedUpdatedAt).getTime();
      const actualMs = existing.updatedAt.getTime();
      if (Number.isFinite(expectedMs) && actualMs - expectedMs > 1000 && existing.updatedById !== user.id) {
        res.status(409).json({
          error: 'This sheet was updated by another teammate. Reload the latest version or overwrite it.',
          code: 'SHEET_CONFLICT',
          latestSheet: toProjectSheetDTO(existing, user, project, myRole),
        });
        return;
      }
    }

    if (body.parentId !== undefined) {
      await validateSheetParent(projectId, body.parentId, sheetId);
    }

    const contentChanged =
      (body.content !== undefined && body.content !== existing.content) ||
      (body.title !== undefined && body.title !== existing.title);

    if (contentChanged) {
      await maybeSaveRevisionSnapshot(existing, user.id, Boolean(body.force));
    }

    const updated = await prisma.projectSheet.update({
      where: { id: sheetId },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.icon !== undefined ? { icon: body.icon } : {}),
        ...(body.content !== undefined ? { content: body.content } : {}),
        ...(body.isPinned !== undefined ? { isPinned: body.isPinned } : {}),
        ...(body.parentId !== undefined ? { parentId: body.parentId } : {}),
        updatedById: user.id,
      },
      include: projectSheetInclude,
    });

    realtime.emit('sheets.changed', { projectId, sheetId: updated.id, actorId: user.id });
    res.json({ sheet: toProjectSheetDTO(updated, user, project, myRole) });
  }),
);

router.delete(
  '/:id/sheets/:sheetId',
  validate({ params: projectSheetParams }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const sheetId = Number(req.params.sheetId);
    const { project, myRole } = await requireProjectAccess(projectId, user);

    const existing = await prisma.projectSheet.findFirst({
      where: { id: sheetId, projectId },
      select: { id: true, title: true, createdById: true },
    });
    if (!existing) throw notFound('Planning sheet not found');

    const perms = computeProjectSheetPermissions(user, project, myRole, existing);
    if (!perms.canDelete) {
      throw forbidden('Only the creator of this plan or an administrator can delete it');
    }

    await prisma.projectSheet.delete({ where: { id: sheetId } });
    await invalidate.projects({ projectIds: [projectId] });
    realtime.emit('sheets.changed', { projectId, sheetId, actorId: user.id });
    await logActivity({
      userId: user.id,
      action: 'project_sheet.deleted',
      entityType: 'PROJECT_SHEET',
      entityId: sheetId,
      projectId,
      metadata: { title: existing.title, projectName: project.name },
    });

    res.status(204).end();
  }),
);

// Sheet Version History
router.get(
  '/:id/sheets/:sheetId/revisions',
  validate({ params: projectSheetParams }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const sheetId = Number(req.params.sheetId);
    await requireProjectAccess(projectId, user);

    const sheet = await prisma.projectSheet.findFirst({ where: { id: sheetId, projectId }, select: { id: true } });
    if (!sheet) throw notFound('Planning sheet not found');

    res.json({ revisions: await listSheetRevisions(sheetId) });
  }),
);

router.post(
  '/:id/sheets/:sheetId/revisions/:revisionId/restore',
  validate({ params: projectSheetRevisionParams }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const sheetId = Number(req.params.sheetId);
    const revisionId = Number(req.params.revisionId);
    const { project, myRole } = await requireProjectAccess(projectId, user);
    if (project.status === 'ARCHIVED') throw forbidden('Archived project planning sheets are read-only');

    const existing = await prisma.projectSheet.findFirst({
      where: { id: sheetId, projectId },
      select: { id: true, title: true, icon: true, content: true, createdById: true, updatedById: true },
    });
    if (!existing) throw notFound('Planning sheet not found');

    const perms = computeProjectSheetPermissions(user, project, myRole, existing);
    if (!perms.canEdit) {
      throw forbidden('Only the creator of this plan can restore a previous version');
    }

    const revision = await prisma.projectSheetRevision.findFirst({
      where: { id: revisionId, sheetId },
    });
    if (!revision) throw notFound('Revision not found');

    await maybeSaveRevisionSnapshot(existing, user.id, true);

    const restored = await prisma.projectSheet.update({
      where: { id: sheetId },
      data: {
        title: revision.title,
        icon: revision.icon,
        content: revision.content,
        updatedById: user.id,
      },
      include: projectSheetInclude,
    });

    realtime.emit('sheets.changed', { projectId, sheetId, actorId: user.id });
    res.json({ sheet: toProjectSheetDTO(restored, user, project, myRole) });
  }),
);

// Sheet Comments & @mentions
router.get(
  '/:id/sheets/:sheetId/comments',
  validate({ params: projectSheetParams }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const sheetId = Number(req.params.sheetId);
    const { project, myRole } = await requireProjectAccess(projectId, user);

    const sheet = await prisma.projectSheet.findFirst({ where: { id: sheetId, projectId }, select: { id: true } });
    if (!sheet) throw notFound('Planning sheet not found');

    const isProjectOwner = project.createdById === user.id || myRole === ProjectMemberRole.OWNER;
    res.json({ comments: await listSheetComments(sheetId, user, isProjectOwner) });
  }),
);

router.post(
  '/:id/sheets/:sheetId/comments',
  validate({ params: projectSheetParams, body: createSheetCommentSchema }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const sheetId = Number(req.params.sheetId);
    const { project, myRole } = await requireProjectAccess(projectId, user);
    if (project.status === 'ARCHIVED') throw forbidden('Cannot comment on archived project sheets');

    const sheet = await prisma.projectSheet.findFirst({
      where: { id: sheetId, projectId },
      select: { id: true, title: true },
    });
    if (!sheet) throw notFound('Planning sheet not found');

    const { content } = req.body as z.infer<typeof createSheetCommentSchema>;
    const created = await prisma.projectSheetComment.create({
      data: { sheetId, userId: user.id, content },
      include: { user: { select: userSummarySelect } },
    });

    // Notify @mentioned project members
    const memberCandidates = [
      project.createdBy,
      ...project.members.map((m) => m.user),
    ];
    const uniqueCandidates = [...new Map(memberCandidates.map((u) => [u.id, u])).values()];
    const mentionedIds = extractMentionedUserIds(content, uniqueCandidates, user.id);
    if (mentionedIds.length > 0) {
      void notifySheetMentions({
        actor: user,
        projectId,
        projectName: project.name,
        sheetId,
        sheetTitle: sheet.title,
        commentContent: content,
        mentionedUserIds: mentionedIds,
      });
      realtime.emit('notifications.changed', { targetUserIds: mentionedIds });
    }

    realtime.emit('sheets.changed', { projectId, sheetId, actorId: user.id });
    const isProjectOwner = project.createdById === user.id || myRole === ProjectMemberRole.OWNER;
    res.status(201).json({
      comment: {
        id: created.id,
        sheetId: created.sheetId,
        content: created.content,
        user: created.user,
        createdAt: created.createdAt.toISOString(),
        canDelete: user.role === 'ADMIN' || isProjectOwner || created.userId === user.id,
      },
    });
  }),
);

router.delete(
  '/:id/sheets/:sheetId/comments/:commentId',
  validate({ params: projectSheetCommentParams }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const sheetId = Number(req.params.sheetId);
    const commentId = Number(req.params.commentId);
    const { project, myRole } = await requireProjectAccess(projectId, user);

    const existing = await prisma.projectSheetComment.findFirst({
      where: { id: commentId, sheetId, sheet: { projectId } },
      select: { id: true, userId: true },
    });
    if (!existing) throw notFound('Comment not found');

    const isProjectOwner = project.createdById === user.id || myRole === ProjectMemberRole.OWNER;
    if (user.role !== 'ADMIN' && !isProjectOwner && existing.userId !== user.id) {
      throw forbidden('You can only delete your own comments');
    }

    await prisma.projectSheetComment.delete({ where: { id: commentId } });
    realtime.emit('sheets.changed', { projectId, sheetId, actorId: user.id });
    res.status(204).end();
  }),
);

export default router;
