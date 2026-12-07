import { describe, expect, it } from 'vitest';
import { getWorkspaceNow, isValidTimeZone } from './timezone';

describe('timezone utilities', () => {
  it('validates real IANA timezones and rejects bogus ones', () => {
    expect(isValidTimeZone('Asia/Dhaka')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('America/New_York')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus_Mons')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
  });

  it('computes accurate workDate, hhmm, and dayOfWeek in Asia/Dhaka (UTC+6)', () => {
    // 2026-12-07 12:30 UTC is 2026-12-07 18:30 in Asia/Dhaka (Monday = 1)
    const utcDate = new Date('2026-12-07T12:30:00.000Z');
    const dhaka = getWorkspaceNow('Asia/Dhaka', utcDate);
    expect(dhaka.workDate).toBe('2026-12-07');
    expect(dhaka.hhmm).toBe('18:30');
    expect(dhaka.dayOfWeek).toBe(1);
  });

  it('rolls over workDate correctly across midnight boundary', () => {
    // 2026-12-07 20:15 UTC is 2026-12-08 02:15 in Asia/Dhaka (Tuesday = 2)
    const utcDate = new Date('2026-12-07T20:15:00.000Z');
    const dhaka = getWorkspaceNow('Asia/Dhaka', utcDate);
    expect(dhaka.workDate).toBe('2026-12-08');
    expect(dhaka.hhmm).toBe('02:15');
    expect(dhaka.dayOfWeek).toBe(2);
  });

  it('falls back to UTC when an invalid timezone is passed', () => {
    const utcDate = new Date('2026-12-07T09:05:00.000Z');
    const result = getWorkspaceNow('Invalid/Zone', utcDate);
    expect(result.workDate).toBe('2026-12-07');
    expect(result.hhmm).toBe('09:05');
  });
});
