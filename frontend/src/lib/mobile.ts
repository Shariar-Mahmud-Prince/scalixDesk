import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { refreshSession } from './api';
import { useAuthStore } from '../store/auth.store';
import { resolveIsDark, useUIStore } from '../store/ui.store';
import {
  consumePendingNativeNotificationTap,
  handleNotificationTapData,
  setupNativePushNotifications,
} from '../mobile/pushNotifications';

export function triggerHaptic(style: ImpactStyle = ImpactStyle.Light): void {
  if (!Capacitor.isNativePlatform()) return;
  void Haptics.impact({ style }).catch(() => {});
}

export function useMobileBridge(): void {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const theme = useUIStore((s) => s.theme);
  const openTaskDrawer = useUIStore((s) => s.openTaskDrawer);
  const closeTaskDrawer = useUIStore((s) => s.closeTaskDrawer);
  const registeredKeyRef = useRef<string | null>(null);
  const locationRef = useRef(location);
  locationRef.current = location;

  // 1. Sync Android/iOS Status Bar with Light/Dark/System theme
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const applyStatusBar = () => {
      const isDark = resolveIsDark(useUIStore.getState().theme);
      StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light }).catch(() => {});
      if (Capacitor.getPlatform() === 'android') {
        StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
        StatusBar.setBackgroundColor({ color: isDark ? '#0f172a' : '#ffffff' }).catch(() => {});
      }
    };

    applyStatusBar();

    const mql = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

    const handleSystemThemeChange = () => {
      if (useUIStore.getState().theme === 'system') {
        applyStatusBar();
      }
    };

    mql?.addEventListener?.('change', handleSystemThemeChange);
    return () => {
      mql?.removeEventListener?.('change', handleSystemThemeChange);
    };
  }, [theme]);

  // 2. Android Hardware Back Button handling (modals -> drawers -> subviews -> history -> minimize)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listener = CapApp.addListener('backButton', ({ canGoBack }) => {
      const ui = useUIStore.getState();

      if (ui.mobileSidebarOpen) {
        ui.setMobileSidebarOpen(false);
        return;
      }
      if (ui.activeTaskId !== null) {
        closeTaskDrawer();
        return;
      }
      if (ui.assignModalOpen) {
        ui.closeAssignModal();
        return;
      }
      if (ui.newProjectModalOpen) {
        ui.setNewProjectModalOpen(false);
        return;
      }
      if (ui.changePasswordOpen) {
        ui.setChangePasswordOpen(false);
        return;
      }

      const loc = locationRef.current;
      // On mobile Daily Updates thread view, Back returns to the inbox list first
      if (loc.pathname === '/daily-updates' && new URLSearchParams(loc.search).has('userId')) {
        navigate('/daily-updates', { replace: true });
        return;
      }

      const isRootRoute = loc.pathname === '/' || loc.pathname === '/login';
      if (!isRootRoute && canGoBack) {
        window.history.back();
      } else {
        CapApp.minimizeApp().catch(() => {});
      }
    });
    return () => {
      void listener.then((h) => h.remove());
    };
  }, [closeTaskDrawer, navigate]);

  // 3. App Resume & Network Reconnect: immediately refresh notifications & daily updates
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !user || !accessToken) return;

    const refreshLiveData = () => {
      void refreshSession().finally(() => {
        void queryClient.invalidateQueries({ queryKey: ['notifications'] });
        void queryClient.invalidateQueries({ queryKey: ['daily-updates-status'] });
        void queryClient.invalidateQueries({ queryKey: ['daily-updates-admin-inbox'] });
        void queryClient.invalidateQueries({ queryKey: ['daily-updates-my'] });
      });
    };

    const appStateListener = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        refreshLiveData();
      }
    });

    window.addEventListener('online', refreshLiveData);

    return () => {
      void appStateListener.then((h) => h.remove());
      window.removeEventListener('online', refreshLiveData);
    };
  }, [user, accessToken, queryClient]);

  // 4. Native Push & Local Notifications registration once user + accessToken are confirmed saved
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !user || !accessToken) {
      if (!user) registeredKeyRef.current = null;
      return;
    }

    const sessionKey = `${user.id}`;
    if (registeredKeyRef.current === sessionKey) return;
    registeredKeyRef.current = sessionKey;

    let cleanup: (() => void) | undefined;
    let cancelled = false;

    const callbacks = {
      onOpenTask: (taskId: number) => openTaskDrawer(taskId),
      onNavigate: (route: string) => navigate(route),
      onNotificationRead: () => {
        void queryClient.invalidateQueries({ queryKey: ['notifications'] });
        void queryClient.invalidateQueries({ queryKey: ['daily-updates-status'] });
      },
    };

    const handleNativeTapEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<Record<string, unknown>>).detail;
      if (detail && typeof detail === 'object') {
        handleNotificationTapData(detail, callbacks);
      } else {
        void consumePendingNativeNotificationTap(callbacks);
      }
    };

    window.addEventListener('scalixNotificationTap', handleNativeTapEvent);
    void consumePendingNativeNotificationTap(callbacks);

    void setupNativePushNotifications(callbacks).then((dispose) => {
      if (cancelled) {
        dispose();
      } else {
        cleanup = dispose;
      }
    });

    return () => {
      cancelled = true;
      window.removeEventListener('scalixNotificationTap', handleNativeTapEvent);
      cleanup?.();
    };
  }, [user, accessToken, navigate, openTaskDrawer, queryClient]);
}
