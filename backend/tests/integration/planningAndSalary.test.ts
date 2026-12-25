import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/lib/prisma';
import { redis } from '../../src/lib/redis';
import { auth, cleanupAuditData, createUser, http } from '../helpers/http';

describe('planning titles and salary amount updates', () => {
  let owner: Awaited<ReturnType<typeof createUser>>;
  let author: Awaited<ReturnType<typeof createUser>>;
  let admin: Awaited<ReturnType<typeof createUser>>;
  let member: Awaited<ReturnType<typeof createUser>>;
  let projectId: number;

  beforeAll(async () => {
    await cleanupAuditData();
    owner = await createUser('PlanningOwner');
    author = await createUser('PlanningAuthor');
    admin = await createUser('PlanningAdmin', 'ADMIN');
    member = await createUser('PlanningMember');
    const project = await http.post('/api/projects').set(auth(owner.token)).send({ name: 'Planning and payroll regression', memberIds: [author.id, member.id] });
    expect(project.status).toBe(201);
    projectId = project.body.project.id;
  });

  afterAll(async () => {
    // Payroll rows restrict deletion of their creator/payee accounts.
    if (projectId) await prisma.project.deleteMany({ where: { id: projectId } });
    await cleanupAuditData();
    await prisma.$disconnect();
    redis.disconnect();
  });

  it('allows owners/admins to rename another author’s plan while preserving content edit permissions', async () => {
    const created = await http.post(`/api/projects/${projectId}/sheets`).set(auth(author.token)).send({ title: 'Original plan', content: 'Do not overwrite this plan' });
    expect(created.status).toBe(201);
    const sheetId = created.body.sheet.id;
    const renamed = await http.patch(`/api/projects/${projectId}/sheets/${sheetId}`).set(auth(owner.token)).send({ title: 'Owner title', expectedVersion: created.body.sheet.version });
    expect(renamed.status).toBe(200);
    expect(renamed.body.sheet).toMatchObject({ title: 'Owner title', content: 'Do not overwrite this plan', permissions: { canRename: true, canEdit: false } });
    const adminRename = await http.patch(`/api/projects/${projectId}/sheets/${sheetId}`).set(auth(admin.token)).send({ title: 'Admin title', expectedVersion: renamed.body.sheet.version });
    expect(adminRename.status).toBe(200);
    const bodyEdit = await http.patch(`/api/projects/${projectId}/sheets/${sheetId}`).set(auth(owner.token)).send({ title: 'Hidden edit', content: 'Changed content', expectedVersion: adminRename.body.sheet.version });
    expect(bodyEdit.status).toBe(403);
    const memberRename = await http.patch(`/api/projects/${projectId}/sheets/${sheetId}`).set(auth(member.token)).send({ title: 'Member title', expectedVersion: adminRename.body.sheet.version });
    expect(memberRename.status).toBe(403);
    const persisted = await http.get(`/api/projects/${projectId}/sheets/${sheetId}`).set(auth(owner.token));
    expect(persisted.body.sheet).toMatchObject({ title: 'Admin title', content: 'Do not overwrite this plan' });
  });

  it('rejects stale same-user tabs and serializes rapid saves with revisions', async () => {
    const created = await http.post(`/api/projects/${projectId}/sheets`).set(auth(author.token)).send({ title: 'Versioned plan', content: 'Original' });
    expect(created.status).toBe(201);
    const sheetId = created.body.sheet.id;
    const version = created.body.sheet.version;

    const firstTab = await http.patch(`/api/projects/${projectId}/sheets/${sheetId}`).set(auth(author.token)).send({ content: 'First tab saved', expectedVersion: version });
    expect(firstTab.status).toBe(200);
    expect(firstTab.body.sheet.version).toBe(version + 1);
    const staleSameUserTab = await http.patch(`/api/projects/${projectId}/sheets/${sheetId}`).set(auth(author.token)).send({ content: 'Stale tab overwrote it', expectedVersion: version });
    expect(staleSameUserTab.status).toBe(409);
    expect(staleSameUserTab.body.code).toBe('SHEET_CONFLICT');

    const latestVersion = firstTab.body.sheet.version;
    const rapid = await Promise.all([
      http.patch(`/api/projects/${projectId}/sheets/${sheetId}`).set(auth(author.token)).send({ content: 'Rapid save A', expectedVersion: latestVersion }),
      http.patch(`/api/projects/${projectId}/sheets/${sheetId}`).set(auth(author.token)).send({ content: 'Rapid save B', expectedVersion: latestVersion }),
    ]);
    expect(rapid.map((response) => response.status).sort()).toEqual([200, 409]);

    const otherUserStaleRename = await http.patch(`/api/projects/${projectId}/sheets/${sheetId}`).set(auth(admin.token)).send({ title: 'Stale admin title', expectedVersion: version });
    expect(otherUserStaleRename.status).toBe(409);
    const revisions = await http.get(`/api/projects/${projectId}/sheets/${sheetId}/revisions`).set(auth(author.token));
    expect(revisions.status).toBe(200);
    expect(revisions.body.revisions.length).toBeGreaterThan(0);
    const restored = await http.post(`/api/projects/${projectId}/sheets/${sheetId}/revisions/${revisions.body.revisions[0].id}/restore`).set(auth(author.token));
    expect(restored.status).toBe(200);
    expect(restored.body.sheet.version).toBeGreaterThan(latestVersion);
  });

  it('persists inline salary amounts and recalculates net pay without changing payment status', async () => {
    const created = await http.post(`/api/projects/${projectId}/finance/salaries`).set(auth(owner.token)).send({ payMonth: '2026-12', userId: author.id, payeeName: 'Planning Author', baseSalary: 1000 });
    expect(created.status).toBe(201);
    const salaryId = created.body.salary.id;
    const updated = await http.patch(`/api/projects/${projectId}/finance/salaries/${salaryId}`).set(auth(owner.token)).send({ baseSalary: 1200.50, bonus: 100, allowance: 50, deductions: 25.25 });
    expect(updated.status).toBe(200);
    expect(updated.body.salary).toMatchObject({ baseSalary: 1200.50, bonus: 100, allowance: 50, deductions: 25.25, netPay: 1325.25, status: 'DRAFT' });
    const denied = await http.patch(`/api/projects/${projectId}/finance/salaries/${salaryId}`).set(auth(member.token)).send({ baseSalary: 2000 });
    expect(denied.status).toBe(403);
  });
});
