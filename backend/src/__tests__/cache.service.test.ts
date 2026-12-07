import { describe, expect, it, vi } from 'vitest';
import type Redis from 'ioredis';
import { CacheService } from '../services/cache.service';

function createMockRedis(status: string = 'ready') {
  const store = new Map<string, string>();
  const mock = {
    status,
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
      return 'OK';
    }),
    del: vi.fn(async (...keys: string[]) => {
      let count = 0;
      for (const k of keys) {
        if (store.delete(k)) count += 1;
      }
      return count;
    }),
    scan: vi.fn(async (_cursor: string, _match: string, pattern: string) => {
      const regex = new RegExp(`^${pattern.replace(/\*/g, '.*')}$`);
      const matched = [...store.keys()].filter((k) => regex.test(k));
      return ['0', matched] as [string, string[]];
    }),
    unlink: vi.fn(async (...keys: string[]) => {
      let count = 0;
      for (const k of keys) {
        if (store.delete(k)) count += 1;
      }
      return count;
    }),
    ping: vi.fn(async () => 'PONG'),
  };
  return { mock: mock as unknown as Redis & typeof mock, store };
}

describe('CacheService', () => {
  it('stores and retrieves values with getOrSet and deduplicates concurrent loads', async () => {
    const { mock } = createMockRedis('ready');
    const cache = new CacheService(mock);

    let loadCalls = 0;
    const loader = async () => {
      loadCalls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return { users: ['Maya', 'Leo'] };
    };

    const [a, b] = await Promise.all([
      cache.getOrSet('cache:users:all', 60, loader),
      cache.getOrSet('cache:users:all', 60, loader),
    ]);
    expect(loadCalls).toBe(1);
    expect(a).toEqual({ users: ['Maya', 'Leo'] });
    expect(b).toEqual({ users: ['Maya', 'Leo'] });

    // Subsequent call hits Redis cache without invoking loader
    const c = await cache.getOrSet('cache:users:all', 60, loader);
    expect(loadCalls).toBe(1);
    expect(c).toEqual({ users: ['Maya', 'Leo'] });
  });

  it('prevents stale cache writes when del() invalidates mid-load', async () => {
    const { mock, store } = createMockRedis('ready');
    const cache = new CacheService(mock);

    const loadPromise = cache.getOrSet('cache:board:user:1', 60, async () => {
      await new Promise((r) => setTimeout(r, 20));
      return ['stale'];
    });

    await cache.del('cache:board:user:1');
    const result = await loadPromise;
    expect(result).toEqual(['stale']);
    expect(store.has('cache:board:user:1')).toBe(false);
  });

  it('falls back cleanly to loader when Redis is disconnected', async () => {
    const { mock } = createMockRedis('reconnecting');
    const cache = new CacheService(mock);

    expect(cache.isAvailable()).toBe(false);
    const val = await cache.getOrSet('cache:users:all', 60, async () => ['db-fallback']);
    expect(val).toEqual(['db-fallback']);
    expect(mock.get).not.toHaveBeenCalled();

    const health = await cache.health();
    expect(health.ok).toBe(false);
  });

  it('deletes matching keys via delPattern', async () => {
    const { mock, store } = createMockRedis('ready');
    const cache = new CacheService(mock);

    await cache.set('cache:board:user:1', [1], 60);
    await cache.set('cache:board:user:2', [2], 60);
    await cache.set('cache:users:all', ['u'], 60);

    const deleted = await cache.delPattern('cache:board:user:*');
    expect(deleted).toBe(2);
    expect(store.has('cache:users:all')).toBe(true);
    expect(store.has('cache:board:user:1')).toBe(false);
  });
});
