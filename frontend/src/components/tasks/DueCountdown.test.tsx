import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DueCountdown } from './DueCountdown';

describe('DueCountdown', () => {
  it('shows the hours remaining until the end of the due date', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T06:00:00.000Z'));
    render(<DueCountdown dueDate="2026-12-08" status="PENDING" />);
    expect(screen.getByText('12h left')).toBeInTheDocument();
    vi.useRealTimers();
  });
});
