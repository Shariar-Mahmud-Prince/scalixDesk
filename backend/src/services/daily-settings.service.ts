import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import { decryptSecret, encryptSecret } from '../utils/crypto';
import { cache, CacheKeys, CacheTTL } from './cache.service';
import { invalidate } from './invalidation';
import { logger } from '../lib/logger';

export const DEFAULT_REMINDER_DAYS = [0, 1, 2, 3, 4, 6]; // Sun-Thu & Sat (Fri off in Asia/Dhaka)

export interface DailyUpdateSettingsDTO {
  dailyReminderEnabled: boolean;
  dailyReminderTime: string;
  dailyReminderTimezone: string;
  dailyReminderDays: number[];
  dailyReminderTitle: string;
  dailyReminderBody: string;
  dailyAutoDeleteEnabled: boolean;
  dailyRetentionDays: number;
  hasFirebaseConfig: boolean;
  firebaseProjectId: string | null;
  updatedAt: string;
}

function normalizeDays(raw: unknown): number[] {
  if (!Array.isArray(raw)) return DEFAULT_REMINDER_DAYS;
  const cleaned = [...new Set(raw.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort(
    (a, b) => a - b,
  );
  return cleaned;
}

function extractProjectId(jsonString: string | null): string | null {
  if (!jsonString) return null;
  try {
    const parsed = JSON.parse(jsonString) as { project_id?: string };
    return typeof parsed.project_id === 'string' ? parsed.project_id : null;
  } catch {
    return null;
  }
}

export async function getRawFirebaseServiceAccountJson(): Promise<string | null> {
  const row = await prisma.workspaceSettings.findUnique({
    where: { id: 1 },
    select: { firebaseServiceAccountEncrypted: true },
  });
  if (row?.firebaseServiceAccountEncrypted) {
    try {
      return decryptSecret(row.firebaseServiceAccountEncrypted);
    } catch (err) {
      logger.error('Failed to decrypt Firebase service account JSON', { message: (err as Error).message });
    }
  }
  return env.firebaseServiceAccountJson;
}

export async function getDailyUpdateSettings(): Promise<DailyUpdateSettingsDTO> {
  return cache.getOrSet(CacheKeys.dailySettings(), CacheTTL.dailySettings, async () => {
    let row = await prisma.workspaceSettings.findUnique({ where: { id: 1 } });
    if (!row) {
      row = await prisma.workspaceSettings.create({
        data: { id: 1, workspaceName: 'ScalixDesk', dailyReminderDays: DEFAULT_REMINDER_DAYS },
      });
    }

    let firebaseJson: string | null = null;
    if (row.firebaseServiceAccountEncrypted) {
      try {
        firebaseJson = decryptSecret(row.firebaseServiceAccountEncrypted);
      } catch {
        firebaseJson = null;
      }
    } else if (env.firebaseServiceAccountJson) {
      firebaseJson = env.firebaseServiceAccountJson;
    }

    return {
      dailyReminderEnabled: row.dailyReminderEnabled,
      dailyReminderTime: row.dailyReminderTime,
      dailyReminderTimezone: row.dailyReminderTimezone,
      dailyReminderDays: row.dailyReminderDays ? normalizeDays(row.dailyReminderDays) : DEFAULT_REMINDER_DAYS,
      dailyReminderTitle: row.dailyReminderTitle,
      dailyReminderBody: row.dailyReminderBody,
      dailyAutoDeleteEnabled: row.dailyAutoDeleteEnabled,
      dailyRetentionDays: row.dailyRetentionDays,
      hasFirebaseConfig: Boolean(firebaseJson),
      firebaseProjectId: extractProjectId(firebaseJson),
      updatedAt: row.updatedAt.toISOString(),
    };
  });
}

export async function updateDailyUpdateSettings(patch: {
  dailyReminderEnabled?: boolean;
  dailyReminderTime?: string;
  dailyReminderTimezone?: string;
  dailyReminderDays?: number[];
  dailyReminderTitle?: string;
  dailyReminderBody?: string;
  dailyAutoDeleteEnabled?: boolean;
  dailyRetentionDays?: number;
  firebaseServiceAccountJson?: string | null;
}): Promise<{ settings: DailyUpdateSettingsDTO; firebaseChanged: boolean }> {
  let firebaseChanged = false;
  let encryptedFirebase: string | null | undefined = undefined;

  if (patch.firebaseServiceAccountJson !== undefined) {
    if (patch.firebaseServiceAccountJson === null || patch.firebaseServiceAccountJson.trim() === '') {
      encryptedFirebase = null;
      firebaseChanged = true;
    } else {
      // Validate valid Firebase service account JSON before encrypting
      const parsed = JSON.parse(patch.firebaseServiceAccountJson) as Record<string, unknown>;
      if (!parsed.project_id || !parsed.private_key || !parsed.client_email) {
        throw new Error('Firebase Service Account JSON must contain project_id, client_email, and private_key.');
      }
      encryptedFirebase = encryptSecret(patch.firebaseServiceAccountJson.trim());
      firebaseChanged = true;
    }
  }

  await prisma.workspaceSettings.upsert({
    where: { id: 1 },
    update: {
      ...(patch.dailyReminderEnabled !== undefined ? { dailyReminderEnabled: patch.dailyReminderEnabled } : {}),
      ...(patch.dailyReminderTime !== undefined ? { dailyReminderTime: patch.dailyReminderTime } : {}),
      ...(patch.dailyReminderTimezone !== undefined ? { dailyReminderTimezone: patch.dailyReminderTimezone } : {}),
      ...(patch.dailyReminderDays !== undefined ? { dailyReminderDays: normalizeDays(patch.dailyReminderDays) } : {}),
      ...(patch.dailyReminderTitle !== undefined ? { dailyReminderTitle: patch.dailyReminderTitle } : {}),
      ...(patch.dailyReminderBody !== undefined ? { dailyReminderBody: patch.dailyReminderBody } : {}),
      ...(patch.dailyAutoDeleteEnabled !== undefined ? { dailyAutoDeleteEnabled: patch.dailyAutoDeleteEnabled } : {}),
      ...(patch.dailyRetentionDays !== undefined ? { dailyRetentionDays: patch.dailyRetentionDays } : {}),
      ...(encryptedFirebase !== undefined ? { firebaseServiceAccountEncrypted: encryptedFirebase } : {}),
    },
    create: {
      id: 1,
      workspaceName: 'ScalixDesk',
      dailyReminderEnabled: patch.dailyReminderEnabled ?? true,
      dailyReminderTime: patch.dailyReminderTime ?? '20:00',
      dailyReminderTimezone: patch.dailyReminderTimezone ?? 'Asia/Dhaka',
      dailyReminderDays: patch.dailyReminderDays ? normalizeDays(patch.dailyReminderDays) : DEFAULT_REMINDER_DAYS,
      dailyReminderTitle: patch.dailyReminderTitle ?? 'Daily Work Update Reminder',
      dailyReminderBody:
        patch.dailyReminderBody ?? "You haven't submitted today's work update yet. Tap to send it now.",
      dailyAutoDeleteEnabled: patch.dailyAutoDeleteEnabled ?? true,
      dailyRetentionDays: patch.dailyRetentionDays ?? 30,
      firebaseServiceAccountEncrypted: encryptedFirebase ?? null,
    },
  });

  await invalidate.dailySettings();
  return { settings: await getDailyUpdateSettings(), firebaseChanged };
}
