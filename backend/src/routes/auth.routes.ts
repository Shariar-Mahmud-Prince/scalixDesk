import { Router, type Request } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { validate } from '../middleware/validate';
import { authenticate, currentUser } from '../middleware/auth';
import { changePasswordSchema, loginSchema } from '../validation/schemas';
import { badRequest, unauthorized } from '../utils/errors';
import {
  REFRESH_COOKIE_NAME,
  clearRefreshCookieOptions,
  issueRefreshToken,
  refreshCookieOptions,
  revokeAllUserTokens,
  revokeRefreshToken,
  rotateRefreshToken,
  signAccessToken,
} from '../services/token.service';
import { toAuthUser, userAuthSelect } from '../services/dto';
import { getSettings } from '../services/settings.service';
import { getWorkspaceSettings } from '../services/workspace.service';

const router = Router();

// Constant-time-ish protection against user enumeration: always run one bcrypt compare.
const DUMMY_HASH = bcrypt.hashSync('scalixdesk-dummy-password', 12);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many login attempts. Please try again later.' } },
});

const refreshLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many requests' } },
});

function clientMeta(req: Request) {
  return { userAgent: req.get('user-agent') ?? undefined, ipAddress: req.ip };
}

router.post(
  '/login',
  loginLimiter,
  validate({ body: loginSchema }),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body as { email: string; password: string };
    const user = await prisma.user.findUnique({ where: { email }, select: { ...userAuthSelect, passwordHash: true } });

    const passwordValid = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !passwordValid) throw unauthorized('Invalid email or password');
    if (!user.isActive) throw unauthorized('Your account has been deactivated. Contact an administrator.');

    const safeUser = toAuthUser(user);
    const refreshToken = await issueRefreshToken(user.id, clientMeta(req));
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions());
    const [settings, workspace] = await Promise.all([getSettings(), getWorkspaceSettings()]);
    res.json({ accessToken: signAccessToken(user), user: safeUser, settings, workspace });
  }),
);

router.post(
  '/refresh',
  refreshLimiter,
  asyncHandler(async (req, res) => {
    const rawToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    if (!rawToken) throw unauthorized('No active session');
    try {
      const result = await rotateRefreshToken(rawToken, clientMeta(req));
      if (result.refreshToken) {
        res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, refreshCookieOptions());
      }
      const [settings, workspace] = await Promise.all([getSettings(), getWorkspaceSettings()]);
      res.json({ accessToken: result.accessToken, user: result.user, settings, workspace });
    } catch (error) {
      res.clearCookie(REFRESH_COOKIE_NAME, clearRefreshCookieOptions());
      throw error;
    }
  }),
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const rawToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    if (rawToken) await revokeRefreshToken(rawToken);
    res.clearCookie(REFRESH_COOKIE_NAME, clearRefreshCookieOptions());
    res.status(204).end();
  }),
);

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const [settings, workspace] = await Promise.all([getSettings(), getWorkspaceSettings()]);
    res.json({ user: currentUser(req), settings, workspace });
  }),
);

router.post(
  '/change-password',
  authenticate,
  validate({ body: changePasswordSchema }),
  asyncHandler(async (req, res) => {
    const user = currentUser(req);
    const { currentPassword, newPassword } = req.body as { currentPassword: string; newPassword: string };
    const record = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } });
    if (!(await bcrypt.compare(currentPassword, record.passwordHash))) {
      throw badRequest('Current password is incorrect');
    }
    if (currentPassword === newPassword) throw badRequest('New password must differ from the current password');

    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(newPassword, 12) } });
    // Sign out every other session, then start a fresh one for this browser.
    await revokeAllUserTokens(user.id);
    const refreshToken = await issueRefreshToken(user.id, clientMeta(req));
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions());
    res.json({ accessToken: signAccessToken(user) });
  }),
);

export default router;
