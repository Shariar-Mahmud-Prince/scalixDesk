import { useEffect, useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  CheckSquare,
  ClipboardList,
  FileText,
  FolderLock,
  LayoutDashboard,
  Moon,
  Plus,
  Search,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { dashboardApi } from '../../api/client';
import { useUIStore } from '../../store/ui.store';
import { STATUS_META } from '../../lib/format';
import { Avatar } from '../ui/Avatar';
import { useDialogFocus } from '../../lib/useDialogFocus';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const navigate = useNavigate();
  const { openTaskDrawer, openAssignModal, setNewProjectModalOpen, toggleTheme } = useUIStore();
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const dialogRef = useDialogFocus(open, onClose);
  const listId = useId();
  const searchPending = query.trim() !== debounced;

  useEffect(() => {
    if (!open) {
      setQuery('');
      setDebounced('');
      setSelectedIndex(0);
      return;
    }
    const timer = window.setTimeout(() => {
      setDebounced(query.trim());
      setSelectedIndex(0);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query, open]);

  const searchQuery = useQuery({
    queryKey: ['global-search', debounced],
    queryFn: () => dashboardApi.search(debounced),
    enabled: open && debounced.length >= 1,
    staleTime: 10_000,
  });

  const results = searchQuery.data;

  const flatActions = useMemo<Array<() => void>>(() => {
    if (searchPending || (debounced && searchQuery.isError)) return [];
    if (!debounced) {
      return [
        () => openAssignModal(),
        () => setNewProjectModalOpen(true),
        () => navigate('/daily-updates'),
        () => toggleTheme(),
        () => navigate('/'),
        () => navigate('/team'),
        () => navigate('/settings'),
      ];
    }
    if (!results) return [];
    return [
      ...results.projects.map((p) => () => navigate(`/projects/${p.id}`)),
      ...results.sheets.map((s) => () => navigate(`/projects/${s.projectId}?tab=sheets&sheet=${s.id}`)),
      ...results.tasks.map((t) => () => openTaskDrawer(t.id)),
      ...results.users.map((u) => () => navigate(`/boards/${u.id}`)),
    ];
  }, [searchPending, searchQuery.isError, debounced, results, navigate, openAssignModal, openTaskDrawer, setNewProjectModalOpen, toggleTheme]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [debounced, results]);

  useEffect(() => {
    if (open) document.getElementById(`${listId}-${selectedIndex}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, selectedIndex, listId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || !(e.target instanceof HTMLInputElement)) return;
      if (flatActions.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((i) => (i + 1) % flatActions.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((i) => (i - 1 + flatActions.length) % flatActions.length);
      } else if (e.key === 'Enter') {
        const action = flatActions[selectedIndex];
        if (action) {
          e.preventDefault();
          onClose();
          action();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, flatActions, selectedIndex]);

  if (!open) return null;
  const run = (fn: () => void) => {
    onClose();
    fn();
  };
  const optionProps = (index: number) => ({
    id: `${listId}-${index}`,
    role: 'option',
    'aria-selected': selectedIndex === index,
    onMouseEnter: () => setSelectedIndex(index),
  });

  return (
    <div
      className="fixed inset-0 z-[90] flex items-start justify-center bg-slate-950/50 px-4 pt-[12vh] backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Search workspace" tabIndex={-1} className="glass-modal animate-popup w-full max-w-xl overflow-hidden rounded-2xl">
        <div className="flex items-center gap-2.5 border-b border-slate-200/80 px-4 py-3 dark:border-slate-800">
          <Search className="h-4 w-4 shrink-0 text-indigo-500" />
          <input
            role="combobox"
            aria-label="Search workspace"
            aria-expanded={true}
            aria-autocomplete="list"
            aria-controls={listId}
            aria-activedescendant={flatActions.length > 0 ? `${listId}-${selectedIndex}` : undefined}
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects, planning sheets, tasks, people, or commands..."
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div id={listId} role="listbox" aria-label="Search results and actions" aria-busy={searchPending || searchQuery.isFetching} className="command-results max-h-[60vh] overflow-y-auto p-2">
          {searchPending ? (
            <p role="status" className="py-8 text-center text-xs text-slate-400">Searching...</p>
          ) : !debounced ? (
            <div className="space-y-1">
              <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Quick Actions</p>
              <button
                type="button"
                {...optionProps(0)}
                onClick={() => run(() => openAssignModal())}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 dark:text-slate-200 dark:hover:bg-indigo-500/15"
              >
                <Plus className="h-4 w-4 text-indigo-500" />
                Create &amp; Assign New Task
              </button>
              <button
                type="button"
                {...optionProps(1)}
                onClick={() => run(() => setNewProjectModalOpen(true))}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 dark:text-slate-200 dark:hover:bg-indigo-500/15"
              >
                <FolderLock className="h-4 w-4 text-indigo-500" />
                Create New Project Space
              </button>
              <button
                type="button"
                {...optionProps(2)}
                onClick={() => run(() => navigate('/daily-updates'))}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 dark:text-slate-200 dark:hover:bg-indigo-500/15"
              >
                <ClipboardList className="h-4 w-4 text-indigo-500" />
                Log Daily Work Update
              </button>
              <button
                type="button"
                {...optionProps(3)}
                onClick={() => run(() => toggleTheme())}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 dark:text-slate-200 dark:hover:bg-indigo-500/15"
              >
                <Moon className="h-4 w-4 text-indigo-500" />
                Toggle Light / Dark Theme
              </button>

              <p className="mt-2 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Navigation</p>
              <button
                type="button"
                {...optionProps(4)}
                onClick={() => run(() => navigate('/'))}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <LayoutDashboard className="h-4 w-4 text-slate-400" />
                Dashboard
              </button>
              <button
                type="button"
                {...optionProps(5)}
                onClick={() => run(() => navigate('/team'))}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Users className="h-4 w-4 text-slate-400" />
                Team Board
              </button>
              <button
                type="button"
                {...optionProps(6)}
                onClick={() => run(() => navigate('/settings'))}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Settings className="h-4 w-4 text-slate-400" />
                Settings
              </button>
            </div>
          ) : searchQuery.isLoading ? (
            <p className="py-8 text-center text-xs text-slate-400">Searching...</p>
          ) : searchQuery.isError ? (
            <div role="alert" className="space-y-3 py-8 text-center text-xs text-slate-500">
              <p>Search is unavailable. Please try again.</p>
              <button type="button" onClick={() => void searchQuery.refetch()} disabled={searchQuery.isFetching} className="glass-btn px-3 py-2">Try again</button>
            </div>
          ) : !results ||
            (results.projects.length === 0 &&
              results.sheets.length === 0 &&
              results.tasks.length === 0 &&
              results.users.length === 0) ? (
            <p className="py-8 text-center text-xs text-slate-400">No matches for &ldquo;{debounced}&rdquo;</p>
          ) : (
            <div className="space-y-3">
              {results.projects.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Projects</p>
                  {results.projects.map((p, index) => (
                    <button
                      key={p.id}
                      {...optionProps(0 + index)}
                      type="button"
                      onClick={() => run(() => navigate(`/projects/${p.id}`))}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-800 hover:bg-indigo-50 dark:text-slate-100 dark:hover:bg-indigo-500/15"
                    >
                      <FolderLock className="h-4 w-4 text-indigo-500" />
                      <span className="flex-1 truncate">{p.name}</span>
                      <span className="text-[10px] text-slate-400">{p.status}</span>
                    </button>
                  ))}
                </div>
              )}

              {results.sheets.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Planning Sheets</p>
                  {results.sheets.map((s, index) => (
                    <button
                      key={s.id}
                      {...optionProps(results.projects.length + index)}
                      type="button"
                      onClick={() => run(() => navigate(`/projects/${s.projectId}?tab=sheets&sheet=${s.id}`))}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-800 hover:bg-indigo-50 dark:text-slate-100 dark:hover:bg-indigo-500/15"
                    >
                      <span className="text-sm">{s.icon || <FileText className="h-4 w-4 text-indigo-500" />}</span>
                      <span className="flex-1 truncate">{s.title}</span>
                      <span className="text-[10px] text-slate-400">{s.projectName}</span>
                    </button>
                  ))}
                </div>
              )}

              {results.tasks.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Tasks</p>
                  {results.tasks.map((t, index) => (
                    <button
                      key={t.id}
                      {...optionProps(results.projects.length + results.sheets.length + index)}
                      type="button"
                      onClick={() => run(() => openTaskDrawer(t.id))}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-800 hover:bg-indigo-50 dark:text-slate-100 dark:hover:bg-indigo-500/15"
                    >
                      <CheckSquare className="h-4 w-4 text-indigo-500" />
                      <span className="flex-1 truncate">#{t.id} {t.title}</span>
                      <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                        <span className={`h-1.5 w-1.5 rounded-full ${STATUS_META[t.status].dot}`} />
                        {STATUS_META[t.status].label}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {results.users.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Team Members</p>
                  {results.users.map((u, index) => (
                    <button
                      key={u.id}
                      {...optionProps(results.projects.length + results.sheets.length + results.tasks.length + index)}
                      type="button"
                      onClick={() => run(() => navigate(`/boards/${u.id}`))}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-800 hover:bg-indigo-50 dark:text-slate-100 dark:hover:bg-indigo-500/15"
                    >
                      <Avatar name={u.name} color={u.avatarColor} avatarUrl={u.avatarUrl} size="xs" />
                      <span className="flex-1 truncate">{u.name}</span>
                      <span className="text-[10px] text-slate-400">{u.designation || u.department || u.role}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200/80 px-4 py-2 text-[10px] text-slate-400 dark:border-slate-800">
          <span>↑↓ Navigate · Enter to open · Ctrl+K / ⌘K anywhere</span>
          <span>ESC to close</span>
        </div>
      </div>
    </div>
  );
}
