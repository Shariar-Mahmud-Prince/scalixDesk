/** Notion-style task description document model. Stored as a sanitized HTML subset. */

export const DOC_MARKER = '<!--sdx-->';
export const DESCRIPTION_MAX = 20000;

export const TEXT_COLORS = [
  { id: 'default', label: 'Default', swatch: '#334155' },
  { id: 'gray', label: 'Gray', swatch: '#64748b' },
  { id: 'brown', label: 'Brown', swatch: '#92400e' },
  { id: 'orange', label: 'Orange', swatch: '#ea580c' },
  { id: 'yellow', label: 'Yellow', swatch: '#ca8a04' },
  { id: 'green', label: 'Green', swatch: '#16a34a' },
  { id: 'blue', label: 'Blue', swatch: '#2563eb' },
  { id: 'purple', label: 'Purple', swatch: '#9333ea' },
  { id: 'pink', label: 'Pink', swatch: '#db2777' },
  { id: 'red', label: 'Red', swatch: '#dc2626' },
] as const;

export const HIGHLIGHT_COLORS = [
  { id: 'default', label: 'None', swatch: 'transparent' },
  { id: 'gray', label: 'Gray', swatch: '#e2e8f0' },
  { id: 'brown', label: 'Brown', swatch: '#fde68a' },
  { id: 'orange', label: 'Orange', swatch: '#fed7aa' },
  { id: 'yellow', label: 'Yellow', swatch: '#fef08a' },
  { id: 'green', label: 'Green', swatch: '#bbf7d0' },
  { id: 'blue', label: 'Blue', swatch: '#bfdbfe' },
  { id: 'purple', label: 'Purple', swatch: '#e9d5ff' },
  { id: 'pink', label: 'Pink', swatch: '#fbcfe8' },
  { id: 'red', label: 'Red', swatch: '#fecaca' },
] as const;

export type ColorId = (typeof TEXT_COLORS)[number]['id'];

export const CALLOUT_EMOJIS = ['💡', '⚠️', '✅', '📌', '🔥', '💬', '⭐', '🚫'] as const;

export const CODE_LANGS: { id: string; label: string }[] = [
  { id: '', label: 'Plain text' },
  { id: 'javascript', label: 'JavaScript' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'json', label: 'JSON' },
  { id: 'html', label: 'HTML' },
  { id: 'css', label: 'CSS' },
  { id: 'sql', label: 'SQL' },
  { id: 'bash', label: 'Bash' },
  { id: 'python', label: 'Python' },
];

export type BlockType =
  | 'paragraph'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'numbered'
  | 'todo'
  | 'toggle'
  | 'quote'
  | 'callout'
  | 'divider'
  | 'code';

export interface EditorBlock {
  id: string;
  type: BlockType;
  /** Inline HTML, or plain text when `type` is `code`. */
  html: string;
  /** Toggle body, inline HTML. */
  body: string;
  indent: number;
  checked: boolean;
  open: boolean;
  emoji: string;
  color: string;
  bg: string;
  lang: string;
}

export interface SlashCommand {
  type: BlockType;
  label: string;
  description: string;
  keywords: string;
  group: 'Basic' | 'Lists' | 'Media';
}

export const SLASH_COMMANDS: SlashCommand[] = [
  { type: 'paragraph', label: 'Text', description: 'Plain paragraph', keywords: 'text paragraph plain', group: 'Basic' },
  { type: 'h1', label: 'Heading 1', description: 'Large heading', keywords: 'h1 heading title large #', group: 'Basic' },
  { type: 'h2', label: 'Heading 2', description: 'Medium heading', keywords: 'h2 heading subtitle ##', group: 'Basic' },
  { type: 'h3', label: 'Heading 3', description: 'Small heading', keywords: 'h3 heading ###', group: 'Basic' },
  { type: 'bullet', label: 'Bulleted list', description: 'A simple bullet', keywords: 'bullet list ul -', group: 'Lists' },
  { type: 'numbered', label: 'Numbered list', description: 'A numbered list', keywords: 'numbered ol 1', group: 'Lists' },
  { type: 'todo', label: 'To-do list', description: 'A checkbox item', keywords: 'todo task checkbox check []', group: 'Lists' },
  { type: 'toggle', label: 'Toggle list', description: 'A collapsible section', keywords: 'toggle collapse details', group: 'Lists' },
  { type: 'quote', label: 'Quote', description: 'A quoted passage', keywords: 'quote blockquote >', group: 'Basic' },
  { type: 'callout', label: 'Callout', description: 'A highlighted note', keywords: 'callout note tip warning aside', group: 'Basic' },
  { type: 'divider', label: 'Divider', description: 'A horizontal line', keywords: 'divider hr line ---', group: 'Basic' },
  { type: 'code', label: 'Code', description: 'A code block', keywords: 'code snippet pre', group: 'Media' },
];

const COLOR_IDS = new Set<string>(TEXT_COLORS.map((c) => c.id).filter((id) => id !== 'default'));
const EMOJI_SET = new Set<string>(CALLOUT_EMOJIS);
const LANG_IDS = new Set(CODE_LANGS.map((l) => l.id));

let idCounter = 0;

export function createId(): string {
  idCounter += 1;
  return `b${idCounter.toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export function createBlock(partial: Partial<EditorBlock> = {}): EditorBlock {
  return {
    id: partial.id ?? createId(),
    type: partial.type ?? 'paragraph',
    html: partial.html ?? '',
    body: partial.body ?? '',
    indent: clampIndent(partial.indent ?? 0),
    checked: partial.checked ?? false,
    open: partial.open ?? true,
    emoji: partial.emoji && EMOJI_SET.has(partial.emoji) ? partial.emoji : '💡',
    color: partial.color && COLOR_IDS.has(partial.color) ? partial.color : '',
    bg: partial.bg && COLOR_IDS.has(partial.bg) ? partial.bg : '',
    lang: partial.lang && LANG_IDS.has(partial.lang) ? partial.lang : '',
  };
}

export function clampIndent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(3, Math.trunc(value)));
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function escapeAttr(text: string): string {
  return escapeHtml(text).replace(/"/g, '&quot;');
}

export function safeHref(href: string | null | undefined): string | null {
  if (!href) return null;
  const trimmed = href.trim();
  if (/^(https?:|mailto:)/i.test(trimmed) && !/[\s"]/.test(trimmed)) return trimmed;
  return null;
}

/** Keep a small inline subset: bold, italic, underline, strike, code, link, color, highlight, line break. */
export function sanitizeInline(html: string): string {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return '';

  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return escapeHtml(node.textContent ?? '');
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as HTMLElement;
    const inner = Array.from(el.childNodes).map(walk).join('');
    const tag = el.tagName;
    if (tag === 'B' || tag === 'STRONG') return `<strong>${inner}</strong>`;
    if (tag === 'I' || tag === 'EM') return `<em>${inner}</em>`;
    if (tag === 'U') return `<u>${inner}</u>`;
    if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') return `<s>${inner}</s>`;
    if (tag === 'CODE') return `<code>${inner}</code>`;
    if (tag === 'BR') return '<br>';
    if (tag === 'A') {
      const href = safeHref(el.getAttribute('href'));
      if (!href) return inner;
      return `<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
    }
    if (tag === 'SPAN' || tag === 'MARK' || tag === 'FONT') {
      const color = el.getAttribute('data-color') ?? '';
      if (!COLOR_IDS.has(color)) return inner;
      const name = tag === 'MARK' ? 'mark' : 'span';
      return `<${name} data-color="${color}">${inner}</${name}>`;
    }
    if (tag === 'DIV' || tag === 'P') {
      if (!inner) return '';
      return `${inner}<br>`;
    }
    return inner;
  };

  return Array.from(root.childNodes)
    .map(walk)
    .join('')
    .replace(/(?:<br>)+$/g, '');
}

export function htmlToText(html: string): string {
  return sanitizeInline(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"');
}

export function isBlankParagraph(block: EditorBlock): boolean {
  return block.type === 'paragraph' && !block.color && !block.bg && htmlToText(block.html).trim() === '';
}

function colorAttrs(block: Pick<EditorBlock, 'color' | 'bg'>): string {
  const attrs: string[] = [];
  if (block.color && COLOR_IDS.has(block.color)) attrs.push(`data-color="${block.color}"`);
  if (block.bg && COLOR_IDS.has(block.bg)) attrs.push(`data-bg="${block.bg}"`);
  return attrs.length ? ` ${attrs.join(' ')}` : '';
}

function renderList(type: 'bullet' | 'numbered' | 'todo', items: EditorBlock[]): string {
  const tag = type === 'numbered' ? 'ol' : 'ul';
  const listAttr = type === 'todo' ? ' data-type="todo"' : '';
  const lis = items
    .map((item) => {
      const attrs: string[] = [];
      if (item.indent) attrs.push(`data-indent="${item.indent}"`);
      if (type === 'todo') attrs.push(`data-checked="${item.checked ? 'true' : 'false'}"`);
      if (item.color && COLOR_IDS.has(item.color)) attrs.push(`data-color="${item.color}"`);
      if (item.bg && COLOR_IDS.has(item.bg)) attrs.push(`data-bg="${item.bg}"`);
      const attr = attrs.length ? ` ${attrs.join(' ')}` : '';
      return `<li${attr}>${sanitizeInline(item.html)}</li>`;
    })
    .join('');
  return `<${tag}${listAttr}>${lis}</${tag}>`;
}

function renderBlock(block: EditorBlock): string {
  const inline = sanitizeInline(block.html);
  switch (block.type) {
    case 'h1':
      return `<h1${colorAttrs(block)}>${inline}</h1>`;
    case 'h2':
      return `<h2${colorAttrs(block)}>${inline}</h2>`;
    case 'h3':
      return `<h3${colorAttrs(block)}>${inline}</h3>`;
    case 'quote':
      return `<blockquote${colorAttrs(block)}>${inline}</blockquote>`;
    case 'callout': {
      const emoji = EMOJI_SET.has(block.emoji) ? block.emoji : '💡';
      return `<aside data-callout="1" data-emoji="${emoji}"${colorAttrs(block)}>${inline}</aside>`;
    }
    case 'toggle': {
      const open = block.open ? ' open' : '';
      return `<details data-toggle="1"${open}${colorAttrs(block)}><summary>${inline}</summary><div>${sanitizeInline(block.body)}</div></details>`;
    }
    case 'code': {
      const lang = block.lang && LANG_IDS.has(block.lang) ? ` data-lang="${block.lang}"` : '';
      return `<pre${lang}><code>${escapeHtml(block.html)}</code></pre>`;
    }
    case 'divider':
      return '<hr>';
    default:
      return `<p${colorAttrs(block)}>${inline}</p>`;
  }
}

export function serializeBlocks(blocks: EditorBlock[]): string {
  if (blocks.length === 0 || blocks.every(isBlankParagraph)) return '';
  let html = '';
  let index = 0;
  while (index < blocks.length) {
    const block = blocks[index];
    if (block.type === 'bullet' || block.type === 'numbered' || block.type === 'todo') {
      const type = block.type;
      const items: EditorBlock[] = [];
      while (index < blocks.length && blocks[index].type === type) {
        items.push(blocks[index]);
        index += 1;
      }
      html += renderList(type, items);
    } else {
      html += renderBlock(block);
      index += 1;
    }
  }
  return DOC_MARKER + html;
}

function readColor(el: HTMLElement, name: 'data-color' | 'data-bg'): string {
  const value = el.getAttribute(name) ?? '';
  return COLOR_IDS.has(value) ? value : '';
}

function elementToBlocks(el: HTMLElement): EditorBlock[] {
  const tag = el.tagName;
  const color = readColor(el, 'data-color');
  const bg = readColor(el, 'data-bg');

  if (tag === 'UL' || tag === 'OL') {
    const type: BlockType = el.getAttribute('data-type') === 'todo' ? 'todo' : tag === 'OL' ? 'numbered' : 'bullet';
    const items = Array.from(el.children).filter((child) => child.tagName === 'LI') as HTMLElement[];
    if (items.length === 0) return [createBlock({ type, color, bg })];
    return items.map((li) =>
      createBlock({
        type,
        html: sanitizeInline(li.innerHTML),
        indent: clampIndent(Number(li.getAttribute('data-indent') ?? '0')),
        checked: li.getAttribute('data-checked') === 'true',
        color: readColor(li, 'data-color') || color,
        bg: readColor(li, 'data-bg') || bg,
      }),
    );
  }

  if (tag === 'H1' || tag === 'H2' || tag === 'H3') {
    return [createBlock({ type: tag.toLowerCase() as BlockType, html: sanitizeInline(el.innerHTML), color, bg })];
  }
  if (tag === 'BLOCKQUOTE') {
    return [createBlock({ type: 'quote', html: sanitizeInline(el.innerHTML), color, bg })];
  }
  if (tag === 'ASIDE') {
    const emoji = el.getAttribute('data-emoji') ?? '💡';
    return [createBlock({ type: 'callout', html: sanitizeInline(el.innerHTML), emoji, color, bg })];
  }
  if (tag === 'DETAILS') {
    const summary = el.querySelector('summary');
    const body = el.querySelector('div');
    return [
      createBlock({
        type: 'toggle',
        html: sanitizeInline(summary?.innerHTML ?? ''),
        body: sanitizeInline(body?.innerHTML ?? ''),
        open: el.hasAttribute('open'),
        color,
        bg,
      }),
    ];
  }
  if (tag === 'PRE') {
    const lang = el.getAttribute('data-lang') ?? '';
    return [createBlock({ type: 'code', html: el.textContent ?? '', lang })];
  }
  if (tag === 'HR') return [createBlock({ type: 'divider' })];
  if (tag === 'P') return [createBlock({ type: 'paragraph', html: sanitizeInline(el.innerHTML), color, bg })];

  const text = el.textContent ?? '';
  if (!text.trim()) return [];
  return [createBlock({ html: escapeHtml(text) })];
}

export function isRichDescription(value: string | null | undefined): boolean {
  return Boolean(value && value.startsWith(DOC_MARKER));
}

export function parseDescription(value: string | null | undefined): EditorBlock[] {
  const raw = value ?? '';
  if (!raw.trim()) return [createBlock()];
  if (!raw.startsWith(DOC_MARKER)) {
    return raw.split('\n').map((line) => createBlock({ html: escapeHtml(line) }));
  }

  const doc = new DOMParser().parseFromString(raw.slice(DOC_MARKER.length), 'text/html');
  const blocks: EditorBlock[] = [];
  for (const node of Array.from(doc.body.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? '').replace(/\n/g, '');
      if (text.trim()) blocks.push(createBlock({ html: escapeHtml(text) }));
      continue;
    }
    if (node.nodeType === Node.ELEMENT_NODE) blocks.push(...elementToBlocks(node as HTMLElement));
  }
  return blocks.length ? blocks : [createBlock()];
}

export function filterCommands(query: string): SlashCommand[] {
  const q = query.trim().toLowerCase();
  if (!q) return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter((command) => {
    const hay = `${command.label} ${command.description} ${command.keywords} ${command.type}`.toLowerCase();
    return hay.includes(q);
  });
}

export function wordCount(blocks: EditorBlock[]): number {
  const text = blocks
    .map((block) => `${block.type === 'code' ? block.html : htmlToText(block.html)} ${htmlToText(block.body)}`)
    .join(' ')
    .trim();
  if (!text) return 0;
  return text.split(/\s+/).length;
}

const LIST_TYPES = new Set<BlockType>(['bullet', 'numbered', 'todo']);

export function isListType(type: BlockType): boolean {
  return LIST_TYPES.has(type);
}

export function markerFor(blocks: EditorBlock[], index: number): string | null {
  const block = blocks[index];
  if (!block) return null;
  if (block.type === 'bullet') return '•';
  if (block.type !== 'numbered') return null;
  let count = 0;
  for (let cursor = index; cursor >= 0; cursor -= 1) {
    const item = blocks[cursor];
    if (item.type !== 'numbered') break;
    if (item.indent < block.indent) break;
    if (item.indent === block.indent) count += 1;
  }
  return `${count}.`;
}

/** Plain text for places that cannot render the document, such as email quotes. */
export function descriptionToPlain(value: string | null | undefined): string {
  if (!value) return '';
  if (!value.startsWith(DOC_MARKER)) return value;
  return value
    .slice(DOC_MARKER.length)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n')
    .replace(/<li\b([^>]*)>/gi, (_match, attrs: string) => {
      if (/data-checked="true"/.test(attrs)) return '\n☑ ';
      if (/data-checked="false"/.test(attrs)) return '\n☐ ';
      return '\n• ';
    })
    .replace(/<\/(p|h1|h2|h3|li|blockquote|div|summary|pre|aside|ul|ol)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
