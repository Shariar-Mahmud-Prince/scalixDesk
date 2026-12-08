import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/lib/prisma';
import { TEST_PASSWORD, assertNoSecrets, auth, cleanupAuditData, createUser, http } from '../helpers/http';

describe('authentication and session security', () => {
  let email = '';
  let token = '';
  let userId = 0;

  beforeAll(async () => {
    await cleanupAuditData();
    const user = await createUser('AuthUser');
    email = user.email;
    token = user.token;
    userId = user.id;
  });

  afterAll(async () => {
    await cleanupAuditData();
  });

  it('rejects invalid credentials with 401 and does not leak the hash', async () => {
    const res = await http.post('/api/auth/login').send({ email, password: 'wrong-password' });
    expect(res.status).toBe(401);
    assertNoSecrets(res.body);
  });

  it('rejects missing, expired, and tampered access tokens', async () => {
    expect((await http.get('/api/auth/me')).status).toBe(401);

    const expired = jwt.sign({ role: 'USER' }, process.env.JWT_ACCESS_SECRET!, {
      subject: String(userId),
      issuer: 'scalixdesk',
      audience: 'scalixdesk-web',
      expiresIn: -10,
      algorithm: 'HS256',
    });
    expect((await http.get('/api/auth/me').set(auth(expired))).status).toBe(401);
    expect((await http.get('/api/auth/me').set(auth(`${token}tampered`))).status).toBe(401);
  });

  it('returns a rotatable mobile refresh token and logout makes reuse fail', async () => {
    const login = await http
      .post('/api/auth/login')
      .set('X-Client-Platform', 'mobile')
      .send({ email, password: TEST_PASSWORD, clientPlatform: 'mobile', deviceName: 'Android App' });
    expect(login.status).toBe(200);
    expect(login.body.accessToken).toEqual(expect.any(String));
    expect(login.body.refreshToken).toEqual(expect.any(String));
    assertNoSecrets(login.body);

    const first = login.body.refreshToken as string;
    const refreshed = await http
      .post('/api/auth/refresh')
      .set('X-Client-Platform', 'mobile')
      .send({ refreshToken: first, clientPlatform: 'mobile' });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.refreshToken).toEqual(expect.any(String));
    expect(refreshed.body.refreshToken).not.toBe(first);

    const rotated = await prisma.refreshToken.findFirst({
      where: { userId },
      orderBy: { id: 'desc' },
    });
    const previous = await prisma.refreshToken.findFirst({
      where: { userId, revokedAt: { not: null } },
      orderBy: { id: 'desc' },
    });
    expect(previous?.revokedAt).toBeTruthy();
    if (previous?.replacedAt) {
      await prisma.refreshToken.update({
        where: { id: previous.id },
        data: { replacedAt: new Date(Date.now() - 60_000) },
      });
    }
    const reuse = await http
      .post('/api/auth/refresh')
      .set('X-Client-Platform', 'mobile')
      .send({ refreshToken: first, clientPlatform: 'mobile' });
    expect(reuse.status).toBe(401);

    const current = refreshed.body.refreshToken as string;
    expect(rotated).toBeTruthy();
    const logout = await http
      .post('/api/auth/logout')
      .set('X-Client-Platform', 'mobile')
      .send({ refreshToken: current, clientPlatform: 'mobile' });
    expect(logout.status).toBe(204);
    const afterLogout = await http
      .post('/api/auth/refresh')
      .set('X-Client-Platform', 'mobile')
      .send({ refreshToken: current, clientPlatform: 'mobile' });
    expect(afterLogout.status).toBe(401);
  });

  it('returns 429 after too many failed logins and vault unlocks', async () => {
    const admin = await createUser('RateAdmin', 'ADMIN');
    for (let i = 0; i < 10; i += 1) {
      const res = await http
        .post('/api/auth/login')
        .set('X-Test-Rate-Limit', 'enforce')
        .send({ email: 'missing-person@audit.scalixdesk.test', password: 'nope' });
      expect(res.status).toBe(401);
    }
    const blocked = await http
      .post('/api/auth/login')
      .set('X-Test-Rate-Limit', 'enforce')
      .send({ email: 'missing-person@audit.scalixdesk.test', password: 'nope' });
    expect(blocked.status).toBe(429);

    for (let i = 0; i < 5; i += 1) {
      const res = await http
        .post('/api/secret-space/unlock')
        .set(auth(admin.token))
        .set('X-Test-Rate-Limit', 'enforce')
        .send({ password: 'wrong-password' });
      expect(res.status).toBe(401);
    }
    const vaultBlocked = await http
      .post('/api/secret-space/unlock')
      .set(auth(admin.token))
      .set('X-Test-Rate-Limit', 'enforce')
      .send({ password: 'wrong-password' });
    expect(vaultBlocked.status).toBe(429);
  });
});
