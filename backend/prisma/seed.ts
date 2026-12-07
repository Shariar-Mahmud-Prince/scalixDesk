/**
 * Idempotent seed script.
 *
 * Creates (only when missing):
 *  - the default ADMIN account (credentials from SEED_ADMIN_* environment variables)
 *  - the initial department / designation catalog used by the Admin panel dropdowns
 *  - default system settings
 *
 * Safe to run on every deployment: existing records are never overwritten.
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient, Role } from '@prisma/client';

const prisma = new PrismaClient();

const DEFAULT_DEPARTMENTS: Record<string, string[]> = {
  Management: ['Administrator', 'Project Manager'],
  Creative: ['Video Editor', 'Graphics Designer'],
  Development: ['Frontend Developer', 'Backend Developer'],
};

const DEFAULT_SETTINGS: Record<string, string> = {
  allow_assignee_status_update: 'true',
};

async function seedAdmin(): Promise<void> {
  const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@scalixdesk.local').trim().toLowerCase();
  const name = (process.env.SEED_ADMIN_NAME ?? 'System Admin').trim();
  const password = process.env.SEED_ADMIN_PASSWORD;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`[seed] Admin account ${email} already exists - leaving it unchanged.`);
    return;
  }

  if (!password || password.length < 8) {
    throw new Error('SEED_ADMIN_PASSWORD must be set and contain at least 8 characters.');
  }
  if (process.env.NODE_ENV === 'production' && password === 'ChangeThisAdminPassword123!') {
    console.warn('[seed] WARNING: the default example admin password is being used in production. Change it immediately after first login.');
  }

  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.user.create({
    data: {
      name,
      email,
      passwordHash,
      role: Role.ADMIN,
      department: 'Management',
      designation: 'Administrator',
      avatarColor: '#4f46e5',
      isActive: true,
    },
  });
  console.log(`[seed] Created default admin account: ${email}`);
}

async function seedDepartments(): Promise<void> {
  const count = await prisma.department.count();
  if (count > 0) {
    console.log('[seed] Department catalog already present - skipping.');
    return;
  }
  for (const [departmentName, designations] of Object.entries(DEFAULT_DEPARTMENTS)) {
    await prisma.department.create({
      data: {
        name: departmentName,
        designations: { create: designations.map((designation) => ({ name: designation })) },
      },
    });
  }
  console.log('[seed] Created initial department catalog.');
}

async function seedSettings(): Promise<void> {
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await prisma.systemSetting.upsert({ where: { key }, update: {}, create: { key, value } });
  }
  console.log('[seed] System settings ensured.');
}

async function seedWorkspace(): Promise<void> {
  await prisma.workspaceSettings.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      workspaceName: 'ScalixDesk',
      departments: Object.keys(DEFAULT_DEPARTMENTS),
    },
  });
  console.log('[seed] Workspace settings ensured.');
}

async function main(): Promise<void> {
  await seedAdmin();
  await seedDepartments();
  await seedSettings();
  await seedWorkspace();
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error('[seed] Failed:', error);
    await prisma.$disconnect();
    process.exit(1);
  });
