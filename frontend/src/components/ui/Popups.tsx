import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Check, ChevronDown, ChevronsUpDown, LogOut, Moon, Search, Settings, Sun, X } from 'lucide-react';
import { formatRelativeTime, STATUS_META, TASK_STATUSES } from '../../lib/format';
import type { AuthUser, PersistedNotificationDTO, TaskStatus, UserSummary } from '../../types';
import { Avatar } from './Avatar';

// ============================================================================
// Mobile viewport helper + Bottom Sheet wrapper (< 640px)
// ============================================================================
function useIsMobile(breakpoint = 640): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < breakpoint : false,
  );
  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [breakpoint]);
  return isMobile;
}

function MobileSheetWrapper({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-slate-950/50 backdrop-blur-xs"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="popup-surface animate-sheet pb-safe flex max-h-[82vh] w-full flex-col overflow-hidden rounded-t-2xl rounded-b-none border-x-0 border-b-0">
        <div className="flex justify-center pt-2.5 pb-1">
          <span className="h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 dark:border-slate-800">
          <span className="text-sm font-semibold text-slate-900 dark:text-white">{title}</span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-2">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

// ============================================================================
// Shared Floating Portal Popover Hook (never clipped by overflow-x/y parents)
// ============================================================================
interface PopoverCoords {
  top: number;
  left: number;
  minWidth: number;
  maxHeight: number;
}

function useFloatingPopover(
  open: boolean,
  onClose: () => void,
  options: { preferTop?: boolean; align?: 'left' | 'right'; width?: number; disabled?: boolean } = {},
) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);

  const reposition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const panelWidth = options.width ?? Math.max(rect.width, 190);
    const panelHeight = panelRef.current?.offsetHeight ?? 260;
    const margin = 10;

    let left = options.align === 'right' ? rect.right - panelWidth : rect.left;
    if (left + panelWidth > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - panelWidth - margin);
    }
    if (left < margin) left = margin;

    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const placeAbove = options.preferTop
      ? spaceAbove >= Math.min(panelHeight, 160)
      : spaceBelow < Math.min(panelHeight, 220) && spaceAbove > spaceBelow;

    const top = placeAbove
      ? Math.max(margin, rect.top - panelHeight - 6)
      : Math.min(window.innerHeight - margin - 60, rect.bottom + 6);
    const maxHeight = Math.max(140, Math.min(340, placeAbove ? spaceAbove - 10 : spaceBelow - 10));

    setCoords({ top, left, minWidth: Math.max(rect.width, options.width ?? 170), maxHeight });
  }, [options.align, options.preferTop, options.width]);

  useLayoutEffect(() => {
    if (!open || options.disabled) return;
    reposition();
    const raf = requestAnimationFrame(reposition);
    return () => cancelAnimationFrame(raf);
  }, [open, options.disabled, reposition]);

  useEffect(() => {
    if (!open || options.disabled) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open, options.disabled, onClose, reposition]);

  return { triggerRef, panelRef, coords };
}

// ============================================================================
// 1. Generic Reusable AppDropdown (replaces native <select>)
// ============================================================================
export interface DropdownOption<T extends string = string> {
  value: T;
  label: string;
  subtitle?: string;
  dotClass?: string;
  icon?: ReactNode;
}

interface AppDropdownProps<T extends string = string> {
  value: T;
  options: DropdownOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  align?: 'left' | 'right';
  size?: 'sm' | 'md';
  className?: string;
  menuWidth?: number;
  ariaLabel?: string;
}

export function AppDropdown<T extends string = string>({
  value,
  options,
  onChange,
  placeholder = 'Select...',
  searchable = false,
  disabled = false,
  align = 'left',
  size = 'md',
  className = '',
  menuWidth,
  ariaLabel,
}: AppDropdownProps<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const isMobile = useIsMobile();
  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
  }, []);

  const { triggerRef, panelRef, coords } = useFloatingPopover(open, close, {
    align,
    width: menuWidth,
    disabled: isMobile,
  });

  const selected = options.find((o) => o.value === value);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) => o.label.toLowerCase().includes(q) || (o.subtitle ?? '').toLowerCase().includes(q),
    );
  }, [options, query]);

  const sizeClass = size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9.5 px-3 text-sm';

  const listContent = (
    <>
      {searchable && (
        <div className="relative border-b border-slate-100 px-1.5 pt-1 pb-2 dark:border-slate-800">
          <Search className="pointer-events-none absolute top-3 left-3.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            autoFocus={!isMobile}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-2.5 pl-7.5 text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
      )}
      <div style={isMobile ? undefined : { maxHeight: coords?.maxHeight }} className="overflow-y-auto py-0.5">
        {filtered.length === 0 ? (
          <p className="px-3 py-4 text-center text-xs text-slate-400">No matching options</p>
        ) : (
          filtered.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  close();
                }}
                className={`flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition sm:min-h-0 ${
                  isSelected
                    ? 'bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-200'
                    : 'text-slate-700 hover:bg-slate-100/80 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {opt.dotClass && <span className={`h-2 w-2 shrink-0 rounded-full ${opt.dotClass}`} />}
                  {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                  <span className="min-w-0">
                    <span className="block truncate">{opt.label}</span>
                    {opt.subtitle && (
                      <span className="block truncate text-[10px] font-normal text-slate-400">{opt.subtitle}</span>
                    )}
                  </span>
                </span>
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />}
              </button>
            );
          })
        )}
      </div>
    </>
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) setOpen((v) => !v);
        }}
        className={`glass-input inline-flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-60 ${sizeClass} ${className}`}
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          {selected?.dotClass && <span className={`h-2 w-2 shrink-0 rounded-full ${selected.dotClass}`} />}
          {selected?.icon && <span className="shrink-0">{selected.icon}</span>}
          <span className={`truncate ${selected ? 'text-slate-800 dark:text-slate-100' : 'text-slate-400'}`}>
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open &&
        (isMobile ? (
          <MobileSheetWrapper title={ariaLabel || placeholder} onClose={close}>
            {listContent}
          </MobileSheetWrapper>
        ) : (
          coords &&
          createPortal(
            <div
              ref={panelRef}
              role="listbox"
              onClick={(e) => e.stopPropagation()}
              style={{ top: coords.top, left: coords.left, minWidth: coords.minWidth }}
              className="popup-surface animate-popup fixed z-[80] overflow-hidden p-1"
            >
              {listContent}
            </div>,
            document.body,
          )
        ))}
    </>
  );
}

// ============================================================================
// 2. StatusPopup (Portal color-coded pill dropdown / Mobile Bottom Sheet)
// ============================================================================
interface StatusPopupProps {
  status: TaskStatus;
  canUpdate: boolean;
  disabled?: boolean;
  onChange: (nextStatus: TaskStatus) => void;
}

export function StatusPopup({ status, canUpdate, disabled = false, onChange }: StatusPopupProps) {
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobile();
  const close = useCallback(() => setOpen(false), []);
  const { triggerRef, panelRef, coords } = useFloatingPopover(open, close, { width: 172, disabled: isMobile });
  const meta = STATUS_META[status];

  if (!canUpdate) {
    return (
      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${meta.badge}`}>
        <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
        {meta.label}
      </span>
    );
  }

  const optionsMarkup = TASK_STATUSES.map((st) => {
    const itemMeta = STATUS_META[st];
    const isSelected = st === status;
    return (
      <button
        key={st}
        type="button"
        role="option"
        aria-selected={isSelected}
        onClick={() => {
          if (st !== status) onChange(st);
          close();
        }}
        className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition sm:min-h-0 sm:py-1.5 ${
          isSelected
            ? 'bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-200'
            : 'text-slate-700 hover:bg-slate-100/80 dark:text-slate-200 dark:hover:bg-slate-800'
        }`}
      >
        <span className="inline-flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${itemMeta.dot}`} />
          <span>{itemMeta.label}</span>
        </span>
        {isSelected && <Check className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />}
      </button>
    );
  });

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label="Change task status"
        aria-haspopup="listbox"
        aria-expanded={open}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) setOpen((v) => !v);
        }}
        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset transition disabled:cursor-wait disabled:opacity-60 ${meta.selectClass}`}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
        <span>{meta.label}</span>
        <ChevronDown className={`h-3 w-3 opacity-70 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open &&
        (isMobile ? (
          <MobileSheetWrapper title="Set Task Status" onClose={close}>
            <div className="space-y-1">{optionsMarkup}</div>
          </MobileSheetWrapper>
        ) : (
          coords &&
          createPortal(
            <div
              ref={panelRef}
              role="listbox"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              style={{ top: coords.top, left: coords.left, minWidth: 172 }}
              className="popup-surface animate-popup fixed z-[85] p-1"
            >
              <p className="px-2.5 pt-1 pb-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                Set Status
              </p>
              {optionsMarkup}
            </div>,
            document.body,
          )
        ))}
    </>
  );
}

// ============================================================================
// 3. AssigneePopup (Searchable Floating User Picker / Mobile Bottom Sheet)
// ============================================================================
interface AssigneePopupProps {
  users: UserSummary[];
  value: number | null;
  onChange: (userId: number | null) => void;
  placeholder?: string;
  allowEmptyLabel?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  menuWidth?: number;
}

export function AssigneePopup({
  users,
  value,
  onChange,
  placeholder = 'Select member...',
  allowEmptyLabel,
  disabled = false,
  size = 'md',
  className = '',
  menuWidth = 270,
}: AssigneePopupProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const isMobile = useIsMobile();
  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
  }, []);

  const { triggerRef, panelRef, coords } = useFloatingPopover(open, close, {
    width: menuWidth,
    disabled: isMobile,
  });

  const selected = users.find((u) => u.id === value) ?? null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) =>
      `${u.name} ${u.email} ${u.department ?? ''} ${u.designation ?? ''}`.toLowerCase().includes(q),
    );
  }, [users, query]);

  const sizeClass = size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9.5 px-3 text-sm';

  const bodyMarkup = (
    <>
      <div className="relative pb-2">
        <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
        <input
          type="text"
          autoFocus={!isMobile}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name or department..."
          className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-2.5 pl-8 text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        />
      </div>

      <div style={isMobile ? undefined : { maxHeight: coords?.maxHeight }} className="space-y-0.5 overflow-y-auto">
        {allowEmptyLabel && !query.trim() && (
          <button
            type="button"
            onClick={() => {
              onChange(null);
              close();
            }}
            className={`flex min-h-[44px] w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition sm:min-h-0 ${
              value === null
                ? 'bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-200'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <span>{allowEmptyLabel}</span>
            {value === null && <Check className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />}
          </button>
        )}

        {filtered.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-400">No team members found</p>
        ) : (
          filtered.map((member) => {
            const isSelected = member.id === value;
            return (
              <button
                key={member.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(member.id);
                  close();
                }}
                className={`flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-lg px-2 py-2 text-left transition sm:min-h-0 sm:py-1.5 ${
                  isSelected
                    ? 'bg-indigo-50 dark:bg-indigo-950/70'
                    : 'hover:bg-slate-100/80 dark:hover:bg-slate-800'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar name={member.name} color={member.avatarColor} avatarUrl={member.avatarUrl} size="sm" />
                  <div className="min-w-0">
                    <p
                      className={`truncate text-xs font-medium ${
                        isSelected ? 'text-indigo-700 dark:text-indigo-200' : 'text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      {member.name}
                    </p>
                    <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                      {[member.department, member.designation].filter(Boolean).join(' · ') || member.email}
                    </p>
                  </div>
                </div>
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />}
              </button>
            );
          })
        )}
      </div>
    </>
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) setOpen((v) => !v);
        }}
        className={`glass-input inline-flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-60 ${sizeClass} ${className}`}
      >
        {selected ? (
          <span className="flex min-w-0 items-center gap-2">
            <Avatar name={selected.name} color={selected.avatarColor} avatarUrl={selected.avatarUrl} size="xs" />
            <span className="truncate font-medium text-slate-800 dark:text-slate-100">{selected.name}</span>
          </span>
        ) : (
          <span className="truncate text-slate-400">{allowEmptyLabel ?? placeholder}</span>
        )}
        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
      </button>

      {open &&
        (isMobile ? (
          <MobileSheetWrapper title="Select Team Member" onClose={close}>
            {bodyMarkup}
          </MobileSheetWrapper>
        ) : (
          coords &&
          createPortal(
            <div
              ref={panelRef}
              role="listbox"
              onClick={(e) => e.stopPropagation()}
              style={{ top: coords.top, left: coords.left, width: Math.max(coords.minWidth, menuWidth) }}
              className="popup-surface animate-popup fixed z-[85] overflow-hidden p-1.5"
            >
              {bodyMarkup}
            </div>,
            document.body,
          )
        ))}
    </>
  );
}

// ============================================================================
// 4. ProfileMenuPopup (Bottom-Left Sidebar User Card Popup Menu)
// ============================================================================
interface ProfileMenuPopupProps {
  user: AuthUser;
  isDark: boolean;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
  onLogout: () => void;
}

export function ProfileMenuPopup({
  user,
  isDark,
  onOpenSettings,
  onToggleTheme,
  onLogout,
}: ProfileMenuPopupProps) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const { triggerRef, panelRef, coords } = useFloatingPopover(open, close, { preferTop: true, width: 236 });

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2.5 rounded-xl p-2 text-left transition hover:bg-slate-100/80 dark:hover:bg-slate-800/70"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Avatar name={user.name} color={user.avatarColor} avatarUrl={user.avatarUrl} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">{user.name}</p>
            {user.role === 'ADMIN' && (
              <span className="rounded bg-indigo-50 px-1 py-0.5 text-[9px] font-bold text-indigo-700 uppercase dark:bg-indigo-950/70 dark:text-indigo-300">
                Admin
              </span>
            )}
          </div>
          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">{user.designation || user.email}</p>
        </div>
        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            ref={panelRef}
            role="menu"
            style={{ top: coords.top, left: coords.left, width: 236 }}
            className="popup-surface animate-popup fixed z-[85] p-1.5"
          >
            <div className="border-b border-slate-100 px-2.5 py-2 dark:border-slate-800">
              <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">{user.name}</p>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">{user.email}</p>
            </div>

            <div className="space-y-0.5 py-1">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  close();
                  onOpenSettings();
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Settings className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                Profile &amp; Workspace Settings
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onToggleTheme();
                  close();
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <span className="flex items-center gap-2.5">
                  {isDark ? (
                    <Sun className="h-3.5 w-3.5 text-amber-500" />
                  ) : (
                    <Moon className="h-3.5 w-3.5 text-indigo-500" />
                  )}
                  Switch to {isDark ? 'Light Mode' : 'Dark Mode'}
                </span>
              </button>
            </div>

            <div className="border-t border-slate-100 pt-1 dark:border-slate-800">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  close();
                  onLogout();
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

// ============================================================================
// 5. NotificationBellPopup (Persisted Notifications w/ Unread Badge & Deep Link)
// ============================================================================
interface NotificationBellPopupProps {
  notifications: PersistedNotificationDTO[];
  unreadCount: number;
  onSelectNotification: (notification: PersistedNotificationDTO) => void;
  onMarkAllRead: () => void;
  onViewAll: () => void;
}

const NOTIF_BADGE_COLORS: Record<string, string> = {
  TASK_ASSIGNED: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300',
  STATUS_CHANGED: 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300',
  COMMENT: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300',
  DAILY_REMINDER: 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300',
  DAILY_UPDATE: 'bg-violet-100 text-violet-700 dark:bg-violet-950/70 dark:text-violet-300',
};

export function NotificationBellPopup({
  notifications,
  unreadCount,
  onSelectNotification,
  onMarkAllRead,
  onViewAll,
}: NotificationBellPopupProps) {
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobile();
  const close = useCallback(() => setOpen(false), []);
  const { triggerRef, panelRef, coords } = useFloatingPopover(open, close, {
    align: 'right',
    width: 360,
    disabled: isMobile,
  });

  const contentMarkup = (
    <>
      <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-white">Notifications</h3>
          {unreadCount > 0 && (
            <span className="rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
              {unreadCount} new
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Mark all read
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              close();
              onViewAll();
            }}
            className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
          >
            View all
          </button>
        </div>
      </div>

      <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
        {notifications.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-slate-400">
            You&apos;re all caught up! No notifications yet.
          </p>
        ) : (
          notifications.slice(0, 12).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                close();
                onSelectNotification(item);
              }}
              className={`flex min-h-[48px] w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                !item.isRead ? 'bg-indigo-50/45 dark:bg-indigo-950/25' : ''
              }`}
            >
              <span
                className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold ${
                  NOTIF_BADGE_COLORS[item.type] ?? 'bg-slate-100 text-slate-600'
                }`}
              >
                <Bell className="h-3 w-3" />
              </span>
              <div className="min-w-0 flex-1 text-xs">
                <p className="font-semibold text-slate-900 dark:text-white">{item.title}</p>
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-slate-600 dark:text-slate-300">
                  {item.body}
                </p>
                <p className="mt-1 text-[10px] text-slate-400">{formatRelativeTime(item.createdAt)}</p>
              </div>
              {!item.isRead && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-indigo-600" />}
            </button>
          ))
        )}
      </div>
    </>
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200/80 bg-white text-slate-600 shadow-2xs transition hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        aria-label="Notifications"
        title="Notifications"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-indigo-600 px-1 text-[9px] font-bold text-white ring-2 ring-white dark:ring-slate-900">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open &&
        (isMobile ? (
          <MobileSheetWrapper title="Notifications" onClose={close}>
            {contentMarkup}
          </MobileSheetWrapper>
        ) : (
          coords &&
          createPortal(
            <div
              ref={panelRef}
              style={{ top: coords.top, left: coords.left, width: 360 }}
              className="popup-surface animate-popup fixed z-[85] overflow-hidden"
            >
              {contentMarkup}
            </div>,
            document.body,
          )
        ))}
    </>
  );
}
