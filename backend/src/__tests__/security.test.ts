import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { Role } from '@prisma/client';
import { signAccessToken, verifyAccessToken } from '../services/token.service';
import { deleteFilesFromDisk, removeUploadedFile } from '../middleware/upload';
import { decryptSecret, encryptSecret } from '../utils/crypto';
import { smtpSettingsSchema, createUserSchema, updateProfileSchema } from '../validation/schemas';
import { computeTaskPermissions } from '../services/task.service';
import { DEFAULT_USER_PREFERENCES, type AuthUser } from '../types/auth';

describe('JWT authentication security', () => {
  it('signs and verifies valid HS256 access tokens with strict issuer & audience', () => {
    const token = signAccessToken({ id: 42, role: Role.ADMIN });
    const payload = verifyAccessToken(token);
    expect(payload.sub).toBe('42');
    expect(payload.role).toBe('ADMIN');
  });

  it('rejects tokens signed with a wrong secret', () => {
    const forged = jwt.sign({ role: 'ADMIN' }, 'attacker-wrong-secret-key-999999', {
      subject: '1',
      issuer: 'scalixdesk',
      audience: 'scalixdesk-web',
      expiresIn: '15m',
    });
    expect(() => verifyAccessToken(forged)).toThrow();
  });

  it('rejects expired tokens and wrong issuer/audience tokens', () => {
    const expired = jwt.sign({ role: 'USER' }, process.env.JWT_ACCESS_SECRET!, {
      subject: '2',
      issuer: 'scalixdesk',
      audience: 'scalixdesk-web',
      expiresIn: '-10s',
    });
    expect(() => verifyAccessToken(expired)).toThrow();

    const wrongAudience = jwt.sign({ role: 'ADMIN' }, process.env.JWT_ACCESS_SECRET!, {
      subject: '1',
      issuer: 'scalixdesk',
      audience: 'other-app',
      expiresIn: '15m',
    });
    expect(() => verifyAccessToken(wrongAudience)).toThrow();
  });

  it('rejects alg:none unsigned JWT downgrade attacks', () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(
      JSON.stringify({ sub: '1', role: 'ADMIN', iss: 'scalixdesk', aud: 'scalixdesk-web', exp: Math.floor(Date.now() / 1000) + 3600 }),
    ).toString('base64url');
    const unsigned = `${header}.${body}.`;
    expect(() => verifyAccessToken(unsigned)).toThrow();
  });
});

describe('File upload & path traversal security', () => {
  it('blocks directory traversal attempts in deleteFilesFromDisk', async () => {
    const pkgPath = path.resolve(process.cwd(), 'package.json');
    expect(fs.existsSync(pkgPath)).toBe(true);

    const removed = await deleteFilesFromDisk([
      '../../package.json',
      '..\\..\\package.json',
      '../avatars/escape.png',
      'nested/path.png',
    ]);
    expect(removed).toBe(0);
    expect(fs.existsSync(pkgPath)).toBe(true);
  });

  it('ignores non-uploads and traversal paths in removeUploadedFile', () => {
    const pkgPath = path.resolve(process.cwd(), 'package.json');
    removeUploadedFile('/uploads/../../package.json');
    removeUploadedFile('/etc/passwd');
    removeUploadedFile(null);
    expect(fs.existsSync(pkgPath)).toBe(true);
  });
});

describe('AES-256-GCM tamper detection', () => {
  it('fails authentication if ciphertext or auth tag is modified by 1 byte', () => {
    const key = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const encrypted = encryptSecret('my-smtp-secret', key);
    const [iv, tag, data] = encrypted.split(':');

    const tamperedData = Buffer.from(data, 'base64');
    tamperedData[0] ^= 0xff;
    expect(() => decryptSecret(`${iv}:${tag}:${tamperedData.toString('base64')}`, key)).toThrow();

    const tamperedTag = Buffer.from(tag, 'base64');
    tamperedTag[0] ^= 0xff;
    expect(() => decryptSecret(`${iv}:${tamperedTag.toString('base64')}:${data}`, key)).toThrow();
  });
});

describe('Input & RBAC security invariants', () => {
  it('enforces strict SMTP validation when enabled and rejects invalid ports', () => {
    expect(
      smtpSettingsSchema.safeParse({
        enabled: true,
        host: '',
        port: 587,
        secure: false,
        username: '',
        fromName: 'ScalixDesk',
        fromEmail: '',
      }).success,
    ).toBe(false);

    expect(
      smtpSettingsSchema.safeParse({
        enabled: false,
        host: 'smtp.example.com',
        port: 99999,
        secure: false,
        username: '',
        fromName: 'ScalixDesk',
        fromEmail: 'no-reply@example.com',
      }).success,
    ).toBe(false);

    expect(
      smtpSettingsSchema.safeParse({
        enabled: true,
        host: 'smtp.example.com',
        port: 587,
        secure: false,
        username: 'user@example.com',
        fromName: 'ScalixDesk',
        fromEmail: 'no-reply@example.com',
      }).success,
    ).toBe(true);
  });

  it('rejects malformed user creation and empty profile updates', () => {
    expect(createUserSchema.safeParse({ name: 'A', email: 'bad-email', password: '123' }).success).toBe(false);
    expect(updateProfileSchema.safeParse({}).success).toBe(false);
  });

  it('restricts attachment upload strictly to Admin, Task Creator, or Assigned Member', () => {
    const makeViewer = (id: number, role: Role = Role.USER): AuthUser => ({
      id,
      name: `User ${id}`,
      email: `u${id}@example.com`,
      role,
      department: null,
      designation: null,
      avatarColor: '#4f46e5',
      avatarUrl: null,
      phone: null,
      bio: null,
      preferences: DEFAULT_USER_PREFERENCES,
      isActive: true,
    });
    const task = { createdById: 2, assignedToId: 3 };
    const settings = { allowAssigneeStatusUpdate: true };

    expect(computeTaskPermissions(makeViewer(1, Role.ADMIN), task, settings, true).canUploadAttachment).toBe(true);
    expect(computeTaskPermissions(makeViewer(2), task, settings, true).canUploadAttachment).toBe(true);
    expect(computeTaskPermissions(makeViewer(3), task, settings, true).canUploadAttachment).toBe(true);
    expect(computeTaskPermissions(makeViewer(99), task, settings, true).canUploadAttachment).toBe(false);
  });
});
