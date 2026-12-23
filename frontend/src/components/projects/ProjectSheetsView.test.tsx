import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectSheetsView } from './ProjectSheetsView';
import { projectsApi } from '../../api/client';
import type { ProjectDetail, ProjectSheetDTO, UserSummary } from '../../types';

vi.mock('../../api/client', () => ({
  projectsApi: {
    listSheets: vi.fn(),
    createSheet: vi.fn(),
    updateSheet: vi.fn(),
    deleteSheet: vi.fn(),
  },
}));

const userA: UserSummary = {
  id: 2,
  name: 'Maya Editor',
  email: 'maya@example.com',
  role: 'USER',
  department: 'Product',
  designation: 'PM',
  avatarColor: '#4f46e5',
  avatarUrl: null,
  isActive: true,
};

const baseProject: ProjectDetail = {
  id: 10,
  name: 'Website Redesign',
  description: 'Q4 relaunch',
  status: 'ACTIVE',
  createdById: userA.id,
  createdBy: userA,
  memberCount: 2,
  taskCount: 3,
  doneTaskCount: 1,
  sheetCount: 0,
  myRole: 'MEMBER',
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
  members: [],
  permissions: {
    canEdit: false,
    canDelete: false,
    canManageMembers: false,
    canCreateTasks: true,
  },
};

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe('ProjectSheetsView', () => {
  it('shows empty state templates and lets any member create a planning sheet', async () => {
    const user = userEvent.setup();
    const createdSheet: ProjectSheetDTO = {
      id: 101,
      projectId: baseProject.id,
      parentId: null,
      title: 'Project Plan',
      icon: '🗺️',
      content: '<!--sdx--><h2>Scope &amp; Deliverables</h2>',
      isPinned: false,
      commentCount: 0,
      revisionCount: 0,
      createdById: userA.id,
      updatedById: userA.id,
      createdBy: userA,
      updatedBy: userA,
      createdAt: '2026-12-23T10:00:00.000Z',
      updatedAt: '2026-12-23T10:00:00.000Z',
      permissions: { canEdit: true, canDelete: true },
    };

    vi.mocked(projectsApi.listSheets).mockResolvedValue([]);
    vi.mocked(projectsApi.createSheet).mockResolvedValue(createdSheet);

    const onSelectSheet = vi.fn();
    renderWithQuery(
      <ProjectSheetsView project={baseProject} selectedSheetId={null} onSelectSheet={onSelectSheet} />,
    );

    const planBtn = await screen.findByRole('button', { name: /Project Plan/i });
    await user.click(planBtn);

    await waitFor(() => {
      expect(projectsApi.createSheet).toHaveBeenCalledWith(
        baseProject.id,
        expect.objectContaining({ title: 'Project Plan', icon: '🗺️' }),
      );
    });
    expect(onSelectSheet).toHaveBeenCalledWith(101);
  });

  it('renders existing sheet in read-only mode when project is archived', async () => {
    const archivedProject: ProjectDetail = { ...baseProject, status: 'ARCHIVED', sheetCount: 1 };
    const sheet: ProjectSheetDTO = {
      id: 202,
      projectId: archivedProject.id,
      parentId: null,
      title: 'Launch Checklist',
      icon: '✅',
      content: '<!--sdx--><p>Final QA sign-off</p>',
      isPinned: true,
      commentCount: 0,
      revisionCount: 0,
      createdById: userA.id,
      updatedById: userA.id,
      createdBy: userA,
      updatedBy: userA,
      createdAt: '2026-12-23T10:00:00.000Z',
      updatedAt: '2026-12-23T10:00:00.000Z',
      permissions: { canEdit: false, canDelete: false },
    };

    vi.mocked(projectsApi.listSheets).mockResolvedValue([sheet]);

    renderWithQuery(
      <ProjectSheetsView project={archivedProject} selectedSheetId={202} onSelectSheet={vi.fn()} />,
    );

    expect(await screen.findByText('Archived · Read-only')).toBeInTheDocument();
    expect(screen.getByText('Final QA sign-off')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^New$/i })).not.toBeInTheDocument();
  });
});
