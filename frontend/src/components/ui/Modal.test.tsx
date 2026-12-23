import { useState } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Modal } from './Modal';

afterEach(cleanup);

describe('Modal keyboard navigation', () => {
  it('traps focus, locks scrolling, and restores the trigger on close', async () => {
    const user = userEvent.setup();
    function Example() {
      const [open, setOpen] = useState(false);
      return <>
        <button onClick={() => setOpen(true)}>Open form</button>
        <Modal open={open} onClose={() => setOpen(false)} title="Edit project" subtitle="Update project details">
          <input aria-label="Project name" />
          <button>Save</button>
        </Modal>
      </>;
    }
    render(<Example />);
    await user.click(screen.getByRole('button', { name: 'Open form' }));
    expect(screen.getByRole('dialog', { name: 'Edit project' })).toHaveAccessibleDescription('Update project details');
    expect(screen.getByRole('button', { name: 'Close modal' })).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Close modal' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open form' })).toHaveFocus();
    expect(document.body.style.overflow).toBe('');
  });

  it('closes only the top dialog and keeps scrolling locked for the parent', async () => {
    const user = userEvent.setup();
    const closeParent = vi.fn();
    function Example() {
      const [childOpen, setChildOpen] = useState(false);
      return <Modal open onClose={closeParent} title="Parent">
        <button onClick={() => setChildOpen(true)}>Open child</button>
        <Modal open={childOpen} onClose={() => setChildOpen(false)} title="Child"><button>Child action</button></Modal>
      </Modal>;
    }
    render(<Example />);
    await user.click(screen.getByRole('button', { name: 'Open child' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Child' })).not.toBeInTheDocument();
    expect(closeParent).not.toHaveBeenCalled();
    expect(document.body.style.overflow).toBe('hidden');
    expect(screen.getByRole('button', { name: 'Open child' })).toHaveFocus();
  });
});
