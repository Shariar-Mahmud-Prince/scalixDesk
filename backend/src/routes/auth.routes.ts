import { Router, type Request } from 'express';
import bcrypt from 'bcryptjs';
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
import { loginRateLimit, passwordRateLimit, refreshRateLimit } from '../middleware/rateLimits';

const router = Router();

// Constant-time-ish protection against user enumeration: always run one bcrypt compare.
const DUMMY_HASH = bcrypt.hashSync('scalixdesk-dummy-password', 12);

function isMobileClient(req: Request): boolean {
  const headerVal = (req.get('x-client-platform') || '').trim().toLowerCase();
  const bodyVal =
    req.body && typeof (req.body as { clientPlatform?: unknown }).clientPlatform === 'string'
      ? (req.body as { clientPlatform: string }).clientPlatform.trim().toLowerCase()
      : '';
  return headerVal === 'mobile' || bodyVal === 'mobile';
}

function extractRefreshToken(req: Request): string | undefined {
  const bodyToken =
    req.body && typeof (req.body as { refreshToken?: unknown }).refreshToken === 'string'
      ? (req.body as { refreshToken: string }).refreshToken.trim()
      : undefined;
  const cookieToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
  if (isMobileClient(req)) {
    return bodyToken || cookieToken;
  }
  return cookieToken || bodyToken;
}

function clientMeta(req: Request) {
  const bodyDevice =
    req.body && typeof (req.body as { deviceName?: unknown }).deviceName === 'string'
      ? (req.body as { deviceName: string }).deviceName.trim()
      : undefined;
  return {
    deviceName: req.get('x-device-name') ?? bodyDevice ?? (isMobileClient(req) ? 'ScalixDesk Mobile' : undefined),
    userAgent: req.get('user-agent') ?? undefined,
    ipAddress: req.ip,
  };
}

router.post(
  '/login',
  loginRateLimit,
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
    res.json({
      accessToken: signAccessToken(user),
      ...(isMobileClient(req) ? { refreshToken } : {}),
      user: safeUser,
      settings,
      workspace,
    });
  }),
);

router.post(
  '/refresh',
  refreshRateLimit,
  asyncHandler(async (req, res) => {
    const rawToken = extractRefreshToken(req);
    if (!rawToken) throw unauthorized('No active session');
    try {
      const result = await rotateRefreshToken(rawToken, clientMeta(req));
      if (result.refreshToken) {
        res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, refreshCookieOptions());
      }
      const [settings, workspace] = await Promise.all([getSettings(), getWorkspaceSettings()]);
      res.json({
        accessToken: result.accessToken,
        ...(isMobileClient(req) && result.refreshToken ? { refreshToken: result.refreshToken } : {}),
        user: result.user,
        settings,
        workspace,
      });
    } catch (error) {
      res.clearCookie(REFRESH_COOKIE_NAME, clearRefreshCookieOptions());
      throw error;
    }
  }),
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const rawToken = extractRefreshToken(req);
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
  passwordRateLimit,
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
    // Sign out every other session, then start a fresh one for this client.
    await revokeAllUserTokens(user.id);
    const refreshToken = await issueRefreshToken(user.id, clientMeta(req));
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions());
    res.json({
      accessToken: signAccessToken(user),
      ...(isMobileClient(req) ? { refreshToken } : {}),
    });
  }),
);

export default router;
