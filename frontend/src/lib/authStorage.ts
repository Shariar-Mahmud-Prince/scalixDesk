import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import type { AuthUser } from '../types';

const ACCESS_TOKEN_KEY = 'scalixdesk_access_token';
const REFRESH_TOKEN_KEY = 'scalixdesk_refresh_token';
const USER_KEY = 'scalixdesk_auth_user';

export interface PersistedAuthData {
  accessToken: string | null;
  refreshToken: string | null;
  user: AuthUser | null;
}

export function isNativeMobile(): boolean {
  return Capacitor.isNativePlatform();
}

export function getMobileDeviceName(): string {
  const platform = Capacitor.getPlatform();
  if (platform === 'android') return 'Android App';
  if (platform === 'ios') return 'iOS App';
  return 'Web Browser';
}

export async function loadPersistedAuth(): Promise<PersistedAuthData> {
  if (isNativeMobile()) {
    try {
      const [accessRes, refreshRes, userRes] = await Promise.all([
        Preferences.get({ key: ACCESS_TOKEN_KEY }),
        Preferences.get({ key: REFRESH_TOKEN_KEY }),
        Preferences.get({ key: USER_KEY }),
      ]);
      let user: AuthUser | null = null;
      if (userRes.value) {
        try {
          user = JSON.parse(userRes.value) as AuthUser;
        } catch {
          user = null;
        }
      }
      return {
        accessToken: accessRes.value || null,
        refreshToken: refreshRes.value || null,
        user,
      };
    } catch {
      return { accessToken: null, refreshToken: null, user: null };
    }
  }

  // Web browsers rely on HttpOnly cookies for refresh tokens; only read non-sensitive cached user if present.
  return { accessToken: null, refreshToken: null, user: null };
}

export async function savePersistedAuth(data: {
  accessToken?: string | null;
  refreshToken?: string | null;
  user?: AuthUser | null;
}): Promise<void> {
  if (!isNativeMobile()) return;
  try {
    const ops: Promise<void>[] = [];
    if (data.accessToken !== undefined) {
      ops.push(
        data.accessToken
          ? Preferences.set({ key: ACCESS_TOKEN_KEY, value: data.accessToken })
          : Preferences.remove({ key: ACCESS_TOKEN_KEY }),
      );
    }
    if (data.refreshToken !== undefined) {
      ops.push(
        data.refreshToken
          ? Preferences.set({ key: REFRESH_TOKEN_KEY, value: data.refreshToken })
          : Preferences.remove({ key: REFRESH_TOKEN_KEY }),
      );
    }
    if (data.user !== undefined) {
      ops.push(
        data.user
          ? Preferences.set({ key: USER_KEY, value: JSON.stringify(data.user) })
          : Preferences.remove({ key: USER_KEY }),
      );
    }
    await Promise.all(ops);
  } catch {
    // ignore storage errors on native bridge
  }
}

export async function clearPersistedAuth(): Promise<void> {
  if (!isNativeMobile()) return;
  try {
    await Promise.all([
      Preferences.remove({ key: ACCESS_TOKEN_KEY }),
      Preferences.remove({ key: REFRESH_TOKEN_KEY }),
      Preferences.remove({ key: USER_KEY }),
    ]);
  } catch {
    // ignore storage cleanup errors
  }
}
