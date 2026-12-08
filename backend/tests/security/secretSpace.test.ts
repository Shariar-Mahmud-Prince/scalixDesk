import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/lib/prisma';
import { redis } from '../../src/lib/redis';
import { TEST_PASSWORD, assertNoSecrets, auth, cleanupAuditData, createUser, http } from '../helpers/http';

describe('secret space vault', () => {
  let adminToken = '';
  let userToken = '';
  let adminId = 0;

  beforeAll(async () => {
    await cleanupAuditData();
    const admin = await createUser('VaultAdmin', 'ADMIN');
    const user = await createUser('VaultUser');
    adminToken = admin.token;
    adminId = admin.id;
    userToken = user.token;
    if (redis.status === 'wait') {
      await redis.connect().catch(() => undefined);
    }
  });

  afterAll(async () => {
    await cleanupAuditData();
  });

  it('rejects non-admins and locked or wrong-password admins', async () => {
    expect((await http.post('/api/secret-space/unlock').set(auth(userToken)).send({ password: TEST_PASSWORD })).status).toBe(403);
    expect((await http.get('/api/secret-space').set(auth(userToken))).status).toBe(403);

    const wrong = await http.post('/api/secret-space/unlock').set(auth(adminToken)).send({ password: 'not-the-password' });
    expect(wrong.status).toBe(401);

    const locked = await http.get('/api/secret-space').set(auth(adminToken));
    expect(locked.status).toBe(401);
  });

  it('stores ciphertext, masks list payloads, and never writes the secret to Redis', async () => {
    const plaintext = 'root-panel-password-do-not-cache';
    const unlock = await http.post('/api/secret-space/unlock').set(auth(adminToken)).send({ password: TEST_PASSWORD });
    expect(unlock.status).toBe(200);
    const vault = unlock.body.vaultToken as string;

    const before = new Set(redis.status === 'ready' ? await redis.keys('*') : []);
    const created = await http
      .post('/api/secret-space')
      .set(auth(adminToken))
      .set('X-Vault-Token', vault)
      .send({ title: 'VPS root', category: 'SERVER', username: 'root', secret: plaintext, notes: 'dhaka rack' });
    expect(created.status).toBe(201);
    assertNoSecrets(created.body);
    expect(JSON.stringify(created.body)).not.toContain(plaintext);

    const row = await prisma.secretItem.findUniqueOrThrow({ where: { id: created.body.item.id } });
    expect(row.secretEncrypted).not.toContain(plaintext);
    expect(row.notesEncrypted).not.toContain('dhaka rack');

    const list = await http.get('/api/secret-space').set(auth(adminToken)).set('X-Vault-Token', vault);
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.body)).not.toContain(plaintext);
    const listed = (list.body.items as Array<{ title: string; hasNotes: boolean }>).find((item) => item.title === 'VPS root');
    expect(listed?.hasNotes).toBe(true);

    const revealed = await http.get(`/api/secret-space/${row.id}/reveal`).set(auth(adminToken)).set('X-Vault-Token', vault);
    expect(revealed.status).toBe(200);
    expect(revealed.body.secret).toBe(plaintext);
    expect(revealed.body.notes).toBe('dhaka rack');

    const updated = await http
      .put(`/api/secret-space/${row.id}`)
      .set(auth(adminToken))
      .set('X-Vault-Token', vault)
      .send({ title: 'VPS root renamed', secret: 'rotated-secret' });
    expect(updated.status).toBe(200);
    const stored = await prisma.secretItem.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored.secretEncrypted).not.toContain('rotated-secret');
    expect(stored.updatedById).toBe(adminId);

    if (redis.status === 'ready') {
      const after = await redis.keys('*');
      const added = after.filter((key) => !before.has(key));
      for (const key of added) {
        expect(key.toLowerCase()).not.toContain('secret');
        const value = await redis.get(key);
        expect(value ?? '').not.toContain(plaintext);
        expect(value ?? '').not.toContain('rotated-secret');
      }
    }

    const removed = await http.delete(`/api/secret-space/${row.id}`).set(auth(adminToken)).set('X-Vault-Token', vault);
    expect(removed.status).toBe(204);
    expect(await prisma.secretItem.findUnique({ where: { id: row.id } })).toBeNull();
  });
});
