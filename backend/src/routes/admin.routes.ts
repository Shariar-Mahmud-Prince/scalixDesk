import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { validate } from '../middleware/validate';
import { currentUser, requireAdmin } from '../middleware/auth';
import { updateSettingsSchema } from '../validation/schemas';
import { getSettings, updateSettings } from '../services/settings.service';
import { cache } from '../services/cache.service';
import { logActivity } from '../services/activity.service';

const router = Router();

router.use(requireAdmin);

router.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    res.json({ settings: await getSettings() });
  }),
);

router.patch(
  '/settings',
  validate({ body: updateSettingsSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const body = req.body as z.infer<typeof updateSettingsSchema>;
    const settings = await updateSettings(body);
    await logActivity({
      userId: actor.id,
      action: 'settings.updated',
      entityType: 'SETTINGS',
      entityId: 1,
      metadata: body,
    });
    res.json({ settings });
  }),
);

router.get(
  '/system',
  asyncHandler(async (_req, res) => {
    const dbStart = process.hrtime.bigint();
    let dbOk = false;
    let dbLatencyMs: number | null = null;
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbOk = true;
      dbLatencyMs = Math.round((Number(process.hrtime.bigint() - dbStart) / 1e6) * 100) / 100;
    } catch {
      dbOk = false;
    }

    const [redisHealth, redisStats, counts] = await Promise.all([
      cache.health(),
      cache.stats(),
      Promise.all([
        prisma.user.count(),
        prisma.user.count({ where: { isActive: true } }),
        prisma.project.count(),
        prisma.task.count(),
        prisma.taskComment.count(),
      ]).catch(() => [0, 0, 0, 0, 0] as const),
    ]);

    res.json({
      uptimeSeconds: Math.floor(process.uptime()),
      nodeVersion: process.version,
      memoryUsageMb: Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10,
      mysql: { ok: dbOk, latencyMs: dbLatencyMs },
      redis: { ...redisHealth, ...redisStats },
      totals: {
        users: counts[0],
        activeUsers: counts[1],
        projects: counts[2],
        tasks: counts[3],
        comments: counts[4],
      },
    });
  }),
);

router.post(
  '/cache/flush',
  asyncHandler(async (_req, res) => {
    const flushedKeys = await cache.flushNamespace();
    res.json({ flushedKeys });
  }),
);

export default router;
