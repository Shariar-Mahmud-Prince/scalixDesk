import { describe, expect, it } from 'vitest';
import { ProjectMemberRole, ProjectStatus, Role } from '@prisma/client';
import { computeProjectSheetPermissions } from '../services/project-sheet.service';
import { createProjectSheetSchema, SHEET_CONTENT_MAX, updateProjectSheetSchema } from '../validation/schemas';

const admin = { id: 1, role: Role.ADMIN };
const owner = { id: 2, role: Role.USER };
const memberA = { id: 3, role: Role.USER };
const memberB = { id: 4, role: Role.USER };

describe('Project sheet permissions', () => {
  const activeProject = { createdById: owner.id, status: ProjectStatus.ACTIVE };
  const archivedProject = { createdById: owner.id, status: ProjectStatus.ARCHIVED };

  it('allows creator editing and owner/admin renaming while other members can only comment', () => {
    const sheetByA = { createdById: memberA.id };

    expect(computeProjectSheetPermissions(memberA, activeProject, ProjectMemberRole.MEMBER, sheetByA)).toEqual({
      canRename: true,
      canEdit: true,
      canComment: true,
      canDelete: true,
    });

    expect(computeProjectSheetPermissions(memberB, activeProject, ProjectMemberRole.MEMBER, sheetByA)).toEqual({
      canRename: false,
      canEdit: false,
      canComment: true,
      canDelete: false,
    });

    expect(computeProjectSheetPermissions(owner, activeProject, ProjectMemberRole.OWNER, sheetByA)).toEqual({
      canRename: true,
      canEdit: false,
      canComment: true,
      canDelete: false,
    });

    expect(computeProjectSheetPermissions(admin, activeProject, null, sheetByA)).toEqual({
      canRename: true,
      canEdit: false,
      canComment: true,
      canDelete: true,
    });
  });

  it('makes plans read-only and disables commenting on archived projects while admins can still delete', () => {
    const sheetByA = { createdById: memberA.id };

    expect(computeProjectSheetPermissions(memberA, archivedProject, ProjectMemberRole.MEMBER, sheetByA)).toEqual({
      canRename: false,
      canEdit: false,
      canComment: false,
      canDelete: false,
    });

    expect(computeProjectSheetPermissions(admin, archivedProject, null, sheetByA)).toEqual({
      canRename: false,
      canEdit: false,
      canComment: false,
      canDelete: true,
    });
  });
});

describe('Project sheet validation schemas', () => {
  it('applies defaults on createProjectSheetSchema', () => {
    const parsed = createProjectSheetSchema.parse({});
    expect(parsed).toEqual({
      title: 'Untitled Sheet',
      icon: '📄',
      content: '',
      isPinned: false,
    });
  });

  it('rejects empty update payloads and oversized content', () => {
    expect(updateProjectSheetSchema.safeParse({}).success).toBe(false);
    expect(updateProjectSheetSchema.safeParse({ title: 'Q1 Roadmap', expectedVersion: 1 }).success).toBe(true);
    expect(updateProjectSheetSchema.safeParse({ title: 'Q1 Roadmap', expectedVersion: 0 }).success).toBe(false);
    expect(createProjectSheetSchema.safeParse({ content: 'a'.repeat(SHEET_CONTENT_MAX + 1) }).success).toBe(false);
  });
});
