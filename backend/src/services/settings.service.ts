import { prisma } from '../lib/prisma';
import { cache, CacheKeys, CacheTTL } from './cache.service';
import { invalidate } from './invalidation';

export interface SystemSettings {
  /** When true the assignee may change status/column of their own tasks. Default: false (strict Admin-only). */
  allowAssigneeStatusUpdate: boolean;
}

const SETTING_KEYS = {
  allowAssigneeStatusUpdate: 'allow_assignee_status_update',
} as const;

const DEFAULTS: SystemSettings = {
  allowAssigneeStatusUpdate: false,
};

export async function getSettings(): Promise<SystemSettings> {
  return cache.getOrSet<SystemSettings>(CacheKeys.settings(), CacheTTL.settings, async () => {
    const rows = await prisma.systemSetting.findMany();
    const map = new Map(rows.map((row) => [row.key, row.value]));
    return {
      allowAssigneeStatusUpdate: map.has(SETTING_KEYS.allowAssigneeStatusUpdate)
        ? map.get(SETTING_KEYS.allowAssigneeStatusUpdate) === 'true'
        : DEFAULTS.allowAssigneeStatusUpdate,
    };
  });
}

export async function updateSettings(patch: Partial<SystemSettings>): Promise<SystemSettings> {
  const operations = [];
  if (typeof patch.allowAssigneeStatusUpdate === 'boolean') {
    const value = String(patch.allowAssigneeStatusUpdate);
    operations.push(
      prisma.systemSetting.upsert({
        where: { key: SETTING_KEYS.allowAssigneeStatusUpdate },
        update: { value },
        create: { key: SETTING_KEYS.allowAssigneeStatusUpdate, value },
      }),
    );
  }
  if (operations.length > 0) {
    await prisma.$transaction(operations);
    await invalidate.settings();
  }
  return getSettings();
}
