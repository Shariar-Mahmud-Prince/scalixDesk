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
  idParam,
  projectMemberParams,
  updateMemberSchema,
  updateProjectSchema,
} from '../validation/schemas';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors';
import { getAccessibleProjects, requireProjectAccess, toProjectDetail } from '../services/project.service';
import { getProjectTaskRecords, presentTasks } from '../services/task.service';
import { invalidate } from '../services/invalidation';
import { logActivity } from '../services/activity.service';
import { deleteFilesFromDisk } from '../middleware/upload';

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

export default router;
