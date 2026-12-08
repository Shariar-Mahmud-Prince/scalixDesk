export const SUPPORTED_IMAGE_EXTENSIONS = [
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'bmp',
  'avif',
  'heic',
  'heif',
  'tif',
  'tiff',
  'ico',
] as const;

const EXTENSION_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  ico: 'image/x-icon',
};

const MIME_ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/x-png': 'image/png',
  'image/vnd.microsoft.icon': 'image/x-icon',
  'image/x-icon': 'image/x-icon',
  'image/tif': 'image/tiff',
  'image/x-ms-bmp': 'image/bmp',
  'image/x-bmp': 'image/bmp',
};

const BLOCKED = new Set(['php', 'js', 'mjs', 'exe', 'sh', 'html', 'htm', 'svg', 'svgz', 'bat', 'cmd']);

export const IMAGE_ACCEPT = `image/*,.${SUPPORTED_IMAGE_EXTENSIONS.join(',.')}`;

export function imageExtension(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return '';
  return base.slice(dot + 1).toLowerCase();
}

export function isSupportedImageFile(file: Pick<File, 'name' | 'type'>): boolean {
  const ext = imageExtension(file.name);
  if (!ext || BLOCKED.has(ext) || !(ext in EXTENSION_MIME)) return false;
  if (file.name.includes('..')) return false;
  const mime = (MIME_ALIASES[file.type] ?? file.type).toLowerCase();
  if (!mime || mime === 'application/octet-stream') return true;
  return mime === EXTENSION_MIME[ext];
}

/** Gives Android WebView gallery files a real MIME when the picker leaves it blank. */
export function normalizeImageFile(file: File): File | null {
  if (!isSupportedImageFile(file)) return null;
  const ext = imageExtension(file.name);
  const mime = EXTENSION_MIME[ext];
  if (!mime || file.type === mime) return file;
  return new File([file], file.name, { type: mime, lastModified: file.lastModified });
}
