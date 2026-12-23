import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { Prisma, ProjectMemberRole, Role } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { validate } from '../middleware/validate';
import { currentUser, requireAdmin } from '../middleware/auth';
import { avatarUpload, removeUploadedFile } from '../middleware/upload';
import {
  changePasswordSchema,
  createUserSchema,
  deleteUserQuery,
  idParam,
  updatePreferencesSchema,
  updateProfileSchema,
  updateUserSchema,
} from '../validation/schemas';
import { badRequest, conflict, notFound } from '../utils/errors';
import { passwordRateLimit } from '../middleware/rateLimits';
import { listUsers, getUserById } from '../services/user.service';
import { toAuthUser, toUserDTO, userAuthSelect, userDetailSelect } from '../services/dto';
import { invalidate } from '../services/invalidation';
import { logActivity } from '../services/activity.service';
import { emailService } from '../services/email.service';
import {
  REFRESH_COOKIE_NAME,
  issueRefreshToken,
  refreshCookieOptions,
  revokeAllUserTokens,
  signAccessToken,
} from '../services/token.service';
import { normalizePreferences } from '../types/auth';

const router = Router();

const AVATAR_COLORS = ['#4f46e5', '#0891b2', '#059669', '#d97706', '#dc2626', '#db2777', '#7c3aed', '#2563eb', '#0d9488', '#ea580c'];

async function assertAnotherActiveAdmin(excludingUserId: number): Promise<void> {
  const remaining = await prisma.user.count({ where: { role: Role.ADMIN, isActive: true, id: { not: excludingUserId } } });
  if (remaining === 0) throw conflict('At least one active administrator must remain');
}

// ============================================================================
// Current Authenticated User Self-Service Profile & Settings (`/api/users/me/*`)
// ============================================================================

router.get(
  '/me',
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const user = await prisma.user.findUnique({ where: { id: actor.id }, select: userDetailSelect });
    if (!user) throw notFound('User not found');
    res.json({ user: toUserDTO(user) });
  }),
);

router.patch(
  '/me/profile',
  validate({ body: updateProfileSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const body = req.body as z.infer<typeof updateProfileSchema>;

    const updated = await prisma.user.update({
      where: { id: actor.id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.phone !== undefined ? { phone: body.phone } : {}),
        ...(body.bio !== undefined ? { bio: body.bio } : {}),
      },
      select: userDetailSelect,
    });

    await invalidate.users([actor.id]);
    await logActivity({
      userId: actor.id,
      action: 'user.updated',
      entityType: 'USER',
      entityId: actor.id,
      metadata: { name: updated.name, changed: Object.keys(body) },
    });

    res.json({ user: toUserDTO(updated) });
  }),
);

router.patch(
  '/me/preferences',
  validate({ body: updatePreferencesSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const body = req.body as z.infer<typeof updatePreferencesSchema>;

    const existing = await prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { preferences: true } });
    const prev = normalizePreferences(existing.preferences);
    const merged = {
      theme: body.theme ?? prev.theme,
      defaultView: body.defaultView ?? prev.defaultView,
      compactMode: body.compactMode ?? prev.compactMode,
      notifications: {
        taskAssigned: body.notifications?.taskAssigned ?? prev.notifications.taskAssigned,
        statusChanged: body.notifications?.statusChanged ?? prev.notifications.statusChanged,
        comments: body.notifications?.comments ?? prev.notifications.comments,
      },
    };

    const updated = await prisma.user.update({
      where: { id: actor.id },
      data: { preferences: merged },
      select: userAuthSelect,
    });

    await invalidate.users([actor.id]);
    res.json({ user: toAuthUser(updated), preferences: merged });
  }),
);

router.patch(
  '/me/password',
  passwordRateLimit,
  validate({ body: changePasswordSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const { currentPassword, newPassword } = req.body as z.infer<typeof changePasswordSchema>;

    const record = await prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { passwordHash: true } });
    if (!(await bcrypt.compare(currentPassword, record.passwordHash))) {
      throw badRequest('Current password is incorrect');
    }
    if (currentPassword === newPassword) throw badRequest('New password must differ from the current password');

    await prisma.user.update({ where: { id: actor.id }, data: { passwordHash: await bcrypt.hash(newPassword, 12) } });
    await revokeAllUserTokens(actor.id);
    const bodyPlatform =
      req.body && typeof (req.body as { clientPlatform?: unknown }).clientPlatform === 'string'
        ? (req.body as { clientPlatform: string }).clientPlatform.trim().toLowerCase()
        : '';
    const bodyDevice =
      req.body && typeof (req.body as { deviceName?: unknown }).deviceName === 'string'
        ? (req.body as { deviceName: string }).deviceName.trim()
        : undefined;
    const isMobile = (req.get('x-client-platform') || '').trim().toLowerCase() === 'mobile' || bodyPlatform === 'mobile';
    const refreshToken = await issueRefreshToken(actor.id, {
      deviceName: req.get('x-device-name') ?? bodyDevice ?? (isMobile ? 'ScalixDesk Mobile' : undefined),
      userAgent: req.get('user-agent') ?? undefined,
      ipAddress: req.ip,
    });
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions());
    res.json({
      accessToken: signAccessToken(actor),
      ...(isMobile ? { refreshToken } : {}),
      message: 'Password updated successfully',
    });
  }),
);

router.post(
  '/me/avatar',
  avatarUpload.single('avatar'),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    if (!req.file) throw badRequest('No image file uploaded');

    const prev = await prisma.user.findUnique({ where: { id: actor.id }, select: { avatarUrl: true } });
    const nextAvatarUrl = `/uploads/avatars/${req.file.filename}`;

    const updated = await prisma.user.update({
      where: { id: actor.id },
      data: { avatarUrl: nextAvatarUrl },
      select: userDetailSelect,
    });

    if (prev?.avatarUrl && prev.avatarUrl !== nextAvatarUrl) {
      removeUploadedFile(prev.avatarUrl);
    }

    await invalidate.users([actor.id]);
    res.json({ user: toUserDTO(updated), avatarUrl: nextAvatarUrl });
  }),
);

router.delete(
  '/me/avatar',
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const prev = await prisma.user.findUnique({ where: { id: actor.id }, select: { avatarUrl: true } });

    const updated = await prisma.user.update({
      where: { id: actor.id },
      data: { avatarUrl: null },
      select: userDetailSelect,
    });

    if (prev?.avatarUrl) removeUploadedFile(prev.avatarUrl);
    await invalidate.users([actor.id]);
    res.json({ user: toUserDTO(updated) });
  }),
);

// ============================================================================
// Team Directory & Admin User Management (`/api/users`)
// ============================================================================

/** All authenticated users can list users; salary fields are masked for non-admins (except self). */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const all = await listUsers();
    const users =
      actor.role === Role.ADMIN
        ? all
        : all.map((u) => (u.id === actor.id ? u : { ...u, monthlySalary: null, salaryCurrency: undefined }));
    res.json({ users });
  }),
);

router.get(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const user = await getUserById(Number(req.params.id));
    if (!user) throw notFound('User not found');
    const safeUser =
      actor.role === Role.ADMIN || user.id === actor.id
        ? user
        : { ...user, monthlySalary: null, salaryCurrency: undefined };
    res.json({ user: safeUser });
  }),
);

router.post(
  '/',
  requireAdmin,
  validate({ body: createUserSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const body = req.body as z.infer<typeof createUserSchema>;
    const count = await prisma.user.count();
    const user = await prisma.user.create({
      data: {
        name: body.name,
        email: body.email,
        passwordHash: await bcrypt.hash(body.password, 12),
        role: body.role,
        department: body.department,
        designation: body.designation,
        avatarColor: body.avatarColor ?? AVATAR_COLORS[count % AVATAR_COLORS.length],
        ...(body.monthlySalary !== undefined ? { monthlySalary: body.monthlySalary } : {}),
        ...(body.salaryCurrency !== undefined ? { salaryCurrency: body.salaryCurrency } : {}),
      },
      select: userDetailSelect,
    });
    await invalidate.users();
    await logActivity({ userId: actor.id, action: 'user.created', entityType: 'USER', entityId: user.id, metadata: { name: user.name, role: user.role } });
    if (body.sendWelcomeEmail) {
      emailService.sendWelcomeEmail(user, body.password);
    }
    res.status(201).json({ user: toUserDTO(user) });
  }),
);

router.patch(
  '/:id',
  requireAdmin,
  validate({ params: idParam, body: updateUserSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const userId = Number(req.params.id);
    const body = req.body as z.infer<typeof updateUserSchema>;

    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) throw notFound('User not found');

    if (userId === actor.id) {
      if (body.role && body.role !== target.role) throw badRequest('You cannot change your own role');
      if (body.isActive === false) throw badRequest('You cannot deactivate your own account');
    }
    const losesAdmin = target.role === Role.ADMIN && target.isActive && ((body.role && body.role !== Role.ADMIN) || body.isActive === false);
    if (losesAdmin) await assertAnotherActiveAdmin(userId);

    const data: Prisma.UserUpdateInput = {
      name: body.name,
      email: body.email,
      role: body.role,
      department: body.department,
      designation: body.designation,
      avatarColor: body.avatarColor,
      isActive: body.isActive,
      ...(body.monthlySalary !== undefined ? { monthlySalary: body.monthlySalary } : {}),
      ...(body.salaryCurrency !== undefined ? { salaryCurrency: body.salaryCurrency } : {}),
    };
    if (body.password) data.passwordHash = await bcrypt.hash(body.password, 12);

    const user = await prisma.user.update({ where: { id: userId }, data, select: userDetailSelect });

    if (body.password || body.isActive === false) await revokeAllUserTokens(userId);
    await invalidate.users([userId]);

    const changed = Object.keys(body).filter((key) => key !== 'password');
    if (body.password) changed.push('password');
    await logActivity({ userId: actor.id, action: 'user.updated', entityType: 'USER', entityId: userId, metadata: { name: user.name, changed } });
    res.json({ user: toUserDTO(user) });
  }),
);

router.delete(
  '/:id',
  requireAdmin,
  validate({ params: idParam, query: deleteUserQuery }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const userId = Number(req.params.id);
    const { transferToUserId } = req.query as unknown as z.infer<typeof deleteUserQuery>;

    if (userId === actor.id) throw badRequest('You cannot delete your own account');
    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) throw notFound('User not found');
    if (target.role === Role.ADMIN && target.isActive) await assertAnotherActiveAdmin(userId);

    const [assignedCount, createdCount, projectCount] = await Promise.all([
      prisma.task.count({ where: { assignedToId: userId } }),
      prisma.task.count({ where: { createdById: userId } }),
      prisma.project.count({ where: { createdById: userId } }),
    ]);
    const ownsData = assignedCount + createdCount + projectCount > 0;

    if (ownsData && !transferToUserId) {
      throw conflict(
        `This user owns ${assignedCount} assigned task(s), ${createdCount} created task(s) and ${projectCount} project(s). Choose a user to transfer them to, or deactivate the account instead.`,
      );
    }

    if (transferToUserId) {
      if (transferToUserId === userId) throw badRequest('Cannot transfer data to the user being deleted');
      const recipient = await prisma.user.findUnique({ where: { id: transferToUserId } });
      if (!recipient || !recipient.isActive) throw badRequest('Transfer recipient must be an active user');
    }

    const affectedProjects = await prisma.project.findMany({ where: { createdById: userId }, select: { id: true } });

    await prisma.$transaction(async (tx) => {
      if (transferToUserId) {
        await tx.task.updateMany({ where: { assignedToId: userId }, data: { assignedToId: transferToUserId } });
        await tx.task.updateMany({ where: { createdById: userId }, data: { createdById: transferToUserId } });
        await tx.project.updateMany({ where: { createdById: userId }, data: { createdById: transferToUserId } });
        for (const project of affectedProjects) {
          await tx.projectMember.upsert({
            where: { projectId_userId: { projectId: project.id, userId: transferToUserId } },
            update: { role: ProjectMemberRole.OWNER },
            create: { projectId: project.id, userId: transferToUserId, role: ProjectMemberRole.OWNER },
          });
        }
      }
      await tx.user.delete({ where: { id: userId } });
    });

    if (target.avatarUrl) removeUploadedFile(target.avatarUrl);
    await invalidate.users([userId, ...(transferToUserId ? [transferToUserId] : [])]);
    await invalidate.projects({ affectsTaskViews: true });
    await logActivity({
      userId: actor.id,
      action: 'user.deleted',
      entityType: 'USER',
      entityId: userId,
      metadata: { name: target.name, transferredTo: transferToUserId ?? null },
    });
    res.status(204).end();
  }),
);

export default router;
