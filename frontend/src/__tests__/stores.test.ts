import { beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '../store/auth.store';
import { useUIStore } from '../store/ui.store';
import type { UserSummary } from '../types';

const sampleAdmin: UserSummary = {
  id: 1,
  name: 'System Admin',
  email: 'admin@scalixdesk.local',
  role: 'ADMIN',
  department: 'Management',
  designation: 'Administrator',
  avatarColor: '#4f46e5',
  isActive: true,
};

describe('useAuthStore', () => {
  beforeEach(() => {
    useAuthStore.getState().clearSession();
  });

  it('sets and clears authenticated sessions cleanly', () => {
    useAuthStore.getState().setSession({
      user: sampleAdmin,
      accessToken: 'jwt-token-123',
      settings: { allowAssigneeStatusUpdate: true },
    });

    const state = useAuthStore.getState();
    expect(state.user?.email).toBe('admin@scalixdesk.local');
    expect(state.accessToken).toBe('jwt-token-123');
    expect(state.settings.allowAssigneeStatusUpdate).toBe(true);
    expect(state.isInitialized).toBe(true);

    useAuthStore.getState().clearSession();
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().settings.allowAssigneeStatusUpdate).toBe(false);
  });
});

describe('useUIStore', () => {
  it('manages assign modal presets, task drawer, and toasts', () => {
    const ui = useUIStore.getState();
    ui.openAssignModal({ assignedToId: 5, projectId: 12, status: 'IN_PROGRESS' });
    expect(useUIStore.getState().assignModalOpen).toBe(true);
    expect(useUIStore.getState().assignPreset).toEqual({ assignedToId: 5, projectId: 12, status: 'IN_PROGRESS' });

    ui.closeAssignModal();
    expect(useUIStore.getState().assignModalOpen).toBe(false);
    expect(useUIStore.getState().assignPreset).toEqual({});

    ui.openTaskDrawer(42);
    expect(useUIStore.getState().activeTaskId).toBe(42);
    ui.closeTaskDrawer();
    expect(useUIStore.getState().activeTaskId).toBeNull();

    ui.pushToast('success', 'Task created');
    expect(useUIStore.getState().toasts.some((t) => t.message === 'Task created')).toBe(true);
  });
});
