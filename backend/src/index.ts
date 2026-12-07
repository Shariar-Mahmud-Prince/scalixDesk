import http from 'node:http';
import { createApp } from './app';
import { env } from './config/env';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { redis } from './lib/redis';
import { purgeExpiredTokens } from './services/token.service';
import { dailyUpdateScheduler } from './jobs/dailyUpdateScheduler';

const app = createApp();
const server = http.createServer(app);

let tokenCleanupTimer: NodeJS.Timeout | null = null;
let shuttingDown = false;

async function start(): Promise<void> {
  try {
    await prisma.$connect();
    logger.info('MySQL connected');
  } catch (error) {
    logger.error('Failed to connect to MySQL on startup', error);
    process.exit(1);
  }

  server.listen(env.PORT, '0.0.0.0', () => {
    logger.info(`ScalixDesk API listening on port ${env.PORT} (${env.NODE_ENV})`);
  });

  if (env.NODE_ENV !== 'test') {
    dailyUpdateScheduler.start();
  }

  // Periodically purge expired/revoked refresh tokens (every 6 hours).
  tokenCleanupTimer = setInterval(() => {
    purgeExpiredTokens()
      .then((count) => {
        if (count > 0) logger.debug('Purged expired refresh tokens', { count });
      })
      .catch((error) => logger.warn('Refresh token cleanup failed', { message: (error as Error).message }));
  }, 6 * 60 * 60 * 1000);
  tokenCleanupTimer.unref();
}

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`Received ${signal} - shutting down gracefully`);

  if (tokenCleanupTimer) clearInterval(tokenCleanupTimer);
  dailyUpdateScheduler.stop();

  server.close(async () => {
    try {
      await prisma.$disconnect();
      if (redis.status !== 'end') {
        await redis.quit().catch(() => redis.disconnect());
      }
      logger.info('Shutdown complete');
      process.exit(0);
    } catch (error) {
      logger.error('Error during shutdown', error);
      process.exit(1);
    }
  });

  // Force exit if connections hang beyond 10s
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', reason);
});

void start();
