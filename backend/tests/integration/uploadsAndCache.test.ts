import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/lib/prisma';
import { redis } from '../../src/lib/redis';
import { CacheKeys } from '../../src/services/cache.service';
import { TASKS_UPLOADS_DIR } from '../../src/middleware/upload';
import { assertNoSecrets, auth, cleanupAuditData, createUser, http } from '../helpers/http';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);

describe('uploads, cleanup, and cache invalidation', () => {
  let adminToken = '';
  let creatorToken = '';
  let assigneeId = 0;

  beforeAll(async () => {
    await cleanupAuditData();
    const admin = await createUser('UploadAdmin', 'ADMIN');
    const creator = await createUser('UploadCreator');
    const assignee = await createUser('UploadAssignee');
    adminToken = admin.token;
    creatorToken = creator.token;
    assigneeId = assignee.id;
    if (redis.status === 'wait') await redis.connect().catch(() => undefined);
  });

  afterAll(async () => {
    await cleanupAuditData();
  });

  async function upload(taskId: number, token: string) {
    return http
      .post(`/api/tasks/${taskId}/attachments`)
      .set(auth(token))
      .attach('files', JPEG, { filename: 'board.jpg', contentType: 'image/jpeg' });
  }

  it('writes a screenshot to disk and removes it when the attachment, task, or project is deleted', async () => {
    const created = await http.post('/api/tasks').set(auth(creatorToken)).send({
      title: 'With screenshot',
      assignedToId: assigneeId,
    });
    expect(created.status).toBe(201);
    const taskId = created.body.task.id as number;

    const uploaded = await upload(taskId, creatorToken);
    expect(uploaded.status).toBe(201);
    const storedName = uploaded.body.attachments[0].storedName as string | undefined;
    const fileUrl = uploaded.body.attachments[0].fileUrl as string;
    const filename = path.basename(fileUrl);
    const fullPath = path.join(TASKS_UPLOADS_DIR, filename);
    expect(fs.existsSync(fullPath)).toBe(true);
    expect(storedName ?? filename).toBe(filename);

    const attachmentId = uploaded.body.attachments[0].id as number;
    const removed = await http.delete(`/api/tasks/${taskId}/attachments/${attachmentId}`).set(auth(creatorToken));
    expect(removed.status).toBe(204);
    expect(fs.existsSync(fullPath)).toBe(false);

    const again = await upload(taskId, creatorToken);
    expect(again.status).toBe(201);
    const taskFile = path.join(TASKS_UPLOADS_DIR, path.basename(again.body.attachments[0].fileUrl as string));
    expect(fs.existsSync(taskFile)).toBe(true);
    expect((await http.delete(`/api/tasks/${taskId}`).set(auth(creatorToken))).status).toBe(204);
    expect(fs.existsSync(taskFile)).toBe(false);
    expect(await prisma.taskAttachment.count({ where: { taskId } })).toBe(0);

    const project = await http.post('/api/projects').set(auth(creatorToken)).send({ name: 'Upload Project', memberIds: [assigneeId] });
    const projectId = project.body.project.id as number;
    const projectTask = await http.post('/api/tasks').set(auth(creatorToken)).send({
      title: 'Project screenshot',
      assignedToId: assigneeId,
      projectId,
    });
    const projectUpload = await upload(projectTask.body.task.id, creatorToken);
    const projectFile = path.join(TASKS_UPLOADS_DIR, path.basename(projectUpload.body.attachments[0].fileUrl as string));
    expect(fs.existsSync(projectFile)).toBe(true);
    expect((await http.delete(`/api/projects/${projectId}`).set(auth(creatorToken))).status).toBe(204);
    expect(fs.existsSync(projectFile)).toBe(false);
  });

  it('invalidates board and project cache keys when a task changes', async () => {
    const project = await http.post('/api/projects').set(auth(creatorToken)).send({ name: 'Cache Project', memberIds: [assigneeId] });
    const projectId = project.body.project.id as number;
    const boardKey = CacheKeys.board(assigneeId);
    const projectKey = CacheKeys.projectTasks(projectId);
    if (redis.status === 'ready') {
      await redis.set(boardKey, '{"stale":true}', 'EX', 60);
      await redis.set(projectKey, '{"stale":true}', 'EX', 60);
    }

    const created = await http.post('/api/tasks').set(auth(creatorToken)).send({
      title: 'Cache bust',
      assignedToId: assigneeId,
      projectId,
    });
    expect(created.status).toBe(201);
    if (redis.status === 'ready') {
      expect(await redis.get(boardKey)).toBeNull();
      expect(await redis.get(projectKey)).toBeNull();
      await redis.set(boardKey, '{"stale":true}', 'EX', 60);
    }

    const taskId = created.body.task.id as number;
    expect((await http.patch(`/api/tasks/${taskId}/status`).set(auth(adminToken)).send({ status: 'DONE' })).status).toBe(200);
    if (redis.status === 'ready') expect(await redis.get(boardKey)).toBeNull();

    if (redis.status === 'ready') await redis.set(boardKey, '{"stale":true}', 'EX', 60);
    expect((await http.delete(`/api/tasks/${taskId}`).set(auth(adminToken))).status).toBe(204);
    if (redis.status === 'ready') expect(await redis.get(boardKey)).toBeNull();
  });

  it('never returns password hashes, SMTP passwords, or encrypted secrets', async () => {
    const me = await http.get('/api/auth/me').set(auth(creatorToken));
    expect(me.status).toBe(200);
    assertNoSecrets(me.body);

    const smtp = await http.get('/api/workspace/smtp').set(auth(adminToken));
    expect(smtp.status).toBe(200);
    assertNoSecrets(smtp.body);
    expect(JSON.stringify(smtp.body)).not.toMatch(/passwordEncrypted|smtpPassword/i);
  });
});
