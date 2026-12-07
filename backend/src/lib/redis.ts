import Redis from 'ioredis';
import { env } from '../config/env';
import { logger } from './logger';

/**
 * Shared ioredis connection.
 *
 * - `enableOfflineQueue: false` makes commands fail fast while Redis is down so the
 *   CacheService can immediately fall back to MySQL instead of hanging requests.
 * - `retryStrategy` keeps reconnecting in the background with capped back-off.
 */
export const redis = new Redis(env.REDIS_URL, {
  lazyConnect: env.NODE_ENV === 'test',
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
  connectTimeout: 5000,
  commandTimeout: 2000,
  retryStrategy: (times) => Math.min(times * 500, 10_000),
  reconnectOnError: () => false,
});

let wasConnected = false;
let lostConnection = false;
const readyListeners: Array<(isReconnect: boolean) => void> = [];

redis.on('ready', () => {
  const isReconnect = wasConnected && lostConnection;
  wasConnected = true;
  lostConnection = false;
  logger.info(isReconnect ? 'Redis reconnected' : 'Redis connected');
  for (const listener of readyListeners) listener(isReconnect);
});

redis.on('error', (error: Error) => {
  // ioredis emits an error on every failed reconnect attempt; keep logs readable.
  logger.warn('Redis error', { message: error.message });
});

redis.on('end', () => {
  if (wasConnected) lostConnection = true;
});

redis.on('close', () => {
  if (wasConnected) {
    if (!lostConnection) logger.warn('Redis connection closed - falling back to database reads');
    lostConnection = true;
  }
});

export function onRedisReady(listener: (isReconnect: boolean) => void): void {
  readyListeners.push(listener);
}
