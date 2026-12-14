import { useEffect, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuthStore } from './store/auth.store';
import { initializeAuth } from './lib/api';
import { useMobileBridge } from './lib/mobile';
import { AppLayout } from './components/layout/AppLayout';
import { ToastContainer } from './components/ui/ToastContainer';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { TeamBoardPage } from './pages/TeamBoardPage';
import { UserBoardPage } from './pages/UserBoardPage';
import { ProjectSpacePage } from './pages/ProjectSpacePage';
import { AdminPanelPage } from './pages/AdminPanelPage';
import { SettingsPage } from './pages/SettingsPage';
import { DailyUpdatesPage } from './pages/DailyUpdatesPage';
import { TeamChatPage } from './pages/TeamChatPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { SecretSpacePage } from './pages/SecretSpacePage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

function FullPageLoader() {
  return (
    <div className="flex h-screen items-center justify-center">
      <div className="glass-panel flex flex-col items-center gap-3 px-8 py-6">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
        <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Loading ScalixDesk...</p>
      </div>
    </div>
  );
}

function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, isInitialized } = useAuthStore();
  const location = useLocation();

  if (!isInitialized) return <FullPageLoader />;
  if (!user) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  return <>{children}</>;
}

function AdminRoute({ children }: { children: ReactNode }) {
  const user = useAuthStore((s) => s.user);
  if (user?.role !== 'ADMIN') return <Navigate to="/" replace />;
  return <>{children}</>;
}

function MobileBridgeHost() {
  useMobileBridge();
  return null;
}

export function App() {
  const isInitialized = useAuthStore((s) => s.isInitialized);

  useEffect(() => {
    if (!isInitialized) {
      void initializeAuth();
    }
  }, [isInitialized]);

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <MobileBridgeHost />
        {!isInitialized ? (
          <FullPageLoader />
        ) : (
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
              <Route path="/" element={<DashboardPage />} />
              <Route path="/team" element={<TeamBoardPage />} />
              <Route path="/boards/:userId" element={<UserBoardPage />} />
              <Route path="/projects/:id" element={<ProjectSpacePage />} />
              <Route path="/daily-updates" element={<DailyUpdatesPage />} />
              <Route path="/team-chat" element={<TeamChatPage />} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route
                path="/admin"
                element={
                  <AdminRoute>
                    <AdminPanelPage />
                  </AdminRoute>
                }
              />
              <Route
                path="/secret-space"
                element={
                  <AdminRoute>
                    <SecretSpacePage />
                  </AdminRoute>
                }
              />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        )}
      </BrowserRouter>
      <ToastContainer />
    </QueryClientProvider>
  );
}

export default App;
