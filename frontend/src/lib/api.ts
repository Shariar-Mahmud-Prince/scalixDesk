import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { Preferences } from '@capacitor/preferences';
import { useAuthStore } from '../store/auth.store';
import { getMobileDeviceName, isNativeMobile, loadPersistedAuth } from './authStorage';
import type { AuthUser, SystemSettings, WorkspaceSettingsDTO } from '../types';

export const SERVER_ORIGIN = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const API_BASE = import.meta.env.VITE_API_URL || (SERVER_ORIGIN ? `${SERVER_ORIGIN}/api` : '/api');

if (isNativeMobile() && API_BASE.startsWith('http')) {
  void Preferences.set({ key: 'scalix_api_base_url', value: API_BASE }).catch(() => {});
}

/** Resolves relative `/uploads/...` URLs against the live server origin in native mobile builds. */
export function resolveMediaUrl(url?: string | null): string | null {
  if (!url) return null;
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  return SERVER_ORIGIN ? `${SERVER_ORIGIN}${url.startsWith('/') ? '' : '/'}${url}` : url;
}

export const resolveAssetUrl = resolveMediaUrl;

export const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
  timeout: 20_000,
});

interface RetryConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

interface RefreshResponse {
  accessToken: string;
  refreshToken?: string;
  user: AuthUser;
  settings: SystemSettings;
  workspace?: WorkspaceSettingsDTO;
}

let refreshPromise: Promise<string | null> | null = null;
let initPromise: Promise<void> | null = null;

/**
 * Single-flight refresh lock: concurrent 401 requests wait for the same refresh call.
 * ONLY clears persisted tokens when the server explicitly responds with 401 or 403.
 * Temporary network errors, timeouts, or 5xx responses will NEVER log the user out.
 */
export async function refreshSession(): Promise<boolean> {
  const token = await refreshAccessToken();
  return Boolean(token);
}

async function refreshAccessToken(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const mobile = isNativeMobile();
      let storedRefreshToken = useAuthStore.getState().refreshToken;

      if (mobile && !storedRefreshToken) {
        const persisted = await loadPersistedAuth();
        storedRefreshToken = persisted.refreshToken;
      }

      try {
        const body: Record<string, string> = {};
        if (storedRefreshToken) body.refreshToken = storedRefreshToken;
        if (mobile) {
          body.clientPlatform = 'mobile';
          body.deviceName = getMobileDeviceName();
        }
        const res = await axios.post<RefreshResponse>(`${API_BASE}/auth/refresh`, body, {
          withCredentials: true,
          timeout: 15_000,
          headers: { 'Content-Type': 'application/json' },
        });
        await useAuthStore.getState().setSessionAndPersist({
          user: res.data.user,
          accessToken: res.data.accessToken,
          refreshToken: res.data.refreshToken ?? storedRefreshToken ?? null,
          settings: res.data.settings,
          workspace: res.data.workspace,
        });
        return res.data.accessToken;
      } catch (err) {
        const status = axios.isAxiosError(err) ? err.response?.status : undefined;
        // ONLY clear tokens on explicit 401/403 auth rejection — never on network/timeout/5xx.
        if (status === 401 || status === 403) {
          useAuthStore.getState().clearSession();
        } else {
          useAuthStore.getState().markInitialized();
        }
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

/**
 * Startup auth bootstrap: waits for persisted tokens to finish hydrating from
 * @capacitor/preferences (native) before checking /auth/me or refreshing.
 */
export function initializeAuth(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      const store = useAuthStore.getState();
      const persisted = await store.hydrate();

      if (isNativeMobile()) {
        const accessToken = useAuthStore.getState().accessToken ?? persisted.accessToken;
        const refreshToken = useAuthStore.getState().refreshToken ?? persisted.refreshToken;

        if (!accessToken && !refreshToken) {
          useAuthStore.getState().markInitialized();
          return;
        }

        if (accessToken) {
          try {
            const res = await axios.get<{
              user: AuthUser;
              settings: SystemSettings;
              workspace?: WorkspaceSettingsDTO;
            }>(`${API_BASE}/auth/me`, {
              timeout: 15_000,
              headers: {
                Authorization: `Bearer ${accessToken}`,
              },
            });
            await useAuthStore.getState().setSessionAndPersist({
              user: res.data.user,
              accessToken,
              refreshToken,
              settings: res.data.settings,
              workspace: res.data.workspace,
            });
            return;
          } catch (err) {
            const status = axios.isAxiosError(err) ? err.response?.status : undefined;
            if (status === 401 || status === 403) {
              // Access token expired -> attempt single-flight refresh with stored refreshToken
              await refreshAccessToken();
              return;
            }
            // Transient network error / 5xx: keep hydrated session intact if we have a cached user
            useAuthStore.getState().markInitialized();
            return;
          }
        }

        // Only refreshToken was persisted -> exchange it for a fresh accessToken
        await refreshAccessToken();
        return;
      }

      // Web browser: validate/refresh via HttpOnly cookie
      await refreshAccessToken();
    })().finally(() => {
      initPromise = null;
    });
  }
  return initPromise;
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<{ error?: { code?: string; message?: string } }>) => {
    const config = error.config as RetryConfig | undefined;
    const status = error.response?.status;
    const url = config?.url ?? '';
    const isAuthEndpoint = url.includes('/auth/login') || url.includes('/auth/refresh') || url.includes('/auth/logout');
    const errorCode = error.response?.data?.error?.code;
    const isVaultLocked = errorCode === 'VAULT_LOCKED' || url.includes('/secret-space/unlock');

    // Do not auto-logout or refresh on vault-lock errors (handled by Secret Space lock screen)
    if (status === 401 && config && !config._retry && !isAuthEndpoint && !isVaultLocked) {
      config._retry = true;
      const newToken = await refreshAccessToken();
      if (newToken) {
        config.headers.Authorization = `Bearer ${newToken}`;
        return api(config);
      }
    }
    return Promise.reject(error);
  },
);

export function getErrorMessage(error: unknown, fallback = 'Something went wrong'): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as
      | { error?: { message?: string; details?: Array<{ path?: string; message?: string }> } }
      | undefined;
    if (data?.error?.details?.length) {
      const first = data.error.details[0];
      return first.path ? `${first.path}: ${first.message}` : first.message || data.error.message || fallback;
    }
    if (data?.error?.message) return data.error.message;
    if (error.message) return error.message;
  }
  if (error instanceof Error) return error.message;
  return fallback;
}
