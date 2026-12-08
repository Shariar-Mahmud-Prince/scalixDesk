import axios, { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '../store/auth.store';
import type { AuthUser } from '../types';

const persisted = vi.hoisted(() => ({
  native: true,
  data: {
    accessToken: 'access-1',
    refreshToken: 'refresh-1',
    user: null as AuthUser | null,
  },
}));

vi.mock('./authStorage', () => ({
  isNativeMobile: () => persisted.native,
  getMobileDeviceName: () => 'Android App',
  loadPersistedAuth: async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
    return persisted.data;
  },
  savePersistedAuth: async () => undefined,
  clearPersistedAuth: async () => undefined,
}));

vi.mock('@capacitor/preferences', () => ({
  Preferences: { get: async () => ({ value: null }), set: async () => undefined, remove: async () => undefined },
}));

const user: AuthUser = {
  id: 1,
  name: 'Ada',
  email: 'ada@scalixdesk.test',
  role: 'USER',
  department: null,
  designation: null,
  avatarColor: '#4f46e5',
  isActive: true,
};

function axiosError(status?: number): AxiosError {
  const response = status
    ? ({ status, data: {}, statusText: 'err', headers: {}, config: {} } as AxiosResponse)
    : undefined;
  return new AxiosError('failed', status ? 'ERR' : 'ERR_NETWORK', {} as InternalAxiosRequestConfig, undefined, response);
}

describe('auth hydration and refresh', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    persisted.native = true;
    persisted.data = { accessToken: 'access-1', refreshToken: 'refresh-1', user };
    useAuthStore.setState({
      user: null,
      accessToken: null,
      refreshToken: null,
      isHydrated: false,
      isInitialized: false,
    });
  });

  it('waits for token hydration before marking the session ready', async () => {
    persisted.data.user = user;
    vi.spyOn(axios, 'get').mockResolvedValue({
      data: { user, settings: { allowAssigneeStatusUpdate: true }, workspace: undefined },
    });
    const { initializeAuth } = await import('./api');
    const pending = initializeAuth();
    expect(useAuthStore.getState().isInitialized).toBe(false);
    await pending;
    expect(useAuthStore.getState().isHydrated).toBe(true);
    expect(useAuthStore.getState().user?.email).toBe(user.email);
    expect(useAuthStore.getState().isInitialized).toBe(true);
  });

  it('keeps the session on network and 5xx errors and clears it only on 401 or 403', async () => {
    persisted.data.user = user;
    useAuthStore.setState({ user, accessToken: 'access-1', refreshToken: 'refresh-1', isHydrated: true });
    const post = vi.spyOn(axios, 'post');

    post.mockRejectedValueOnce(axiosError(500));
    const { refreshSession } = await import('./api');
    expect(await refreshSession()).toBe(false);
    expect(useAuthStore.getState().user?.id).toBe(1);

    post.mockRejectedValueOnce(axiosError());
    expect(await refreshSession()).toBe(false);
    expect(useAuthStore.getState().user?.id).toBe(1);

    post.mockRejectedValueOnce(axiosError(401));
    expect(await refreshSession()).toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().accessToken).toBeNull();

    useAuthStore.setState({ user, accessToken: 'access-1', refreshToken: 'refresh-1', isHydrated: true });
    post.mockRejectedValueOnce(axiosError(403));
    expect(await refreshSession()).toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().refreshToken).toBeNull();
  });
});
