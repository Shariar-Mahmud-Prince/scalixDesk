import { NotificationType, Prisma, ProjectMemberRole, ProjectStatus, Role } from '@prisma/client';
import { prisma } from '../lib/prisma';
import {
  userSummarySelect,
  type ProjectSheetCommentDTO,
  type ProjectSheetDTO,
  type ProjectSheetPermissions,
  type ProjectSheetRevisionDTO,
} from './dto';
import { badRequest } from '../utils/errors';
import { pushService } from './push.service';
import type { AuthUser } from '../types/auth';

export const projectSheetInclude = {
  createdBy: { select: userSummarySelect },
  updatedBy: { select: userSummarySelect },
  _count: { select: { comments: true, revisions: true } },
} satisfies Prisma.ProjectSheetInclude;

export type ProjectSheetRow = Prisma.ProjectSheetGetPayload<{ include: typeof projectSheetInclude }>;

export function computeProjectSheetPermissions(
  user: Pick<AuthUser, 'id' | 'role'>,
  project: { createdById: number; status: ProjectStatus | string },
  myRole: ProjectMemberRole | null,
  sheet: { createdById: number | null },
): ProjectSheetPermissions {
  const isAdmin = user.role === Role.ADMIN;
  const isArchived = project.status === ProjectStatus.ARCHIVED;
  const isSheetCreator = sheet.createdById !== null && sheet.createdById === user.id;

  return {
    canEdit: !isArchived && isSheetCreator,
    canRename: !isArchived && (isSheetCreator || isAdmin || project.createdById === user.id || myRole === ProjectMemberRole.OWNER),
    canComment: !isArchived,
    canDelete: isAdmin || (!isArchived && isSheetCreator),
  };
}

export function toProjectSheetDTO(
  sheet: ProjectSheetRow,
  user: Pick<AuthUser, 'id' | 'role'>,
  project: { createdById: number; status: ProjectStatus | string },
  myRole: ProjectMemberRole | null,
): ProjectSheetDTO {
  return {
    id: sheet.id,
    projectId: sheet.projectId,
    parentId: sheet.parentId,
    title: sheet.title,
    icon: sheet.icon,
    content: sheet.content,
    isPinned: sheet.isPinned,
    version: sheet.version,
    commentCount: sheet._count.comments,
    revisionCount: sheet._count.revisions,
    createdById: sheet.createdById,
    updatedById: sheet.updatedById,
    createdBy: sheet.createdBy,
    updatedBy: sheet.updatedBy,
    createdAt: sheet.createdAt.toISOString(),
    updatedAt: sheet.updatedAt.toISOString(),
    permissions: computeProjectSheetPermissions(user, project, myRole, sheet),
  };
}

export async function listProjectSheets(
  projectId: number,
  user: Pick<AuthUser, 'id' | 'role'>,
  project: { createdById: number; status: ProjectStatus | string },
  myRole: ProjectMemberRole | null,
): Promise<ProjectSheetDTO[]> {
  const rows = await prisma.projectSheet.findMany({
    where: { projectId },
    include: projectSheetInclude,
    orderBy: [{ isPinned: 'desc' }, { updatedAt: 'desc' }],
  });
  return rows.map((row) => toProjectSheetDTO(row, user, project, myRole));
}

/** Validates that `parentId` exists in the same project and would not create a cycle. */
export async function validateSheetParent(projectId: number, parentId: number | null | undefined, selfId?: number): Promise<void> {
  if (parentId === undefined || parentId === null) return;
  if (selfId !== undefined && parentId === selfId) {
    throw badRequest('A planning sheet cannot be its own parent');
  }
  const all = await prisma.projectSheet.findMany({
    where: { projectId },
    select: { id: true, parentId: true },
  });
  const byId = new Map(all.map((s) => [s.id, s.parentId]));
  if (!byId.has(parentId)) {
    throw badRequest('Parent sheet not found in this project');
  }
  if (selfId !== undefined) {
    let cursor: number | null = parentId;
    const visited = new Set<number>();
    while (cursor !== null) {
      if (cursor === selfId) throw badRequest('Cannot move a sheet inside one of its own sub-pages');
      if (visited.has(cursor)) break;
      visited.add(cursor);
      cursor = byId.get(cursor) ?? null;
    }
  }
}

const REVISION_MIN_GAP_MS = 2 * 60 * 1000;
const MAX_REVISIONS_PER_SHEET = 30;

/** Captures a revision snapshot before an overwrite if meaningful changes occurred. */
export async function maybeSaveRevisionSnapshot(
  existing: { id: number; title: string; icon: string; content: string; updatedById: number | null },
  actorId: number,
  forceSnapshot = false,
): Promise<void> {
  const latest = await prisma.projectSheetRevision.findFirst({
    where: { sheetId: existing.id },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true, content: true, title: true, savedById: true },
  });

  if (
    !forceSnapshot &&
    latest &&
    latest.content === existing.content &&
    latest.title === existing.title
  ) {
    return;
  }

  const tooSoon =
    !forceSnapshot &&
    latest &&
    latest.savedById === (existing.updatedById ?? actorId) &&
    Date.now() - latest.createdAt.getTime() < REVISION_MIN_GAP_MS;

  if (tooSoon) return;

  await prisma.projectSheetRevision.create({
    data: {
      sheetId: existing.id,
      title: existing.title,
      icon: existing.icon,
      content: existing.content,
      savedById: existing.updatedById ?? actorId,
    },
  });

  // Prune old snapshots beyond cap
  const oldRevisions = await prisma.projectSheetRevision.findMany({
    where: { sheetId: existing.id },
    orderBy: { createdAt: 'desc' },
    skip: MAX_REVISIONS_PER_SHEET,
    select: { id: true },
  });
  if (oldRevisions.length > 0) {
    await prisma.projectSheetRevision.deleteMany({
      where: { id: { in: oldRevisions.map((r) => r.id) } },
    });
  }
}

export async function listSheetRevisions(sheetId: number): Promise<ProjectSheetRevisionDTO[]> {
  const rows = await prisma.projectSheetRevision.findMany({
    where: { sheetId },
    include: { savedBy: { select: userSummarySelect } },
    orderBy: { createdAt: 'desc' },
    take: MAX_REVISIONS_PER_SHEET,
  });
  return rows.map((row) => ({
    id: row.id,
    sheetId: row.sheetId,
    title: row.title,
    icon: row.icon,
    content: row.content,
    savedBy: row.savedBy,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function listSheetComments(
  sheetId: number,
  viewer: Pick<AuthUser, 'id' | 'role'>,
  isProjectOwner: boolean,
): Promise<ProjectSheetCommentDTO[]> {
  const rows = await prisma.projectSheetComment.findMany({
    where: { sheetId },
    include: { user: { select: userSummarySelect } },
    orderBy: { createdAt: 'asc' },
  });
  return rows.map((row) => ({
    id: row.id,
    sheetId: row.sheetId,
    content: row.content,
    user: row.user,
    createdAt: row.createdAt.toISOString(),
    canDelete: viewer.role === Role.ADMIN || isProjectOwner || row.userId === viewer.id,
  }));
}

/** Finds project members mentioned via `@FirstName`, `@Full Name`, or `@email` in a sheet comment. */
export function extractMentionedUserIds(
  content: string,
  candidates: Array<{ id: number; name: string; email: string }>,
  excludeUserId: number,
): number[] {
  const lower = content.toLowerCase();
  if (!lower.includes('@')) return [];
  const matched = new Set<number>();
  for (const user of candidates) {
    if (user.id === excludeUserId) continue;
    const fullName = user.name.trim().toLowerCase();
    const firstName = fullName.split(/\s+/)[0] ?? '';
    const emailPrefix = user.email.split('@')[0]?.toLowerCase() ?? '';
    if (
      (fullName && lower.includes(`@${fullName}`)) ||
      (firstName.length >= 2 && new RegExp(`@${firstName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9_])`, 'i').test(lower)) ||
      (emailPrefix && lower.includes(`@${emailPrefix}`))
    ) {
      matched.add(user.id);
    }
  }
  return [...matched];
}

export async function notifySheetMentions(params: {
  actor: Pick<AuthUser, 'id' | 'name'>;
  projectId: number;
  projectName: string;
  sheetId: number;
  sheetTitle: string;
  commentContent: string;
  mentionedUserIds: number[];
}): Promise<void> {
  const route = `/projects/${params.projectId}?tab=sheets&sheet=${params.sheetId}`;
  const snippet = params.commentContent.length > 140 ? `${params.commentContent.slice(0, 140)}…` : params.commentContent;
  await Promise.all(
    params.mentionedUserIds.map((userId) =>
      pushService.sendToUser(userId, {
        type: NotificationType.COMMENT,
        title: `${params.actor.name} mentioned you in "${params.sheetTitle}"`,
        body: `${params.projectName}: ${snippet}`,
        channelId: 'scalix_tasks_v3',
        data: { route, projectId: params.projectId, sheetId: params.sheetId },
      }),
    ),
  );
}
