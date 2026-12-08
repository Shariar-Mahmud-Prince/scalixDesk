import { describe, expect, it } from 'vitest';
import { compareTasksDoneFirst, formatActivity, formatHoursLeft, getInitials, isOverdue, partitionDoneTasks, PRIORITY_META, STATUS_META, TASK_STATUSES } from '../lib/format';
import type { ActivityDTO } from '../types';

describe('format helpers', () => {
  it('computes clean user initials', () => {
    expect(getInitials('Maya Video')).toBe('MV');
    expect(getInitials('Admin')).toBe('AD');
    expect(getInitials('  John Paul Jones ')).toBe('JJ');
    expect(getInitials('')).toBe('?');
  });

  it('detects overdue tasks accurately while ignoring DONE tasks', () => {
    expect(isOverdue('2020-01-01', 'PENDING')).toBe(true);
    expect(isOverdue('2020-01-01', 'IN_PROGRESS')).toBe(true);
    expect(isOverdue('2020-01-01', 'DONE')).toBe(false);
    expect(isOverdue('2099-12-31', 'PENDING')).toBe(false);
    expect(isOverdue(null, 'PENDING')).toBe(false);
  });

  it('counts hours left until the end of the due date in Dhaka', () => {
    const noonOnDueDate = Date.parse('2026-12-08T06:00:00.000Z');
    expect(formatHoursLeft('2026-12-08', 'PENDING', noonOnDueDate)).toBe('12h left');
    expect(formatHoursLeft('2026-12-08', 'DONE', noonOnDueDate)).toBeNull();
    const thirtyMinutesLeft = Date.parse('2026-12-08T17:30:00.000Z');
    expect(formatHoursLeft('2026-12-08', 'IN_PROGRESS', thirtyMinutesLeft)).toBe('30m left');
    const twoHoursOver = Date.parse('2026-12-08T20:00:00.000Z');
    expect(formatHoursLeft('2026-12-08', 'PENDING', twoHoursOver)).toBe('2h overdue');
    expect(formatHoursLeft(null, 'PENDING', noonOnDueDate)).toBeNull();
  });

  it('places done tasks ahead of open tasks', () => {
    const ordered = [
      { id: 2, status: 'PENDING' as const, position: 0 },
      { id: 1, status: 'DONE' as const, position: 5 },
      { id: 3, status: 'IN_PROGRESS' as const, position: 1 },
      { id: 4, status: 'DONE' as const, position: 2 },
    ].sort(compareTasksDoneFirst);
    expect(ordered.map((task) => task.id)).toEqual([4, 1, 2, 3]);
    const split = partitionDoneTasks(ordered);
    expect(split.done.map((task) => task.id)).toEqual([4, 1]);
    expect(split.open.map((task) => task.id)).toEqual([2, 3]);
  });

  it('defines all four task statuses and ordered priorities', () => {
    expect(TASK_STATUSES).toEqual(['PENDING', 'IN_PROGRESS', 'IN_REVIEW', 'DONE']);
    for (const s of TASK_STATUSES) {
      expect(STATUS_META[s].label).toBeTruthy();
    }
    expect(PRIORITY_META.URGENT.order).toBeGreaterThan(PRIORITY_META.HIGH.order);
    expect(PRIORITY_META.HIGH.order).toBeGreaterThan(PRIORITY_META.MEDIUM.order);
    expect(PRIORITY_META.MEDIUM.order).toBeGreaterThan(PRIORITY_META.LOW.order);
  });

  it('formats readable activity log messages', () => {
    const base: ActivityDTO = {
      id: 1,
      action: 'task.created',
      entityType: 'TASK',
      entityId: 10,
      projectId: null,
      metadata: { title: 'Edit Reel', assignedToName: 'Leo' },
      createdAt: new Date().toISOString(),
      user: null,
    };
    expect(formatActivity(base)).toBe('created task "Edit Reel" for Leo');
    expect(formatActivity({ ...base, action: 'task.moved', metadata: { title: 'Edit Reel', toStatus: 'IN_REVIEW' } })).toBe(
      'changed status of "Edit Reel" to In Review',
    );
    expect(formatActivity({ ...base, action: 'project.member_added', metadata: { name: 'Launch', memberName: 'Leo' } })).toBe(
      'added Leo to "Launch"',
    );
  });
});
