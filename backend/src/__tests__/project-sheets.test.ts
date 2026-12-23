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

  it('allows any project member to edit sheets, and allows creator/owner/admin to delete', () => {
    const sheetByA = { createdById: memberA.id };

    expect(computeProjectSheetPermissions(memberA, activeProject, ProjectMemberRole.MEMBER, sheetByA)).toEqual({
      canEdit: true,
      canDelete: true,
    });

    expect(computeProjectSheetPermissions(memberB, activeProject, ProjectMemberRole.MEMBER, sheetByA)).toEqual({
      canEdit: true,
      canDelete: false,
    });

    expect(computeProjectSheetPermissions(owner, activeProject, ProjectMemberRole.OWNER, sheetByA)).toEqual({
      canEdit: true,
      canDelete: true,
    });

    expect(computeProjectSheetPermissions(admin, activeProject, null, sheetByA)).toEqual({
      canEdit: true,
      canDelete: true,
    });
  });

  it('makes sheets read-only on archived projects while still allowing admins to delete', () => {
    const sheetByA = { createdById: memberA.id };

    expect(computeProjectSheetPermissions(memberA, archivedProject, ProjectMemberRole.MEMBER, sheetByA)).toEqual({
      canEdit: false,
      canDelete: false,
    });

    expect(computeProjectSheetPermissions(owner, archivedProject, ProjectMemberRole.OWNER, sheetByA)).toEqual({
      canEdit: false,
      canDelete: false,
    });

    expect(computeProjectSheetPermissions(admin, archivedProject, null, sheetByA)).toEqual({
      canEdit: false,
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
    expect(updateProjectSheetSchema.safeParse({ title: 'Q1 Roadmap' }).success).toBe(true);
    expect(createProjectSheetSchema.safeParse({ content: 'a'.repeat(SHEET_CONTENT_MAX + 1) }).success).toBe(false);
  });
});
