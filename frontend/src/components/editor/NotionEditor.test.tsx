import { useState } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotionEditor } from './NotionEditor';
import { RichDescription } from './RichDescription';
import { createBlock, serializeBlocks } from './model';

function typeInto(el: HTMLElement, text: string) {
  el.focus();
  el.textContent = text;
  const node = el.firstChild;
  if (node) {
    const range = document.createRange();
    range.setStart(node, node.textContent?.length ?? 0);
    range.collapse(true);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }
  el.dispatchEvent(new InputEvent('input', { bubbles: true }));
}

afterEach(() => cleanup());

function EditorHarness({ onChange }: { onChange?: (value: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <NotionEditor
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
    />
  );
}

describe('NotionEditor', () => {
  it('turns the current block into a heading from the toolbar', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<NotionEditor value="" onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: 'Heading 1' }));

    const saved = onChange.mock.calls.at(-1)?.[0] as string;
    expect(saved).toContain('<h1>');
    expect(screen.getByRole('button', { name: 'Bulleted list' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'To-do' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Callout' })).toBeInTheDocument();
  });

  it('keeps typed text and inserts a to-do from the slash menu', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<EditorHarness onChange={onChange} />);
    typeInto(screen.getByRole('textbox'), 'Ship the homepage');
    expect(screen.getByRole('textbox').textContent).toBe('Ship the homepage');
    expect(onChange.mock.calls.at(-1)?.[0]).toContain('Ship the homepage');

    typeInto(screen.getByRole('textbox'), '/todo');
    await user.click(await screen.findByText('To-do list'));
    expect(onChange.mock.calls.at(-1)?.[0]).toContain('data-type="todo"');
  });

  it('renders a saved description with its blocks', () => {
    const value = serializeBlocks([
      createBlock({ type: 'h2', html: 'Launch notes' }),
      createBlock({ type: 'todo', html: 'Record the demo', checked: true }),
      createBlock({ type: 'callout', html: 'Keep the link private', emoji: '📌' }),
    ]);
    render(<RichDescription value={value} />);
    expect(screen.getByText('Launch notes')).toBeInTheDocument();
    expect(screen.getByText('Record the demo')).toBeInTheDocument();
    expect(screen.getByText('Keep the link private')).toBeInTheDocument();
  });
});
