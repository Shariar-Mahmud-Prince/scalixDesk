import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import multer from 'multer';
import { AppError } from '../utils/errors';
import { logger } from '../lib/logger';
import { env } from '../config/env';

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `Route ${req.method} ${req.originalUrl} not found` } });
}

// Express identifies error middleware by its 4-argument signature.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(error: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (error instanceof AppError) {
    res.status(error.statusCode).json({ error: { code: error.code, message: error.message, details: error.details } });
    return;
  }

  if (error instanceof multer.MulterError) {
    const message =
      error.code === 'LIMIT_FILE_SIZE'
        ? 'Image file is too large (max 2MB for avatars/logos, 5MB per task screenshot).'
        : error.code === 'LIMIT_FILE_COUNT'
          ? 'Too many files selected. Maximum 5 images per upload.'
          : error.message;
    res.status(400).json({ error: { code: 'UPLOAD_ERROR', message } });
    return;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      const target = (error.meta?.target as string[] | string | undefined) ?? 'field';
      res.status(409).json({ error: { code: 'CONFLICT', message: `A record with this ${Array.isArray(target) ? target.join(', ') : target} already exists` } });
      return;
    }
    if (error.code === 'P2025') {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Resource not found' } });
      return;
    }
    if (error.code === 'P2003') {
      res.status(409).json({ error: { code: 'CONFLICT', message: 'Operation violates a relation constraint' } });
      return;
    }
  }

  if (error instanceof SyntaxError && 'body' in (error as object)) {
    res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Malformed JSON body' } });
    return;
  }

  const status = (error as { status?: number; statusCode?: number })?.status ?? (error as { statusCode?: number })?.statusCode;
  if (status && status >= 400 && status < 500) {
    res.status(status).json({ error: { code: 'BAD_REQUEST', message: (error as Error).message } });
    return;
  }

  logger.error(`Unhandled error on ${req.method} ${req.originalUrl}`, error);
  const raw = error instanceof Error ? error.message : '';
  const leaky = /password|secret|token|private[_ -]?key|BEGIN |firebase/i.test(raw);
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: env.isProduction || env.NODE_ENV === 'test' || leaky ? 'Internal server error' : raw || 'Internal server error',
    },
  });
}
