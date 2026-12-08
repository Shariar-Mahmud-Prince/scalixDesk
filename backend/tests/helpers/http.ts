import bcrypt from 'bcryptjs';
import request from 'supertest';
import { Role } from '@prisma/client';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';

export const app = createApp();
export const http = request(app);

const EMAIL_DOMAIN = '@audit.scalixdesk.test';
export const TEST_PASSWORD = 'Audit-Pass-123';

export async function cleanupAuditData(): Promise<void> {
  const users = await prisma.user.findMany({
    where: { email: { endsWith: EMAIL_DOMAIN } },
    select: { id: true },
  });
  const ids = users.map((user) => user.id);
  if (ids.length === 0) return;

  await prisma.deviceToken.deleteMany({ where: { userId: { in: ids } } });
  await prisma.dailyUpdate.deleteMany({
    where: { OR: [{ userId: { in: ids } }, { targetUserId: { in: ids } }] },
  });
  await prisma.taskAttachment.deleteMany({
    where: { OR: [{ uploadedById: { in: ids } }, { task: { createdById: { in: ids } } }] },
  });
  await prisma.taskComment.deleteMany({ where: { userId: { in: ids } } });
  await prisma.task.deleteMany({
    where: { OR: [{ createdById: { in: ids } }, { assignedToId: { in: ids } }] },
  });
  await prisma.projectMember.deleteMany({ where: { userId: { in: ids } } });
  await prisma.project.deleteMany({ where: { createdById: { in: ids } } });
  await prisma.secretItem.deleteMany({
    where: { OR: [{ createdById: { in: ids } }, { updatedById: { in: ids } }] },
  });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: ids } } });
  await prisma.activityLog.deleteMany({ where: { userId: { in: ids } } });
  await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

export async function createUser(name: string, role: Role = Role.USER): Promise<{ id: number; email: string; token: string }> {
  const email = `${name.toLowerCase()}-${Date.now()}-${Math.random().toString(16).slice(2)}${EMAIL_DOMAIN}`;
  const user = await prisma.user.create({
    data: {
      name,
      email,
      passwordHash: await bcrypt.hash(TEST_PASSWORD, 4),
      role,
    },
  });
  const login = await http.post('/api/auth/login').send({ email, password: TEST_PASSWORD });
  if (login.status !== 200) {
    throw new Error(`Failed to log in ${email}: ${login.status} ${JSON.stringify(login.body)}`);
  }
  return { id: user.id, email, token: login.body.accessToken as string };
}

export function auth(token: string) {
  return { Authorization: `Bearer ${token}` };
}

export function assertNoSecrets(payload: unknown): void {
  const text = JSON.stringify(payload);
  const forbidden = ['passwordHash', 'password_hash', 'passwordEncrypted', 'password_encrypted', 'secretEncrypted', 'secret_encrypted', 'BEGIN PRIVATE KEY', 'private_key'];
  for (const token of forbidden) {
    if (text.includes(token)) {
      throw new Error(`Response leaked sensitive field ${token}`);
    }
  }
}
