import { describe, expect, it } from 'vitest';
import {
  createDailyUpdateSchema,
  registerDeviceSchema,
  unregisterDeviceSchema,
  updateDailyUpdateSettingsSchema,
  workLogSchema,
} from './schemas';

describe('Daily Updates & Push Notification Zod Schemas', () => {
  it('accepts valid daily update message and rejects empty whitespace', () => {
    expect(createDailyUpdateSchema.safeParse({ message: 'Completed API integration' }).success).toBe(true);
    expect(createDailyUpdateSchema.safeParse({ message: '   ' }).success).toBe(false);
  });

  it('validates device token registration and unregistration', () => {
    const ok = registerDeviceSchema.safeParse({
      token: 'fcm_device_token_1234567890_abcdef',
      platform: 'ANDROID',
      deviceName: 'Pixel 9 Pro',
    });
    expect(ok.success).toBe(true);

    expect(registerDeviceSchema.safeParse({ token: 'short' }).success).toBe(false);
    expect(unregisterDeviceSchema.safeParse({ token: 'fcm_device_token_1234567890_abcdef' }).success).toBe(true);
  });

  it('validates daily update reminder and auto-cleanup settings', () => {
    const valid = updateDailyUpdateSettingsSchema.safeParse({
      dailyReminderEnabled: true,
      dailyReminderTime: '18:30',
      dailyReminderTimezone: 'Asia/Dhaka',
      dailyReminderDays: [0, 1, 2, 3, 4],
      dailyReminderTitle: 'Daily Work Update Reminder',
      dailyReminderBody: 'Submit your update before EOD.',
      dailyAutoDeleteEnabled: true,
      dailyRetentionDays: 30,
    });
    expect(valid.success).toBe(true);

    // Rejects invalid 24h time
    expect(updateDailyUpdateSettingsSchema.safeParse({ dailyReminderTime: '25:00' }).success).toBe(false);
    // Rejects invalid timezone
    expect(updateDailyUpdateSettingsSchema.safeParse({ dailyReminderTimezone: 'Not/A_Zone' }).success).toBe(false);
    // Rejects out-of-range retention days
    expect(updateDailyUpdateSettingsSchema.safeParse({ dailyRetentionDays: 0 }).success).toBe(false);
    expect(updateDailyUpdateSettingsSchema.safeParse({ dailyRetentionDays: 500 }).success).toBe(false);
  });

  it('accepts a structured work log and rejects bad hours, links, and a missing product', () => {
    const ok = workLogSchema.safeParse({
      workDate: '2026-12-14',
      taskTitle: 'Checkout bugfix',
      hours: 1.5,
      projectId: 4,
      notes: 'Fixed the tax rounding case',
      videoUrl: 'https://www.loom.com/share/abc',
      taskUrl: 'https://github.com/scalix/desk/issues/12',
    });
    expect(ok.success).toBe(true);

    const customProduct = workLogSchema.safeParse({
      workDate: '2026-12-14',
      taskTitle: 'Client call',
      hours: 0.25,
      productName: 'Acme retainers',
      videoUrl: '',
      taskUrl: null,
    });
    expect(customProduct.success).toBe(true);
    if (customProduct.success) {
      expect(customProduct.data.videoUrl).toBeNull();
    }

    expect(
      workLogSchema.safeParse({ workDate: '2026-12-14', taskTitle: 'X', hours: 0.3, productName: 'Acme' }).success,
    ).toBe(false);
    expect(
      workLogSchema.safeParse({ workDate: '2026-12-14', taskTitle: 'X', hours: 1, productName: '   ' }).success,
    ).toBe(false);
    expect(
      workLogSchema.safeParse({
        workDate: '2026-12-14',
        taskTitle: 'X',
        hours: 1,
        productName: 'Acme',
        taskUrl: 'not-a-url',
      }).success,
    ).toBe(false);
  });
});
