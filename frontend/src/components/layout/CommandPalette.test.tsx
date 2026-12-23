import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandPalette } from './CommandPalette';
import { dashboardApi } from '../../api/client';
import { useUIStore } from '../../store/ui.store';

vi.mock('../../api/client', () => ({ dashboardApi: { search: vi.fn() } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

function renderPalette() {
  const onClose = vi.fn();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><CommandPalette open onClose={onClose} /></MemoryRouter>
  </QueryClientProvider>);
  return onClose;
}

describe('Command palette', () => {
  it('shows the keyboard selection and runs the selected action', async () => {
    const user = userEvent.setup();
    const createProject = vi.fn();
    useUIStore.setState({ setNewProjectModalOpen: createProject });
    const onClose = renderPalette();
    const input = screen.getByRole('combobox', { name: 'Search workspace' });
    expect(input).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    const selected = screen.getByRole('option', { name: 'Create New Project Space' });
    expect(selected).toHaveAttribute('aria-selected', 'true');
    expect(input).toHaveAttribute('aria-activedescendant', selected.id);
    await user.keyboard('{Enter}');
    expect(createProject).toHaveBeenCalledWith(true);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('offers a retry after a failed search instead of claiming there are no matches', async () => {
    const user = userEvent.setup();
    vi.mocked(dashboardApi.search).mockRejectedValueOnce(new Error('Offline')).mockResolvedValue({ projects: [], sheets: [], tasks: [], users: [] });
    renderPalette();
    await user.type(screen.getByRole('combobox'), 'launch');
    expect(await screen.findByRole('alert')).toHaveTextContent('Search is unavailable');
    expect(screen.queryByText(/No matches/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByText(/No matches for/)).toBeInTheDocument());
    expect(dashboardApi.search).toHaveBeenCalledTimes(2);
  });
});
