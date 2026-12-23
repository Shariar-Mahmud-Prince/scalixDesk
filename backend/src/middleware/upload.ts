import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import type { StorageEngine } from 'multer';
import { badRequest } from '../utils/errors';
import { logger } from '../lib/logger';

/** Image types the product accepts. SVG is intentionally excluded (scriptable). */
export const ALLOWED_IMAGE_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.bmp',
  '.avif',
  '.heic',
  '.heif',
  '.tif',
  '.tiff',
  '.ico',
] as const;

const DANGEROUS_EXTENSIONS = new Set([
  'php',
  'phtml',
  'php3',
  'php4',
  'php5',
  'phar',
  'js',
  'mjs',
  'cjs',
  'exe',
  'sh',
  'bash',
  'html',
  'htm',
  'svg',
  'svgz',
  'bat',
  'cmd',
  'ps1',
  'dll',
  'so',
  'jar',
  'asp',
  'aspx',
  'jsp',
  'cgi',
  'pl',
  'py',
  'rb',
  'com',
  'msi',
  'scr',
  'hta',
]);

const EXTENSION_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.ico': 'image/x-icon',
};

const MIME_ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/x-png': 'image/png',
  'image/vnd.microsoft.icon': 'image/x-icon',
  'image/x-icon': 'image/x-icon',
  'image/tif': 'image/tiff',
  'image/x-tiff': 'image/tiff',
  'image/x-ms-bmp': 'image/bmp',
  'image/x-bmp': 'image/bmp',
  'image/heif': 'image/heif',
  'image/heic': 'image/heic',
  'image/heic-sequence': 'image/heic',
  'image/heif-sequence': 'image/heif',
  'image/avif': 'image/avif',
};

const GENERIC_MIMES = new Set(['', 'application/octet-stream', 'application/octetstream', 'binary/octet-stream']);

export const PROFILE_MAX_BYTES = 2 * 1024 * 1024;
export const TASK_MAX_BYTES = 5 * 1024 * 1024;
export const TASK_MAX_FILES_PER_REQUEST = 5;

export const UPLOADS_ROOT = path.resolve(process.cwd(), 'uploads');
const AVATARS_DIR = path.join(UPLOADS_ROOT, 'avatars');
const LOGOS_DIR = path.join(UPLOADS_ROOT, 'logos');
export const TASKS_UPLOADS_DIR = path.join(UPLOADS_ROOT, 'tasks');
export const SHEETS_UPLOADS_DIR = path.join(UPLOADS_ROOT, 'sheets');

fs.mkdirSync(AVATARS_DIR, { recursive: true });
fs.mkdirSync(LOGOS_DIR, { recursive: true });
fs.mkdirSync(TASKS_UPLOADS_DIR, { recursive: true });
fs.mkdirSync(SHEETS_UPLOADS_DIR, { recursive: true });

export type ImageVerdict =
  | { ok: true; extension: string; mimeType: string }
  | { ok: false; message: string };

export interface ImageCandidate {
  originalname: string;
  mimetype?: string | null;
  size?: number;
  maxBytes?: number;
}

function normalizeMime(raw: string | null | undefined): string {
  const base = (raw || '').split(';')[0].trim().toLowerCase();
  return MIME_ALIASES[base] ?? base;
}

/**
 * Validates name, extension, MIME, and size before anything is written.
 * Rejects path traversal, double dangerous extensions, and non-images.
 */
export function evaluateImageUpload(input: ImageCandidate): ImageVerdict {
  const original = input.originalname ?? '';
  if (!original || original.includes('\0') || original.includes('..') || /[/\\]/.test(original)) {
    return { ok: false, message: 'Invalid image filename' };
  }

  const base = path.basename(original);
  if (base !== original || base.startsWith('.')) {
    return { ok: false, message: 'Invalid image filename' };
  }

  const segments = base.toLowerCase().split('.');
  if (segments.length < 2) {
    return { ok: false, message: 'Image file extension is required' };
  }
  const extensionParts = segments.slice(1);
  if (extensionParts.some((part) => DANGEROUS_EXTENSIONS.has(part))) {
    return { ok: false, message: 'This file type is not allowed' };
  }

  const extension = `.${extensionParts[extensionParts.length - 1]}`;
  const expectedMime = EXTENSION_MIME[extension];
  if (!expectedMime) {
    return { ok: false, message: 'Only common image files are allowed (JPEG, PNG, WebP, GIF, BMP, AVIF, HEIC, HEIF, TIFF, ICO)' };
  }

  const mime = normalizeMime(input.mimetype);
  if (!GENERIC_MIMES.has(mime) && mime !== expectedMime) {
    return { ok: false, message: 'File content type does not match its extension' };
  }

  const maxBytes = input.maxBytes ?? TASK_MAX_BYTES;
  if (typeof input.size === 'number' && input.size > maxBytes) {
    return { ok: false, message: `Image exceeds the ${Math.round(maxBytes / (1024 * 1024))}MB limit` };
  }
  if (typeof input.size === 'number' && input.size <= 0) {
    return { ok: false, message: 'Empty files are not allowed' };
  }

  return { ok: true, extension, mimeType: expectedMime };
}

/** Confirms the file header matches the extension. Blocks renamed executables and HTML. */
export function imageMagicMatches(buffer: Buffer, extension: string): boolean {
  if (!buffer || buffer.length < 4) return false;
  const ext = extension.toLowerCase();
  const ascii = (start: number, length: number) => buffer.subarray(start, start + length).toString('ascii');

  if (ext === '.jpg' || ext === '.jpeg') return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (ext === '.png') return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (ext === '.gif') return ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a';
  if (ext === '.webp') return ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP';
  if (ext === '.bmp') return ascii(0, 2) === 'BM';
  if (ext === '.tif' || ext === '.tiff') {
    const le = buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x2a && buffer[3] === 0x00;
    const be = buffer[0] === 0x4d && buffer[1] === 0x4d && buffer[2] === 0x00 && buffer[3] === 0x2a;
    return le || be;
  }
  if (ext === '.ico') return buffer[0] === 0x00 && buffer[1] === 0x00 && buffer[2] === 0x01 && buffer[3] === 0x00;
  if (ext === '.avif' || ext === '.heic' || ext === '.heif') {
    if (buffer.length < 12 || ascii(4, 4) !== 'ftyp') return false;
    const brand = ascii(8, 4).toLowerCase();
    const allowed = ['avif', 'avis', 'heic', 'heix', 'heif', 'mif1', 'msf1', 'hevc'];
    return allowed.some((token) => brand.startsWith(token.slice(0, 4)) || brand === token);
  }
  return false;
}

function guardedDisk(targetDir: string, prefix: string, maxBytes: number): StorageEngine {
  const inner = multer.diskStorage({
    destination: (_req, _file, cb) => {
      fs.mkdirSync(targetDir, { recursive: true });
      cb(null, targetDir);
    },
    filename: (_req, file, cb) => {
      const verdict = evaluateImageUpload({ originalname: file.originalname, mimetype: file.mimetype, maxBytes });
      const ext = verdict.ok ? verdict.extension : '.bin';
      const unique = `${prefix}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
      cb(null, unique);
    },
  });

  return {
    _handleFile(req, file, cb) {
      const verdict = evaluateImageUpload({ originalname: file.originalname, mimetype: file.mimetype, maxBytes });
      if (!verdict.ok) {
        cb(badRequest(verdict.message));
        return;
      }
      inner._handleFile(req, file, (err, info) => {
        if (err || !info) {
          cb(err ?? badRequest('Upload failed'));
          return;
        }
        const storedPath = info.path;
        if (!storedPath) {
          cb(badRequest('Upload failed'));
          return;
        }
        try {
          const header = fs.readFileSync(storedPath);
          if (!imageMagicMatches(header, verdict.extension)) {
            fs.rmSync(storedPath, { force: true });
            cb(badRequest('File contents are not a valid image'));
            return;
          }
          cb(null, info);
        } catch (readErr) {
          fs.rmSync(storedPath, { force: true });
          cb(readErr as Error);
        }
      });
    },
    _removeFile(req, file, cb) {
      inner._removeFile(req, file, cb);
    },
  };
}

function createImageUploader(targetDir: string, prefix: string, maxFileSize: number, maxFiles: number) {
  return multer({
    storage: guardedDisk(targetDir, prefix, maxFileSize),
    limits: { fileSize: maxFileSize, files: maxFiles },
    fileFilter: (_req, file, cb) => {
      const verdict = evaluateImageUpload({ originalname: file.originalname, mimetype: file.mimetype, maxBytes: maxFileSize });
      if (!verdict.ok) {
        cb(badRequest(verdict.message));
        return;
      }
      cb(null, true);
    },
  });
}

const IMAGE_HINT = 'Only JPEG, PNG, WebP, GIF, BMP, AVIF, HEIC, HEIF, TIFF, and ICO images are allowed';

export const avatarUpload = createImageUploader(AVATARS_DIR, 'avatar', PROFILE_MAX_BYTES, 1);
export const logoUpload = createImageUploader(LOGOS_DIR, 'logo', PROFILE_MAX_BYTES, 1);
export const taskAttachmentsUpload = createImageUploader(
  TASKS_UPLOADS_DIR,
  'task',
  TASK_MAX_BYTES,
  TASK_MAX_FILES_PER_REQUEST,
);
export const sheetImageUpload = createImageUploader(SHEETS_UPLOADS_DIR, 'sheet', TASK_MAX_BYTES, 1);

export const IMAGE_UPLOAD_HINT = IMAGE_HINT;

/** Safely removes an uploaded file given its public URL (e.g. `/uploads/avatars/...`). */
export function removeUploadedFile(publicUrl: string | null | undefined): void {
  if (!publicUrl || !publicUrl.startsWith('/uploads/')) return;
  const rel = publicUrl.replace(/^\/uploads\//, '');
  if (rel.includes('..') || rel.includes('\\') || rel.includes('\0')) return;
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
      if (!safeName || safeName !== storedName || safeName.includes('..')) return;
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
