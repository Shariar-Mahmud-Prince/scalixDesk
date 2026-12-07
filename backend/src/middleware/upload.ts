import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { badRequest } from '../utils/errors';
import { logger } from '../lib/logger';

const PROFILE_MIMES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const TASK_IMAGE_MIMES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const PROFILE_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const TASK_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const TASK_MAX_FILES_PER_REQUEST = 5;

export const UPLOADS_ROOT = path.resolve(process.cwd(), 'uploads');
const AVATARS_DIR = path.join(UPLOADS_ROOT, 'avatars');
const LOGOS_DIR = path.join(UPLOADS_ROOT, 'logos');
export const TASKS_UPLOADS_DIR = path.join(UPLOADS_ROOT, 'tasks');

fs.mkdirSync(AVATARS_DIR, { recursive: true });
fs.mkdirSync(LOGOS_DIR, { recursive: true });
fs.mkdirSync(TASKS_UPLOADS_DIR, { recursive: true });

function createImageUploader(
  targetDir: string,
  prefix: string,
  allowedMimes: Record<string, string>,
  maxFileSize: number,
  maxFiles: number,
  errorHint: string,
) {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      fs.mkdirSync(targetDir, { recursive: true });
      cb(null, targetDir);
    },
    filename: (_req, file, cb) => {
      const ext = allowedMimes[file.mimetype] ?? '.png';
      const unique = `${prefix}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
      cb(null, unique);
    },
  });

  return multer({
    storage,
    limits: { fileSize: maxFileSize, files: maxFiles },
    fileFilter: (_req, file, cb) => {
      if (!allowedMimes[file.mimetype]) {
        cb(badRequest(errorHint));
        return;
      }
      cb(null, true);
    },
  });
}

export const avatarUpload = createImageUploader(
  AVATARS_DIR,
  'avatar',
  PROFILE_MIMES,
  PROFILE_MAX_BYTES,
  1,
  'Only JPEG, PNG, and WebP images are allowed (max 2MB)',
);

export const logoUpload = createImageUploader(
  LOGOS_DIR,
  'logo',
  PROFILE_MIMES,
  PROFILE_MAX_BYTES,
  1,
  'Only JPEG, PNG, and WebP images are allowed (max 2MB)',
);

export const taskAttachmentsUpload = createImageUploader(
  TASKS_UPLOADS_DIR,
  'task',
  TASK_IMAGE_MIMES,
  TASK_MAX_BYTES,
  TASK_MAX_FILES_PER_REQUEST,
  'Only JPEG, PNG, WebP, and GIF images are allowed (max 5MB per file, up to 5 images)',
);

/** Safely removes an uploaded file given its public URL (e.g. `/uploads/avatars/...`). */
export function removeUploadedFile(publicUrl: string | null | undefined): void {
  if (!publicUrl || !publicUrl.startsWith('/uploads/')) return;
  const rel = publicUrl.replace(/^\/uploads\//, '');
  const resolved = path.resolve(UPLOADS_ROOT, rel);
  if (!resolved.startsWith(UPLOADS_ROOT + path.sep)) return;
  fs.promises.unlink(resolved).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== 'ENOENT') {
      logger.warn('Failed to remove uploaded file', { publicUrl, message: err.message });
    }
  });
}

/**
 * Deletes one or more task attachment files from `/uploads/tasks/` by their stored filenames.
 * Gracefully ignores `ENOENT` (already missing) and logs other errors without crashing.
 */
export async function deleteFilesFromDisk(storedNames: string[]): Promise<number> {
  const unique = [...new Set(storedNames)].filter(Boolean);
  if (unique.length === 0) return 0;

  let removed = 0;
  await Promise.all(
    unique.map(async (storedName) => {
      const safeName = path.basename(storedName);
      if (!safeName || safeName !== storedName) return;
      const fullPath = path.resolve(TASKS_UPLOADS_DIR, safeName);
      if (!fullPath.startsWith(TASKS_UPLOADS_DIR + path.sep)) return;

      try {
        await fs.promises.unlink(fullPath);
        removed += 1;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code !== 'ENOENT') {
          logger.warn('Failed to unlink task attachment file from disk', {
            storedName: safeName,
            message: (err as Error).message,
          });
        }
      }
    }),
  );
  return removed;
}
