import { describe, expect, it } from 'vitest';
import {
  bulkCreateTaskSchema,
  createProjectSchema,
  createTaskSchema,
  createUserSchema,
  loginSchema,
  updateTaskSchema,
} from '../validation/schemas';

describe('Zod request validation schemas', () => {
  it('normalizes email casing and whitespace on login', () => {
    const parsed = loginSchema.parse({ email: '  Admin@ScalixDesk.LOCAL  ', password: 'secret' });
    expect(parsed.email).toBe('admin@scalixdesk.local');
  });

  it('enforces password strength when creating users', () => {
    const weak = createUserSchema.safeParse({
      name: 'Alex',
      email: 'alex@example.com',
      password: 'onlyletters',
    });
    expect(weak.success).toBe(false);

    const strong = createUserSchema.safeParse({
      name: 'Alex Rivera',
      email: 'ALEX@example.com',
      password: 'Password123',
      department: 'Creative',
      designation: 'Video Editor',
    });
    expect(strong.success).toBe(true);
    if (strong.success) {
      expect(strong.data.email).toBe('alex@example.com');
      expect(strong.data.role).toBe('USER');
    }
  });

  it('parses YYYY-MM-DD due dates to UTC midnight and rejects empty task updates', () => {
    const created = createTaskSchema.parse({
      title: '  Render Intro  ',
      assignedToId: 2,
      dueDate: '2026-12-31',
    });
    expect(created.title).toBe('Render Intro');
    expect(created.dueDate?.toISOString()).toBe('2026-12-31T00:00:00.000Z');
    expect(created.status).toBe('PENDING');
    expect(created.priority).toBe('MEDIUM');

    expect(updateTaskSchema.safeParse({}).success).toBe(false);
    expect(updateTaskSchema.safeParse({ title: 'Updated' }).success).toBe(true);
  });

  it('validates private project creation and bulk assignment schemas', () => {
    const proj = createProjectSchema.parse({ name: 'Q4 Launch', memberIds: [2, 3] });
    expect(proj.status).toBe('ACTIVE');
    expect(proj.memberIds).toEqual([2, 3]);

    expect(bulkCreateTaskSchema.safeParse({ title: 'Sync', assigneeIds: [] }).success).toBe(false);
    expect(bulkCreateTaskSchema.safeParse({ title: 'Sync', assigneeIds: [1, 2] }).success).toBe(true);
  });
});
