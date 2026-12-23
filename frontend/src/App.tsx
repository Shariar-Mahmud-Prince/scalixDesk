import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuthStore } from './store/auth.store';
import { initializeAuth } from './lib/api';
import { useMobileBridge } from './lib/mobile';
import { AppLayout } from './components/layout/AppLayout';
import { ToastContainer } from './components/ui/ToastContainer';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { LoginPage } from './pages/LoginPage';

const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const TeamBoardPage = lazy(() => import('./pages/TeamBoardPage').then((m) => ({ default: m.TeamBoardPage })));
const UserBoardPage = lazy(() => import('./pages/UserBoardPage').then((m) => ({ default: m.UserBoardPage })));
const ProjectSpacePage = lazy(() => import('./pages/ProjectSpacePage').then((m) => ({ default: m.ProjectSpacePage })));
const AdminPanelPage = lazy(() => import('./pages/AdminPanelPage').then((m) => ({ default: m.AdminPanelPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const DailyUpdatesPage = lazy(() => import('./pages/DailyUpdatesPage').then((m) => ({ default: m.DailyUpdatesPage })));
const TeamChatPage = lazy(() => import('./pages/TeamChatPage').then((m) => ({ default: m.TeamChatPage })));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const SecretSpacePage = lazy(() => import('./pages/SecretSpacePage').then((m) => ({ default: m.SecretSpacePage })));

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

function RouteFallback() {
  return (
    <div className="space-y-4">
      <div className="glass-panel h-20 animate-pulse" />
      <div className="glass-panel h-80 animate-pulse" />
    </div>
  );
}

function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, isInitialized } = useAuthStore();
  const location = useLocation();

  if (!isInitialized) return <FullPageLoader />;
  if (!user) return <Navigate to="/login" state={{ from: `${location.pathname}${location.search}${location.hash}` }} replace />;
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
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <MobileBridgeHost />
          {!isInitialized ? (
            <FullPageLoader />
          ) : (
            <Suspense fallback={<RouteFallback />}>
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
            </Suspense>
          )}
        </BrowserRouter>
        <ToastContainer />
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
