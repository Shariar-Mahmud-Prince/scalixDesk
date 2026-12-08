import { create } from 'zustand';
import type { AuthUser, SystemSettings, WorkspaceSettingsDTO } from '../types';
import { clearPersistedAuth, loadPersistedAuth, savePersistedAuth } from '../lib/authStorage';
import { useUIStore } from './ui.store';

interface SessionPayload {
  user: AuthUser;
  accessToken: string;
  refreshToken?: string | null;
  settings?: SystemSettings;
  workspace?: WorkspaceSettingsDTO;
}

interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  refreshToken: string | null;
  settings: SystemSettings;
  workspace: WorkspaceSettingsDTO;
  isHydrated: boolean;
  isInitialized: boolean;
  hydrate: () => Promise<{ accessToken: string | null; refreshToken: string | null; user: AuthUser | null }>;
  setSession: (payload: SessionPayload) => void;
  setSessionAndPersist: (payload: SessionPayload) => Promise<void>;
  updateUser: (user: AuthUser) => void;
  setWorkspace: (workspace: WorkspaceSettingsDTO) => void;
  setAccessToken: (accessToken: string, refreshToken?: string | null) => void;
  setSettings: (settings: SystemSettings) => void;
  clearSession: () => void;
  markInitialized: () => void;
}

const DEFAULT_WORKSPACE: WorkspaceSettingsDTO = {
  workspaceName: 'ScalixDesk',
  logoUrl: null,
  departments: ['Management', 'Creative', 'Development'],
  updatedAt: '',
};

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  accessToken: null,
  refreshToken: null,
  settings: { allowAssigneeStatusUpdate: true },
  workspace: DEFAULT_WORKSPACE,
  isHydrated: false,
  isInitialized: false,

  hydrate: async () => {
    const persisted = await loadPersistedAuth();
    if (persisted.user?.preferences?.theme) {
      useUIStore.getState().setTheme(persisted.user.preferences.theme);
    }
    set((state) => ({
      accessToken: state.accessToken ?? persisted.accessToken,
      refreshToken: state.refreshToken ?? persisted.refreshToken,
      user: state.user ?? persisted.user,
      isHydrated: true,
    }));
    return persisted;
  },

  setSession: ({ user, accessToken, refreshToken, settings, workspace }) => {
    if (user.preferences?.theme) {
      useUIStore.getState().setTheme(user.preferences.theme);
    }
    const nextRefreshToken = refreshToken !== undefined ? refreshToken : get().refreshToken;
    set((state) => ({
      user,
      accessToken,
      refreshToken: nextRefreshToken,
      settings: settings ?? state.settings,
      workspace: workspace ?? state.workspace,
      isHydrated: true,
      isInitialized: true,
    }));
    void savePersistedAuth({ accessToken, refreshToken: nextRefreshToken, user });
  },

  setSessionAndPersist: async ({ user, accessToken, refreshToken, settings, workspace }) => {
    if (user.preferences?.theme) {
      useUIStore.getState().setTheme(user.preferences.theme);
    }
    const nextRefreshToken = refreshToken !== undefined ? refreshToken : get().refreshToken;
    await savePersistedAuth({ accessToken, refreshToken: nextRefreshToken, user });
    set((state) => ({
      user,
      accessToken,
      refreshToken: nextRefreshToken,
      settings: settings ?? state.settings,
      workspace: workspace ?? state.workspace,
      isHydrated: true,
      isInitialized: true,
    }));
  },

  updateUser: (user) => {
    if (user.preferences?.theme) {
      useUIStore.getState().setTheme(user.preferences.theme);
    }
    set({ user });
    void savePersistedAuth({ user });
  },

  setWorkspace: (workspace) => set({ workspace }),

  setAccessToken: (accessToken, refreshToken) => {
    const nextRefreshToken = refreshToken !== undefined ? refreshToken : get().refreshToken;
    set({ accessToken, refreshToken: nextRefreshToken });
    void savePersistedAuth({ accessToken, refreshToken: nextRefreshToken });
  },

  setSettings: (settings) => set({ settings }),

  clearSession: () => {
    void clearPersistedAuth();
    set({
      user: null,
      accessToken: null,
      refreshToken: null,
      settings: { allowAssigneeStatusUpdate: false },
      workspace: DEFAULT_WORKSPACE,
      isHydrated: true,
      isInitialized: true,
    });
  },

  markInitialized: () => set({ isHydrated: true, isInitialized: true }),
}));
