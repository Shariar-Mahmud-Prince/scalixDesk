import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '../../store/auth.store';
import { useUIStore } from '../../store/ui.store';
import type { AuthUser, TaskView } from '../../types';
import { AppLayout } from './AppLayout';
import { TaskDetailDrawer } from '../tasks/TaskDetailDrawer';
import { StatusPopup } from '../ui/Popups';
import { SettingsPage } from '../../pages/SettingsPage';
import { SecretSpacePage } from '../../pages/SecretSpacePage';

vi.mock('../../api/client', () => ({
  usersApi: { list: vi.fn().mockResolvedValue([]) },
  projectsApi: { list: vi.fn().mockResolvedValue([]) },
  workspaceApi: { getSettings: vi.fn().mockResolvedValue({ workspaceName: 'ScalixDesk', logoUrl: null, departments: [], updatedAt: '' }) },
  notificationsApi: { list: vi.fn().mockResolvedValue({ notifications: [], unreadCount: 0 }) },
  dailyUpdatesApi: { getStatus: vi.fn().mockResolvedValue({ unreadCount: 0, submittedToday: true }) },
  authApi: { logout: vi.fn().mockResolvedValue(undefined) },
  profileApi: { updatePreferences: vi.fn() },
  tasksApi: {
    get: vi.fn(),
    updateStatus: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    addComment: vi.fn(),
  },
  secretSpaceApi: {
    unlock: vi.fn().mockResolvedValue({ vaultToken: 'vault', expiresAt: new Date(Date.now() + 60_000).toISOString() }),
    list: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../../mobile/pushNotifications', () => ({
  cleanupNativePushOnLogout: vi.fn(),
  syncNotificationsToNativeDrawer: vi.fn(),
  sendTestLocalNotification: vi.fn(),
  triggerManualPushRegistration: vi.fn(),
  usePushStatusStore: (selector: (state: { status: string }) => unknown) => selector({ status: 'not_registered' }),
}));

const member: AuthUser = {
  id: 2,
  name: 'Member',
  email: 'member@scalixdesk.test',
  role: 'USER',
  department: 'Development',
  designation: null,
  avatarColor: '#4f46e5',
  isActive: true,
};

function task(permissions: TaskView['permissions']): TaskView {
  return {
    id: 9,
    title: 'Ship homepage',
    description: 'Copy',
    status: 'PENDING',
    priority: 'MEDIUM',
    dueDate: null,
    position: 0,
    assignedToId: 2,
    createdById: 3,
    projectId: null,
    assignedTo: member,
    createdBy: { ...member, id: 3, name: 'Other' },
    project: null,
    attachments: [],
    commentCount: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    isMasked: false,
    permissions,
  };
}

function renderWith(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('RBAC UI', () => {
  beforeEach(() => {
    useUIStore.setState({ activeTaskId: null, mobileSidebarOpen: false });
  });

  it('hides admin navigation and SMTP from a regular user', () => {
    useAuthStore.setState({ user: member, isHydrated: true, isInitialized: true });
    renderWith(<AppLayout />);
    expect(screen.queryByText('Admin Panel')).not.toBeInTheDocument();
    expect(screen.queryByText('Secret Space')).not.toBeInTheDocument();
    cleanup();

    renderWith(<SettingsPage />);
    expect(screen.queryByText('SMTP & Email')).not.toBeInTheDocument();
  });

  it('shows admin navigation and the secret-space lock screen to an admin', async () => {
    useAuthStore.setState({
      user: { ...member, id: 1, role: 'ADMIN', name: 'Admin' },
      isHydrated: true,
      isInitialized: true,
    });
    renderWith(<AppLayout />);
    expect(screen.getByText('Admin Panel')).toBeInTheDocument();
    expect(screen.getByText('Secret Space')).toBeInTheDocument();
    cleanup();

    renderWith(<SecretSpacePage />);
    expect(screen.getByRole('button', { name: /unlock secret space/i })).toBeInTheDocument();
    expect(screen.getByText(/encrypted credential vault/i)).toBeInTheDocument();
  });

  it('shows edit and delete only when permitted, and status controls only for the assignee', async () => {
    const { tasksApi } = await import('../../api/client');
    vi.mocked(tasksApi.get).mockResolvedValue({
      task: task({
        canView: true,
        canEdit: false,
        canDelete: false,
        canUpdateStatus: false,
        canReassign: false,
        canUploadAttachment: false,
        canMove: false,
        canComment: true,
      }),
      comments: [],
    });
    useUIStore.setState({ activeTaskId: 9 });
    renderWith(<TaskDetailDrawer />);
    expect(await screen.findByText('Read-only')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    cleanup();

    renderWith(<StatusPopup status="PENDING" canUpdate={false} onChange={() => undefined} />);
    expect(screen.getByText('Pending')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change task status' })).not.toBeInTheDocument();
    cleanup();

    renderWith(<StatusPopup status="PENDING" canUpdate onChange={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Change task status' })).toBeInTheDocument();
  });
});
