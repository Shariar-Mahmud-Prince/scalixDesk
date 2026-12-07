import type { NextFunction, Request, Response } from 'express';
import { Role } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { verifyAccessToken } from '../services/token.service';
import { getAuthUser } from '../services/user.service';
import { AppError, forbidden, unauthorized } from '../utils/errors';

/**
 * Verifies the Bearer access token and loads the CURRENT user state (role, active flag)
 * so role changes and deactivations take effect immediately, not at token expiry.
 */
export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) throw unauthorized();
    const token = header.slice('Bearer '.length).trim();
    if (!token) throw unauthorized();

    let userId: number;
    try {
      const payload = verifyAccessToken(token);
      userId = Number(payload.sub);
    } catch (error) {
      if (error instanceof jwt.TokenExpiredError) throw new AppError(401, 'Access token expired', 'TOKEN_EXPIRED');
      throw unauthorized('Invalid access token');
    }
    if (!Number.isInteger(userId) || userId <= 0) throw unauthorized('Invalid access token');

    const user = await getAuthUser(userId);
    if (!user) throw unauthorized('User no longer exists');
    if (!user.isActive) throw unauthorized('Account is deactivated');

    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

/** Restricts a route to the given roles. Must run after `authenticate`. */
export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(unauthorized());
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(forbidden('This action requires administrator privileges'));
      return;
    }
    next();
  };
}

export const requireAdmin = requireRole(Role.ADMIN);

/** Returns the authenticated user or throws (for use inside handlers after `authenticate`). */
export function currentUser(req: Request) {
  if (!req.user) throw unauthorized();
  return req.user;
}
