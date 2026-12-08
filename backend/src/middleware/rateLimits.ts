import type { Request } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env';

/**
 * Production always enforces limits. The test suite skips them unless a test
 * opts in with `X-Test-Rate-Limit: enforce`, so auth fixtures are not locked out
 * while dedicated rate-limit tests still hit the real limiter.
 */
export function isRateLimitEnforced(req: Request): boolean {
  if (env.NODE_ENV !== 'test') return true;
  return (req.get('x-test-rate-limit') || '').toLowerCase() === 'enforce';
}

function limited(windowMs: number, limit: number, message: string) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: (req) => !isRateLimitEnforced(req),
    message: { error: { code: 'TOO_MANY_REQUESTS', message } },
  });
}

export const loginRateLimit = limited(
  15 * 60 * 1000,
  10,
  'Too many login attempts. Please try again later.',
);

export const refreshRateLimit = limited(
  15 * 60 * 1000,
  30,
  'Too many refresh attempts. Please try again later.',
);

export const passwordRateLimit = limited(
  15 * 60 * 1000,
  10,
  'Too many password change attempts. Please try again later.',
);

export const vaultUnlockRateLimit = limited(
  15 * 60 * 1000,
  5,
  'Too many vault unlock attempts. Try again later.',
);

export const apiRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: (req) => {
    const path = req.path || '';
    if (path === '/health' || path.endsWith('/health')) return true;
    return !isRateLimitEnforced(req);
  },
  message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Rate limit exceeded. Slow down and retry.' } },
});
