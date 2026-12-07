import { beforeEach, describe, expect, it } from 'vitest';
import { resolveIsDark, useUIStore } from '../store/ui.store';
import { useAuthStore } from '../store/auth.store';
import { getErrorMessage } from '../lib/api';

describe('Frontend theme & session security invariants', () => {
  beforeEach(() => {
    useAuthStore.getState().clearSession();
    useUIStore.getState().setTheme('light');
  });

  it('defaults to light mode and resolves dark mode deterministically', () => {
    expect(useUIStore.getState().theme).toBe('light');
    expect(resolveIsDark('light')).toBe(false);
    expect(resolveIsDark('dark')).toBe(true);
  });

  it('completely wipes access tokens and user state on clearSession()', () => {
    useAuthStore.getState().setSession({
      accessToken: 'sensitive-jwt-token',
      user: {
        id: 1,
        name: 'Admin',
        email: 'admin@scalixdesk.local',
        role: 'ADMIN',
        department: 'Management',
        designation: 'Administrator',
        avatarColor: '#4f46e5',
        avatarUrl: null,
        isActive: true,
      },
    });
    expect(useAuthStore.getState().accessToken).toBe('sensitive-jwt-token');

    useAuthStore.getState().clearSession();
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
  });

  it('safely extracts error messages from unknown error shapes without throwing', () => {
    expect(getErrorMessage(new Error('Network down'))).toBe('Network down');
    expect(getErrorMessage(null, 'Fallback')).toBe('Fallback');
    expect(getErrorMessage({ unexpected: true }, 'Fallback')).toBe('Fallback');
  });
});
