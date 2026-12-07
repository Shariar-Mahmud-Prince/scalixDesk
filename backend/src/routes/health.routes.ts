import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { cache } from '../services/cache.service';

const router = Router();

/**
 * Public health probe reporting MySQL + Redis status.
 * Returns 200 when MySQL is healthy (even if Redis is degraded, since cache falls back
 * gracefully to MySQL) and 503 if MySQL is unreachable.
 */
router.get('/', async (_req, res) => {
  const dbStart = process.hrtime.bigint();
  let mysqlOk = false;
  let mysqlLatencyMs: number | null = null;
  try {
    await prisma.$queryRaw`SELECT 1`;
    mysqlOk = true;
    mysqlLatencyMs = Math.round((Number(process.hrtime.bigint() - dbStart) / 1e6) * 100) / 100;
  } catch {
    mysqlOk = false;
  }

  const redis = await cache.health();
  const status = !mysqlOk ? 'unhealthy' : redis.ok ? 'healthy' : 'degraded';

  res.status(mysqlOk ? 200 : 503).json({
    status,
    timestamp: new Date().toISOString(),
    services: {
      mysql: { status: mysqlOk ? 'up' : 'down', latencyMs: mysqlLatencyMs },
      redis: { status: redis.ok ? 'up' : 'down', state: redis.status, latencyMs: redis.latencyMs },
    },
  });
});

export default router;
