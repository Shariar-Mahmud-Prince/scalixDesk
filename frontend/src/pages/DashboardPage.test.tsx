import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { DashboardPage } from './DashboardPage';
import { dashboardApi } from '../api/client';

vi.mock('../api/client', () => ({ dashboardApi: { get: vi.fn() } }));
afterEach(cleanup);

it('replaces a failed dashboard load with a usable retry', async () => {
  const user = userEvent.setup();
  vi.mocked(dashboardApi.get).mockRejectedValue(new Error('Offline'));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DashboardPage /></QueryClientProvider>);
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load your dashboard');
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(dashboardApi.get).toHaveBeenCalledTimes(2);
});
