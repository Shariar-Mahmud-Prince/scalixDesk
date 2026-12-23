import { describe, expect, it } from 'vitest';
import { ProjectMemberRole, Role, TaskPriority, TaskStatus } from '@prisma/client';
import { canViewTask, computeTaskPermissions, presentTask } from '../services/task.service';
import { computeProjectPermissions } from '../services/project.service';
import { DEFAULT_USER_PREFERENCES, type AuthUser } from '../types/auth';
import type { TaskRecord, UserSummary } from '../services/dto';

const makeUser = (overrides: Partial<AuthUser> = {}): AuthUser => ({
  id: 10,
  name: 'Regular User',
  email: 'user@example.com',
  role: Role.USER,
  department: 'Creative',
  designation: 'Video Editor',
  avatarColor: '#4f46e5',
  avatarUrl: null,
  phone: null,
  bio: null,
  preferences: DEFAULT_USER_PREFERENCES,
  isActive: true,
  ...overrides,
});

const adminUser = makeUser({ id: 1, name: 'Admin', email: 'admin@example.com', role: Role.ADMIN });
const creatorUser = makeUser({ id: 2, name: 'Maya Editor', email: 'maya@example.com' });
const assigneeUser = makeUser({ id: 3, name: 'Leo Designer', email: 'leo@example.com', designation: 'Graphics Designer' });
const memberUser = makeUser({ id: 4, name: 'Nina PM', email: 'nina@example.com' });
const outsiderUser = makeUser({ id: 5, name: 'Sam Dev', email: 'sam@example.com', department: 'Development' });

const makeTask = (overrides: Partial<TaskRecord> = {}): TaskRecord => ({
  id: 100,
  title: 'Confidential Brand Launch Video',
  description: 'Client NDA details',
  status: TaskStatus.PENDING,
  priority: TaskPriority.HIGH,
  dueDate: '2026-12-25',
  position: 1024,
  assignedToId: assigneeUser.id,
  createdById: creatorUser.id,
  projectId: 50,
  assignedTo: assigneeUser as UserSummary,
  createdBy: creatorUser as UserSummary,
  project: { id: 50, name: 'Secret Client Launch', status: 'ACTIVE' },
  attachments: [],
  labels: [],
  subtaskCount: 0,
  subtaskDoneCount: 0,
  commentCount: 2,
  createdAt: '2026-12-06T00:00:00.000Z',
  updatedAt: '2026-12-06T00:00:00.000Z',
  ...overrides,
});

const strictSettings = { allowAssigneeStatusUpdate: false };
const flexibleStatusSettings = { allowAssigneeStatusUpdate: true };

describe('Task visibility & masking rules', () => {
  it('allows any authenticated user to view non-project board tasks', () => {
    const publicTask = makeTask({ projectId: null, project: null });
    expect(canViewTask(outsiderUser, publicTask, new Set())).toBe(true);
    const view = presentTask(outsiderUser, publicTask, new Set(), strictSettings);
    expect(view.isMasked).toBe(false);
    expect(view.title).toBe(publicTask.title);
  });

  it('masks private project tasks on user boards for non-members', () => {
    const privateTask = makeTask({ projectId: 50 });
    expect(canViewTask(outsiderUser, privateTask, new Set())).toBe(false);

    const masked = presentTask(outsiderUser, privateTask, new Set(), strictSettings);
    expect(masked.isMasked).toBe(true);
    expect(masked.title).toBe('Private task');
    expect(masked.description).toBeNull();
    expect(masked.project).toBeNull();
    expect(masked.createdBy).toBeNull();
    expect(masked.commentCount).toBe(0);
    expect(masked.permissions).toEqual({
      canView: false,
      canEdit: false,
      canDelete: false,
      canUpdateStatus: false,
      canReassign: false,
      canUploadAttachment: false,
      canMove: false,
      canComment: false,
    });
    expect(masked.attachments).toEqual([]);
  });

  it('unmasks private project tasks for Admin, Creator, Assignee, and Project Members', () => {
    const privateTask = makeTask({ projectId: 50 });
    expect(presentTask(adminUser, privateTask, new Set(), strictSettings).isMasked).toBe(false);
    expect(presentTask(creatorUser, privateTask, new Set(), strictSettings).isMasked).toBe(false);
    expect(presentTask(assigneeUser, privateTask, new Set(), strictSettings).isMasked).toBe(false);
    expect(presentTask(memberUser, privateTask, new Set([50]), strictSettings).isMasked).toBe(false);
  });
});

describe('Task RBAC permissions', () => {
  it('grants full edit/reassign/status/delete permissions to ADMIN', () => {
    const task = makeTask();
    const perms = computeTaskPermissions(adminUser, task, strictSettings, true);
    expect(perms).toEqual({
      canView: true,
      canEdit: true,
      canDelete: true,
      canUpdateStatus: true,
      canReassign: true,
      canUploadAttachment: true,
      canMove: true,
      canComment: true,
    });
  });

  it('enforces Admin-only full edit/reassign, Assignee+Admin status update, and Creator+Admin deletion', () => {
    const task = makeTask();

    const creatorPerms = computeTaskPermissions(creatorUser, task, strictSettings, true);
    expect(creatorPerms.canEdit).toBe(false);
    expect(creatorPerms.canReassign).toBe(false);
    expect(creatorPerms.canUpdateStatus).toBe(false);
    expect(creatorPerms.canDelete).toBe(true);

    const assigneePerms = computeTaskPermissions(assigneeUser, task, strictSettings, true);
    expect(assigneePerms.canEdit).toBe(false);
    expect(assigneePerms.canReassign).toBe(false);
    expect(assigneePerms.canUpdateStatus).toBe(true);
    expect(assigneePerms.canDelete).toBe(false);
  });

  it('prevents non-assigned non-admin viewers from editing, updating status, reassigning, or deleting', () => {
    const task = makeTask();
    const memberPerms = computeTaskPermissions(memberUser, task, flexibleStatusSettings, true);
    expect(memberPerms.canEdit).toBe(false);
    expect(memberPerms.canReassign).toBe(false);
    expect(memberPerms.canUpdateStatus).toBe(false);
    expect(memberPerms.canDelete).toBe(false);
  });
});

describe('Project RBAC permissions', () => {
  it('gives creator & admin delete/edit/member management rights, regular member read/create only', () => {
    const activeProject = { createdById: creatorUser.id, status: 'ACTIVE' };

    expect(computeProjectPermissions(adminUser, activeProject, null)).toEqual({
      canEdit: true,
      canDelete: true,
      canManageMembers: true,
      canCreateTasks: true,
    });

    expect(computeProjectPermissions(creatorUser, activeProject, ProjectMemberRole.OWNER)).toEqual({
      canEdit: true,
      canDelete: true,
      canManageMembers: true,
      canCreateTasks: true,
    });

    expect(computeProjectPermissions(memberUser, activeProject, ProjectMemberRole.OWNER)).toEqual({
      canEdit: true,
      canDelete: false,
      canManageMembers: true,
      canCreateTasks: true,
    });

    expect(computeProjectPermissions(assigneeUser, activeProject, ProjectMemberRole.MEMBER)).toEqual({
      canEdit: false,
      canDelete: false,
      canManageMembers: false,
      canCreateTasks: true,
    });
  });

  it('disables task creation on archived projects', () => {
    const archived = { createdById: creatorUser.id, status: 'ARCHIVED' };
    expect(computeProjectPermissions(adminUser, archived, null).canCreateTasks).toBe(false);
  });
});
