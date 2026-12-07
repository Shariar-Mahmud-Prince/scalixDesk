import { describe, expect, it } from 'vitest';
import {
  createDailyUpdateSchema,
  registerDeviceSchema,
  unregisterDeviceSchema,
  updateDailyUpdateSettingsSchema,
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
});
