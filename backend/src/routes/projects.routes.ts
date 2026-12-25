import { Router } from 'express';
import { z } from 'zod';
import { ProjectMemberRole, SalaryStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { validate } from '../middleware/validate';
import { currentUser } from '../middleware/auth';
import {
  addMemberSchema,
  createFinanceEntrySchema,
  createProjectSchema,
  createProjectSheetSchema,
  createSalaryAdvanceSchema,
  createSalaryEntrySchema,
  createSheetCommentSchema,
  generateSalarySheetSchema,
  idParam,
  projectFinanceEntryParams,
  projectMemberParams,
  projectSalaryAdvanceParams,
  projectSalaryEntryParams,
  projectSheetCommentParams,
  projectSheetParams,
  projectSheetRevisionParams,
  updateFinanceEntrySchema,
  updateMemberSalarySchema,
  updateMemberSchema,
  updateProjectFinanceSettingsSchema,
  updateProjectSchema,
  updateProjectSheetSchema,
  updateSalaryAdvanceSchema,
  updateSalaryEntrySchema,
} from '../validation/schemas';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors';
import { getAccessibleProjects, requireProjectAccess, toProjectDetail } from '../services/project.service';
import {
  canManageProjectFinance,
  computeNetPay,
  financeEntryInclude,
  getProjectFinanceOverview,
  salaryAdvanceInclude,
  salaryEntryInclude,
  settleAdvancesForSalary,
  toFinanceEntryDTO,
  toSalaryAdvanceDTO,
  toSalaryEntryDTO,
} from '../services/project-finance.service';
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
    const body = req.body as z.infer<typeof updateProjectSheetSchema>;
    const renameOnly = body.title !== undefined && Object.keys(body).every((key) => key === 'title' || key === 'expectedUpdatedAt' || key === 'expectedVersion');
    if (!perms.canEdit && !(perms.canRename && renameOnly)) {
      throw forbidden(
        project.status === 'ARCHIVED'
          ? 'Archived project plans are read-only'
          : 'Only the creator can edit this plan. Project owners and administrators can rename it.',
      );
    }

    const expectedVersion = body.expectedVersion;
    const stale = !body.force && expectedVersion !== existing.version;
    if (stale) {
      res.status(409).json({
        error: 'This sheet was updated after your copy was loaded. Load the latest version or save your copy separately.',
        code: 'SHEET_CONFLICT',
        latestSheet: toProjectSheetDTO(existing, user, project, myRole),
      });
      return;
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

    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.projectSheet.updateMany({
        where: {
          id: sheetId,
          ...(!body.force ? { version: expectedVersion } : {}),
        },
        data: {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.icon !== undefined ? { icon: body.icon } : {}),
          ...(body.content !== undefined ? { content: body.content } : {}),
          ...(body.isPinned !== undefined ? { isPinned: body.isPinned } : {}),
          ...(body.parentId !== undefined ? { parentId: body.parentId } : {}),
          version: { increment: 1 },
          updatedById: user.id,
        },
      });
      if (result.count === 0) return null;
      if (contentChanged) {
        await tx.projectSheetRevision.create({
          data: {
            sheetId,
            title: existing.title,
            icon: existing.icon,
            content: existing.content,
            savedById: existing.updatedById ?? user.id,
          },
        });
      }
      return tx.projectSheet.findUnique({ where: { id: sheetId }, include: projectSheetInclude });
    });
    if (!updated) {
      const latest = await prisma.projectSheet.findUnique({ where: { id: sheetId }, include: projectSheetInclude });
      if (!latest) throw notFound('Planning sheet not found');
      res.status(409).json({
        error: 'This sheet was updated after your copy was loaded. Load the latest version or save your copy separately.',
        code: 'SHEET_CONFLICT',
        latestSheet: toProjectSheetDTO(latest, user, project, myRole),
      });
      return;
    }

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
        version: { increment: 1 },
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

// ---------------------------------------------------------------------------
// Project Finance (P&L, Income & Expenses Ledger, Monthly Salary Sheets)
// Strict RBAC: Only Workspace Admins and Project Owners/Creators.
// ---------------------------------------------------------------------------

router.get(
  '/:id/finance',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const { project, myRole } = await requireProjectAccess(projectId, user);
    if (!canManageProjectFinance(user, project, myRole)) {
      throw forbidden('Only project owners and administrators can access project finances and salary sheets');
    }

    const month = typeof req.query.month === 'string' ? req.query.month : null;
    const payrollMonth = typeof req.query.payrollMonth === 'string' ? req.query.payrollMonth : null;
    const overview = await getProjectFinanceOverview(projectId, { month, payrollMonth });
    res.json(overview);
  }),
);

router.patch(
  '/:id/finance/settings',
  validate({ params: idParam, body: updateProjectFinanceSettingsSchema }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const { project, myRole } = await requireProjectAccess(projectId, user);
    if (!canManageProjectFinance(user, project, myRole)) {
      throw forbidden('Only project owners and administrators can update finance settings');
    }

    const body = req.body as z.infer<typeof updateProjectFinanceSettingsSchema>;
    const updated = await prisma.project.update({
      where: { id: projectId },
      data: {
        ...(body.currency !== undefined ? { currency: body.currency } : {}),
        ...(body.budget !== undefined ? { budget: body.budget } : {}),
      },
      select: { currency: true, budget: true },
    });

    await invalidate.projects({ projectIds: [projectId] });
    res.json({
      currency: updated.currency,
      budget: updated.budget ? Number(updated.budget.toString()) : null,
    });
  }),
);

router.post(
  '/:id/finance/entries',
  validate({ params: idParam, body: createFinanceEntrySchema }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const { project, myRole } = await requireProjectAccess(projectId, user);
    if (!canManageProjectFinance(user, project, myRole)) {
      throw forbidden('Only project owners and administrators can manage project finances');
    }

    const body = req.body as z.infer<typeof createFinanceEntrySchema>;
    const created = await prisma.projectFinanceEntry.create({
      data: {
        projectId,
        type: body.type,
        title: body.title,
        category: body.category,
        amount: body.amount,
        entryDate: body.entryDate,
        status: body.status,
        paymentMethod: body.paymentMethod,
        reference: body.reference ?? null,
        notes: body.notes ?? null,
        createdById: user.id,
      },
      include: financeEntryInclude,
    });

    realtime.emit('projects.changed', { projectId, actorId: user.id });
    res.status(201).json({ entry: toFinanceEntryDTO(created) });
  }),
);

router.patch(
  '/:id/finance/entries/:entryId',
  validate({ params: projectFinanceEntryParams, body: updateFinanceEntrySchema }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const entryId = Number(req.params.entryId);
    const { project, myRole } = await requireProjectAccess(projectId, user);
    if (!canManageProjectFinance(user, project, myRole)) {
      throw forbidden('Only project owners and administrators can manage project finances');
    }

    const existing = await prisma.projectFinanceEntry.findFirst({ where: { id: entryId, projectId } });
    if (!existing) throw notFound('Finance entry not found');

    const body = req.body as z.infer<typeof updateFinanceEntrySchema>;
    const updated = await prisma.projectFinanceEntry.update({
      where: { id: entryId },
      data: {
        ...(body.type !== undefined ? { type: body.type } : {}),
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.category !== undefined ? { category: body.category } : {}),
        ...(body.amount !== undefined ? { amount: body.amount } : {}),
        ...(body.entryDate !== undefined ? { entryDate: body.entryDate } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.paymentMethod !== undefined ? { paymentMethod: body.paymentMethod } : {}),
        ...(body.reference !== undefined ? { reference: body.reference } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
      },
      include: financeEntryInclude,
    });

    realtime.emit('projects.changed', { projectId, actorId: user.id });
    res.json({ entry: toFinanceEntryDTO(updated) });
  }),
);

router.delete(
  '/:id/finance/entries/:entryId',
  validate({ params: projectFinanceEntryParams }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const entryId = Number(req.params.entryId);
    const { project, myRole } = await requireProjectAccess(projectId, user);
    if (!canManageProjectFinance(user, project, myRole)) {
      throw forbidden('Only project owners and administrators can manage project finances');
    }

    const existing = await prisma.projectFinanceEntry.findFirst({ where: { id: entryId, projectId }, select: { id: true } });
    if (!existing) throw notFound('Finance entry not found');

    await prisma.projectFinanceEntry.delete({ where: { id: entryId } });
    realtime.emit('projects.changed', { projectId, actorId: user.id });
    res.status(204).end();
  }),
);

// Salary Sheet / Payroll endpoints
router.post(
  '/:id/finance/salaries',
  validate({ params: idParam, body: createSalaryEntrySchema }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const { project, myRole } = await requireProjectAccess(projectId, user);
    if (!canManageProjectFinance(user, project, myRole)) {
      throw forbidden('Only project owners and administrators can manage salary sheets');
    }

    const body = req.body as z.infer<typeof createSalaryEntrySchema>;
    const netPay = computeNetPay(body.baseSalary, body.bonus, body.allowance, body.deductions);

    const created = await prisma.projectSalaryEntry.create({
      data: {
        projectId,
        payMonth: body.payMonth,
        userId: body.userId ?? null,
        payeeName: body.payeeName,
        payeeRole: body.payeeRole ?? null,
        baseSalary: body.baseSalary,
        bonus: body.bonus,
        allowance: body.allowance,
        deductions: body.deductions,
        netPay,
        status: body.status,
        paymentMethod: body.paymentMethod,
        reference: body.reference ?? null,
        notes: body.notes ?? null,
        paidAt: body.status === SalaryStatus.PAID ? new Date() : null,
        approvedById: body.status === SalaryStatus.APPROVED || body.status === SalaryStatus.PAID ? user.id : null,
        createdById: user.id,
      },
      include: salaryEntryInclude,
    });

    if (created.status === SalaryStatus.PAID) {
      await settleAdvancesForSalary(projectId, created);
    }

    realtime.emit('projects.changed', { projectId, actorId: user.id });
    res.status(201).json({ salary: toSalaryEntryDTO(created) });
  }),
);

router.post(
  '/:id/finance/salaries/generate',
  validate({ params: idParam, body: generateSalarySheetSchema }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const { project, myRole } = await requireProjectAccess(projectId, user);
    if (!canManageProjectFinance(user, project, myRole)) {
      throw forbidden('Only project owners and administrators can generate salary sheets');
    }

    const { payMonth, copyFromMonth } = req.body as z.infer<typeof generateSalarySheetSchema>;
    const existingRows = await prisma.projectSalaryEntry.findMany({
      where: { projectId, payMonth },
      select: { userId: true, payeeName: true },
    });
    const existingUserIds = new Set(existingRows.map((r) => r.userId).filter((id): id is number => id !== null));
    const existingNames = new Set(existingRows.map((r) => r.payeeName.toLowerCase()));

    let createdCount = 0;

    if (copyFromMonth) {
      const sourceRows = await prisma.projectSalaryEntry.findMany({
        where: { projectId, payMonth: copyFromMonth },
      });
      const toCreate = sourceRows
        .filter((src) => !(src.userId && existingUserIds.has(src.userId)) && !existingNames.has(src.payeeName.toLowerCase()))
        .map((src) => {
          const base = Number(src.baseSalary.toString());
          const allowance = Number(src.allowance.toString());
          const deductions = Number(src.deductions.toString());
          return {
            projectId,
            payMonth,
            userId: src.userId,
            payeeName: src.payeeName,
            payeeRole: src.payeeRole,
            baseSalary: base,
            bonus: 0,
            allowance,
            deductions,
            netPay: computeNetPay(base, 0, allowance, deductions),
            status: SalaryStatus.DRAFT,
            paymentMethod: src.paymentMethod,
            createdById: user.id,
          };
        });
      if (toCreate.length > 0) {
        const resBatch = await prisma.projectSalaryEntry.createMany({ data: toCreate });
        createdCount = resBatch.count;
      }
    } else {
      const uniqueIds = new Set<number>([project.createdBy.id, ...project.members.map((m) => m.user.id)]);
      const memberRows = await prisma.user.findMany({
        where: { id: { in: [...uniqueIds] } },
        select: { id: true, name: true, designation: true, monthlySalary: true },
      });
      const toCreate = memberRows
        .filter((member) => !existingUserIds.has(member.id))
        .map((member) => {
          const base = member.monthlySalary !== null ? Number(member.monthlySalary.toString()) : 0;
          return {
            projectId,
            payMonth,
            userId: member.id,
            payeeName: member.name,
            payeeRole: member.designation,
            baseSalary: base,
            bonus: 0,
            allowance: 0,
            deductions: 0,
            netPay: base,
            status: SalaryStatus.DRAFT,
            createdById: user.id,
          };
        });
      if (toCreate.length > 0) {
        const resBatch = await prisma.projectSalaryEntry.createMany({ data: toCreate });
        createdCount = resBatch.count;
      }
    }

    realtime.emit('projects.changed', { projectId, actorId: user.id });
    res.status(201).json({ createdCount });
  }),
);

router.patch(
  '/:id/finance/salaries/:salaryId',
  validate({ params: projectSalaryEntryParams, body: updateSalaryEntrySchema }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const salaryId = Number(req.params.salaryId);
    const { project, myRole } = await requireProjectAccess(projectId, user);
    if (!canManageProjectFinance(user, project, myRole)) {
      throw forbidden('Only project owners and administrators can update salary sheets');
    }

    const existing = await prisma.projectSalaryEntry.findFirst({ where: { id: salaryId, projectId } });
    if (!existing) throw notFound('Salary entry not found');

    const body = req.body as z.infer<typeof updateSalaryEntrySchema>;
    const baseSalary = body.baseSalary ?? Number(existing.baseSalary.toString());
    const bonus = body.bonus ?? Number(existing.bonus.toString());
    const allowance = body.allowance ?? Number(existing.allowance.toString());
    const deductions = body.deductions ?? Number(existing.deductions.toString());
    const netPay = computeNetPay(baseSalary, bonus, allowance, deductions);
    const nextStatus = body.status ?? existing.status;

    const updated = await prisma.projectSalaryEntry.update({
      where: { id: salaryId },
      data: {
        ...(body.payMonth !== undefined ? { payMonth: body.payMonth } : {}),
        ...(body.userId !== undefined ? { userId: body.userId } : {}),
        ...(body.payeeName !== undefined ? { payeeName: body.payeeName } : {}),
        ...(body.payeeRole !== undefined ? { payeeRole: body.payeeRole } : {}),
        baseSalary,
        bonus,
        allowance,
        deductions,
        netPay,
        status: nextStatus,
        ...(body.paymentMethod !== undefined ? { paymentMethod: body.paymentMethod } : {}),
        ...(body.reference !== undefined ? { reference: body.reference } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
        ...(body.status === SalaryStatus.PAID && !existing.paidAt ? { paidAt: new Date() } : {}),
        ...(body.status && body.status !== SalaryStatus.PAID ? { paidAt: null } : {}),
        ...(body.status === SalaryStatus.APPROVED || body.status === SalaryStatus.PAID ? { approvedById: user.id } : {}),
      },
      include: salaryEntryInclude,
    });

    if (updated.status === SalaryStatus.PAID) {
      await settleAdvancesForSalary(projectId, updated);
    }

    realtime.emit('projects.changed', { projectId, actorId: user.id });
    res.json({ salary: toSalaryEntryDTO(updated) });
  }),
);

router.delete(
  '/:id/finance/salaries/:salaryId',
  validate({ params: projectSalaryEntryParams }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const salaryId = Number(req.params.salaryId);
    const { project, myRole } = await requireProjectAccess(projectId, user);
    if (!canManageProjectFinance(user, project, myRole)) {
      throw forbidden('Only project owners and administrators can delete salary entries');
    }

    const existing = await prisma.projectSalaryEntry.findFirst({ where: { id: salaryId, projectId }, select: { id: true } });
    if (!existing) throw notFound('Salary entry not found');

    await prisma.projectSalaryEntry.delete({ where: { id: salaryId } });
    realtime.emit('projects.changed', { projectId, actorId: user.id });
    res.status(204).end();
  }),
);

// Salary Advances (pre-payday disbursements settled on payday)
router.post(
  '/:id/finance/advances',
  validate({ params: idParam, body: createSalaryAdvanceSchema }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const { project, myRole } = await requireProjectAccess(projectId, user);
    if (!canManageProjectFinance(user, project, myRole)) {
      throw forbidden('Only project owners and administrators can record salary advances');
    }

    const body = req.body as z.infer<typeof createSalaryAdvanceSchema>;
    const created = await prisma.projectSalaryAdvance.create({
      data: {
        projectId,
        userId: body.userId ?? null,
        payeeName: body.payeeName,
        payMonth: body.payMonth,
        advanceDate: body.advanceDate,
        amount: body.amount,
        paymentMethod: body.paymentMethod,
        reference: body.reference ?? null,
        reason: body.reason ?? null,
        createdById: user.id,
      },
      include: salaryAdvanceInclude,
    });

    realtime.emit('projects.changed', { projectId, actorId: user.id });
    res.status(201).json({ advance: toSalaryAdvanceDTO(created) });
  }),
);

router.patch(
  '/:id/finance/advances/:advanceId',
  validate({ params: projectSalaryAdvanceParams, body: updateSalaryAdvanceSchema }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const advanceId = Number(req.params.advanceId);
    const { project, myRole } = await requireProjectAccess(projectId, user);
    if (!canManageProjectFinance(user, project, myRole)) {
      throw forbidden('Only project owners and administrators can update salary advances');
    }

    const existing = await prisma.projectSalaryAdvance.findFirst({ where: { id: advanceId, projectId } });
    if (!existing) throw notFound('Salary advance not found');

    const body = req.body as z.infer<typeof updateSalaryAdvanceSchema>;
    const updated = await prisma.projectSalaryAdvance.update({
      where: { id: advanceId },
      data: {
        ...(body.userId !== undefined ? { userId: body.userId } : {}),
        ...(body.payeeName !== undefined ? { payeeName: body.payeeName } : {}),
        ...(body.payMonth !== undefined ? { payMonth: body.payMonth } : {}),
        ...(body.advanceDate !== undefined ? { advanceDate: body.advanceDate } : {}),
        ...(body.amount !== undefined ? { amount: body.amount } : {}),
        ...(body.paymentMethod !== undefined ? { paymentMethod: body.paymentMethod } : {}),
        ...(body.reference !== undefined ? { reference: body.reference } : {}),
        ...(body.reason !== undefined ? { reason: body.reason } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
      },
      include: salaryAdvanceInclude,
    });

    realtime.emit('projects.changed', { projectId, actorId: user.id });
    res.json({ advance: toSalaryAdvanceDTO(updated) });
  }),
);

router.delete(
  '/:id/finance/advances/:advanceId',
  validate({ params: projectSalaryAdvanceParams }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const projectId = Number(req.params.id);
    const advanceId = Number(req.params.advanceId);
    const { project, myRole } = await requireProjectAccess(projectId, user);
    if (!canManageProjectFinance(user, project, myRole)) {
      throw forbidden('Only project owners and administrators can delete salary advances');
    }

    const existing = await prisma.projectSalaryAdvance.findFirst({ where: { id: advanceId, projectId }, select: { id: true } });
    if (!existing) throw notFound('Salary advance not found');

    await prisma.projectSalaryAdvance.delete({ where: { id: advanceId } });
    realtime.emit('projects.changed', { projectId, actorId: user.id });
    res.status(204).end();
  }),
);

// Set a project member's default monthly salary (Admin or Project Owner only)
router.patch(
  '/:id/finance/member-salary/:userId',
  validate({ params: projectMemberParams, body: updateMemberSalarySchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const projectId = Number(req.params.id);
    const targetUserId = Number(req.params.userId);
    const { project, myRole } = await requireProjectAccess(projectId, actor);
    if (!canManageProjectFinance(actor, project, myRole)) {
      throw forbidden('Only project owners and administrators can set member salaries');
    }

    const isProjectMember =
      project.createdById === targetUserId || project.members.some((m) => m.userId === targetUserId);
    if (!isProjectMember) throw notFound('User is not a member of this project');

    const body = req.body as z.infer<typeof updateMemberSalarySchema>;
    const updated = await prisma.user.update({
      where: { id: targetUserId },
      data: {
        monthlySalary: body.monthlySalary,
        ...(body.salaryCurrency !== undefined ? { salaryCurrency: body.salaryCurrency } : {}),
      },
      select: { id: true, monthlySalary: true, salaryCurrency: true },
    });

    await invalidate.users([targetUserId]);
    realtime.emit('projects.changed', { projectId, actorId: actor.id });
    res.json({
      userId: updated.id,
      monthlySalary: updated.monthlySalary !== null ? Number(updated.monthlySalary.toString()) : null,
      salaryCurrency: updated.salaryCurrency,
    });
  }),
);

export default router;
