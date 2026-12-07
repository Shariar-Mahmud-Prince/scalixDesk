import type Redis from 'ioredis';
import { redis, onRedisReady } from '../lib/redis';
import { logger } from '../lib/logger';

export const CACHE_NAMESPACE = 'cache:';

export const CacheKeys = {
  usersAll: () => 'cache:users:all',
  user: (userId: number) => `cache:user:${userId}`,
  board: (userId: number) => `cache:board:user:${userId}`,
  boardPattern: () => 'cache:board:user:*',
  projectsForUser: (userId: number) => `cache:projects:user:${userId}`,
  projectsForUserPattern: () => 'cache:projects:user:*',
  projectTasks: (projectId: number) => `cache:project:${projectId}:tasks`,
  projectTasksPattern: () => 'cache:project:*:tasks',
  settings: () => 'cache:settings',
  workspaceSettings: () => 'cache:workspace:settings',
  smtpSettings: () => 'cache:workspace:smtp',
  dailySettings: () => 'cache:workspace:daily-settings',
  departments: () => 'cache:departments',
} as const;

export const CacheTTL = {
  users: 10 * 60,
  user: 10 * 60,
  board: 5 * 60,
  projects: 5 * 60,
  projectTasks: 5 * 60,
  settings: 10 * 60,
  workspaceSettings: 10 * 60,
  smtpSettings: 15 * 60,
  dailySettings: 15 * 60,
  departments: 10 * 60,
} as const;

/**
 * Cache-aside service on top of ioredis.
 *
 * Every operation is fail-safe: when Redis is unavailable, reads behave as a cache
 * miss and writes/invalidations are skipped. Because invalidations may be skipped while
 * Redis is down, the entire cache namespace is flushed when the connection comes back,
 * guaranteeing no stale data survives an outage.
 */
export class CacheService {
  private readonly inflight = new Map<string, Promise<unknown>>();
  /** Incremented on every invalidation; guards against caching values loaded before a write. */
  private generation = 0;

  constructor(private readonly client: Redis) {}

  isAvailable(): boolean {
    return this.client.status === 'ready';
  }

  async get<T>(key: string): Promise<T | null> {
    if (!this.isAvailable()) return null;
    try {
      const raw = await this.client.get(key);
      if (raw === null) return null;
      return JSON.parse(raw) as T;
    } catch (error) {
      logger.warn('Cache get failed', { key, message: (error as Error).message });
      return null;
    }
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    if (!this.isAvailable()) return;
    try {
      await this.client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (error) {
      logger.warn('Cache set failed', { key, message: (error as Error).message });
    }
  }

  async del(...keys: string[]): Promise<void> {
    const unique = [...new Set(keys)].filter(Boolean);
    this.generation += 1;
    for (const key of unique) this.inflight.delete(key);
    if (unique.length === 0 || !this.isAvailable()) return;
    try {
      await this.client.del(...unique);
    } catch (error) {
      logger.warn('Cache delete failed', { keys: unique, message: (error as Error).message });
    }
  }

  /** Deletes all keys matching a glob pattern using non-blocking SCAN. */
  async delPattern(pattern: string): Promise<number> {
    this.generation += 1;
    this.inflight.clear();
    if (!this.isAvailable()) return 0;
    let deleted = 0;
    try {
      let cursor = '0';
      do {
        const [nextCursor, keys] = await this.client.scan(cursor, 'MATCH', pattern, 'COUNT', 200);
        cursor = nextCursor;
        if (keys.length > 0) {
          deleted += await this.client.unlink(...keys);
        }
      } while (cursor !== '0');
    } catch (error) {
      logger.warn('Cache pattern delete failed', { pattern, message: (error as Error).message });
    }
    return deleted;
  }

  /**
   * Cache-aside read: returns cached value or loads it from the source of truth,
   * stores it and returns it. Concurrent misses for the same key share one load.
   */
  async getOrSet<T>(key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T> {
    // Capture generation before the initial cache read so any invalidation during
    // either the cache lookup or the DB load prevents writing a stale value back.
    const generationAtStart = this.generation;
    const cached = await this.get<T>(key);
    if (cached !== null) return cached;

    const pending = this.inflight.get(key) as Promise<T> | undefined;
    if (pending) return pending;

    const load = (async () => {
      const value = await loader();
      if (generationAtStart === this.generation) {
        await this.set(key, value, ttlSeconds);
      }
      return value;
    })();
    const tracked = load.finally(() => {
      if (this.inflight.get(key) === tracked) this.inflight.delete(key);
    });
    this.inflight.set(key, tracked);
    return tracked;
  }

  async flushNamespace(): Promise<number> {
    return this.delPattern(`${CACHE_NAMESPACE}*`);
  }

  async health(): Promise<{ ok: boolean; status: string; latencyMs: number | null }> {
    if (!this.isAvailable()) {
      return { ok: false, status: this.client.status, latencyMs: null };
    }
    const start = process.hrtime.bigint();
    try {
      await this.client.ping();
      const latencyMs = Number(process.hrtime.bigint() - start) / 1e6;
      return { ok: true, status: this.client.status, latencyMs: Math.round(latencyMs * 100) / 100 };
    } catch {
      return { ok: false, status: this.client.status, latencyMs: null };
    }
  }

  async stats(): Promise<{ version: string | null; usedMemory: string | null; cachedKeys: number | null; uptimeSeconds: number | null }> {
    if (!this.isAvailable()) {
      return { version: null, usedMemory: null, cachedKeys: null, uptimeSeconds: null };
    }
    try {
      const info = await this.client.info();
      const read = (field: string) => {
        const match = info.match(new RegExp(`^${field}:(.*)$`, 'm'));
        return match ? match[1].trim() : null;
      };
      let cachedKeys = 0;
      let cursor = '0';
      do {
        const [nextCursor, keys] = await this.client.scan(cursor, 'MATCH', `${CACHE_NAMESPACE}*`, 'COUNT', 500);
        cursor = nextCursor;
        cachedKeys += keys.length;
      } while (cursor !== '0');
      const uptime = read('uptime_in_seconds');
      return {
        version: read('redis_version'),
        usedMemory: read('used_memory_human'),
        cachedKeys,
        uptimeSeconds: uptime ? Number(uptime) : null,
      };
    } catch (error) {
      logger.warn('Cache stats failed', { message: (error as Error).message });
      return { version: null, usedMemory: null, cachedKeys: null, uptimeSeconds: null };
    }
  }
}

export const cache = new CacheService(redis);

onRedisReady((isReconnect) => {
  if (isReconnect) {
    cache
      .flushNamespace()
      .then((count) => logger.info('Flushed cache namespace after Redis reconnect', { keys: count }))
      .catch(() => undefined);
  }
});
