import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { TaskCalendarView } from './TaskCalendarView';
import type { TaskView } from '../../types';

afterEach(cleanup);

it('makes every task on a busy date reachable and shows full titles in the mobile agenda', async () => {
  const user = userEvent.setup();
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-15`;
  const tasks = Array.from({ length: 5 }, (_, index) => ({
    id: index + 1, title: `Customer delivery ${index + 1}`, status: 'PENDING', priority: 'MEDIUM',
    dueDate: date, assignedTo: { id: 1, name: 'Reviewer' },
  })) as TaskView[];
  const onSelectTask = vi.fn();
  render(<TaskCalendarView tasks={tasks} onSelectTask={onSelectTask} />);
  const grid = within(screen.getByRole('region', { name: 'Monthly task grid' }));
  expect(grid.queryByRole('button', { name: /Customer delivery 5/ })).not.toBeInTheDocument();
  await user.click(grid.getByRole('button', { name: `Show 2 more tasks for ${date}` }));
  await user.click(grid.getByRole('button', { name: /Customer delivery 5/ }));
  expect(onSelectTask).toHaveBeenCalledWith(tasks[4]);
  expect(grid.getByRole('button', { name: `Show fewer tasks for ${date}` })).toHaveAttribute('aria-expanded', 'true');
  const agenda = within(screen.getByRole('region', { name: 'Monthly task agenda' }));
  expect(agenda.getAllByRole('button')).toHaveLength(5);
  expect(agenda.getByRole('button', { name: /Customer delivery 5/ })).toHaveTextContent('Reviewer · Pending · Medium');
});
