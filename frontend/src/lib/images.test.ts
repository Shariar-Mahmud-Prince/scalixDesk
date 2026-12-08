import { describe, expect, it } from 'vitest';
import { IMAGE_ACCEPT, isSupportedImageFile, normalizeImageFile } from './images';
import { resolveMediaUrl } from './api';

describe('image validation and media URLs', () => {
  it('accepts every configured image extension and blocks executables', () => {
    for (const ext of ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'heic', 'heif', 'tif', 'tiff', 'ico']) {
      const file = new File(['x'], `photo.${ext}`, { type: '' });
      expect(isSupportedImageFile(file), ext).toBe(true);
      expect(normalizeImageFile(file)?.type.startsWith('image/')).toBe(true);
    }
    expect(isSupportedImageFile(new File(['x'], 'shell.php', { type: 'image/png' }))).toBe(false);
    expect(isSupportedImageFile(new File(['x'], '../../evil.png', { type: 'image/png' }))).toBe(false);
    expect(isSupportedImageFile(new File(['x'], 'page.html', { type: 'text/html' }))).toBe(false);
    expect(IMAGE_ACCEPT).toContain('.heic');
    expect(IMAGE_ACCEPT).toContain('.avif');
  });

  it('builds absolute media URLs for relative uploads and leaves absolute URLs alone', () => {
    expect(resolveMediaUrl('https://cdn.example.com/a.png')).toBe('https://cdn.example.com/a.png');
    expect(resolveMediaUrl('data:image/png;base64,aaa')).toBe('data:image/png;base64,aaa');
    const resolved = resolveMediaUrl('/uploads/tasks/photo.heic');
    expect(resolved === '/uploads/tasks/photo.heic' || resolved?.endsWith('/uploads/tasks/photo.heic')).toBe(true);
  });
});
