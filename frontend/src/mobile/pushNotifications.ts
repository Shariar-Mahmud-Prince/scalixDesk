import { create } from 'zustand';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Preferences } from '@capacitor/preferences';
import { Haptics, NotificationType as HapticNotificationType } from '@capacitor/haptics';
import { notificationsApi } from '../api/client';
import { useAuthStore } from '../store/auth.store';
import type { PersistedNotificationDTO } from '../types';

export type PushRegistrationState =
  | 'idle'
  | 'registered'
  | 'not_registered'
  | 'permission_denied'
  | 'error';

interface PushStatusStore {
  status: PushRegistrationState;
  fcmToken: string | null;
  lastError: string | null;
  lastRegisteredAt: string | null;
  setStatus: (patch: Partial<Omit<PushStatusStore, 'setStatus'>>) => void;
  reset: () => void;
}

export const usePushStatusStore = create<PushStatusStore>((set) => ({
  status: 'not_registered',
  fcmToken: null,
  lastError: null,
  lastRegisteredAt: null,
  setStatus: (patch) => set((state) => ({ ...state, ...patch })),
  reset: () =>
    set({
      status: 'not_registered',
      fcmToken: null,
      lastError: null,
      lastRegisteredAt: null,
    }),
}));

const HAS_GOOGLE_SERVICES =
  typeof __HAS_GOOGLE_SERVICES__ !== 'undefined' ? __HAS_GOOGLE_SERVICES__ : false;

const LEGACY_CHANNELS = [
  'scalix_tasks',
  'scalix_reminders',
  'scalix_updates',
  'scalix_tasks_v2',
  'scalix_reminders_v2',
  'scalix_updates_v2',
] as const;

// Note: Intentionally omit `sound` so Android uses the real system default notification sound
// instead of looking up a nonexistent `res/raw/default` resource.
const V3_CHANNELS = [
  {
    id: 'scalix_tasks_v3',
    name: 'Task Assignments & Updates',
    description: 'Task assignments, status changes, and comments with sound',
    importance: 5 as const,
    visibility: 1 as const,
    vibration: true,
    lights: true,
  },
  {
    id: 'scalix_reminders_v3',
    name: 'Daily Update Reminders',
    description: 'High-priority reminders for daily work updates',
    importance: 5 as const,
    visibility: 1 as const,
    vibration: true,
    lights: true,
  },
  {
    id: 'scalix_updates_v3',
    name: 'Daily Work Updates',
    description: 'Daily work update submissions and replies',
    importance: 5 as const,
    visibility: 1 as const,
    vibration: true,
    lights: true,
  },
];

let channelsConfigured = false;

// In-memory cursor cache & FCM deduplication window
const cursorCache = new Map<number, number>();
const recentFcmFingerprints = new Map<string, number>();
let syncInFlight = false;

function cursorStorageKey(userId: number): string {
  return `scalix_last_seen_notif_${userId}`;
}

function makeFingerprint(title: string, body: string): string {
  return `${title.trim()}|${body.trim()}`;
}

function recordFcmFingerprint(title: string, body: string): void {
  const now = Date.now();
  recentFcmFingerprints.set(makeFingerprint(title, body), now);
  for (const [key, ts] of recentFcmFingerprints.entries()) {
    if (now - ts > 90_000) recentFcmFingerprints.delete(key);
  }
}

function wasRecentlyShownViaFcm(title: string, body: string): boolean {
  const ts = recentFcmFingerprints.get(makeFingerprint(title, body));
  if (!ts) return false;
  if (Date.now() - ts > 90_000) {
    recentFcmFingerprints.delete(makeFingerprint(title, body));
    return false;
  }
  return true;
}

export function normalizeChannelId(raw?: string, type?: string): string {
  if (raw === 'scalix_reminders_v3' || raw === 'scalix_reminders_v2' || raw === 'scalix_reminders') {
    return 'scalix_reminders_v3';
  }
  if (raw === 'scalix_updates_v3' || raw === 'scalix_updates_v2' || raw === 'scalix_updates') {
    return 'scalix_updates_v3';
  }
  if (type === 'DAILY_REMINDER') return 'scalix_reminders_v3';
  if (type === 'DAILY_UPDATE') return 'scalix_updates_v3';
  return 'scalix_tasks_v3';
}

export async function ensureNotificationChannels(force = false): Promise<void> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
  if (channelsConfigured && !force) return;
  channelsConfigured = true;

  for (const legacyId of LEGACY_CHANNELS) {
    await PushNotifications.deleteChannel({ id: legacyId }).catch(() => {});
    await LocalNotifications.deleteChannel({ id: legacyId }).catch(() => {});
  }

  for (const ch of V3_CHANNELS) {
    try {
      await LocalNotifications.createChannel(ch);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[ScalixPush] LocalNotifications.createChannel failed', ch.id, err);
    }
    try {
      await PushNotifications.createChannel(ch);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[ScalixPush] PushNotifications.createChannel failed', ch.id, err);
    }
  }
  // eslint-disable-next-line no-console
  console.info('[ScalixPush] Android v3 notification channels configured');
}

export interface NotificationNavCallbacks {
  onOpenTask: (taskId: number) => void;
  onNavigate: (route: string) => void;
  onNotificationRead?: () => void;
}

function handleNotificationTap(data: Record<string, unknown>, callbacks: NotificationNavCallbacks): void {
  const rawNotifId = data.notificationId;
  if (rawNotifId !== undefined && rawNotifId !== null && Number.isInteger(Number(rawNotifId)) && Number(rawNotifId) > 0) {
    void notificationsApi
      .markRead(Number(rawNotifId))
      .then(() => callbacks.onNotificationRead?.())
      .catch(() => {});
  }

  const rawTaskId = data.taskId;
  if (rawTaskId !== undefined && rawTaskId !== null && Number.isInteger(Number(rawTaskId)) && Number(rawTaskId) > 0) {
    callbacks.onOpenTask(Number(rawTaskId));
    return;
  }

  const route = typeof data.route === 'string' && data.route.trim() ? data.route.trim() : undefined;
  if (route) {
    callbacks.onNavigate(route);
    return;
  }

  callbacks.onNavigate('/notifications');
}

export function handleNotificationTapData(
  data: Record<string, unknown>,
  callbacks: NotificationNavCallbacks,
): void {
  handleNotificationTap(data, callbacks);
}

export async function consumePendingNativeNotificationTap(
  callbacks: NotificationNavCallbacks,
): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const res = await Preferences.get({ key: 'scalix_pending_notif_tap' });
    if (!res.value) return;
    await Preferences.remove({ key: 'scalix_pending_notif_tap' });
    const parsed = JSON.parse(res.value) as Record<string, unknown>;
    handleNotificationTap(parsed, callbacks);
  } catch {
    // ignore malformed pending tap
  }
}

/**
 * Bridges newly arrived server notifications (Daily Updates, Replies, Reminders, Task alerts)
 * directly into the Android/iOS system notification drawer via LocalNotifications.
 * Works immediately even when Firebase FCM (`google-services.json`) is not bundled,
 * and stays in sync with the native Android background poller via SharedPreferences cursor.
 */
export async function syncNotificationsToNativeDrawer(
  notifications: PersistedNotificationDTO[],
  userId: number,
): Promise<void> {
  if (!Capacitor.isNativePlatform() || !userId || notifications.length === 0) return;
  if (syncInFlight) return;
  syncInFlight = true;

  try {
    await ensureNotificationChannels();

    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') return;

    // Always read Preferences so we stay in sync with native Java background poller
    const memCursor = cursorCache.get(userId);
    let storedCursor: number | undefined;
    const stored = await Preferences.get({ key: cursorStorageKey(userId) });
    if (stored.value && Number.isInteger(Number(stored.value))) {
      storedCursor = Number(stored.value);
    }
    const lastSeenId =
      memCursor !== undefined && storedCursor !== undefined
        ? Math.max(memCursor, storedCursor)
        : (storedCursor ?? memCursor);

    const maxId = notifications.reduce((max, n) => (n.id > max ? n.id : max), 0);

    // First time on this device for this user: baseline to avoid re-blasting historical alerts,
    // but still surface any brand-new unread alert created within the last 90 seconds.
    if (lastSeenId === undefined) {
      const recentCutoff = Date.now() - 90_000;
      const veryRecentUnread = notifications
        .filter((n) => !n.isRead && new Date(n.createdAt).getTime() >= recentCutoff)
        .sort((a, b) => a.id - b.id)
        .slice(-5);

      cursorCache.set(userId, maxId);
      await Preferences.set({ key: cursorStorageKey(userId), value: String(maxId) }).catch(() => {});

      if (veryRecentUnread.length > 0) {
        await dispatchDrawerBatch(veryRecentUnread);
      }
      return;
    }

    const freshUnread = notifications
      .filter((n) => !n.isRead && n.id > lastSeenId && !wasRecentlyShownViaFcm(n.title, n.body))
      .sort((a, b) => a.id - b.id)
      .slice(-8);

    if (maxId > lastSeenId) {
      cursorCache.set(userId, maxId);
      await Preferences.set({ key: cursorStorageKey(userId), value: String(maxId) }).catch(() => {});
    }

    if (freshUnread.length > 0) {
      await dispatchDrawerBatch(freshUnread);
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[ScalixPush] Native drawer sync failed:', err);
  } finally {
    syncInFlight = false;
  }
}

async function dispatchDrawerBatch(items: PersistedNotificationDTO[]): Promise<void> {
  const scheduled = items.map((n) => ({
    id: Math.max(1, n.id % 2_000_000_000),
    title: n.title,
    body: n.body,
    largeBody: n.body,
    channelId: normalizeChannelId(n.data?.channelId, n.type),
    smallIcon: 'ic_stat_scalix',
    autoCancel: true,
    extra: {
      ...(n.data ?? {}),
      notificationId: n.id,
      type: n.type,
    },
  }));

  await LocalNotifications.schedule({ notifications: scheduled });
  await Haptics.notification({ type: HapticNotificationType.Success }).catch(() => {});
}

export async function registerDeviceTokenWithBackend(token: string): Promise<boolean> {
  const accessToken = useAuthStore.getState().accessToken;
  if (!accessToken) {
    // eslint-disable-next-line no-console
    console.warn('[ScalixPush] Skipping backend device registration: no accessToken yet');
    return false;
  }
  try {
    await notificationsApi.registerDevice({
      token,
      platform: Capacitor.getPlatform() === 'ios' ? 'IOS' : 'ANDROID',
      deviceName: `${Capacitor.getPlatform().toUpperCase()} App`,
    });
    usePushStatusStore.getState().setStatus({
      status: 'registered',
      fcmToken: token,
      lastError: null,
      lastRegisteredAt: new Date().toISOString(),
    });
    // eslint-disable-next-line no-console
    console.info('[ScalixPush] Device FCM token registered with backend');
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to register device token';
    usePushStatusStore.getState().setStatus({
      status: 'error',
      lastError: message,
    });
    // eslint-disable-next-line no-console
    console.error('[ScalixPush] Backend device registration failed:', message);
    return false;
  }
}

export async function cleanupNativePushOnLogout(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const fcmToken = usePushStatusStore.getState().fcmToken;
  if (fcmToken) {
    await notificationsApi.unregisterDevice(fcmToken).catch(() => {});
  }
  usePushStatusStore.getState().reset();
  cursorCache.clear();
  recentFcmFingerprints.clear();
  await LocalNotifications.removeAllDeliveredNotifications().catch(() => {});
}

export async function setupNativePushNotifications(
  callbacks: NotificationNavCallbacks,
): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    return () => {};
  }

  let active = true;
  const handles: Array<Promise<{ remove: () => Promise<void> }>> = [];

  try {
    await ensureNotificationChannels();

    // Request LocalNotifications permission first (triggers Android 13+ POST_NOTIFICATIONS runtime dialog)
    let localPerm = await LocalNotifications.checkPermissions();
    if (localPerm.display !== 'granted') {
      localPerm = await LocalNotifications.requestPermissions();
    }

    // Request PushNotifications permission
    let pushPerm = await PushNotifications.checkPermissions();
    if (pushPerm.receive !== 'granted') {
      pushPerm = await PushNotifications.requestPermissions();
    }

    // eslint-disable-next-line no-console
    console.info('[ScalixPush] Permissions:', {
      push: pushPerm.receive,
      local: localPerm.display,
    });

    if (pushPerm.receive === 'denied' && localPerm.display === 'denied') {
      usePushStatusStore.getState().setStatus({
        status: 'permission_denied',
        lastError: 'Notification permission was denied in Android settings.',
      });
      return () => {};
    }

    // Handle tapping a local notification (drawer sync, foreground-bridged push, or local test)
    handles.push(
      LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
        const extra = (action.notification.extra ?? {}) as Record<string, unknown>;
        handleNotificationTap(extra, callbacks);
      }),
    );

    if (pushPerm.receive === 'granted' && active) {
      if (Capacitor.getPlatform() === 'android' && !HAS_GOOGLE_SERVICES) {
        // Calling PushNotifications.register() without google-services.json throws an uncaught
        // native IllegalStateException (Default FirebaseApp is not initialized) in Android.
        // LocalNotifications drawer sync & v3 channels remain fully active without crashing.
        // eslint-disable-next-line no-console
        console.info('[ScalixPush] Native drawer sync active (google-services.json not bundled for background FCM).');
        usePushStatusStore.getState().setStatus({
          status: 'not_registered',
          lastError: 'Live drawer alerts active (add google-services.json to enable background FCM when app is closed)',
        });
      } else {
        handles.push(
          PushNotifications.addListener('registration', (token) => {
            // eslint-disable-next-line no-console
            console.info('[ScalixPush] FCM token received:', `${token.value.slice(0, 14)}...`);
            void registerDeviceTokenWithBackend(token.value);
          }),
        );

        handles.push(
          PushNotifications.addListener('registrationError', (err) => {
            const message =
              typeof err === 'object' && err && 'error' in err
                ? String((err as { error: unknown }).error)
                : 'FCM registration failed';
            // eslint-disable-next-line no-console
            console.warn('[ScalixPush] FCM registrationError:', message);
            usePushStatusStore.getState().setStatus({
              status: 'not_registered',
              lastError: message,
            });
          }),
        );

        // Foreground push -> schedule local notification on v3 channel so it drops into the Android drawer with sound
        handles.push(
          PushNotifications.addListener('pushNotificationReceived', (notification) => {
            const data = (notification.data ?? {}) as Record<string, string | undefined>;
            const channelId = normalizeChannelId(data.channelId, data.type);
            const title = notification.title || data.title || 'ScalixDesk';
            const body = notification.body || data.body || 'You have a new update.';
            const notifId = Math.floor(Date.now() % 2_000_000_000) || 1;

            recordFcmFingerprint(title, body);

            // eslint-disable-next-line no-console
            console.info('[ScalixPush] Foreground push received -> scheduling drawer alert on', channelId);

            void LocalNotifications.schedule({
              notifications: [
                {
                  id: notifId,
                  title,
                  body,
                  largeBody: body,
                  channelId,
                  smallIcon: 'ic_stat_scalix',
                  autoCancel: true,
                  extra: data,
                },
              ],
            }).catch((err) => {
              // eslint-disable-next-line no-console
              console.warn('[ScalixPush] Foreground LocalNotifications.schedule failed:', err);
            });
          }),
        );

        handles.push(
          PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
            const data = (action.notification.data ?? {}) as Record<string, unknown>;
            handleNotificationTap(data, callbacks);
          }),
        );

        try {
          await PushNotifications.register();
        } catch (err) {
          const message = err instanceof Error ? err.message : 'PushNotifications.register failed';
          // eslint-disable-next-line no-console
          console.warn('[ScalixPush] PushNotifications.register failed:', message);
          usePushStatusStore.getState().setStatus({
            status: 'not_registered',
            lastError: message,
          });
        }
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Notification setup failed';
    // eslint-disable-next-line no-console
    console.warn('[ScalixPush] Setup error:', message);
    usePushStatusStore.getState().setStatus({
      status: 'not_registered',
      lastError: message,
    });
  }

  return () => {
    active = false;
    for (const h of handles) {
      void h.then((handle) => handle.remove()).catch(() => {});
    }
  };
}

/**
 * Fires an instant local notification with system default sound on `scalix_updates_v3`
 * to verify Android notification drawer, icon, permissions, and sound immediately.
 */
export async function sendTestLocalNotification(): Promise<{ ok: boolean; message: string }> {
  if (!Capacitor.isNativePlatform()) {
    return {
      ok: false,
      message: 'Local drawer test is only available inside the installed Android/iOS app.',
    };
  }

  try {
    await ensureNotificationChannels(true);
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') {
      perm = await LocalNotifications.requestPermissions();
    }
    if (perm.display !== 'granted') {
      usePushStatusStore.getState().setStatus({
        status: 'permission_denied',
        lastError: 'Notification permission denied on this device.',
      });
      return {
        ok: false,
        message: 'Notification permission denied. Please enable Notifications for ScalixDesk in Android Settings.',
      };
    }

    const id = Math.floor(Date.now() % 2_000_000_000) || 1001;
    await LocalNotifications.schedule({
      notifications: [
        {
          id,
          title: 'ScalixDesk Drawer Test',
          body: 'High-priority Android notification drawer & sound are working!',
          largeBody: 'High-priority Android notification drawer & sound are working!',
          channelId: 'scalix_updates_v3',
          smallIcon: 'ic_stat_scalix',
          autoCancel: true,
          extra: { route: '/daily-updates' },
        },
      ],
    });
    await Haptics.notification({ type: HapticNotificationType.Success }).catch(() => {});
    return {
      ok: true,
      message: 'Test drawer notification triggered! Check your Android notification shade.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to schedule local notification';
    return { ok: false, message: msg };
  }
}

export async function triggerManualPushRegistration(): Promise<{ ok: boolean; message: string }> {
  if (!Capacitor.isNativePlatform()) {
    return { ok: false, message: 'FCM registration is only available on mobile.' };
  }
  if (Capacitor.getPlatform() === 'android' && !HAS_GOOGLE_SERVICES) {
    return {
      ok: false,
      message:
        'google-services.json is not bundled in frontend/android/app/. Live in-app drawer notifications still work automatically; add google-services.json and rebuild to enable killed-app FCM push.',
    };
  }
  try {
    await ensureNotificationChannels(true);
    let perm = await PushNotifications.checkPermissions();
    if (perm.receive !== 'granted') {
      perm = await PushNotifications.requestPermissions();
    }
    if (perm.receive !== 'granted') {
      usePushStatusStore.getState().setStatus({ status: 'permission_denied' });
      return { ok: false, message: 'Push permission denied.' };
    }
    const existingToken = usePushStatusStore.getState().fcmToken;
    if (existingToken) {
      const ok = await registerDeviceTokenWithBackend(existingToken);
      return ok
        ? { ok: true, message: 'Device token re-registered with server.' }
        : { ok: false, message: 'Failed to register device token with server.' };
    }
    await PushNotifications.register();
    return { ok: true, message: 'FCM registration requested. Status will update once Firebase responds.' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'FCM registration failed';
    usePushStatusStore.getState().setStatus({ status: 'not_registered', lastError: msg });
    return { ok: false, message: msg };
  }
}
