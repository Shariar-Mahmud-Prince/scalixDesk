import { Router } from 'express';
import { verifyAccessToken } from '../services/token.service';
import { getAuthUser } from '../services/user.service';
import { realtime } from '../services/realtime.service';
import { unauthorized } from '../utils/errors';

const router = Router();

/**
 * Server-Sent Events (SSE) endpoint for real-time workspace updates.
 * Accepts either Authorization: Bearer <token> OR ?token=<accessToken> (for native EventSource).
 */
router.get('/stream', async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    const rawToken =
      (authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null) ||
      (typeof req.query.token === 'string' ? req.query.token.trim() : null);

    if (!rawToken) throw unauthorized('Missing access token');

    let payload;
    try {
      payload = verifyAccessToken(rawToken);
    } catch {
      throw unauthorized('Invalid or expired access token');
    }

    const userId = Number(payload.sub);
    if (!Number.isInteger(userId) || userId <= 0) throw unauthorized('Invalid access token');
    const user = await getAuthUser(userId);
    if (!user || !user.isActive) throw unauthorized('Account inactive');

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    realtime.subscribe(user.id, res);
  } catch (err) {
    next(err);
  }
});

export default router;
