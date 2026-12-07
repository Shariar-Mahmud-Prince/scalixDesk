import type { Prisma, ProjectMemberRole, ProjectStatus, Role, TaskPriority, TaskStatus } from '@prisma/client';
import { normalizePreferences, type AuthUser, type UserPreferences } from '../types/auth';

/**
 * Data transfer objects. Everything stored in Redis uses these plain JSON-safe shapes
 * (dates as ISO strings) so cached and fresh responses are byte-for-byte identical.
 */

export const userSummarySelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  department: true,
  designation: true,
  avatarColor: true,
  avatarUrl: true,
  isActive: true,
} satisfies Prisma.UserSelect;

export const userAuthSelect = {
  ...userSummarySelect,
  phone: true,
  bio: true,
  preferences: true,
} satisfies Prisma.UserSelect;

export interface UserSummary {
  id: number;
  name: string;
  email: string;
  role: Role;
  department: string | null;
  designation: string | null;
  avatarColor: string;
  avatarUrl: string | null;
  isActive: boolean;
}

export interface UserDTO extends UserSummary {
  phone: string | null;
  bio: string | null;
  preferences: UserPreferences;
  createdAt: string;
  updatedAt: string;
}

export const userDetailSelect = {
  ...userAuthSelect,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

type UserAuthRow = Prisma.UserGetPayload<{ select: typeof userAuthSelect }>;
type UserDetailRow = Prisma.UserGetPayload<{ select: typeof userDetailSelect }>;

export function toAuthUser(user: UserAuthRow): AuthUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    department: user.department,
    designation: user.designation,
    avatarColor: user.avatarColor,
    avatarUrl: user.avatarUrl,
    phone: user.phone,
    bio: user.bio,
    preferences: normalizePreferences(user.preferences),
    isActive: user.isActive,
  };
}

export function toUserDTO(user: UserDetailRow): UserDTO {
  return {
    ...toAuthUser(user),
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export const taskInclude = {
  assignedTo: { select: userSummarySelect },
  createdBy: { select: userSummarySelect },
  project: { select: { id: true, name: true, status: true } },
  attachments: {
    include: { uploadedBy: { select: userSummarySelect } },
    orderBy: { createdAt: 'asc' as const },
  },
  _count: { select: { comments: true } },
} satisfies Prisma.TaskInclude;

export type TaskRow = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;

export interface TaskProjectRef {
  id: number;
  name: string;
  status: ProjectStatus;
}

export interface TaskAttachmentRecord {
  id: number;
  taskId: number;
  fileName: string;
  storedName: string;
  fileUrl: string;
  mimeType: string;
  fileSize: number;
  uploadedById: number;
  uploadedBy: UserSummary;
  createdAt: string;
}

export interface TaskAttachmentDTO extends Omit<TaskAttachmentRecord, 'storedName'> {
  canDelete: boolean;
}

/** Raw (unmasked) task record. Stored in cache; never sent to clients directly. */
export interface TaskRecord {
  id: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  position: number;
  assignedToId: number;
  createdById: number;
  projectId: number | null;
  assignedTo: UserSummary;
  createdBy: UserSummary;
  project: TaskProjectRef | null;
  attachments: TaskAttachmentRecord[];
  commentCount: number;
  createdAt: string;
  updatedAt: string;
}

export function toTaskRecord(task: TaskRow): TaskRecord {
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate ? task.dueDate.toISOString().slice(0, 10) : null,
    position: task.position,
    assignedToId: task.assignedToId,
    createdById: task.createdById,
    projectId: task.projectId,
    assignedTo: task.assignedTo,
    createdBy: task.createdBy,
    project: task.project,
    attachments: task.attachments.map((att) => ({
      id: att.id,
      taskId: att.taskId,
      fileName: att.fileName,
      storedName: att.storedName,
      fileUrl: att.fileUrl,
      mimeType: att.mimeType,
      fileSize: att.fileSize,
      uploadedById: att.uploadedById,
      uploadedBy: att.uploadedBy,
      createdAt: att.createdAt.toISOString(),
    })),
    commentCount: task._count.comments,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
  };
}

export interface TaskPermissions {
  canView: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canUpdateStatus: boolean;
  canReassign: boolean;
  canUploadAttachment: boolean;
  canMove: boolean;
  canComment: boolean;
}

/** Task as returned to a specific viewer (permissions computed, private data masked). */
export interface TaskView {
  id: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  position: number;
  assignedToId: number;
  createdById: number | null;
  projectId: number | null;
  assignedTo: UserSummary;
  createdBy: UserSummary | null;
  project: TaskProjectRef | null;
  attachments: TaskAttachmentDTO[];
  commentCount: number;
  createdAt: string;
  updatedAt: string;
  isMasked: boolean;
  permissions: TaskPermissions;
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export interface ProjectListItem {
  id: number;
  name: string;
  description: string | null;
  status: ProjectStatus;
  createdById: number;
  createdBy: UserSummary;
  memberCount: number;
  taskCount: number;
  doneTaskCount: number;
  myRole: ProjectMemberRole | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectMemberDTO {
  id: number;
  userId: number;
  role: ProjectMemberRole;
  addedAt: string;
  user: UserSummary;
}

export interface ProjectPermissions {
  canEdit: boolean;
  canDelete: boolean;
  canManageMembers: boolean;
  canCreateTasks: boolean;
}

export interface ProjectDetail extends ProjectListItem {
  members: ProjectMemberDTO[];
  permissions: ProjectPermissions;
}

// ---------------------------------------------------------------------------
// Comments & activity
// ---------------------------------------------------------------------------

export interface CommentDTO {
  id: number;
  taskId: number;
  content: string;
  createdAt: string;
  user: UserSummary;
  canDelete: boolean;
}

export interface ActivityDTO {
  id: number;
  action: string;
  entityType: string;
  entityId: number;
  projectId: number | null;
  metadata: Prisma.JsonValue | null;
  createdAt: string;
  user: UserSummary | null;
}
