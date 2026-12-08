import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret } from '../../src/utils/crypto';
import { hashPassword, verifyPassword } from '../../src/utils/password';
import { signAccessToken, signVaultToken, verifyAccessToken, verifyVaultToken } from '../../src/services/token.service';
import { evaluateImageUpload, imageMagicMatches, TASK_MAX_BYTES } from '../../src/middleware/upload';
import { getWorkspaceNow, matchesDailyReminderWindow } from '../../src/utils/timezone';
import { Role } from '@prisma/client';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
const PHP = Buffer.from('<?php echo "no";');

describe('AES-256-GCM secrets', () => {
  it('round-trips plaintext', () => {
    const cipher = encryptSecret('vault-password', 'unit-test-key');
    expect(cipher).not.toContain('vault-password');
    expect(decryptSecret(cipher, 'unit-test-key')).toBe('vault-password');
  });

  it('rejects tampered ciphertext', () => {
    const cipher = encryptSecret('secret', 'unit-test-key');
    const [iv, tag, data] = cipher.split(':');
    const flipped = Buffer.from(data, 'base64');
    flipped[0] = flipped[0] ^ 0xff;
    const tampered = `${iv}:${tag}:${flipped.toString('base64')}`;
    expect(() => decryptSecret(tampered, 'unit-test-key')).toThrow();
  });

  it('rejects a missing or wrong key', () => {
    const cipher = encryptSecret('secret', 'unit-test-key');
    expect(() => decryptSecret(cipher, 'other-key')).toThrow();
    expect(() => encryptSecret('secret', '   ')).toThrow(/not configured/i);
  });
});

describe('password hashing and tokens', () => {
  it('verifies a hash and rejects a wrong password', async () => {
    const hash = await hashPassword('Correct-Horse-99');
    expect(hash).not.toContain('Correct-Horse-99');
    expect(await verifyPassword('Correct-Horse-99', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });

  it('rejects expired and tampered access tokens', () => {
    const token = signAccessToken({ id: 7, role: Role.USER });
    expect(verifyAccessToken(token).sub).toBe('7');

    const expired = jwt.sign({ role: 'USER' }, process.env.JWT_ACCESS_SECRET!, {
      subject: '7',
      issuer: 'scalixdesk',
      audience: 'scalixdesk-web',
      expiresIn: -10,
      algorithm: 'HS256',
    });
    expect(() => verifyAccessToken(expired)).toThrow();
    expect(() => verifyAccessToken(`${token}tampered`)).toThrow();
  });

  it('issues a 15-minute vault token and rejects a tampered one', () => {
    const { vaultToken, expiresAt } = signVaultToken(4);
    const payload = verifyVaultToken(vaultToken);
    expect(payload.userId).toBe(4);
    expect(payload.purpose).toBe('vault');
    expect(new Date(expiresAt).getTime()).toBeGreaterThan(Date.now() + 14 * 60 * 1000);
    expect(() => verifyVaultToken(`${vaultToken}x`)).toThrow();
  });
});

describe('image upload validation', () => {
  const allowed = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'heic', 'heif', 'tif', 'tiff', 'ico'];

  it('allows every supported image extension', () => {
    for (const ext of allowed) {
      const verdict = evaluateImageUpload({ originalname: `photo.${ext}`, mimetype: '', size: 128 });
      expect(verdict.ok, ext).toBe(true);
    }
  });

  it('rejects executables, html, svg, and path traversal', () => {
    for (const name of ['shell.php', 'app.js', 'run.exe', 'install.sh', 'page.html', 'icon.svg', '../../evil.png', 'evil.php.png']) {
      const verdict = evaluateImageUpload({ originalname: name, mimetype: 'image/png', size: 128 });
      expect(verdict.ok, name).toBe(false);
    }
  });

  it('rejects oversized files and mismatched magic bytes', () => {
    const huge = evaluateImageUpload({ originalname: 'big.jpg', mimetype: 'image/jpeg', size: TASK_MAX_BYTES + 1 });
    expect(huge.ok).toBe(false);
    expect(imageMagicMatches(JPEG, '.jpg')).toBe(true);
    expect(imageMagicMatches(PHP, '.jpg')).toBe(false);
    expect(imageMagicMatches(PHP, '.png')).toBe(false);
  });
});

describe('Asia/Dhaka reminder window', () => {
  it('matches the configured working day and clock in Dhaka', () => {
    const now = getWorkspaceNow('Asia/Dhaka', new Date('2026-12-08T12:30:00Z'));
    expect(now.workDate).toBe('2026-12-08');
    expect(now.hhmm).toBe('18:30');
    expect(now.dayOfWeek).toBe(2);
    expect(
      matchesDailyReminderWindow(now, {
        dailyReminderEnabled: true,
        dailyReminderDays: [1, 2, 3, 4, 5],
        dailyReminderTime: '18:30',
      }),
    ).toBe(true);
    expect(
      matchesDailyReminderWindow(now, {
        dailyReminderEnabled: true,
        dailyReminderDays: [1, 2, 3, 4, 5],
        dailyReminderTime: '09:00',
      }),
    ).toBe(false);
    expect(
      matchesDailyReminderWindow({ ...now, dayOfWeek: 0 }, {
        dailyReminderEnabled: true,
        dailyReminderDays: [1, 2, 3, 4, 5],
        dailyReminderTime: '18:30',
      }),
    ).toBe(false);
  });
});
