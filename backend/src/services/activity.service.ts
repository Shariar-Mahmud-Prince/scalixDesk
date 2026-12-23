import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';

export type ActivityAction =
  | 'task.created'
  | 'task.updated'
  | 'task.moved'
  | 'task.deleted'
  | 'task.reassigned'
  | 'comment.added'
  | 'comment.deleted'
  | 'project.created'
  | 'project.updated'
  | 'project.deleted'
  | 'project.member_added'
  | 'project.member_updated'
  | 'project.member_removed'
  | 'project_sheet.created'
  | 'project_sheet.updated'
  | 'project_sheet.deleted'
  | 'user.created'
  | 'user.updated'
  | 'user.deleted'
  | 'settings.updated'
  | 'SECRET_CREATED'
  | 'SECRET_VIEWED'
  | 'SECRET_UPDATED'
  | 'SECRET_DELETED';

export interface ActivityInput {
  userId: number | null;
  action: ActivityAction;
  entityType: 'TASK' | 'PROJECT' | 'PROJECT_SHEET' | 'USER' | 'COMMENT' | 'SETTINGS' | 'SECRET_ITEM';
  entityId: number;
  projectId?: number | null;
  metadata?: Prisma.InputJsonValue;
}

/** Writes an audit/activity log entry. Never throws: logging must not break the request. */
export async function logActivity(input: ActivityInput): Promise<void> {
  try {
    await prisma.activityLog.create({
      data: {
        userId: input.userId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        projectId: input.projectId ?? null,
        metadata: input.metadata,
      },
    });
  } catch (error) {
    logger.warn('Failed to write activity log', { action: input.action, message: (error as Error).message });
  }
}
