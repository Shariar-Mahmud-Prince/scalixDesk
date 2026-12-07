import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { validate } from '../middleware/validate';
import { currentUser } from '../middleware/auth';
import { idParam, registerDeviceSchema, unregisterDeviceSchema } from '../validation/schemas';
import { notFound } from '../utils/errors';

const router = Router();

const listNotificationsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(40),
  unreadOnly: z
    .union([z.literal('true'), z.literal('false')])
    .optional()
    .transform((v) => v === 'true'),
});

/** List persisted notifications for the authenticated user + unread badge count. */
router.get(
  '/',
  validate({ query: listNotificationsQuery }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const { limit, unreadOnly } = req.query as unknown as z.infer<typeof listNotificationsQuery>;

    const [items, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: { userId: actor.id, ...(unreadOnly ? { isRead: false } : {}) },
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
      prisma.notification.count({ where: { userId: actor.id, isRead: false } }),
    ]);

    res.json({
      unreadCount,
      notifications: items.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        data: (n.data as Record<string, string> | null) ?? null,
        isRead: n.isRead,
        createdAt: n.createdAt.toISOString(),
      })),
    });
  }),
);

/** Mark a single notification as read. */
router.patch(
  '/:id/read',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const id = Number(req.params.id);

    const existing = await prisma.notification.findFirst({ where: { id, userId: actor.id } });
    if (!existing) throw notFound('Notification not found');

    const updated = await prisma.notification.update({
      where: { id },
      data: { isRead: true },
    });

    res.json({
      notification: {
        id: updated.id,
        type: updated.type,
        title: updated.title,
        body: updated.body,
        data: (updated.data as Record<string, string> | null) ?? null,
        isRead: updated.isRead,
        createdAt: updated.createdAt.toISOString(),
      },
    });
  }),
);

/** Mark all notifications for the current user as read. */
router.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const result = await prisma.notification.updateMany({
      where: { userId: actor.id, isRead: false },
      data: { isRead: true },
    });
    res.json({ updatedCount: result.count });
  }),
);

/** Register or refresh a mobile/web FCM device token for the current user. */
router.post(
  '/devices/register',
  validate({ body: registerDeviceSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const body = req.body as z.infer<typeof registerDeviceSchema>;

    const device = await prisma.deviceToken.upsert({
      where: { token: body.token },
      update: {
        userId: actor.id,
        platform: body.platform,
        deviceName: body.deviceName ?? null,
        lastActiveAt: new Date(),
      },
      create: {
        userId: actor.id,
        token: body.token,
        platform: body.platform,
        deviceName: body.deviceName ?? null,
        lastActiveAt: new Date(),
      },
    });

    res.status(201).json({
      device: {
        id: device.id,
        platform: device.platform,
        deviceName: device.deviceName,
        lastActiveAt: device.lastActiveAt.toISOString(),
      },
    });
  }),
);

/** Unregister a device token (e.g. on logout). */
router.delete(
  '/devices/unregister',
  validate({ body: unregisterDeviceSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const { token } = req.body as z.infer<typeof unregisterDeviceSchema>;

    await prisma.deviceToken.deleteMany({
      where: { userId: actor.id, token },
    });

    res.status(204).end();
  }),
);

export default router;
