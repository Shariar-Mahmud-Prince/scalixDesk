import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TaskFilterBar } from './TaskFilterBar';

afterEach(() => { cleanup(); localStorage.clear(); });
const props = {
  viewMode: 'board' as const, onViewModeChange: vi.fn(),
  filters: { search: '', status: 'ALL' as const, priority: 'ALL' as const, createdById: 'ALL' as const },
  onFiltersChange: vi.fn(), creators: [], totalCount: 0, filteredCount: 0,
};

it('ignores corrupt stored presets and clears presets when changing to an unsaved board', () => {
  localStorage.setItem('sd-saved-filters:board-1', JSON.stringify([
    { id: 'valid', name: 'My tasks', filters: props.filters },
    { id: 'broken', name: 'Broken filter', filters: { search: null } },
    null,
  ]));
  const view = render(<TaskFilterBar {...props} presetKey="board-1" />);
  expect(screen.getByRole('button', { name: 'My tasks' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Broken filter' })).not.toBeInTheDocument();
  view.rerender(<TaskFilterBar {...props} presetKey="board-2" />);
  expect(screen.queryByRole('button', { name: 'My tasks' })).not.toBeInTheDocument();
});

it('ignores a non-array storage value', () => {
  localStorage.setItem('sd-saved-filters:default', '{"length": 2}');
  render(<TaskFilterBar {...props} />);
  expect(screen.getByRole('textbox', { name: 'Search tasks' })).toBeInTheDocument();
});
