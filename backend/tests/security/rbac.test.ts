import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auth, cleanupAuditData, createUser, http } from '../helpers/http';

describe('RBAC and private project isolation', () => {
  let adminToken = '';
  let creatorToken = '';
  let assigneeToken = '';
  let outsiderToken = '';
  let creatorId = 0;
  let assigneeId = 0;
  let projectId = 0;
  let teamTaskId = 0;
  let foreignTaskId = 0;

  beforeAll(async () => {
    await cleanupAuditData();
    const admin = await createUser('RbacAdmin', 'ADMIN');
    const creator = await createUser('RbacCreator');
    const assignee = await createUser('RbacAssignee');
    const outsider = await createUser('RbacOutsider');
    adminToken = admin.token;
    creatorToken = creator.token;
    assigneeToken = assignee.token;
    outsiderToken = outsider.token;
    creatorId = creator.id;
    assigneeId = assignee.id;

    const project = await http
      .post('/api/projects')
      .set(auth(creatorToken))
      .send({ name: 'Private Audit Project', memberIds: [assigneeId] });
    expect(project.status).toBe(201);
    projectId = project.body.project.id;

    const teamTask = await http.post('/api/tasks').set(auth(creatorToken)).send({
      title: 'Team task',
      assignedToId: assigneeId,
    });
    expect(teamTask.status).toBe(201);
    teamTaskId = teamTask.body.task.id;

    const foreign = await http.post('/api/tasks').set(auth(assigneeToken)).send({
      title: 'Created by assignee',
      assignedToId: creatorId,
    });
    expect(foreign.status).toBe(201);
    foreignTaskId = foreign.body.task.id;
  });

  afterAll(async () => {
    await cleanupAuditData();
  });

  it('blocks a regular user from admin surfaces', async () => {
    const routes: Array<[string, string]> = [
      ['get', '/api/admin/settings'],
      ['get', '/api/workspace/smtp'],
      ['patch', '/api/workspace/settings'],
      ['get', '/api/daily-updates/admin/inbox'],
      ['post', '/api/secret-space/unlock'],
      ['get', '/api/secret-space'],
    ];
    for (const [method, url] of routes) {
      const res = await http[method](url).set(auth(outsiderToken)).send({ workspaceName: 'Nope', password: 'x' });
      expect(res.status, `${method} ${url}`).toBe(403);
    }
  });

  it('hides private projects from non-members', async () => {
    expect((await http.get(`/api/projects/${projectId}`).set(auth(outsiderToken))).status).toBe(403);
    expect((await http.get(`/api/projects/${projectId}/tasks`).set(auth(outsiderToken))).status).toBe(403);
    const assign = await http.post('/api/tasks').set(auth(outsiderToken)).send({
      title: 'Should not land',
      assignedToId: assigneeId,
      projectId,
    });
    expect(assign.status).toBe(403);
  });

  it('enforces the task permission matrix', async () => {
    const assigned = await http.post('/api/tasks').set(auth(outsiderToken)).send({
      title: 'Cross-member assignment',
      assignedToId: creatorId,
    });
    expect(assigned.status).toBe(201);

    const statusOk = await http
      .patch(`/api/tasks/${teamTaskId}/status`)
      .set(auth(assigneeToken))
      .send({ status: 'IN_PROGRESS' });
    expect(statusOk.status).toBe(200);

    const statusDenied = await http
      .patch(`/api/tasks/${teamTaskId}/status`)
      .set(auth(outsiderToken))
      .send({ status: 'DONE' });
    expect(statusDenied.status).toBe(403);

    const userEdit = await http.put(`/api/tasks/${teamTaskId}`).set(auth(creatorToken)).send({ title: 'Edited by user' });
    expect(userEdit.status).toBe(403);
    const adminEdit = await http.put(`/api/tasks/${teamTaskId}`).set(auth(adminToken)).send({ title: 'Edited by admin' });
    expect(adminEdit.status).toBe(200);

    const strangerDelete = await http.delete(`/api/tasks/${foreignTaskId}`).set(auth(creatorToken));
    expect(strangerDelete.status).toBe(403);
    const creatorDelete = await http.delete(`/api/tasks/${foreignTaskId}`).set(auth(assigneeToken));
    expect(creatorDelete.status).toBe(204);
    const adminDelete = await http.delete(`/api/tasks/${teamTaskId}`).set(auth(adminToken));
    expect(adminDelete.status).toBe(204);
  });
});
