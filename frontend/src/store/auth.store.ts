import { create } from 'zustand';
import type { AuthUser, SystemSettings, WorkspaceSettingsDTO } from '../types';
import { useUIStore } from './ui.store';

interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  settings: SystemSettings;
  workspace: WorkspaceSettingsDTO;
  isInitialized: boolean;
  setSession: (payload: {
    user: AuthUser;
    accessToken: string;
    settings?: SystemSettings;
    workspace?: WorkspaceSettingsDTO;
  }) => void;
  updateUser: (user: AuthUser) => void;
  setWorkspace: (workspace: WorkspaceSettingsDTO) => void;
  setAccessToken: (accessToken: string) => void;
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

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  accessToken: null,
  settings: { allowAssigneeStatusUpdate: true },
  workspace: DEFAULT_WORKSPACE,
  isInitialized: false,
  setSession: ({ user, accessToken, settings, workspace }) => {
    if (user.preferences?.theme) {
      useUIStore.getState().setTheme(user.preferences.theme);
    }
    set((state) => ({
      user,
      accessToken,
      settings: settings ?? state.settings,
      workspace: workspace ?? state.workspace,
      isInitialized: true,
    }));
  },
  updateUser: (user) => {
    if (user.preferences?.theme) {
      useUIStore.getState().setTheme(user.preferences.theme);
    }
    set({ user });
  },
  setWorkspace: (workspace) => set({ workspace }),
  setAccessToken: (accessToken) => set({ accessToken }),
  setSettings: (settings) => set({ settings }),
  clearSession: () =>
    set({
      user: null,
      accessToken: null,
      settings: { allowAssigneeStatusUpdate: false },
      workspace: DEFAULT_WORKSPACE,
      isInitialized: true,
    }),
  markInitialized: () => set({ isInitialized: true }),
}));
