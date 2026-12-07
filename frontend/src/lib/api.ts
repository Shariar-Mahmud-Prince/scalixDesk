import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '../store/auth.store';
import type { AuthUser, SystemSettings, WorkspaceSettingsDTO } from '../types';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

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

let refreshPromise: Promise<string | null> | null = null;

export async function refreshSession(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = axios
      .post<{ accessToken: string; user: AuthUser; settings: SystemSettings; workspace?: WorkspaceSettingsDTO }>(
        `${API_BASE}/auth/refresh`,
        {},
        { withCredentials: true, timeout: 15_000 },
      )
      .then((res) => {
        useAuthStore.getState().setSession(res.data);
        return res.data.accessToken;
      })
      .catch(() => {
        useAuthStore.getState().clearSession();
        return null;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  const token = await refreshPromise;
  return Boolean(token);
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<{ error?: { code?: string; message?: string } }>) => {
    const config = error.config as RetryConfig | undefined;
    const status = error.response?.status;
    const isAuthEndpoint = config?.url?.includes('/auth/login') || config?.url?.includes('/auth/refresh');

    if (status === 401 && config && !config._retry && !isAuthEndpoint) {
      config._retry = true;
      const refreshed = await refreshSession();
      if (refreshed) {
        const token = useAuthStore.getState().accessToken;
        if (token) config.headers.Authorization = `Bearer ${token}`;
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
