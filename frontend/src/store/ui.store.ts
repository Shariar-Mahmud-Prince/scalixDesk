import { create } from 'zustand';
import type { TaskStatus, ThemePreference } from '../types';

export type Theme = ThemePreference;
export type ToastKind = 'success' | 'error' | 'info';

export interface ToastItem {
  id: string;
  kind: ToastKind;
  message: string;
}

export interface AssignTaskPreset {
  assignedToId?: number;
  projectId?: number | null;
  status?: TaskStatus;
  allowedAssigneeIds?: number[];
  initialTitle?: string;
}

interface UIState {
  theme: Theme;
  mobileSidebarOpen: boolean;
  toasts: ToastItem[];
  activeTaskId: number | null;
  assignModalOpen: boolean;
  assignPreset: AssignTaskPreset;
  newProjectModalOpen: boolean;
  changePasswordOpen: boolean;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  setMobileSidebarOpen: (open: boolean) => void;
  pushToast: (kind: ToastKind, message: string) => void;
  dismissToast: (id: string) => void;
  openTaskDrawer: (taskId: number) => void;
  closeTaskDrawer: () => void;
  openAssignModal: (preset?: AssignTaskPreset) => void;
  closeAssignModal: () => void;
  setNewProjectModalOpen: (open: boolean) => void;
  setChangePasswordOpen: (open: boolean) => void;
}

function initialTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = localStorage.getItem('sd-theme');
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    // ignore
  }
  return 'light';
}

export function resolveIsDark(theme: Theme): boolean {
  if (theme === 'dark') return true;
  if (theme === 'system' && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return false;
}

function applyTheme(theme: Theme) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', resolveIsDark(theme));
  try {
    localStorage.setItem('sd-theme', theme);
  } catch {
    // ignore storage failures
  }
}

export const useUIStore = create<UIState>((set, get) => ({
  theme: initialTheme(),
  mobileSidebarOpen: false,
  toasts: [],
  activeTaskId: null,
  assignModalOpen: false,
  assignPreset: {},
  newProjectModalOpen: false,
  changePasswordOpen: false,

  setTheme: (theme) => {
    applyTheme(theme);
    set({ theme });
  },

  toggleTheme: () => {
    const currentlyDark = resolveIsDark(get().theme);
    const next: Theme = currentlyDark ? 'light' : 'dark';
    applyTheme(next);
    set({ theme: next });
  },

  setMobileSidebarOpen: (open) => set({ mobileSidebarOpen: open }),

  pushToast: (kind, message) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((state) => ({ toasts: [...state.toasts.slice(-3), { id, kind, message }] }));
    setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
    }, 4500);
  },

  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
  openTaskDrawer: (taskId) => set({ activeTaskId: taskId }),
  closeTaskDrawer: () => set({ activeTaskId: null }),
  openAssignModal: (preset = {}) => set({ assignModalOpen: true, assignPreset: preset }),
  closeAssignModal: () => set({ assignModalOpen: false, assignPreset: {} }),
  setNewProjectModalOpen: (open) => set({ newProjectModalOpen: open }),
  setChangePasswordOpen: (open) => set({ changePasswordOpen: open }),
}));

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const mql = window.matchMedia('(prefers-color-scheme: dark)');
  mql.addEventListener?.('change', () => {
    if (useUIStore.getState().theme === 'system') {
      applyTheme('system');
    }
  });
}
