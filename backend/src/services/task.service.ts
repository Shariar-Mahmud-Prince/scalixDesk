import { Prisma, Role, TaskStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { cache, CacheKeys, CacheTTL } from './cache.service';
import { taskInclude, toTaskRecord, type TaskPermissions, type TaskRecord, type TaskView } from './dto';
import { getAccessibleProjectIds } from './project.service';
import { getSettings, type SystemSettings } from './settings.service';
import { invalidate } from './invalidation';
import { realtime } from './realtime.service';
import type { AuthUser } from '../types/auth';

export const POSITION_GAP = 1024;

const taskOrder: Prisma.TaskOrderByWithRelationInput[] = [{ status: 'asc' }, { position: 'asc' }, { id: 'asc' }];

// ---------------------------------------------------------------------------
// Permission rules (single source of truth, mirrored by the frontend via `permissions`)
// ---------------------------------------------------------------------------

/**
 * A task is visible when it is not inside a project, or when the viewer is ADMIN,
 * its creator, its assignee, or has access to its (private) project.
 */
export function canViewTask(viewer: AuthUser, task: Pick<TaskRecord, 'projectId' | 'createdById' | 'assignedToId'>, accessibleProjectIds: Set<number>): boolean {
  if (viewer.role === Role.ADMIN) return true;
  if (task.projectId === null) return true;
  if (task.createdById === viewer.id || task.assignedToId === viewer.id) return true;
  return accessibleProjectIds.has(task.projectId);
}

export function computeTaskPermissions(
  viewer: AuthUser,
  task: Pick<TaskRecord, 'createdById' | 'assignedToId'>,
  _settings: SystemSettings,
  canView: boolean,
): TaskPermissions {
  if (!canView) {
    return {
      canView: false,
      canEdit: false,
      canDelete: false,
      canUpdateStatus: false,
      canReassign: false,
      canUploadAttachment: false,
      canMove: false,
      canComment: false,
    };
  }
  const isAdmin = viewer.role === Role.ADMIN;
  const isCreator = task.createdById === viewer.id;
  const isAssignee = task.assignedToId === viewer.id;
  return {
    canView: true,
    // Full task editing (title, description, priority, dueDate, assignee) is strictly ADMIN-only.
    canEdit: isAdmin,
    // ADMIN deletes anything; a USER may only delete tasks they created.
    canDelete: isAdmin || isCreator,
    // Assigned member AND Admin can update task status directly from the inline selector.
    canUpdateStatus: isAdmin || isAssignee,
    // Drag-to-reassign across member columns is strictly ADMIN-only.
    canReassign: isAdmin,
    // Admin, Task Creator, or Assigned Member can attach screenshots/photos.
    canUploadAttachment: isAdmin || isCreator || isAssignee,
    canMove: isAdmin || isAssignee,
    canComment: true,
  };
}

export function presentTask(viewer: AuthUser, record: TaskRecord, accessibleProjectIds: Set<number>, settings: SystemSettings): TaskView {
  const visible = canViewTask(viewer, record, accessibleProjectIds);
  const permissions = computeTaskPermissions(viewer, record, settings, visible);
  if (!visible) {
    // Mask private project details & attachments for viewers outside the project.
    return {
      id: record.id,
      title: 'Private task',
      description: null,
      status: record.status,
      priority: record.priority,
      dueDate: record.dueDate,
      position: record.position,
      assignedToId: record.assignedToId,
      createdById: null,
      projectId: null,
      assignedTo: record.assignedTo,
      createdBy: null,
      project: null,
      attachments: [],
      labels: [],
      subtaskCount: 0,
      subtaskDoneCount: 0,
      commentCount: 0,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      isMasked: true,
      permissions,
    };
  }

  const isAdmin = viewer.role === Role.ADMIN;
  const isCreator = record.createdById === viewer.id;
  const attachments = (record.attachments ?? []).map(({ storedName: _storedName, ...att }) => ({
    ...att,
    canDelete: isAdmin || isCreator || att.uploadedById === viewer.id,
  }));

  return { ...record, attachments, isMasked: false, permissions };
}

export interface ViewerContext {
  accessibleProjectIds: Set<number>;
  settings: SystemSettings;
}

export async function getViewerContext(viewer: AuthUser): Promise<ViewerContext> {
  const [accessibleProjectIds, settings] = await Promise.all([getAccessibleProjectIds(viewer), getSettings()]);
  return { accessibleProjectIds, settings };
}

export async function presentTasks(viewer: AuthUser, records: TaskRecord[], context?: ViewerContext): Promise<TaskView[]> {
  const ctx = context ?? (await getViewerContext(viewer));
  return records.map((record) => presentTask(viewer, record, ctx.accessibleProjectIds, ctx.settings));
}

// ---------------------------------------------------------------------------
// Cached reads
// ---------------------------------------------------------------------------

export async function getBoardRecords(userId: number): Promise<TaskRecord[]> {
  return cache.getOrSet(CacheKeys.board(userId), CacheTTL.board, async () => {
    const tasks = await prisma.task.findMany({ where: { assignedToId: userId }, include: taskInclude, orderBy: taskOrder });
    return tasks.map(toTaskRecord);
  });
}

export async function getProjectTaskRecords(projectId: number): Promise<TaskRecord[]> {
  return cache.getOrSet(CacheKeys.projectTasks(projectId), CacheTTL.projectTasks, async () => {
    const tasks = await prisma.task.findMany({ where: { projectId }, include: taskInclude, orderBy: taskOrder });
    return tasks.map(toTaskRecord);
  });
}

/** Fresh (uncached) single task read used for authorization decisions on writes. */
export async function findTaskRecord(taskId: number): Promise<TaskRecord | null> {
  const task = await prisma.task.findUnique({ where: { id: taskId }, include: taskInclude });
  return task ? toTaskRecord(task) : null;
}

export async function findTaskRecords(where: Prisma.TaskWhereInput, orderBy: Prisma.TaskOrderByWithRelationInput[], take?: number): Promise<TaskRecord[]> {
  const tasks = await prisma.task.findMany({ where, include: taskInclude, orderBy, take });
  return tasks.map(toTaskRecord);
}

// ---------------------------------------------------------------------------
// Ordering helpers
// ---------------------------------------------------------------------------

export async function nextPosition(status: TaskStatus, client: Prisma.TransactionClient | typeof prisma = prisma): Promise<number> {
  const result = await client.task.aggregate({ where: { status }, _max: { position: true } });
  return (result._max.position ?? 0) + POSITION_GAP;
}

/** Re-spaces positions in a status column so there is room between every pair of tasks. */
async function rebalanceColumn(status: TaskStatus): Promise<void> {
  await prisma.$executeRaw(Prisma.sql`
    UPDATE tasks t
    JOIN (
      SELECT id, ROW_NUMBER() OVER (ORDER BY position ASC, id ASC) AS rn
      FROM tasks
      WHERE status = ${status}
    ) ranked ON ranked.id = t.id
    SET t.position = ranked.rn * ${POSITION_GAP}
  `);
  // Positions changed for tasks on many boards/projects.
  await cache.delPattern(CacheKeys.boardPattern());
  await cache.delPattern(CacheKeys.projectTasksPattern());
}

/**
 * Calculates the position for a task dropped between `prevTaskId` (the task directly
 * above it) and `nextTaskId` (the task directly below it) in the target column.
 */
export async function resolveDropPosition(status: TaskStatus, prevTaskId: number | null, nextTaskId: number | null, movingTaskId: number): Promise<number> {
  const ids = [prevTaskId, nextTaskId].filter((id): id is number => typeof id === 'number' && id !== movingTaskId);
  if (ids.length === 0) return nextPosition(status);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const neighbors = await prisma.task.findMany({ where: { id: { in: ids } }, select: { id: true, position: true } });
    const prev = neighbors.find((task) => task.id === prevTaskId);
    const next = neighbors.find((task) => task.id === nextTaskId);

    if (!prev && !next) return nextPosition(status);
    if (prev && !next) return prev.position + POSITION_GAP;
    if (!prev && next) return next.position - POSITION_GAP;
    if (prev && next && next.position - prev.position > 1) {
      return Math.floor((prev.position + next.position) / 2);
    }
    if (attempt === 0) await rebalanceColumn(status);
  }

  // Neighbors still have no gap (e.g. they came from different columns in a stale view).
  const fallback = await prisma.task.findUnique({ where: { id: ids[0] }, select: { position: true } });
  return (fallback?.position ?? 0) + 1;
}

export async function invalidateForTaskChange(before: Pick<TaskRecord, 'assignedToId' | 'projectId'> | null, after: Pick<TaskRecord, 'assignedToId' | 'projectId'> | null): Promise<void> {
  await invalidate.tasks({
    assigneeIds: [before?.assignedToId, after?.assignedToId],
    projectIds: [before?.projectId, after?.projectId],
  });
  realtime.emit('tasks.changed', { projectId: after?.projectId ?? before?.projectId ?? undefined });
}
