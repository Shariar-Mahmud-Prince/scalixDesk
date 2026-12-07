import type { Role } from '@prisma/client';

export type ThemePreference = 'light' | 'dark' | 'system';
export type DefaultViewPreference = 'board' | 'table';

export interface NotificationPreferences {
  taskAssigned: boolean;
  statusChanged: boolean;
  comments: boolean;
}

export interface UserPreferences {
  theme: ThemePreference;
  defaultView: DefaultViewPreference;
  compactMode: boolean;
  notifications: NotificationPreferences;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  theme: 'light',
  defaultView: 'board',
  compactMode: false,
  notifications: {
    taskAssigned: true,
    statusChanged: true,
    comments: true,
  },
};

export function normalizePreferences(raw: unknown): UserPreferences {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const notif = obj.notifications && typeof obj.notifications === 'object' ? (obj.notifications as Record<string, unknown>) : {};

  const theme: ThemePreference =
    obj.theme === 'dark' || obj.theme === 'system' || obj.theme === 'light' ? obj.theme : DEFAULT_USER_PREFERENCES.theme;
  const defaultView: DefaultViewPreference =
    obj.defaultView === 'table' || obj.defaultView === 'board' ? obj.defaultView : DEFAULT_USER_PREFERENCES.defaultView;

  return {
    theme,
    defaultView,
    compactMode: typeof obj.compactMode === 'boolean' ? obj.compactMode : DEFAULT_USER_PREFERENCES.compactMode,
    notifications: {
      taskAssigned: typeof notif.taskAssigned === 'boolean' ? notif.taskAssigned : true,
      statusChanged: typeof notif.statusChanged === 'boolean' ? notif.statusChanged : true,
      comments: typeof notif.comments === 'boolean' ? notif.comments : true,
    },
  };
}

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: Role;
  department: string | null;
  designation: string | null;
  avatarColor: string;
  avatarUrl: string | null;
  phone: string | null;
  bio: string | null;
  preferences: UserPreferences;
  isActive: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export {};
