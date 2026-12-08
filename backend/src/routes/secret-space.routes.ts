import { Router, type NextFunction, type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import { SecretCategory } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { validate } from '../middleware/validate';
import { currentUser, requireAdmin } from '../middleware/auth';
import { idParam } from '../validation/schemas';
import { AppError, notFound, unauthorized } from '../utils/errors';
import { decryptSecret, encryptSecret } from '../utils/crypto';
import { signVaultToken, verifyVaultToken } from '../services/token.service';
import { logActivity } from '../services/activity.service';
import { userSummarySelect } from '../services/dto';
import { vaultUnlockRateLimit } from '../middleware/rateLimits';

const router = Router();

// Every Secret Space route requires ADMIN role (returns 403 Forbidden for non-admins)
router.use(requireAdmin);

const unlockSchema = z.object({
  password: z.string().min(1, 'Password is required').max(128),
});

const secretCategoryValues = Object.values(SecretCategory) as [SecretCategory, ...SecretCategory[]];

const createSecretSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  category: z.enum(secretCategoryValues).default(SecretCategory.OTHER),
  url: z
    .string()
    .trim()
    .max(500)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  username: z
    .string()
    .trim()
    .max(255)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  secret: z.string().min(1, 'Secret value is required').max(10_000),
  notes: z
    .string()
    .max(10_000)
    .optional()
    .nullable()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : null)),
});

const updateSecretSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200).optional(),
  category: z.enum(secretCategoryValues).optional(),
  url: z
    .string()
    .trim()
    .max(500)
    .optional()
    .nullable()
    .transform((v) => (v === undefined ? undefined : v && v.length > 0 ? v : null)),
  username: z
    .string()
    .trim()
    .max(255)
    .optional()
    .nullable()
    .transform((v) => (v === undefined ? undefined : v && v.length > 0 ? v : null)),
  secret: z
    .string()
    .max(10_000)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  notes: z
    .string()
    .max(10_000)
    .optional()
    .nullable()
    .transform((v) => (v === undefined ? undefined : v && v.trim().length > 0 ? v.trim() : null)),
});

function requireVaultUnlock(req: Request, _res: Response, next: NextFunction): void {
  const actor = req.user;
  if (!actor) {
    next(unauthorized());
    return;
  }
  const token = (req.get('x-vault-token') || '').trim();
  if (!token) {
    next(new AppError(401, 'Vault is locked. Please unlock with your admin password.', 'VAULT_LOCKED'));
    return;
  }
  try {
    const payload = verifyVaultToken(token);
    if (payload.userId !== actor.id) {
      next(new AppError(401, 'Vault session does not match current user.', 'VAULT_LOCKED'));
      return;
    }
    next();
  } catch {
    next(new AppError(401, 'Vault session expired. Please unlock again.', 'VAULT_LOCKED'));
  }
}

function formatSecretListItem(item: {
  id: number;
  title: string;
  category: SecretCategory;
  url: string | null;
  username: string | null;
  notesEncrypted: string | null;
  createdById: number;
  updatedById: number;
  createdAt: Date;
  updatedAt: Date;
  createdBy: {
    id: number;
    name: string;
    email: string;
    role: string;
    department: string | null;
    designation: string | null;
    avatarColor: string;
    avatarUrl: string | null;
    isActive: boolean;
  };
  updatedBy: {
    id: number;
    name: string;
    email: string;
    role: string;
    department: string | null;
    designation: string | null;
    avatarColor: string;
    avatarUrl: string | null;
    isActive: boolean;
  };
}) {
  return {
    id: item.id,
    title: item.title,
    category: item.category,
    url: item.url,
    username: item.username,
    hasNotes: Boolean(item.notesEncrypted),
    createdById: item.createdById,
    updatedById: item.updatedById,
    createdBy: item.createdBy,
    updatedBy: item.updatedBy,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

/**
 * POST /api/secret-space/unlock
 * Verifies the Admin's account password via bcrypt and issues a 15-minute signed vaultToken.
 */
router.post(
  '/unlock',
  vaultUnlockRateLimit,
  validate({ body: unlockSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const { password } = req.body as z.infer<typeof unlockSchema>;

    const record = await prisma.user.findUnique({
      where: { id: actor.id },
      select: { passwordHash: true, isActive: true },
    });
    if (!record || !record.isActive) {
      throw unauthorized('Account is not active');
    }

    const valid = await bcrypt.compare(password, record.passwordHash);
    if (!valid) {
      throw new AppError(401, 'Incorrect admin password', 'INVALID_VAULT_PASSWORD');
    }

    const { vaultToken, expiresAt } = signVaultToken(actor.id);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ vaultToken, expiresAt });
  }),
);

/**
 * GET /api/secret-space
 * Lists all encrypted credentials (secrets remain masked until /reveal is called).
 * NEVER cached in Redis.
 */
router.get(
  '/',
  requireVaultUnlock,
  asyncHandler(async (_req, res) => {
    const items = await prisma.secretItem.findMany({
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      include: {
        createdBy: { select: userSummarySelect },
        updatedBy: { select: userSummarySelect },
      },
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ items: items.map(formatSecretListItem) });
  }),
);

/**
 * GET /api/secret-space/:id/reveal
 * Decrypts and returns { secret, notes } on demand and records a metadata-only audit event.
 */
router.get(
  '/:id/reveal',
  requireVaultUnlock,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const id = Number(req.params.id);

    const item = await prisma.secretItem.findUnique({ where: { id } });
    if (!item) throw notFound('Secret item not found');

    const secret = decryptSecret(item.secretEncrypted);
    const notes = item.notesEncrypted ? decryptSecret(item.notesEncrypted) : null;

    await logActivity({
      userId: actor.id,
      action: 'SECRET_VIEWED',
      entityType: 'SECRET_ITEM',
      entityId: item.id,
      metadata: { title: item.title, category: item.category },
    });

    res.setHeader('Cache-Control', 'no-store');
    res.json({ id: item.id, secret, notes });
  }),
);

/**
 * POST /api/secret-space
 * Encrypts and stores a new credential entry.
 */
router.post(
  '/',
  requireVaultUnlock,
  validate({ body: createSecretSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const body = req.body as z.infer<typeof createSecretSchema>;

    const created = await prisma.secretItem.create({
      data: {
        title: body.title,
        category: body.category,
        url: body.url ?? null,
        username: body.username ?? null,
        secretEncrypted: encryptSecret(body.secret),
        notesEncrypted: body.notes ? encryptSecret(body.notes) : null,
        createdById: actor.id,
        updatedById: actor.id,
      },
      include: {
        createdBy: { select: userSummarySelect },
        updatedBy: { select: userSummarySelect },
      },
    });

    await logActivity({
      userId: actor.id,
      action: 'SECRET_CREATED',
      entityType: 'SECRET_ITEM',
      entityId: created.id,
      metadata: { title: created.title, category: created.category },
    });

    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({ item: formatSecretListItem(created) });
  }),
);

/**
 * PUT /api/secret-space/:id
 * Encrypts and updates a credential entry (preserves existing secret if omitted/blank).
 */
router.put(
  '/:id',
  requireVaultUnlock,
  validate({ params: idParam, body: updateSecretSchema }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const id = Number(req.params.id);
    const body = req.body as z.infer<typeof updateSecretSchema>;

    const existing = await prisma.secretItem.findUnique({ where: { id } });
    if (!existing) throw notFound('Secret item not found');

    const updated = await prisma.secretItem.update({
      where: { id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.category !== undefined ? { category: body.category } : {}),
        ...(body.url !== undefined ? { url: body.url } : {}),
        ...(body.username !== undefined ? { username: body.username } : {}),
        ...(body.secret !== undefined ? { secretEncrypted: encryptSecret(body.secret) } : {}),
        ...(body.notes !== undefined
          ? { notesEncrypted: body.notes ? encryptSecret(body.notes) : null }
          : {}),
        updatedById: actor.id,
      },
      include: {
        createdBy: { select: userSummarySelect },
        updatedBy: { select: userSummarySelect },
      },
    });

    await logActivity({
      userId: actor.id,
      action: 'SECRET_UPDATED',
      entityType: 'SECRET_ITEM',
      entityId: updated.id,
      metadata: { title: updated.title, category: updated.category },
    });

    res.setHeader('Cache-Control', 'no-store');
    res.json({ item: formatSecretListItem(updated) });
  }),
);

/**
 * DELETE /api/secret-space/:id
 * Permanently deletes a credential entry.
 */
router.delete(
  '/:id',
  requireVaultUnlock,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const actor = currentUser(req);
    const id = Number(req.params.id);

    const existing = await prisma.secretItem.findUnique({ where: { id } });
    if (!existing) throw notFound('Secret item not found');

    await prisma.secretItem.delete({ where: { id } });

    await logActivity({
      userId: actor.id,
      action: 'SECRET_DELETED',
      entityType: 'SECRET_ITEM',
      entityId: existing.id,
      metadata: { title: existing.title, category: existing.category },
    });

    res.status(204).end();
  }),
);

export default router;
