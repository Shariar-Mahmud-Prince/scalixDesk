import { cert, deleteApp, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getMessaging, type SendResponse } from 'firebase-admin/messaging';
import type { NotificationType, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { getRawFirebaseServiceAccountJson } from './daily-settings.service';

export type PushChannelId = 'scalix_reminders_v3' | 'scalix_tasks_v3' | 'scalix_updates_v3';

export interface PushPayload {
  type: NotificationType;
  title: string;
  body: string;
  channelId: PushChannelId;
  data?: Record<string, string | number | boolean | null | undefined>;
  /** Set false if you only want FCM without persisting an in-app Notification row. */
  persistInApp?: boolean;
}

const FIREBASE_APP_NAME = 'scalixdesk-fcm';
const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

class PushService {
  private app: App | null = null;
  private loadedFingerprint: string | null = null;

  private async ensureApp(): Promise<App | null> {
    const rawJson = await getRawFirebaseServiceAccountJson();
    if (!rawJson) {
      await this.resetApp();
      return null;
    }

    if (this.app && this.loadedFingerprint === rawJson) {
      return this.app;
    }

    await this.resetApp();
    try {
      const parsed = JSON.parse(rawJson) as ServiceAccount;
      this.app = initializeApp({ credential: cert(parsed) }, FIREBASE_APP_NAME);
      this.loadedFingerprint = rawJson;
      logger.info('Firebase Admin initialized for FCM push notifications');
      return this.app;
    } catch (err) {
      logger.error('Failed to initialize Firebase Admin SDK', { message: (err as Error).message });
      return null;
    }
  }

  async reload(): Promise<boolean> {
    await this.resetApp();
    const app = await this.ensureApp();
    return Boolean(app);
  }

  private async resetApp(): Promise<void> {
    if (this.app) {
      try {
        await deleteApp(this.app);
      } catch {
        // ignore cleanup error
      }
      this.app = null;
      this.loadedFingerprint = null;
    }
  }

  private stringifyData(data?: Record<string, string | number | boolean | null | undefined>): Record<string, string> {
    const out: Record<string, string> = {};
    if (!data) return out;
    for (const [k, v] of Object.entries(data)) {
      if (v !== null && v !== undefined) out[k] = String(v);
    }
    return out;
  }

  /**
   * Sends a high-priority FCM push notification to all registered devices of a user,
   * automatically prunes expired/unregistered tokens, AND persists an in-app Notification.
   */
  async sendToUser(userId: number, payload: PushPayload): Promise<{ sent: number; failed: number; pruned: number }> {
    if (payload.persistInApp !== false) {
      try {
        await prisma.notification.create({
          data: {
            userId,
            type: payload.type,
            title: payload.title.slice(0, 200),
            body: payload.body,
            data: (payload.data ?? undefined) as Prisma.InputJsonValue | undefined,
          },
        });
      } catch (err) {
        logger.warn('Failed to persist in-app notification', { userId, message: (err as Error).message });
      }
    }

    const app = await this.ensureApp();
    if (!app) return { sent: 0, failed: 0, pruned: 0 };

    const deviceRows = await prisma.deviceToken.findMany({
      where: { userId },
      select: { id: true, token: true },
    });
    if (deviceRows.length === 0) return { sent: 0, failed: 0, pruned: 0 };

    const tokens = deviceRows.map((d) => d.token);
    const stringData = this.stringifyData({ ...payload.data, channelId: payload.channelId, type: payload.type });

    try {
      const response = await getMessaging(app).sendEachForMulticast({
        tokens,
        notification: {
          title: payload.title,
          body: payload.body,
        },
        data: stringData,
        android: {
          priority: 'high',
          notification: {
            channelId: payload.channelId,
            sound: 'default',
            defaultSound: true,
            defaultVibrateTimings: true,
            priority: 'max',
            visibility: 'public',
          },
        },
        apns: {
          headers: { 'apns-priority': '10' },
          payload: { aps: { sound: 'default', badge: 1 } },
        },
      });

      const invalidTokens: string[] = [];
      response.responses.forEach((res: SendResponse, idx: number) => {
        if (!res.success && res.error?.code && INVALID_TOKEN_CODES.has(res.error.code)) {
          invalidTokens.push(tokens[idx]);
        }
      });

      if (invalidTokens.length > 0) {
        await prisma.deviceToken.deleteMany({ where: { token: { in: invalidTokens } } });
        logger.info('Pruned invalid FCM device tokens', { count: invalidTokens.length, userId });
      }

      return { sent: response.successCount, failed: response.failureCount, pruned: invalidTokens.length };
    } catch (err) {
      logger.warn('FCM multicast send failed', { userId, message: (err as Error).message });
      return { sent: 0, failed: tokens.length, pruned: 0 };
    }
  }

  /** Fire-and-forget helper so push notifications never block HTTP responses. */
  notifyUserAsync(userId: number, payload: PushPayload): void {
    this.sendToUser(userId, payload).catch((err) => {
      logger.warn('Async push dispatch failed', { userId, message: (err as Error).message });
    });
  }

  async notifyUsersAsync(userIds: number[], payload: PushPayload): Promise<void> {
    const unique = [...new Set(userIds)];
    await Promise.all(unique.map((id) => this.sendToUser(id, payload).catch(() => undefined)));
  }

  /** Admin-only test push to verify Firebase credentials and mobile notification tray. */
  async sendTestPush(adminUserId: number): Promise<{ sent: number; failed: number; deviceCount: number }> {
    const app = await this.ensureApp();
    if (!app) {
      throw new Error('Firebase Service Account JSON is not configured. Upload or paste your JSON credentials first.');
    }
    const deviceCount = await prisma.deviceToken.count({ where: { userId: adminUserId } });
    if (deviceCount === 0) {
      throw new Error('No mobile or web device tokens are registered for your Admin account yet.');
    }
    const result = await this.sendToUser(adminUserId, {
      type: 'DAILY_REMINDER',
      title: 'ScalixDesk Test Push',
      body: 'High-priority FCM push notifications are working on this device!',
      channelId: 'scalix_reminders_v3',
      data: { route: '/daily-updates' },
    });
    return { sent: result.sent, failed: result.failed, deviceCount };
  }
}

export const pushService = new PushService();
