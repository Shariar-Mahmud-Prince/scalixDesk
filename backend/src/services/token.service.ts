import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { CookieOptions } from 'express';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { env } from '../config/env';
import { unauthorized } from '../utils/errors';
import type { AuthUser } from '../types/auth';
import { toAuthUser, userAuthSelect } from './dto';

export const REFRESH_COOKIE_NAME = 'sd_refresh';
const JWT_ISSUER = 'scalixdesk';
const JWT_AUDIENCE = 'scalixdesk-web';
/** Window in which an already-rotated refresh token is still honoured (parallel tab refreshes). */
const ROTATION_GRACE_MS = 30_000;

export interface AccessTokenPayload {
  sub: string;
  role: string;
}

export interface VaultTokenPayload {
  sub: string;
  userId: number;
  purpose: 'vault';
}

const VAULT_TOKEN_EXPIRES_IN = '15m';
/** Users stay signed in through a workday even if a refresh is delayed. */
const MIN_ACCESS_TTL_SECONDS = 12 * 60 * 60;
/** Mobile sessions survive app restarts for at least this long. */
const MIN_REFRESH_TTL_DAYS = 30;

function parseDurationSeconds(value: string): number | null {
  const match = /^(\d+)(s|m|h|d)$/i.exec(value.trim());
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const factor = unit === 's' ? 1 : unit === 'm' ? 60 : unit === 'h' ? 3600 : 86400;
  return amount * factor;
}

/** Raises a short configured access lifetime (for example 15m) to 12 hours. */
export function accessTokenExpiresIn(): jwt.SignOptions['expiresIn'] {
  const seconds = parseDurationSeconds(env.JWT_ACCESS_EXPIRES_IN);
  if (seconds == null || seconds < MIN_ACCESS_TTL_SECONDS) return '12h';
  return env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'];
}

export function refreshTokenTtlMs(): number {
  const days = Math.max(env.REFRESH_TOKEN_TTL_DAYS, MIN_REFRESH_TTL_DAYS);
  return days * 24 * 60 * 60 * 1000;
}

export function signVaultToken(userId: number): { vaultToken: string; expiresAt: string } {
  const vaultToken = jwt.sign({ userId, purpose: 'vault' }, env.JWT_ACCESS_SECRET, {
    subject: String(userId),
    expiresIn: VAULT_TOKEN_EXPIRES_IN,
    issuer: JWT_ISSUER,
    audience: 'scalixdesk-vault',
    algorithm: 'HS256',
  });
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  return { vaultToken, expiresAt };
}

export function verifyVaultToken(token: string): VaultTokenPayload {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    issuer: JWT_ISSUER,
    audience: 'scalixdesk-vault',
    algorithms: ['HS256'],
  });
  if (
    typeof payload === 'string' ||
    !payload.sub ||
    payload.purpose !== 'vault' ||
    typeof payload.userId !== 'number'
  ) {
    throw unauthorized('Invalid vault token');
  }
  return payload as VaultTokenPayload;
}

export function signAccessToken(user: Pick<AuthUser, 'id' | 'role'>): string {
  return jwt.sign({ role: user.role }, env.JWT_ACCESS_SECRET, {
    subject: String(user.id),
    expiresIn: accessTokenExpiresIn(),
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    algorithm: 'HS256',
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    algorithms: ['HS256'],
  });
  if (typeof payload === 'string' || !payload.sub) throw unauthorized('Invalid access token');
  return payload as AccessTokenPayload;
}

function hashRefreshToken(rawToken: string): string {
  return crypto.createHmac('sha256', env.JWT_REFRESH_SECRET).update(rawToken).digest('hex');
}

export function refreshCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'strict',
    path: '/api/auth',
    maxAge: refreshTokenTtlMs(),
  };
}

export function clearRefreshCookieOptions(): CookieOptions {
  const { maxAge: _maxAge, ...rest } = refreshCookieOptions();
  return rest;
}

interface ClientMeta {
  deviceName?: string;
  userAgent?: string;
  ipAddress?: string;
}

export async function issueRefreshToken(userId: number, meta: ClientMeta, familyId: string = crypto.randomUUID()): Promise<string> {
  const rawToken = crypto.randomBytes(48).toString('base64url');
  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashRefreshToken(rawToken),
      familyId,
      expiresAt: new Date(Date.now() + refreshTokenTtlMs()),
      deviceName: meta.deviceName?.slice(0, 120),
      userAgent: meta.userAgent?.slice(0, 255),
      ipAddress: meta.ipAddress?.slice(0, 64),
    },
  });
  return rawToken;
}

export interface RotationResult {
  user: AuthUser;
  accessToken: string;
  /** New refresh token to set as cookie, or null when served from the rotation grace window. */
  refreshToken: string | null;
}

/**
 * Validates and rotates a refresh token. Reusing a token that was rotated outside the
 * grace window is treated as theft: the entire token family is revoked.
 */
export async function rotateRefreshToken(rawToken: string, meta: ClientMeta): Promise<RotationResult> {
  const record = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashRefreshToken(rawToken) },
    include: { user: { select: userAuthSelect } },
  });
  if (!record) throw unauthorized('Invalid refresh token');
  if (record.expiresAt.getTime() <= Date.now()) throw unauthorized('Refresh token expired');
  if (!record.user.isActive) throw unauthorized('Account is deactivated');

  const authUser = toAuthUser(record.user);

  if (record.revokedAt) {
    const withinGrace = record.replacedAt && Date.now() - record.replacedAt.getTime() < ROTATION_GRACE_MS;
    if (withinGrace) {
      // The previous rotation already succeeded. Issue a replacement so the client
      // that lost the race is not left holding the revoked token.
      const refreshToken = await issueRefreshToken(record.userId, meta, record.familyId);
      return { user: authUser, accessToken: signAccessToken(authUser), refreshToken };
    }
    await prisma.refreshToken.updateMany({ where: { familyId: record.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
    logger.warn('Refresh token reuse detected - token family revoked', { userId: record.userId });
    throw unauthorized('Refresh token has been revoked');
  }

  const now = new Date();
  const updated = await prisma.refreshToken.updateMany({
    where: { id: record.id, revokedAt: null },
    data: { revokedAt: now, replacedAt: now },
  });
  if (updated.count === 0) {
    // Lost a race with a parallel refresh using the same token: honour it as grace.
    return { user: authUser, accessToken: signAccessToken(authUser), refreshToken: null };
  }

  const refreshToken = await issueRefreshToken(record.userId, meta, record.familyId);
  return { user: authUser, accessToken: signAccessToken(authUser), refreshToken };
}

export async function revokeRefreshToken(rawToken: string): Promise<void> {
  const record = await prisma.refreshToken.findUnique({ where: { tokenHash: hashRefreshToken(rawToken) } });
  if (!record) return;
  await prisma.refreshToken.updateMany({ where: { familyId: record.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function revokeAllUserTokens(userId: number): Promise<void> {
  await prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function purgeExpiredTokens(): Promise<number> {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const result = await prisma.refreshToken.deleteMany({
    where: { OR: [{ expiresAt: { lt: new Date() } }, { revokedAt: { lt: cutoff } }] },
  });
  return result.count;
}
