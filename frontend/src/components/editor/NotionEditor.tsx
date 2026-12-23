import {
  forwardRef,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ClipboardEvent as ReactClipboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  Bold,
  Check,
  ChevronRight,
  Code,
  Copy,
  GripVertical,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Lightbulb,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Palette,
  Plus,
  RemoveFormatting,
  SquareCode,
  Strikethrough,
  Table as TableIcon,
  TextQuote,
  Type,
  Underline,
  Upload,
} from 'lucide-react';
import { resolveMediaUrl } from '../../lib/api';
import {
  CALLOUT_EMOJIS,
  CODE_LANGS,
  DESCRIPTION_MAX,
  HIGHLIGHT_COLORS,
  SLASH_COMMANDS,
  TEXT_COLORS,
  clampIndent,
  createBlock,
  escapeHtml,
  filterCommands,
  htmlToText,
  isListType,
  markerFor,
  parseDescription,
  safeHref,
  safeImageSrc,
  serializeBlocks,
  wordCount,
  type BlockType,
  type EditorBlock,
  type SlashCommand,
} from './model';

interface NotionEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  variant?: 'compact' | 'sheet';
  maxLength?: number;
  onUploadImage?: (file: File) => Promise<string>;
  onConvertTodoToTask?: (text: string) => void;
}

interface CaretTarget {
  id: string;
  field: 'html' | 'body';
  place: 'start' | 'end';
}

interface EditableHandle {
  getEl: () => HTMLDivElement | null;
  setHtml: (html: string) => void;
  focusAt: (place: 'start' | 'end') => void;
}

const MARKDOWN: { pattern: RegExp; type: BlockType }[] = [
  { pattern: /^###\s$/, type: 'h3' },
  { pattern: /^##\s$/, type: 'h2' },
  { pattern: /^#\s$/, type: 'h1' },
  { pattern: /^\[\]\s$/, type: 'todo' },
  { pattern: /^[-*]\s$/, type: 'bullet' },
  { pattern: /^\d+\.\s$/, type: 'numbered' },
  { pattern: /^>\s$/, type: 'quote' },
];

const CONTINUE = new Set<BlockType>(['bullet', 'numbered', 'todo', 'quote', 'callout']);

const COMMAND_ICON: Record<BlockType, ReactNode> = {
  paragraph: <Type className="h-4 w-4" />,
  h1: <Heading1 className="h-4 w-4" />,
  h2: <Heading2 className="h-4 w-4" />,
  h3: <Heading3 className="h-4 w-4" />,
  bullet: <List className="h-4 w-4" />,
  numbered: <ListOrdered className="h-4 w-4" />,
  todo: <ListChecks className="h-4 w-4" />,
  toggle: <ChevronRight className="h-4 w-4" />,
  quote: <TextQuote className="h-4 w-4" />,
  callout: <Lightbulb className="h-4 w-4" />,
  divider: <Minus className="h-4 w-4" />,
  code: <SquareCode className="h-4 w-4" />,
  table: <TableIcon className="h-4 w-4" />,
  image: <ImageIcon className="h-4 w-4" />,
};

function textBeforeCaret(el: HTMLElement): string {
  const sel = window.getSelection();
  if (!sel?.rangeCount || !sel.anchorNode || !el.contains(sel.anchorNode)) return '';
  const range = sel.getRangeAt(0).cloneRange();
  range.collapse(true);
  range.setStart(el, 0);
  return range.toString();
}

function caretAtStart(el: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel?.isCollapsed || !sel.rangeCount || !sel.anchorNode || !el.contains(sel.anchorNode)) return false;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.setEnd(sel.anchorNode, sel.anchorOffset);
  return range.toString() === '';
}

function caretAtEnd(el: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel?.isCollapsed || !sel.rangeCount || !sel.anchorNode || !el.contains(sel.anchorNode)) return false;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.setStart(sel.anchorNode, sel.anchorOffset);
  return range.toString() === '';
}

function deleteBeforeCaret(el: HTMLElement) {
  const sel = window.getSelection();
  if (!sel?.rangeCount || !sel.anchorNode || !el.contains(sel.anchorNode)) return;
  const range = sel.getRangeAt(0).cloneRange();
  range.collapse(true);
  range.setStart(el, 0);
  range.deleteContents();
}

function fragmentToHtml(fragment: DocumentFragment): string {
  const holder = document.createElement('div');
  holder.appendChild(fragment);
  return holder.innerHTML;
}

function splitHtml(el: HTMLElement): { before: string; after: string } {
  const sel = window.getSelection();
  if (!sel?.rangeCount || !sel.anchorNode || !el.contains(sel.anchorNode)) {
    return { before: el.innerHTML, after: '' };
  }
  const range = sel.getRangeAt(0);
  const beforeRange = range.cloneRange();
  beforeRange.selectNodeContents(el);
  beforeRange.setEnd(range.startContainer, range.startOffset);
  const afterRange = range.cloneRange();
  afterRange.selectNodeContents(el);
  afterRange.setStart(range.endContainer, range.endOffset);
  return {
    before: fragmentToHtml(beforeRange.cloneContents()),
    after: fragmentToHtml(afterRange.cloneContents()),
  };
}

function readSlash(el: HTMLElement): string | null {
  const fromCaret = /(?:^|\s)\/([^\s/]*)$/.exec(textBeforeCaret(el));
  if (fromCaret) return fromCaret[1] ?? '';
  const whole = /^\/([^\s/]*)$/.exec(el.textContent ?? '');
  if (whole) return whole[1] ?? '';
  return null;
}

function deleteSlashToken(el: HTMLElement, query: string) {
  const sel = window.getSelection();
  const token = `/${query}`;
  const node = sel?.anchorNode;
  const offset = sel?.anchorOffset ?? 0;
  if (node && node.nodeType === Node.TEXT_NODE && node.textContent) {
    const start = offset - token.length;
    if (start >= 0 && node.textContent.slice(start, offset) === token) {
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, offset);
      range.deleteContents();
      return;
    }
  }
  if ((el.textContent ?? '').trim() === token) el.innerHTML = '';
}

function focusPoint(el: HTMLElement, place: 'start' | 'end') {
  el.focus();
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(place === 'start');
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function clientRect(range: Range | null | undefined): DOMRect | null {
  if (!range || typeof range.getBoundingClientRect !== 'function') return null;
  try {
    return range.getBoundingClientRect();
  } catch {
    return null;
  }
}

function placeMenu(rect: DOMRect, width = 280, height = 320) {
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  let top = rect.bottom + 6;
  if (top + height > window.innerHeight) top = Math.max(8, rect.top - height - 6);
  return { top, left };
}

function refKey(id: string, field: 'html' | 'body') {
  return field === 'body' ? `${id}:body` : id;
}

const Editable = forwardRef<EditableHandle, {
  initialHtml: string;
  plain?: boolean;
  placeholder?: string;
  empty: boolean;
  className?: string;
  onInput: () => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  onPaste: (event: ReactClipboardEvent<HTMLDivElement>) => void;
  onFocus: () => void;
}>(function Editable({ initialHtml, plain = false, placeholder, empty, className, onInput, onKeyDown, onPaste, onFocus }, ref) {
  const local = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = local.current;
    if (!el) return;
    if (plain) el.textContent = initialHtml;
    else el.innerHTML = initialHtml;
    // Apply only when this editable mounts. Later keystrokes stay in the DOM.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={(node) => {
        local.current = node;
        if (typeof ref === 'function') ref(node ? handle(node) : null);
        else if (ref) ref.current = node ? handle(node) : null;
      }}
      contentEditable
      role="textbox"
      aria-multiline="true"
      spellCheck={!plain}
      data-placeholder={placeholder || undefined}
      data-empty={empty ? 'true' : 'false'}
      className={`notion-editable ${className ?? ''}`}
      onInput={onInput}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onFocus={onFocus}
    />
  );

  function handle(node: HTMLDivElement): EditableHandle {
    return {
      getEl: () => node,
      setHtml: (html: string) => {
        if (plain) node.textContent = html;
        else node.innerHTML = html;
      },
      focusAt: (place) => focusPoint(node, place),
    };
  }
});

export function NotionEditor({
  value,
  onChange,
  placeholder = "Write, or type '/' for commands",
  variant = 'compact',
  maxLength = DESCRIPTION_MAX,
  onUploadImage,
  onConvertTodoToTask,
}: NotionEditorProps) {
  const [blocks, setBlocks] = useState<EditorBlock[]>(() => parseDescription(value));
  const [slash, setSlash] = useState<{ blockId: string; query: string; index: number; top: number; left: number } | null>(null);
  const [bubble, setBubble] = useState<{ top: number; left: number } | null>(null);
  const [blockMenu, setBlockMenu] = useState<{ id: string; top: number; left: number } | null>(null);
  const [colorsFor, setColorsFor] = useState<'bubble' | 'block' | null>(null);
  const [linkBox, setLinkBox] = useState<{ top: number; left: number; value: string } | null>(null);
  const [emojiFor, setEmojiFor] = useState<string | null>(null);
  const [focus, setFocus] = useState<CaretTarget | null>(null);
  const [marks, setMarks] = useState({ bold: false, italic: false, underline: false, strike: false });
  const [tooLong, setTooLong] = useState(false);
  const [paletteAnchor, setPaletteAnchor] = useState<{ top: number; left: number } | null>(null);
  const [dropId, setDropId] = useState<string | null>(null);

  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const emitted = useRef<string | null>(null);
  const editRefs = useRef(new Map<string, EditableHandle>());
  const pendingFocus = useRef<CaretTarget | null>(null);
  const slashRef = useRef(slash);
  slashRef.current = slash;
  const savedRange = useRef<Range | null>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);
  const dragId = useRef<string | null>(null);

  useEffect(() => {
    if (value === emitted.current) return;
    if (value === serializeBlocks(blocksRef.current)) {
      emitted.current = value;
      return;
    }
    emitted.current = value;
    setBlocks(parseDescription(value));
    setSlash(null);
  }, [value]);

  useLayoutEffect(() => {
    const pending = pendingFocus.current;
    if (!pending) return;
    const handle = editRefs.current.get(refKey(pending.id, pending.field));
    if (!handle) return;
    pendingFocus.current = null;
    handle.focusAt(pending.place);
  }, [blocks]);

  const commit = (next: EditorBlock[]) => {
    blocksRef.current = next;
    setBlocks(next);
    const serialized = serializeBlocks(next);
    emitted.current = serialized;
    setTooLong(serialized.length > maxLength);
    onChange(serialized);
  };

  const readLive = (block: EditorBlock, field: 'html' | 'body') => {
    const handle = editRefs.current.get(refKey(block.id, field));
    const el = handle?.getEl();
    if (!el) return field === 'body' ? block.body : block.html;
    if (block.type === 'code' && field === 'html') return el.innerText.replace(/\u00a0/g, ' ');
    return el.innerHTML;
  };

  const snapshot = (list: EditorBlock[]) =>
    list.map((block) => ({
      ...block,
      html: readLive(block, 'html'),
      body: block.type === 'toggle' ? readLive(block, 'body') : block.body,
    }));

  const rememberSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) savedRange.current = sel.getRangeAt(0).cloneRange();
  };

  const syncMarks = () => {
    try {
      setMarks({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strike: document.queryCommandState('strikeThrough'),
      });
    } catch {
      setMarks({ bold: false, italic: false, underline: false, strike: false });
    }
  };

  useEffect(() => {
    const onSelect = () => {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
        setBubble(null);
        syncMarks();
        return;
      }
      const node = sel.anchorNode;
      const shell = shellRef.current;
      if (!node || !shell?.contains(node)) {
        setBubble(null);
        return;
      }
      const host = (node instanceof Element ? node : node.parentElement)?.closest('[data-type]');
      if (host?.getAttribute('data-type') === 'code') {
        setBubble(null);
        return;
      }
      const rect = clientRect(sel.getRangeAt(0));
      if (!rect || (!rect.width && !rect.height)) {
        setBubble(null);
        return;
      }
      setBubble({ top: rect.top, left: rect.left + rect.width / 2 });
      syncMarks();
    };
    document.addEventListener('selectionchange', onSelect);
    return () => document.removeEventListener('selectionchange', onSelect);
  }, []);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (target instanceof Element && target.closest('[data-notion-menu]')) return;
      if (shellRef.current?.contains(target)) return;
      setSlash(null);
      setBlockMenu(null);
      setColorsFor(null);
      setLinkBox(null);
      setEmojiFor(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const updateSlash = (id: string, el: HTMLElement) => {
    const query = readSlash(el);
    if (query === null) {
      setSlash(null);
      return;
    }
    const selection = window.getSelection();
    const caret = selection && selection.rangeCount > 0 ? clientRect(selection.getRangeAt(0)) : null;
    const pos = placeMenu(caret && (caret.bottom || caret.top) ? caret : el.getBoundingClientRect(), 280, 300);
    setSlash((prev) => ({
      blockId: id,
      query,
      index: prev && prev.blockId === id && prev.query === query ? prev.index : 0,
      top: pos.top,
      left: pos.left,
    }));
  };

  const activeBlockId = focus?.id ?? blocks[0]?.id ?? null;

  const patchBlock = (id: string, partial: Partial<EditorBlock>, place?: CaretTarget['place']) => {
    const next = snapshot(blocksRef.current).map((block) => (block.id === id ? { ...block, ...partial } : block));
    if (place) pendingFocus.current = { id, field: 'html', place };
    commit(next);
  };

  const changeType = (id: string, type: BlockType) => {
    const next = snapshot(blocksRef.current).map((block) => {
      if (block.id !== id) return block;
      let html = block.html;
      if (block.type === 'code' && type !== 'code') html = escapeHtml(block.html);
      if (type === 'code' && block.type !== 'code') html = htmlToText(block.html);
      return createBlock({
        ...block,
        id: block.id,
        type,
        html,
        checked: type === 'todo' ? block.checked : false,
        open: true,
      });
    });
    if (type === 'divider') {
      const followed = ensureAfter(next, id);
      pendingFocus.current = followed.focus;
      commit(followed.list);
      return;
    }
    pendingFocus.current = { id, field: 'html', place: 'start' };
    commit(next);
    setSlash(null);
    setBlockMenu(null);
  };

  const ensureAfter = (list: EditorBlock[], id: string) => {
    const index = list.findIndex((block) => block.id === id);
    const next = list[index + 1];
    if (next && next.type !== 'divider') return { list, focus: { id: next.id, field: 'html' as const, place: 'start' as const } };
    const created = createBlock();
    const copy = [...list];
    copy.splice(index + 1, 0, created);
    return { list: copy, focus: { id: created.id, field: 'html' as const, place: 'start' as const } };
  };

  const applyCommand = (type: BlockType) => {
    const menu = slashRef.current;
    if (!menu) return;
    const handle = editRefs.current.get(menu.blockId);
    const el = handle?.getEl() ?? null;
    if (el) deleteSlashToken(el, menu.query);
    setSlash(null);
    const remaining = (el?.textContent ?? '').replace(/\u00a0/g, '').trim();
    if (!remaining) {
      if (el) el.innerHTML = '';
      changeType(menu.blockId, type);
      return;
    }
    const list = snapshot(blocksRef.current);
    const index = list.findIndex((block) => block.id === menu.blockId);
    if (index < 0) return;
    const created = createBlock({ type });
    const copy = [...list];
    copy.splice(index + 1, 0, created);
    if (type === 'divider') {
      const paragraph = createBlock();
      copy.splice(index + 2, 0, paragraph);
      pendingFocus.current = { id: paragraph.id, field: 'html', place: 'start' };
    } else {
      pendingFocus.current = { id: created.id, field: 'html', place: 'start' };
    }
    commit(copy);
  };

  const insertAfter = (id: string) => {
    const created = createBlock();
    const list = snapshot(blocksRef.current);
    const index = list.findIndex((block) => block.id === id);
    const copy = [...list];
    copy.splice(index + 1, 0, created);
    pendingFocus.current = { id: created.id, field: 'html', place: 'start' };
    commit(copy);
    const open = () => {
      const handle = editRefs.current.get(created.id);
      const el = handle?.getEl();
      if (!el) return;
      const pos = placeMenu(el.getBoundingClientRect(), 280, 300);
      setSlash({ blockId: created.id, query: '', index: 0, top: pos.top, left: pos.left });
    };
    requestAnimationFrame(open);
  };

  const moveBlock = (id: string, direction: -1 | 1) => {
    const list = snapshot(blocksRef.current);
    const index = list.findIndex((block) => block.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= list.length) return;
    const copy = [...list];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    commit(copy);
  };

  const duplicateBlock = (id: string) => {
    const list = snapshot(blocksRef.current);
    const index = list.findIndex((block) => block.id === id);
    if (index < 0) return;
    const created = createBlock({ ...list[index], id: undefined });
    const copy = [...list];
    copy.splice(index + 1, 0, created);
    pendingFocus.current = { id: created.id, field: 'html', place: 'end' };
    commit(copy);
    setBlockMenu(null);
  };

  const deleteBlock = (id: string) => {
    const list = snapshot(blocksRef.current);
    if (list.length === 1) {
      pendingFocus.current = { id: list[0].id, field: 'html', place: 'start' };
      commit([createBlock({ id: list[0].id })]);
      setBlockMenu(null);
      return;
    }
    const index = list.findIndex((block) => block.id === id);
    const copy = list.filter((block) => block.id !== id);
    const neighbor = copy[Math.max(0, index - 1)];
    pendingFocus.current = { id: neighbor.id, field: 'html', place: 'end' };
    commit(copy);
    setBlockMenu(null);
  };

  const format = (command: string) => {
    shellRef.current?.querySelector<HTMLElement>('.notion-editable:focus')?.focus();
    document.execCommand(command);
    if (activeBlockId) commit(snapshot(blocksRef.current));
    syncMarks();
  };

  const clearFormatting = () => {
    document.execCommand('removeFormat');
    document.execCommand('unlink');
    if (!activeBlockId) return;
    const block = blocksRef.current.find((item) => item.id === activeBlockId);
    if (!block) return;
    const el = editRefs.current.get(activeBlockId)?.getEl();
    if (el) {
      el.querySelectorAll('span[data-color], mark[data-color]').forEach((node) => {
        const parent = node.parentNode;
        while (node.firstChild) parent?.insertBefore(node.firstChild, node);
        node.remove();
      });
    }
    patchBlock(activeBlockId, { color: '', bg: '' });
  };

  const applyColor = (kind: 'color' | 'bg', colorId: string) => {
    const sel = window.getSelection();
    const collapsed = !sel || sel.isCollapsed;
    if (collapsed || colorsFor === 'block') {
      if (!activeBlockId && colorsFor !== 'block') return;
      const id = colorsFor === 'block' && blockMenu ? blockMenu.id : activeBlockId;
      if (!id) return;
      patchBlock(id, { [kind]: colorId === 'default' ? '' : colorId });
      setColorsFor(null);
      return;
    }
    if (colorId === 'default') {
      document.execCommand('removeFormat');
    } else {
      const text = sel.toString();
      const tag = kind === 'bg' ? 'mark' : 'span';
      document.execCommand('insertHTML', false, `<${tag} data-color="${colorId}">${escapeHtml(text)}</${tag}>`);
    }
    if (activeBlockId) commit(snapshot(blocksRef.current));
    setColorsFor(null);
    setBubble(null);
  };

  const openLink = () => {
    rememberSelection();
    const sel = window.getSelection();
    const rect = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).getBoundingClientRect() : null;
    const pos = placeMenu(rect && rect.bottom ? rect : new DOMRect(window.innerWidth / 2, 120, 0, 0), 280, 56);
    setLinkBox({ top: pos.top, left: pos.left, value: 'https://' });
    setBubble(null);
  };

  const applyLink = () => {
    const href = safeHref(linkBox?.value ?? '');
    if (!href || !savedRange.current) return;
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(savedRange.current);
    document.execCommand('createLink', false, href);
    commit(snapshot(blocksRef.current));
    setLinkBox(null);
  };

  const onInput = (id: string, field: 'html' | 'body') => {
    const handle = editRefs.current.get(refKey(id, field));
    const el = handle?.getEl();
    const current = blocksRef.current.find((block) => block.id === id);
    if (!el || !current || current.type === 'code' || field === 'body') {
      if (el && field === 'html') updateSlash(id, el);
      commit(snapshot(blocksRef.current));
      return;
    }
    const text = el.textContent ?? '';
    if (text === '---') {
      el.innerHTML = '';
      const converted = snapshot(blocksRef.current).map((block) =>
        block.id === id ? { ...block, type: 'divider' as const, html: '' } : block,
      );
      const followed = ensureAfter(converted, id);
      pendingFocus.current = followed.focus;
      setSlash(null);
      commit(followed.list);
      return;
    }
    if (text === '```') {
      el.textContent = '';
      patchBlock(id, { type: 'code', html: '' }, 'start');
      setSlash(null);
      return;
    }
    const before = textBeforeCaret(el);
    const shortcut = MARKDOWN.find((item) => item.pattern.test(before));
    if (shortcut) {
      deleteBeforeCaret(el);
      patchBlock(id, { type: shortcut.type, checked: false }, 'start');
      setSlash(null);
      return;
    }
    updateSlash(id, el);
    commit(snapshot(blocksRef.current));
  };

  const onPaste = (id: string, field: 'html' | 'body', event: ReactClipboardEvent<HTMLDivElement>) => {
    event.preventDefault();
    const text = event.clipboardData.getData('text/plain').replace(/\r\n/g, '\n');
    const block = blocksRef.current.find((item) => item.id === id);
    const el = editRefs.current.get(refKey(id, field))?.getEl();
    if (!block || !el) return;
    if (block.type === 'code' || field === 'body' || !text.includes('\n')) {
      document.execCommand('insertText', false, text);
      commit(snapshot(blocksRef.current));
      return;
    }
    const selection = window.getSelection();
    selection?.deleteFromDocument();
    const { before, after } = splitHtml(el);
    const lines = text.split('\n');
    el.innerHTML = `${before}${escapeHtml(lines[0])}`;
    const extras = lines.slice(1).map((line, index) =>
      createBlock({
        html: `${escapeHtml(line)}${index === lines.length - 2 ? after : ''}`,
      }),
    );
    const list = snapshot(blocksRef.current);
    const index = list.findIndex((item) => item.id === id);
    const copy = [...list];
    copy.splice(index + 1, 0, ...extras);
    const last = extras[extras.length - 1];
    pendingFocus.current = { id: last.id, field: 'html', place: 'end' };
    commit(copy);
  };

  const focusNeighbor = (id: string, field: 'html' | 'body', direction: -1 | 1) => {
    const order: CaretTarget[] = [];
    for (const block of blocksRef.current) {
      if (block.type === 'divider') continue;
      order.push({ id: block.id, field: 'html', place: 'start' });
      if (block.type === 'toggle' && block.open) order.push({ id: block.id, field: 'body', place: 'start' });
    }
    const index = order.findIndex((item) => item.id === id && item.field === field);
    const next = order[index + direction];
    if (!next) return false;
    editRefs.current.get(refKey(next.id, next.field))?.focusAt(direction < 0 ? 'end' : 'start');
    return true;
  };

  const onKeyDown = (id: string, field: 'html' | 'body', event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    const menu = slashRef.current;
    if (menu && menu.blockId === id && field === 'html') {
      const commands = filterCommands(menu.query);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        setSlash((prev) =>
          prev ? { ...prev, index: (prev.index + delta + commands.length) % Math.max(commands.length, 1) } : prev,
        );
        return;
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        const command = commands[menu.index] ?? commands[0];
        if (command) applyCommand(command.type);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setSlash(null);
        return;
      }
    }

    if (event.key === 'Escape' && (blockMenu || linkBox || colorsFor || emojiFor)) {
      event.preventDefault();
      event.stopPropagation();
      setBlockMenu(null);
      setLinkBox(null);
      setColorsFor(null);
      setEmojiFor(null);
      return;
    }

    const block = blocksRef.current.find((item) => item.id === id);
    const el = editRefs.current.get(refKey(id, field))?.getEl();
    if (!block || !el) return;
    const mod = event.metaKey || event.ctrlKey;

    if (mod && !event.altKey && block.type !== 'code') {
      const key = event.key.toLowerCase();
      if (key === 'b') {
        event.preventDefault();
        format('bold');
        return;
      }
      if (key === 'i') {
        event.preventDefault();
        format('italic');
        return;
      }
      if (key === 'u') {
        event.preventDefault();
        format('underline');
        return;
      }
      if (key === 'e') {
        event.preventDefault();
        wrapCode();
        return;
      }
      if (event.shiftKey && key === 's' || event.shiftKey && key === 'x') {
        event.preventDefault();
        format('strikeThrough');
        return;
      }
      if (key === 'k') {
        event.preventDefault();
        openLink();
        return;
      }
    }

    if (event.key === 'Tab' && (isListType(block.type) || block.type === 'toggle')) {
      event.preventDefault();
      patchBlock(id, { indent: clampIndent(block.indent + (event.shiftKey ? -1 : 1)) });
      return;
    }

    if (event.key === 'Enter' && block.type === 'code') {
      event.preventDefault();
      if (mod) {
        const followed = ensureAfter(snapshot(blocksRef.current), id);
        pendingFocus.current = followed.focus;
        commit(followed.list);
        return;
      }
      document.execCommand('insertText', false, '\n');
      commit(snapshot(blocksRef.current));
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.shiftKey) {
        document.execCommand('insertHTML', false, '<br>');
        commit(snapshot(blocksRef.current));
        return;
      }
      if (field === 'html' && block.type === 'toggle') {
        editRefs.current.get(refKey(id, 'body'))?.focusAt('start');
        return;
      }
      const empty = (el.textContent ?? '').replace(/\u00a0/g, '').trim() === '';
      if (empty && field === 'html' && isListType(block.type) && block.indent > 0) {
        patchBlock(id, { indent: block.indent - 1 });
        return;
      }
      if (empty && field === 'html' && (CONTINUE.has(block.type) || block.type === 'toggle')) {
        patchBlock(id, { type: 'paragraph', indent: 0 });
        return;
      }
      const { before, after } = splitHtml(el);
      el.innerHTML = before;
      const nextType = field === 'html' && CONTINUE.has(block.type) ? block.type : 'paragraph';
      const created = createBlock({
        type: nextType,
        html: after,
        indent: nextType === block.type && isListType(block.type) ? block.indent : 0,
        emoji: block.emoji,
      });
      const list = snapshot(blocksRef.current);
      if (field === 'body') {
        const copy = list.map((item) => (item.id === id ? { ...item, body: before } : item));
        const index = copy.findIndex((item) => item.id === id);
        copy.splice(index + 1, 0, created);
        pendingFocus.current = { id: created.id, field: 'html', place: 'start' };
        commit(copy);
        return;
      }
      const index = list.findIndex((item) => item.id === id);
      const copy = [...list];
      copy.splice(index + 1, 0, created);
      pendingFocus.current = { id: created.id, field: 'html', place: 'start' };
      commit(copy);
      return;
    }

    if (event.key === 'Backspace' && caretAtStart(el)) {
      const empty = (el.textContent ?? '').replace(/\u00a0/g, '').trim() === '';
      if (field === 'body') {
        event.preventDefault();
        editRefs.current.get(refKey(id, 'html'))?.focusAt('end');
        return;
      }
      if (isListType(block.type) && block.indent > 0) {
        event.preventDefault();
        patchBlock(id, { indent: block.indent - 1 });
        return;
      }
      if (block.type !== 'paragraph') {
        event.preventDefault();
        const html = block.type === 'code' ? escapeHtml(readLive(block, 'html')) : block.html;
        patchBlock(id, { type: 'paragraph', html, indent: 0 }, 'start');
        return;
      }
      const list = snapshot(blocksRef.current);
      const index = list.findIndex((item) => item.id === id);
      if (index <= 0) return;
      event.preventDefault();
      const prev = list[index - 1];
      if (prev.type === 'divider' || empty) {
        const copy = list.filter((item) => item.id !== (empty ? id : prev.id));
        const neighbor = empty ? copy[Math.max(0, index - 1)] : prev;
        if (neighbor && neighbor.type !== 'divider') pendingFocus.current = { id: neighbor.id, field: 'html', place: 'end' };
        commit(copy.length ? copy : [createBlock()]);
        return;
      }
      const prevEl = editRefs.current.get(prev.id)?.getEl();
      if (!prevEl || prev.type === 'code' || prev.type === 'toggle') {
        editRefs.current.get(refKey(prev.id, prev.type === 'toggle' ? 'body' : 'html'))?.focusAt('end');
        return;
      }
      const boundary = prevEl.textContent?.length ?? 0;
      prevEl.innerHTML = `${prevEl.innerHTML}${el.innerHTML}`;
      const copy = snapshot(blocksRef.current).filter((item) => item.id !== id);
      commit(copy);
      requestAnimationFrame(() => {
        const node = editRefs.current.get(prev.id)?.getEl();
        if (!node) return;
        setCaretByCount(node, boundary);
      });
    }

    if (event.key === 'ArrowUp' && caretAtStart(el)) {
      if (focusNeighbor(id, field, -1)) event.preventDefault();
    }
    if (event.key === 'ArrowDown' && caretAtEnd(el)) {
      if (focusNeighbor(id, field, 1)) event.preventDefault();
    }
  };

  const wrapCode = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const text = sel.toString();
    document.execCommand('insertHTML', false, `<code>${escapeHtml(text)}</code>`);
    if (activeBlockId) commit(snapshot(blocksRef.current));
  };

  const commands = slash ? filterCommands(slash.query) : [];
  const words = wordCount(blocks);

  const activeType = blocks.find((block) => block.id === activeBlockId)?.type;

  const tool = (label: string, active: boolean, onClick: () => void, icon: ReactNode) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={`notion-tool ${active ? 'is-active' : ''}`}
    >
      {icon}
    </button>
  );

  const chip = (label: string, title: string, type: EditorBlock['type']) => (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={activeType === type}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => activeBlockId && changeType(activeBlockId, type)}
      className={`notion-chip ${activeType === type ? 'is-active' : ''}`}
    >
      {label}
    </button>
  );

  return (
    <div ref={shellRef} className={`notion-editor notion-surface ${variant === 'sheet' ? 'notion-editor-sheet' : ''}`}>
      <div className="notion-toolbar" onMouseDown={(event) => event.preventDefault()}>
        <div className="notion-toolbar-row">
          {chip('Text', 'Text', 'paragraph')}
          {chip('H1', 'Heading 1', 'h1')}
          {chip('H2', 'Heading 2', 'h2')}
          {chip('H3', 'Heading 3', 'h3')}
          <span className="notion-tool-gap" />
          {chip('List', 'Bulleted list', 'bullet')}
          {chip('1.', 'Numbered list', 'numbered')}
          {chip('To-do', 'To-do', 'todo')}
          {chip('Toggle', 'Toggle', 'toggle')}
          <span className="notion-tool-gap" />
          {chip('Quote', 'Quote', 'quote')}
          {chip('Callout', 'Callout', 'callout')}
          {chip('—', 'Divider', 'divider')}
          {chip('Code', 'Code block', 'code')}
          {chip('Table', 'Table', 'table')}
          {chip('Image', 'Image', 'image')}
        </div>
        <div className="notion-toolbar-row">
          {tool('Bold · Ctrl+B', marks.bold, () => format('bold'), <Bold className="h-3.5 w-3.5" />)}
          {tool('Italic · Ctrl+I', marks.italic, () => format('italic'), <Italic className="h-3.5 w-3.5" />)}
          {tool('Underline · Ctrl+U', marks.underline, () => format('underline'), <Underline className="h-3.5 w-3.5" />)}
          {tool('Strikethrough · Ctrl+Shift+S', marks.strike, () => format('strikeThrough'), <Strikethrough className="h-3.5 w-3.5" />)}
          <span className="notion-tool-gap" />
          {tool('Inline code · Ctrl+E', false, () => wrapCode(), <Code className="h-3.5 w-3.5" />)}
          {tool('Link · Ctrl+K', false, openLink, <Link2 className="h-3.5 w-3.5" />)}
          {tool('Clear formatting', false, clearFormatting, <RemoveFormatting className="h-3.5 w-3.5" />)}
          {tool('Color', colorsFor === 'bubble', () => {
            const rect = shellRef.current?.getBoundingClientRect();
            setPaletteAnchor(rect ? { top: rect.bottom - 28, left: Math.max(8, rect.right - 248) } : { top: 80, left: 80 });
            setColorsFor((open) => (open === 'bubble' ? null : 'bubble'));
          }, <Palette className="h-3.5 w-3.5" />)}
        </div>
      </div>

      <div className="notion-canvas">
        {blocks.map((block, index) => (
          <BlockRow
            key={block.id}
            block={block}
            marker={markerFor(blocks, index)}
            placeholder={index === 0 && blocks.length === 1 ? placeholder : ''}
            dropping={dropId === block.id}
            emojiOpen={emojiFor === block.id}
            setRef={(field, handle) => {
              const key = refKey(block.id, field);
              if (handle) editRefs.current.set(key, handle);
              else editRefs.current.delete(key);
            }}
            onInput={(field) => onInput(block.id, field)}
            onKeyDown={(field, event) => onKeyDown(block.id, field, event)}
            onPaste={(field, event) => onPaste(block.id, field, event)}
            onFocus={(field) => setFocus({ id: block.id, field, place: 'start' })}
            onCheck={() => patchBlock(block.id, { checked: !block.checked })}
            onToggle={() => patchBlock(block.id, { open: !block.open })}
            onEmoji={(emoji) => {
              patchBlock(block.id, { emoji });
              setEmojiFor(null);
            }}
            onEmojiOpen={() => setEmojiFor((current) => (current === block.id ? null : block.id))}
            onLang={(lang) => patchBlock(block.id, { lang })}
            onUpdateRows={(rows) => patchBlock(block.id, { rows })}
            onUpdateImage={(partial) => patchBlock(block.id, partial)}
            onUploadImage={onUploadImage}
            onConvertTodoToTask={onConvertTodoToTask}
            onInsert={() => insertAfter(block.id)}
            onMenu={(rect) => {
              const pos = placeMenu(rect, 240, 360);
              setBlockMenu({ id: block.id, top: pos.top, left: pos.left });
              setColorsFor(null);
              setSlash(null);
            }}
            onDragStart={() => {
              dragged.current = true;
              dragId.current = block.id;
            }}
            onDragEnd={() => setDropId(null)}
            onDragOver={() => setDropId(block.id)}
            onDrop={() => {
              const from = dragId.current;
              setDropId(null);
              if (!from || from === block.id) return;
              const list = snapshot(blocksRef.current);
              const fromIndex = list.findIndex((item) => item.id === from);
              const toIndex = list.findIndex((item) => item.id === block.id);
              if (fromIndex < 0 || toIndex < 0) return;
              const copy = [...list];
              const [item] = copy.splice(fromIndex, 1);
              copy.splice(toIndex, 0, item);
              commit(copy);
            }}
            ignoreClick={() => {
              if (!dragged.current) return false;
              dragged.current = false;
              return true;
            }}
          />
        ))}
      </div>

      <div className="notion-footer">
        <span>Type / to insert a block</span>
        <span className={tooLong ? 'text-rose-600' : undefined}>
          {words} {words === 1 ? 'word' : 'words'}
          {tooLong ? ' · too long to save' : ''}
        </span>
      </div>

      {slash &&
        createPortal(
          <div data-notion-menu className="notion-menu" style={{ top: slash.top, left: slash.left }}>
            <div className="notion-menu-scroll">
              {commands.length === 0 && <p className="px-3 py-2 text-xs text-slate-400">No matching blocks</p>}
              {commands.map((command, index) => (
                <SlashRow
                  key={command.type}
                  command={command}
                  active={index === slash.index}
                  showGroup={index === 0 || commands[index - 1].group !== command.group}
                  onHover={() => setSlash((prev) => (prev ? { ...prev, index } : prev))}
                  onPick={() => applyCommand(command.type)}
                />
              ))}
            </div>
          </div>,
          document.body,
        )}

      {bubble &&
        createPortal(
          <div
            data-notion-menu
            className="notion-bubble"
            style={{ top: Math.max(8, bubble.top - 44), left: bubble.left }}
            onMouseDown={(event) => event.preventDefault()}
          >
            <button type="button" className={`notion-tool ${marks.bold ? 'is-active' : ''}`} aria-label="Bold" onClick={() => format('bold')}><Bold className="h-3.5 w-3.5" /></button>
            <button type="button" className={`notion-tool ${marks.italic ? 'is-active' : ''}`} aria-label="Italic" onClick={() => format('italic')}><Italic className="h-3.5 w-3.5" /></button>
            <button type="button" className={`notion-tool ${marks.underline ? 'is-active' : ''}`} aria-label="Underline" onClick={() => format('underline')}><Underline className="h-3.5 w-3.5" /></button>
            <button type="button" className={`notion-tool ${marks.strike ? 'is-active' : ''}`} aria-label="Strikethrough" onClick={() => format('strikeThrough')}><Strikethrough className="h-3.5 w-3.5" /></button>
            <button type="button" className="notion-tool" aria-label="Inline code" onClick={() => wrapCode()}><Code className="h-3.5 w-3.5" /></button>
            <button type="button" className="notion-tool" aria-label="Link" onClick={openLink}><Link2 className="h-3.5 w-3.5" /></button>
            <button type="button" className="notion-tool" aria-label="Color" onClick={() => setColorsFor('bubble')}><Palette className="h-3.5 w-3.5" /></button>
          </div>,
          document.body,
        )}

      {colorsFor &&
        createPortal(
          <div data-notion-menu className="notion-menu notion-palette" style={paletteStyle(colorsFor, paletteAnchor, bubble, blockMenu)}>
            <p className="notion-menu-label">Text color</p>
            <div className="notion-swatches">
              {TEXT_COLORS.map((color) => (
                <button key={color.id} type="button" title={color.label} aria-label={`Text ${color.label}`} className="notion-swatch" onClick={() => applyColor('color', color.id)}>
                  <span style={{ background: color.id === 'default' ? 'linear-gradient(135deg,#fff,#fff 46%,#e11d48 48%,#e11d48 52%,#fff 54%)' : color.swatch }} />
                </button>
              ))}
            </div>
            <p className="notion-menu-label">Highlight</p>
            <div className="notion-swatches">
              {HIGHLIGHT_COLORS.map((color) => (
                <button key={color.id} type="button" title={color.label} aria-label={`Highlight ${color.label}`} className="notion-swatch" onClick={() => applyColor('bg', color.id)}>
                  <span style={{ background: color.id === 'default' ? '#fff' : color.swatch, border: '1px solid #e2e8f0' }} />
                </button>
              ))}
            </div>
          </div>,
          document.body,
        )}

      {blockMenu &&
        createPortal(
          <div data-notion-menu className="notion-menu" style={{ top: blockMenu.top, left: blockMenu.left, width: 220 }}>
            <p className="notion-menu-label">Turn into</p>
            <div className="grid grid-cols-4 gap-1 px-2 pb-2">
              {SLASH_COMMANDS.map((command) => (
                <button
                  key={command.type}
                  type="button"
                  title={command.label}
                  aria-label={command.label}
                  className="notion-tool h-8 w-full"
                  onClick={() => changeType(blockMenu.id, command.type)}
                >
                  {COMMAND_ICON[command.type]}
                </button>
              ))}
            </div>
            <button type="button" className="notion-menu-item" onClick={() => setColorsFor('block')}><Palette className="h-3.5 w-3.5" /> Color</button>
            <button type="button" className="notion-menu-item" onClick={() => duplicateBlock(blockMenu.id)}><Copy className="h-3.5 w-3.5" /> Duplicate</button>
            <button type="button" className="notion-menu-item" onClick={() => moveBlock(blockMenu.id, -1)}><ArrowUp className="h-3.5 w-3.5" /> Move up</button>
            <button type="button" className="notion-menu-item" onClick={() => moveBlock(blockMenu.id, 1)}><ArrowDown className="h-3.5 w-3.5" /> Move down</button>
            <button type="button" className="notion-menu-item text-rose-600" onClick={() => deleteBlock(blockMenu.id)}><TrashIcon /> Delete</button>
          </div>,
          document.body,
        )}

      {linkBox &&
        createPortal(
          <form
            data-notion-menu
            className="notion-menu notion-link-form"
            style={{ top: linkBox.top, left: linkBox.left }}
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              applyLink();
            }}
          >
            <input
              autoFocus
              type="url"
              value={linkBox.value}
              onChange={(event) => setLinkBox({ ...linkBox, value: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  setLinkBox(null);
                }
              }}
              placeholder="https://..."
              className="glass-input min-w-0 flex-1 px-2 py-1 text-xs"
            />
            <button type="submit" className="rounded-md bg-indigo-600 px-2 py-1 text-xs font-semibold text-white">
              Add
            </button>
          </form>,
          document.body,
        )}
    </div>
  );
}

function paletteStyle(
  kind: 'bubble' | 'block',
  anchor: { top: number; left: number } | null,
  bubble: { top: number; left: number } | null,
  blockMenu: { id: string; top: number; left: number } | null,
) {
  if (kind === 'block' && blockMenu) return { top: blockMenu.top, left: Math.min(blockMenu.left + 228, window.innerWidth - 248) };
  if (anchor) return { top: anchor.top, left: anchor.left };
  if (bubble) return { top: Math.max(8, bubble.top - 44), left: Math.max(8, bubble.left - 100) };
  return { top: 120, left: 120 };
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M4 7h16M9 7V5h6v2M7 7l1 13h8l1-13" />
    </svg>
  );
}

function SlashRow({
  command,
  active,
  showGroup,
  onHover,
  onPick,
}: {
  command: SlashCommand;
  active: boolean;
  showGroup: boolean;
  onHover: () => void;
  onPick: () => void;
}) {
  return (
    <>
      {showGroup && <p className="notion-menu-label">{command.group}</p>}
      <button
        type="button"
        data-active={active ? 'true' : 'false'}
        className={`notion-menu-item ${active ? 'is-active' : ''}`}
        onMouseEnter={onHover}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onPick}
      >
        <span className="notion-menu-icon">{COMMAND_ICON[command.type]}</span>
        <span className="min-w-0 text-left">
          <span className="block text-sm font-medium text-slate-800 dark:text-slate-100">{command.label}</span>
          <span className="block truncate text-[11px] text-slate-400">{command.description}</span>
        </span>
      </button>
    </>
  );
}

function setCaretByCount(el: HTMLElement, count: number) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let seen = 0;
  let node = walker.nextNode();
  while (node) {
    const length = node.textContent?.length ?? 0;
    if (seen + length >= count) {
      const range = document.createRange();
      range.setStart(node, Math.max(0, count - seen));
      range.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      return;
    }
    seen += length;
    node = walker.nextNode();
  }
  focusPoint(el, 'end');
}

function BlockRow({
  block,
  marker,
  placeholder,
  dropping,
  emojiOpen,
  setRef,
  onInput,
  onKeyDown,
  onPaste,
  onFocus,
  onCheck,
  onToggle,
  onEmoji,
  onEmojiOpen,
  onLang,
  onUpdateRows,
  onUpdateImage,
  onUploadImage,
  onConvertTodoToTask,
  onInsert,
  onMenu,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  ignoreClick,
}: {
  block: EditorBlock;
  marker: string | null;
  placeholder: string;
  dropping: boolean;
  emojiOpen: boolean;
  setRef: (field: 'html' | 'body', handle: EditableHandle | null) => void;
  onInput: (field: 'html' | 'body') => void;
  onKeyDown: (field: 'html' | 'body', event: ReactKeyboardEvent<HTMLDivElement>) => void;
  onPaste: (field: 'html' | 'body', event: ReactClipboardEvent<HTMLDivElement>) => void;
  onFocus: (field: 'html' | 'body') => void;
  onCheck: () => void;
  onToggle: () => void;
  onEmoji: (emoji: string) => void;
  onEmojiOpen: () => void;
  onLang: (lang: string) => void;
  onUpdateRows: (rows: string[][]) => void;
  onUpdateImage: (partial: { src?: string; caption?: string }) => void;
  onUploadImage?: (file: File) => Promise<string>;
  onConvertTodoToTask?: (text: string) => void;
  onInsert: () => void;
  onMenu: (rect: DOMRect) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOver: () => void;
  onDrop: () => void;
  ignoreClick: () => boolean;
}) {
  const empty = block.type === 'code' ? !block.html.trim() : !htmlToText(block.html).trim();
  const bodyEmpty = !htmlToText(block.body).trim();
  const indent = block.indent ? { marginLeft: `${block.indent * 1.25}rem` } : undefined;

  return (
    <div
      className={`notion-block ${dropping ? 'is-drop' : ''}`}
      data-type={block.type}
      onDragOver={(event) => {
        event.preventDefault();
        onDragOver();
      }}
      onDrop={(event) => {
        event.preventDefault();
        onDrop();
      }}
    >
      <div className="notion-gutter">
        <button type="button" className="notion-tool" aria-label="Add a block below" onClick={onInsert}>
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          className="notion-tool"
          aria-label="Drag to reorder, or click for block options"
          draggable
          onDragStart={(event) => {
            event.dataTransfer.setData('text/plain', block.id);
            event.dataTransfer.effectAllowed = 'move';
            onDragStart();
          }}
          onDragEnd={onDragEnd}
          onClick={(event) => {
            if (ignoreClick()) return;
            onMenu(event.currentTarget.getBoundingClientRect());
          }}
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
      </div>

      {block.type === 'divider' ? (
        <hr className="notion-hr" />
      ) : block.type === 'table' ? (
        <TableBlockEditor rows={block.rows} onChange={onUpdateRows} />
      ) : block.type === 'image' ? (
        <ImageBlockEditor
          src={block.src}
          caption={block.caption}
          onChange={onUpdateImage}
          onUploadImage={onUploadImage}
        />
      ) : block.type === 'code' ? (
        <div className="notion-code-block">
          <select
            aria-label="Code language"
            value={block.lang}
            onChange={(event) => onLang(event.target.value)}
            className="notion-lang"
          >
            {CODE_LANGS.map((lang) => (
              <option key={lang.id || 'plain'} value={lang.id}>
                {lang.label}
              </option>
            ))}
          </select>
          <Editable
            key={`${block.id}:code`}
            ref={(handle) => setRef('html', handle)}
            initialHtml={block.html}
            plain
            empty={empty}
            placeholder="Write code…"
            className="notion-code-edit"
            onInput={() => onInput('html')}
            onKeyDown={(event) => onKeyDown('html', event)}
            onPaste={(event) => onPaste('html', event)}
            onFocus={() => onFocus('html')}
          />
        </div>
      ) : (
        <div className="notion-content" data-color={block.color || undefined} data-bg={block.bg || undefined} style={indent}>
          {block.type === 'toggle' && (
            <button type="button" className="notion-tool mt-0.5" aria-label={block.open ? 'Collapse toggle' : 'Expand toggle'} onMouseDown={(event) => event.preventDefault()} onClick={onToggle}>
              <ChevronRight className={`h-3.5 w-3.5 transition ${block.open ? 'rotate-90' : ''}`} />
            </button>
          )}
          {block.type === 'callout' && (
            <button type="button" className="notion-emoji-btn" aria-label="Change callout icon" onMouseDown={(event) => event.preventDefault()} onClick={onEmojiOpen}>
              {block.emoji}
            </button>
          )}
          {block.type === 'todo' && (
            <button
              type="button"
              className={`notion-check ${block.checked ? 'is-on' : ''}`}
              role="checkbox"
              aria-checked={block.checked}
              aria-label={block.checked ? 'Mark incomplete' : 'Mark complete'}
              onMouseDown={(event) => event.preventDefault()}
              onClick={onCheck}
            >
              {block.checked && <Check className="h-3 w-3" />}
            </button>
          )}
          {marker && <span className="notion-marker">{marker}</span>}
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <Editable
                  key={`${block.id}:${block.type}`}
                  ref={(handle) => setRef('html', handle)}
                  initialHtml={block.html}
                  empty={empty}
                  placeholder={placeholder || (block.type === 'toggle' ? 'Toggle' : '')}
                  className={block.checked ? 'notion-struck' : undefined}
                  onInput={() => onInput('html')}
                  onKeyDown={(event) => onKeyDown('html', event)}
                  onPaste={(event) => onPaste('html', event)}
                  onFocus={() => onFocus('html')}
                />
              </div>
              {block.type === 'todo' && onConvertTodoToTask && !empty && (
                <button
                  type="button"
                  title="Convert to project task"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onConvertTodoToTask(htmlToText(block.html).trim())}
                  className="print-hide shrink-0 rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 opacity-0 transition group-hover:opacity-100 hover:bg-indigo-100 [.notion-block:hover_&]:opacity-100 [.notion-block:focus-within_&]:opacity-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300"
                >
                  + Task
                </button>
              )}
            </div>
            {block.type === 'toggle' && block.open && (
              <Editable
                key={`${block.id}:body`}
                ref={(handle) => setRef('body', handle)}
                initialHtml={block.body}
                empty={bodyEmpty}
                placeholder="Empty toggle. Add details inside."
                className="notion-toggle-edit"
                onInput={() => onInput('body')}
                onKeyDown={(event) => onKeyDown('body', event)}
                onPaste={(event) => onPaste('body', event)}
                onFocus={() => onFocus('body')}
              />
            )}
            {emojiOpen && (
              <div className="mt-1 flex flex-wrap gap-1">
                {CALLOUT_EMOJIS.map((emoji) => (
                  <button key={emoji} type="button" className="notion-emoji-btn" onMouseDown={(event) => event.preventDefault()} onClick={() => onEmoji(emoji)}>
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function TableBlockEditor({
  rows,
  onChange,
}: {
  rows: string[][];
  onChange: (rows: string[][]) => void;
}) {
  const safeRows = rows.length > 0 ? rows : [['Column 1', 'Column 2'], ['', '']];
  const colCount = safeRows[0]?.length ?? 2;

  const updateCell = (ri: number, ci: number, value: string) => {
    const next = safeRows.map((row, rIdx) => (rIdx === ri ? row.map((cell, cIdx) => (cIdx === ci ? value : cell)) : row));
    onChange(next);
  };

  const addRow = () => onChange([...safeRows, Array.from({ length: colCount }, () => '')]);
  const removeRow = (ri: number) => {
    if (safeRows.length <= 2) return;
    onChange(safeRows.filter((_, idx) => idx !== ri));
  };
  const addCol = () => onChange(safeRows.map((row, idx) => [...row, idx === 0 ? `Column ${colCount + 1}` : '']));
  const removeCol = () => {
    if (colCount <= 1) return;
    onChange(safeRows.map((row) => row.slice(0, -1)));
  };

  return (
    <div className="my-1.5 space-y-1.5">
      <div className="notion-table-wrap overflow-x-auto">
        <table className="notion-table">
          <thead>
            <tr>
              {safeRows[0].map((cell, ci) => (
                <th key={ci}>
                  <input
                    type="text"
                    value={cell}
                    placeholder={`Column ${ci + 1}`}
                    onChange={(e) => updateCell(0, ci, e.target.value)}
                    className="notion-table-cell font-semibold"
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {safeRows.slice(1).map((row, idx) => {
              const ri = idx + 1;
              return (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci}>
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={cell}
                          placeholder="..."
                          onChange={(e) => updateCell(ri, ci, e.target.value)}
                          className="notion-table-cell"
                        />
                        {ci === row.length - 1 && safeRows.length > 2 && (
                          <button
                            type="button"
                            title="Remove row"
                            onClick={() => removeRow(ri)}
                            className="print-hide shrink-0 text-[10px] text-slate-400 hover:text-rose-500"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="print-hide flex items-center gap-2 text-[11px] text-slate-500">
        <button type="button" onClick={addRow} className="rounded px-1.5 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-800">
          + Row
        </button>
        <button type="button" onClick={addCol} className="rounded px-1.5 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-800">
          + Column
        </button>
        {colCount > 1 && (
          <button type="button" onClick={removeCol} className="rounded px-1.5 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-800">
            − Column
          </button>
        )}
      </div>
    </div>
  );
}

function ImageBlockEditor({
  src,
  caption,
  onChange,
  onUploadImage,
}: {
  src: string;
  caption: string;
  onChange: (partial: { src?: string; caption?: string }) => void;
  onUploadImage?: (file: File) => Promise<string>;
}) {
  const [urlInput, setUrlInput] = useState(src);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File | undefined) => {
    if (!file || !onUploadImage) return;
    setUploading(true);
    setError(null);
    try {
      const uploadedUrl = await onUploadImage(file);
      setUrlInput(uploadedUrl);
      onChange({ src: uploadedUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  if (!src) {
    return (
      <div className="my-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-900/50">
        <div className="flex flex-wrap items-center gap-2">
          {onUploadImage && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleFile(e.target.files?.[0])}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
              >
                <Upload className="h-3.5 w-3.5" />
                {uploading ? 'Uploading...' : 'Upload Image'}
              </button>
            </>
          )}
          <form
            className="flex min-w-[200px] flex-1 items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              const valid = safeImageSrc(urlInput);
              if (!valid) {
                setError('Enter a valid http(s) image URL');
                return;
              }
              setError(null);
              onChange({ src: valid });
            }}
          >
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="Or paste an image URL (https://...)"
              className="glass-input h-8 flex-1 px-2.5 text-xs"
            />
            <button type="submit" className="glass-btn h-8 px-2.5 text-xs font-semibold">
              Embed
            </button>
          </form>
        </div>
        {error && <p className="mt-1.5 text-[11px] text-rose-600">{error}</p>}
      </div>
    );
  }

  const resolved = src.startsWith('/uploads/') ? resolveMediaUrl(src) ?? src : src;
  return (
    <figure className="my-2 space-y-1.5">
      <div className="group/img relative inline-block max-w-full">
        <img
          src={resolved}
          alt={caption || 'Embedded image'}
          className="max-h-[420px] rounded-xl border border-slate-200 object-contain dark:border-slate-700"
        />
        <button
          type="button"
          onClick={() => {
            setUrlInput('');
            onChange({ src: '' });
          }}
          className="print-hide absolute right-2 top-2 rounded-md bg-slate-900/75 px-2 py-1 text-[11px] font-medium text-white opacity-0 transition group-hover/img:opacity-100 hover:bg-slate-900"
        >
          Replace
        </button>
      </div>
      <input
        type="text"
        value={caption}
        placeholder="Add a caption..."
        onChange={(e) => onChange({ caption: e.target.value })}
        className="block w-full bg-transparent text-xs text-slate-500 placeholder:text-slate-400 focus:outline-none dark:text-slate-400"
      />
    </figure>
  );
}
