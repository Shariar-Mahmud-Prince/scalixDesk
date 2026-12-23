import { Prisma, ProjectMemberRole, Role, TaskStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { cache, CacheKeys, CacheTTL } from './cache.service';
import { userSummarySelect, type ProjectDetail, type ProjectListItem, type ProjectPermissions } from './dto';
import { forbidden, notFound } from '../utils/errors';
import type { AuthUser } from '../types/auth';

const projectListInclude = {
  createdBy: { select: userSummarySelect },
  _count: { select: { members: true, tasks: true, sheets: true } },
} satisfies Prisma.ProjectInclude;

type ProjectListRow = Prisma.ProjectGetPayload<{ include: typeof projectListInclude }>;

/** Prisma filter selecting the projects a non-admin user may see. */
export function accessibleProjectWhere(user: Pick<AuthUser, 'id' | 'role'>): Prisma.ProjectWhereInput {
  if (user.role === Role.ADMIN) return {};
  return { OR: [{ createdById: user.id }, { members: { some: { userId: user.id } } }] };
}

async function buildProjectList(user: AuthUser): Promise<ProjectListItem[]> {
  const projects: ProjectListRow[] = await prisma.project.findMany({
    where: accessibleProjectWhere(user),
    include: projectListInclude,
    orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
  });
  if (projects.length === 0) return [];

  const projectIds = projects.map((project) => project.id);
  const [doneCounts, memberships] = await Promise.all([
    prisma.task.groupBy({
      by: ['projectId'],
      where: { projectId: { in: projectIds }, status: TaskStatus.DONE },
      _count: { _all: true },
    }),
    prisma.projectMember.findMany({
      where: { userId: user.id, projectId: { in: projectIds } },
      select: { projectId: true, role: true },
    }),
  ]);
  const doneMap = new Map(doneCounts.map((row) => [row.projectId, row._count._all]));
  const roleMap = new Map(memberships.map((row) => [row.projectId, row.role]));

  return projects.map((project) => ({
    id: project.id,
    name: project.name,
    description: project.description,
    status: project.status,
    createdById: project.createdById,
    createdBy: project.createdBy,
    memberCount: project._count.members,
    taskCount: project._count.tasks,
    doneTaskCount: doneMap.get(project.id) ?? 0,
    sheetCount: project._count.sheets,
    myRole: project.createdById === user.id ? ProjectMemberRole.OWNER : roleMap.get(project.id) ?? null,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  }));
}

/** Cached list of projects visible to the user (creator, member, or everything for ADMIN). */
export async function getAccessibleProjects(user: AuthUser): Promise<ProjectListItem[]> {
  return cache.getOrSet(CacheKeys.projectsForUser(user.id), CacheTTL.projects, () => buildProjectList(user));
}

export async function getAccessibleProjectIds(user: AuthUser): Promise<Set<number>> {
  const projects = await getAccessibleProjects(user);
  return new Set(projects.map((project) => project.id));
}

const projectAccessInclude = {
  createdBy: { select: userSummarySelect },
  members: {
    include: { user: { select: userSummarySelect } },
    orderBy: [{ role: 'asc' }, { addedAt: 'asc' }],
  },
  _count: { select: { members: true, tasks: true, sheets: true } },
} satisfies Prisma.ProjectInclude;

export type ProjectWithMembers = Prisma.ProjectGetPayload<{ include: typeof projectAccessInclude }>;

export function computeProjectPermissions(user: AuthUser, project: { createdById: number; status: string }, myRole: ProjectMemberRole | null): ProjectPermissions {
  const isAdmin = user.role === Role.ADMIN;
  const isCreator = project.createdById === user.id;
  const isOwner = isCreator || myRole === ProjectMemberRole.OWNER;
  return {
    canEdit: isAdmin || isOwner,
    canDelete: isAdmin || isCreator,
    canManageMembers: isAdmin || isOwner,
    canCreateTasks: project.status !== 'ARCHIVED',
  };
}

/**
 * Loads a project and enforces strict privacy: 404 when it does not exist,
 * 403 unless the user is ADMIN, the creator, or an explicit project member.
 * Always checked against MySQL (never cache) because it is a security decision.
 */
export async function requireProjectAccess(projectId: number, user: AuthUser): Promise<{ project: ProjectWithMembers; myRole: ProjectMemberRole | null; permissions: ProjectPermissions }> {
  const project = await prisma.project.findUnique({ where: { id: projectId }, include: projectAccessInclude });
  if (!project) throw notFound('Project not found');

  const membership = project.members.find((member) => member.userId === user.id) ?? null;
  const isCreator = project.createdById === user.id;
  if (user.role !== Role.ADMIN && !isCreator && !membership) {
    throw forbidden('You do not have access to this project');
  }
  const myRole = isCreator ? ProjectMemberRole.OWNER : membership?.role ?? null;
  return { project, myRole, permissions: computeProjectPermissions(user, project, myRole) };
}

export async function toProjectDetail(project: ProjectWithMembers, myRole: ProjectMemberRole | null, permissions: ProjectPermissions): Promise<ProjectDetail> {
  const doneTaskCount = await prisma.task.count({ where: { projectId: project.id, status: TaskStatus.DONE } });
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    status: project.status,
    createdById: project.createdById,
    createdBy: project.createdBy,
    memberCount: project._count.members,
    taskCount: project._count.tasks,
    doneTaskCount,
    sheetCount: project._count.sheets,
    myRole,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
    members: project.members.map((member) => ({
      id: member.id,
      userId: member.userId,
      role: member.role,
      addedAt: member.addedAt.toISOString(),
      user: member.user,
    })),
    permissions,
  };
}

/** Whether a given user (e.g. a prospective assignee) may access a project. */
export async function userCanAccessProject(userId: number, projectId: number): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!user) return false;
  if (user.role === Role.ADMIN) return true;
  const count = await prisma.project.count({
    where: { id: projectId, OR: [{ createdById: userId }, { members: { some: { userId } } }] },
  });
  return count > 0;
}
