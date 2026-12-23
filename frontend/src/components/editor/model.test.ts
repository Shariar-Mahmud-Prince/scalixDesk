import { describe, expect, it } from 'vitest';
import {
  blocksToMarkdown,
  createBlock,
  descriptionToPlain,
  parseDescription,
  sanitizeInline,
  serializeBlocks,
  type EditorBlock,
} from './model';

function comparable(blocks: EditorBlock[]) {
  return blocks.map(({ id: _id, ...block }) => block);
}

describe('task description document', () => {
  it('round-trips the Notion-style blocks', () => {
    const blocks = [
      createBlock({ type: 'h1', html: 'Launch <strong>plan</strong>', color: 'blue' }),
      createBlock({ type: 'paragraph', html: 'See <a href="https://example.com">spec</a> and <mark data-color="yellow">this</mark>' }),
      createBlock({ type: 'bullet', html: 'Design', indent: 0 }),
      createBlock({ type: 'bullet', html: 'Nested', indent: 1 }),
      createBlock({ type: 'numbered', html: 'First' }),
      createBlock({ type: 'numbered', html: 'Second' }),
      createBlock({ type: 'todo', html: 'Ship it', checked: true }),
      createBlock({ type: 'todo', html: 'Tell the team', checked: false }),
      createBlock({ type: 'quote', html: 'A quote' }),
      createBlock({ type: 'callout', html: 'Watch the deadline', emoji: '⚠️', bg: 'yellow' }),
      createBlock({ type: 'toggle', html: 'Details', body: 'Hidden <em>notes</em>', open: false }),
      createBlock({ type: 'code', html: 'const n = 1;\nreturn n < 2;', lang: 'typescript' }),
      createBlock({ type: 'divider' }),
    ];

    const stored = serializeBlocks(blocks);
    expect(stored.startsWith('<!--sdx-->')).toBe(true);
    expect(serializeBlocks(parseDescription(stored))).toBe(stored);
    expect(stored).toContain('<h1 data-color="blue">');
    expect(stored).toContain('data-checked="true"');
    expect(stored).toContain('data-emoji="⚠️"');
    expect(stored).toContain('data-lang="typescript"');
    expect(comparable(parseDescription(stored)).map((block) => block.type)).toEqual(blocks.map((block) => block.type));
  });

  it('keeps older plain-text descriptions as paragraphs', () => {
    const blocks = parseDescription('Line one\nLine two');
    expect(blocks.map((block) => block.html)).toEqual(['Line one', 'Line two']);
    expect(blocks.every((block) => block.type === 'paragraph')).toBe(true);
  });

  it('saves an empty document as an empty string', () => {
    expect(serializeBlocks([createBlock(), createBlock()])).toBe('');
  });

  it('strips scripts, event handlers, and unsafe links', () => {
    const clean = sanitizeInline(
      '<script>alert(1)</script><img src=x onerror="alert(1)"><a href="javascript:alert(1)">x</a><strong onclick="alert(1)">ok</strong>',
    );
    expect(clean.toLowerCase()).not.toContain('script');
    expect(clean.toLowerCase()).not.toContain('onerror');
    expect(clean.toLowerCase()).not.toContain('javascript');
    expect(clean).toContain('<strong>ok</strong>');
    expect(clean).toContain('x<strong>ok</strong>');
  });

  it('flattens a saved document to plain text', () => {
    const stored = serializeBlocks([
      createBlock({ type: 'h2', html: 'Brief' }),
      createBlock({ type: 'todo', html: 'Done', checked: true }),
      createBlock({ type: 'todo', html: 'Left', checked: false }),
      createBlock({ type: 'code', html: 'a < b' }),
    ]);
    const plain = descriptionToPlain(stored);
    expect(plain).toContain('Brief');
    expect(plain).toContain('☑ Done');
    expect(plain).toContain('☐ Left');
    expect(plain).toContain('a < b');
    expect(plain).not.toContain('<pre');
  });

  it('round-trips table and image blocks and exports to Markdown', () => {
    const blocks = [
      createBlock({ type: 'h2', html: 'Roadmap' }),
      createBlock({
        type: 'table',
        rows: [
          ['Phase', 'Owner'],
          ['Design', 'Leo'],
        ],
      }),
      createBlock({
        type: 'image',
        src: '/uploads/sheets/wireframe.png',
        caption: 'Homepage wireframe',
      }),
    ];

    const stored = serializeBlocks(blocks);
    const parsed = parseDescription(stored);
    expect(parsed.map((b) => b.type)).toEqual(['h2', 'table', 'image']);
    expect(parsed[1].rows).toEqual([
      ['Phase', 'Owner'],
      ['Design', 'Leo'],
    ]);
    expect(parsed[2].src).toBe('/uploads/sheets/wireframe.png');
    expect(parsed[2].caption).toBe('Homepage wireframe');

    const md = blocksToMarkdown(parsed, 'Q1 Plan');
    expect(md).toContain('# Q1 Plan');
    expect(md).toContain('| Phase | Owner |');
    expect(md).toContain('![Homepage wireframe](/uploads/sheets/wireframe.png)');
  });
});
