import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FilePlus2,
  FileText,
  History,
  Loader2,
  MessageSquare,
  Pin,
  PinOff,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { projectsApi } from '../../api/client';
import { getErrorMessage } from '../../lib/api';
import { formatRelativeTime } from '../../lib/format';
import { useUIStore } from '../../store/ui.store';
import { Avatar } from '../ui/Avatar';
import { Modal } from '../ui/Modal';
import { NotionEditor } from '../editor/NotionEditor';
import { RichDescription } from '../editor/RichDescription';
import { blocksToMarkdown, descriptionToPlain, parseDescription } from '../editor/model';
import { SHEET_CONTENT_MAX, SHEET_EMOJIS, SHEET_TEMPLATES, type SheetTemplate } from './sheetTemplates';
import type { ProjectDetail, ProjectSheetDTO, UserSummary } from '../../types';

interface ProjectSheetsViewProps {
  project: ProjectDetail;
  selectedSheetId: number | null;
  onSelectSheet: (sheetId: number | null) => void;
}

function sortSheets(list: ProjectSheetDTO[]): ProjectSheetDTO[] {
  return [...list].sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

export function ProjectSheetsView({ project, selectedSheetId, onSelectSheet }: ProjectSheetsViewProps) {
  const queryClient = useQueryClient();
  const { pushToast, openAssignModal } = useUIStore();
  const canCreate = project.status !== 'ARCHIVED';

  const [search, setSearch] = useState('');
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [mobileShowEditor, setMobileShowEditor] = useState(Boolean(selectedSheetId));
  const [collapsedParents, setCollapsedParents] = useState<Record<number, boolean>>({});
  const [historyOpen, setHistoryOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [conflictSheet, setConflictSheet] = useState<ProjectSheetDTO | null>(null);
  const [renamingSheet, setRenamingSheet] = useState<ProjectSheetDTO | null>(null);
  const [renameTitle, setRenameTitle] = useState('');

  // Local draft state for the currently active sheet
  const [draftSheetId, setDraftSheetId] = useState<number | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftIcon, setDraftIcon] = useState('📄');
  const [draftContent, setDraftContent] = useState('');
  const [baseUpdatedAt, setBaseUpdatedAt] = useState<string | null>(null);
  const [baseVersion, setBaseVersion] = useState<number | null>(null);
  const [editorResetKey, setEditorResetKey] = useState(0);
  const [isDirty, setIsDirty] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  const templateMenuRef = useRef<HTMLDivElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const emojiPickerRef = useRef<HTMLDivElement>(null);
  const autosaveTimerRef = useRef<number | null>(null);
  const pendingDraftRef = useRef<{
    sheetId: number;
    title: string;
    icon: string;
    content: string;
    expectedUpdatedAt: string | null;
    expectedVersion: number | null;
  } | null>(null);
  const flushSaveRef = useRef<(() => void) | null>(null);

  const projectMembers = useMemo<UserSummary[]>(() => {
    const seen = new Map<number, UserSummary>();
    seen.set(project.createdBy.id, project.createdBy);
    for (const m of project.members) seen.set(m.user.id, m.user);
    return [...seen.values()];
  }, [project]);

  const allowedAssigneeIds = useMemo(() => projectMembers.map((m) => m.id), [projectMembers]);

  const sheetsQuery = useQuery({
    queryKey: ['project-sheets', project.id],
    queryFn: () => projectsApi.listSheets(project.id),
  });

  const sheets = sheetsQuery.data ?? [];

  const activeSheet = useMemo(() => {
    if (sheets.length === 0) return null;
    if (selectedSheetId) {
      const found = sheets.find((s) => s.id === selectedSheetId);
      if (found) return found;
    }
    return sheets[0];
  }, [sheets, selectedSheetId]);

  const revisionsQuery = useQuery({
    queryKey: ['project-sheet-revisions', project.id, activeSheet?.id],
    queryFn: () => projectsApi.listSheetRevisions(project.id, activeSheet!.id),
    enabled: historyOpen && Boolean(activeSheet?.id),
  });

  const commentsQuery = useQuery({
    queryKey: ['project-sheet-comments', project.id, activeSheet?.id],
    queryFn: () => projectsApi.listSheetComments(project.id, activeSheet!.id),
    enabled: commentsOpen && Boolean(activeSheet?.id),
  });

  useEffect(() => {
    if (!sheetsQuery.isSuccess) return;
    if (sheets.length === 0) {
      if (selectedSheetId !== null) onSelectSheet(null);
      return;
    }
    if (!selectedSheetId || !sheets.some((s) => s.id === selectedSheetId)) {
      onSelectSheet(sheets[0].id);
    }
  }, [sheetsQuery.isSuccess, sheets, selectedSheetId, onSelectSheet]);

  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (templateMenuOpen && templateMenuRef.current && !templateMenuRef.current.contains(target)) {
        setTemplateMenuOpen(false);
      }
      if (exportMenuOpen && exportMenuRef.current && !exportMenuRef.current.contains(target)) {
        setExportMenuOpen(false);
      }
      if (emojiPickerOpen && emojiPickerRef.current && !emojiPickerRef.current.contains(target)) {
        setEmojiPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [templateMenuOpen, exportMenuOpen, emojiPickerOpen]);

  const updateMutation = useMutation({
    mutationFn: ({
      sheetId,
      payload,
    }: {
      sheetId: number;
      payload: {
        title?: string;
        icon?: string;
        content?: string;
        isPinned?: boolean;
        parentId?: number | null;
        expectedUpdatedAt?: string;
        expectedVersion?: number;
        force?: boolean;
      };
    }) => projectsApi.updateSheet(project.id, sheetId, payload),
    onMutate: () => {
      setSaveState('saving');
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<ProjectSheetDTO[]>(['project-sheets', project.id], (prev) => {
        if (!prev) return [updated];
        return sortSheets(prev.map((item) => (item.id === updated.id ? updated : item)));
      });
      if (draftSheetId === updated.id) {
        setBaseUpdatedAt(updated.updatedAt);
        setBaseVersion(updated.version);
      }
      setConflictSheet(null);
      if (!pendingDraftRef.current || pendingDraftRef.current.sheetId !== updated.id) {
        setIsDirty(false);
        setSaveState('saved');
      }
      if (pendingDraftRef.current?.sheetId === updated.id) {
        pendingDraftRef.current.expectedUpdatedAt = updated.updatedAt;
        pendingDraftRef.current.expectedVersion = updated.version;
        window.setTimeout(() => flushSaveRef.current?.(), 0);
      }
    },
    onError: (err) => {
      if (axios.isAxiosError(err) && err.response?.status === 409 && err.response.data?.code === 'SHEET_CONFLICT') {
        const latest = err.response.data.latestSheet as ProjectSheetDTO | undefined;
        if (latest) setConflictSheet(latest);
        setSaveState('error');
        return;
      }
      setSaveState('error');
      pushToast('error', getErrorMessage(err, 'Failed to save planning sheet'));
    },
  });

  const renameMutation = useMutation({
    mutationFn: ({ sheet, title }: { sheet: ProjectSheetDTO; title: string }) =>
      projectsApi.updateSheet(project.id, sheet.id, { title: title.trim(), expectedUpdatedAt: sheet.updatedAt, expectedVersion: sheet.version }),
    onSuccess: (updated) => {
      queryClient.setQueryData<ProjectSheetDTO[]>(['project-sheets', project.id], (previous) =>
        sortSheets((previous ?? []).map((sheet) => sheet.id === updated.id ? updated : sheet)),
      );
      if (draftSheetId === updated.id) {
        setDraftTitle(updated.title);
        setBaseUpdatedAt(updated.updatedAt);
        setBaseVersion(updated.version);
      }
      void queryClient.invalidateQueries({ queryKey: ['global-search'] });
      setRenamingSheet(null);
      pushToast('success', 'Planning sheet renamed');
    },
    onError: (error) => pushToast('error', getErrorMessage(error, 'Unable to rename planning sheet')),
  });

  const flushSave = useCallback(
    (force = false) => {
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      const pending = pendingDraftRef.current;
      if (!pending && !force) return;
      const target = pending ?? (activeSheet
        ? {
            sheetId: activeSheet.id,
            title: draftTitle,
            icon: draftIcon,
            content: draftContent,
            expectedUpdatedAt: baseUpdatedAt,
            expectedVersion: baseVersion,
          }
        : null);
      if (!target) return;

      if (target.content.length > SHEET_CONTENT_MAX) {
        setSaveState('error');
        pushToast('error', 'Sheet content exceeds the maximum allowed length');
        return;
      }
      const cleanTitle = target.title.trim() || 'Untitled Sheet';
      pendingDraftRef.current = null;
      updateMutation.mutate({
        sheetId: target.sheetId,
        payload: {
          title: cleanTitle,
          icon: target.icon,
          content: target.content,
          ...(!force && target.expectedVersion !== null ? { expectedVersion: target.expectedVersion } : {}),
          ...(!force && target.expectedVersion === null && target.expectedUpdatedAt ? { expectedUpdatedAt: target.expectedUpdatedAt } : {}),
          ...(force ? { force: true } : {}),
        },
      });
    },
    [activeSheet, baseUpdatedAt, baseVersion, draftContent, draftIcon, draftTitle, pushToast, updateMutation],
  );
  flushSaveRef.current = flushSave;

  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!activeSheet) {
      setDraftSheetId(null);
      setDraftTitle('');
      setDraftIcon('📄');
      setDraftContent('');
      setBaseUpdatedAt(null);
      setBaseVersion(null);
      setIsDirty(false);
      setSaveState('idle');
      setConflictSheet(null);
      return;
    }
    if (draftSheetId !== activeSheet.id) {
      setDraftSheetId(activeSheet.id);
      setDraftTitle(activeSheet.title);
      setDraftIcon(activeSheet.icon);
      setDraftContent(activeSheet.content);
      setBaseUpdatedAt(activeSheet.updatedAt);
      setBaseVersion(activeSheet.version);
      setIsDirty(false);
      setSaveState('idle');
      setEmojiPickerOpen(false);
      setConflictSheet(null);
    }
  }, [activeSheet, draftSheetId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        if (!activeSheet?.permissions.canEdit) return;
        event.preventDefault();
        flushSave();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSheet, flushSave]);

  useEffect(() => {
    const onFocus = () => {
      if (!activeSheet || isDirty || pendingDraftRef.current || updateMutation.isPending) return;
      void projectsApi.getSheet(project.id, activeSheet.id).then((latest) => {
        queryClient.setQueryData<ProjectSheetDTO[]>(['project-sheets', project.id], (previous) =>
          sortSheets((previous ?? []).map((sheet) => sheet.id === latest.id ? latest : sheet)),
        );
        if (draftSheetId === latest.id && !pendingDraftRef.current) {
          setDraftTitle(latest.title);
          setDraftIcon(latest.icon);
          setDraftContent(latest.content);
          setBaseUpdatedAt(latest.updatedAt);
          setBaseVersion(latest.version);
          setEditorResetKey((key) => key + 1);
          setSaveState('idle');
        }
      }).catch(() => undefined);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [activeSheet, draftSheetId, isDirty, project.id, queryClient, updateMutation.isPending]);

  const scheduleAutosave = (sheetId: number, nextTitle: string, nextIcon: string, nextContent: string) => {
    pendingDraftRef.current = {
      sheetId,
      title: nextTitle,
      icon: nextIcon,
      content: nextContent,
      expectedUpdatedAt: baseUpdatedAt,
      expectedVersion: baseVersion,
    };
    setIsDirty(true);
    setSaveState('idle');
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = window.setTimeout(() => {
      autosaveTimerRef.current = null;
      flushSave();
    }, 900);
  };

  const createMutation = useMutation({
    mutationFn: (payload: { title: string; icon: string; content: string; parentId?: number | null }) =>
      projectsApi.createSheet(project.id, payload),
    onSuccess: (created) => {
      queryClient.setQueryData<ProjectSheetDTO[]>(['project-sheets', project.id], (prev) =>
        sortSheets([created, ...(prev ?? [])]),
      );
      if (created.parentId) {
        setCollapsedParents((prev) => ({ ...prev, [created.parentId!]: false }));
      }
      void queryClient.invalidateQueries({ queryKey: ['project', project.id] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      onSelectSheet(created.id);
      setMobileShowEditor(true);
      setTemplateMenuOpen(false);
      pushToast('success', `Created "${created.title}"`);
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to create planning sheet')),
  });

  const deleteMutation = useMutation({
    mutationFn: (sheetId: number) => projectsApi.deleteSheet(project.id, sheetId),
    onSuccess: (_res, deletedId) => {
      if (pendingDraftRef.current?.sheetId === deletedId) {
        pendingDraftRef.current = null;
      }
      const remaining = (queryClient.getQueryData<ProjectSheetDTO[]>(['project-sheets', project.id]) ?? []).filter(
        (s) => s.id !== deletedId,
      );
      queryClient.setQueryData<ProjectSheetDTO[]>(['project-sheets', project.id], remaining);
      void queryClient.invalidateQueries({ queryKey: ['project', project.id] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      onSelectSheet(remaining[0]?.id ?? null);
      if (remaining.length === 0) setMobileShowEditor(false);
      pushToast('success', 'Planning sheet deleted');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to delete planning sheet')),
  });

  const restoreMutation = useMutation({
    mutationFn: ({ sheetId, revisionId }: { sheetId: number; revisionId: number }) =>
      projectsApi.restoreSheetRevision(project.id, sheetId, revisionId),
    onSuccess: (restored) => {
      queryClient.setQueryData<ProjectSheetDTO[]>(['project-sheets', project.id], (prev) =>
        sortSheets((prev ?? []).map((item) => (item.id === restored.id ? restored : item))),
      );
      setDraftTitle(restored.title);
      setDraftIcon(restored.icon);
      setDraftContent(restored.content);
      setBaseUpdatedAt(restored.updatedAt);
      setBaseVersion(restored.version);
      setEditorResetKey((k) => k + 1);
      setIsDirty(false);
      setHistoryOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['project-sheet-revisions', project.id, restored.id] });
      pushToast('success', 'Restored selected revision');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to restore revision')),
  });

  const addCommentMutation = useMutation({
    mutationFn: ({ sheetId, content }: { sheetId: number; content: string }) =>
      projectsApi.addSheetComment(project.id, sheetId, content),
    onSuccess: () => {
      setCommentText('');
      void queryClient.invalidateQueries({ queryKey: ['project-sheet-comments', project.id, activeSheet?.id] });
      void queryClient.invalidateQueries({ queryKey: ['project-sheets', project.id] });
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to add comment')),
  });

  const deleteCommentMutation = useMutation({
    mutationFn: ({ sheetId, commentId }: { sheetId: number; commentId: number }) =>
      projectsApi.deleteSheetComment(project.id, sheetId, commentId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['project-sheet-comments', project.id, activeSheet?.id] });
      void queryClient.invalidateQueries({ queryKey: ['project-sheets', project.id] });
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to delete comment')),
  });

  const handleSelectSheet = (sheetId: number) => {
    if (pendingDraftRef.current && pendingDraftRef.current.sheetId !== sheetId) {
      flushSave();
    }
    onSelectSheet(sheetId);
    setMobileShowEditor(true);
  };

  const handleCreateFromTemplate = (template: SheetTemplate, parentId?: number | null) => {
    if (!canCreate || createMutation.isPending) return;
    if (pendingDraftRef.current) flushSave();
    createMutation.mutate({
      title: template.title,
      icon: template.icon,
      content: template.buildContent(),
      parentId: parentId ?? null,
    });
  };

  const handleDuplicate = (sheet: ProjectSheetDTO) => {
    if (!canCreate || createMutation.isPending) return;
    if (pendingDraftRef.current) flushSave();
    const copyTitle = `${sheet.title.slice(0, 190)} (Copy)`;
    createMutation.mutate({
      title: copyTitle,
      icon: sheet.icon,
      content: sheet.id === draftSheetId ? draftContent : sheet.content,
      parentId: sheet.parentId,
    });
  };

  const handleTogglePin = (sheet: ProjectSheetDTO) => {
    if (!sheet.permissions.canEdit) return;
    updateMutation.mutate({
      sheetId: sheet.id,
      payload: { isPinned: !sheet.isPinned, expectedVersion: sheet.version },
    });
  };

  const handleDelete = (sheet: ProjectSheetDTO) => {
    if (!window.confirm(`Delete planning sheet "${sheet.title}"? This cannot be undone.`)) return;
    deleteMutation.mutate(sheet.id);
  };

  const handleExportMarkdown = () => {
    if (!activeSheet) return;
    const content = activeSheet.id === draftSheetId ? draftContent : activeSheet.content;
    const title = (activeSheet.id === draftSheetId ? draftTitle : activeSheet.title) || 'Untitled Sheet';
    const md = blocksToMarkdown(parseDescription(content), title);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'sheet'}.md`;
    a.click();
    URL.revokeObjectURL(url);
    setExportMenuOpen(false);
  };

  const handlePrintPdf = () => {
    setExportMenuOpen(false);
    window.print();
  };

  const filteredSheets = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sheets;
    return sheets.filter((sheet) => {
      const hay = `${sheet.title} ${descriptionToPlain(sheet.content)} ${sheet.createdBy?.name ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [sheets, search]);

  // Build parent -> children map for hierarchical sidebar tree (when not searching)
  const { rootSheets, childrenByParent } = useMemo(() => {
    const byId = new Set(filteredSheets.map((s) => s.id));
    const map = new Map<number, ProjectSheetDTO[]>();
    const roots: ProjectSheetDTO[] = [];
    for (const sheet of filteredSheets) {
      if (!search.trim() && sheet.parentId && byId.has(sheet.parentId)) {
        const list = map.get(sheet.parentId) ?? [];
        list.push(sheet);
        map.set(sheet.parentId, list);
      } else {
        roots.push(sheet);
      }
    }
    return { rootSheets: roots, childrenByParent: map };
  }, [filteredSheets, search]);

  const renderTreeItem = (sheet: ProjectSheetDTO, depth = 0) => {
    const isSelected = activeSheet?.id === sheet.id;
    const previewTitle = isSelected && draftSheetId === sheet.id ? draftTitle || 'Untitled Sheet' : sheet.title;
    const previewIcon = isSelected && draftSheetId === sheet.id ? draftIcon : sheet.icon;
    const kids = childrenByParent.get(sheet.id) ?? [];
    const isCollapsed = Boolean(collapsedParents[sheet.id]);

    return (
      <div key={sheet.id}>
        <div
          style={{ paddingLeft: `${depth * 14 + 4}px` }}
          className={`group flex items-center gap-1 rounded-lg pr-1.5 transition ${
            isSelected
              ? 'bg-indigo-50 text-indigo-950 ring-1 ring-inset ring-indigo-200 dark:bg-indigo-500/15 dark:text-white dark:ring-indigo-500/30'
              : 'text-slate-700 hover:bg-slate-100/80 dark:text-slate-300 dark:hover:bg-slate-800/70'
          }`}
        >
          {kids.length > 0 ? (
            <button
              type="button"
              aria-label={isCollapsed ? 'Expand sub-pages' : 'Collapse sub-pages'}
              onClick={() => setCollapsedParents((prev) => ({ ...prev, [sheet.id]: !prev[sheet.id] }))}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-700"
            >
              {isCollapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            </button>
          ) : (
            <span className="w-5 shrink-0" />
          )}

          <button
            type="button"
            onClick={() => handleSelectSheet(sheet.id)}
            className="flex min-w-0 flex-1 items-start gap-2 py-2 text-left"
          >
            <span className="mt-0.5 text-base leading-none">{previewIcon}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs font-semibold">{previewTitle}</span>
                {sheet.isPinned && (
                  <Pin className="h-3 w-3 shrink-0 text-amber-500 dark:text-amber-400" aria-label="Pinned" />
                )}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-400 dark:text-slate-500">
                <span className="truncate">{sheet.updatedBy?.name ?? sheet.createdBy?.name ?? 'Unknown'}</span>
                <span>·</span>
                <span className="shrink-0">{formatRelativeTime(sheet.updatedAt)}</span>
              </div>
            </div>
          </button>

          {canCreate && depth < 3 && (
            <button
              type="button"
              title="Add sub-page"
              aria-label={`Add sub-page under ${sheet.title}`}
              onClick={(e) => {
                e.stopPropagation();
                handleCreateFromTemplate(SHEET_TEMPLATES[0], sheet.id);
              }}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 opacity-0 transition hover:bg-indigo-100 hover:text-indigo-700 group-hover:opacity-100 dark:hover:bg-indigo-500/20 dark:hover:text-indigo-300"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {kids.length > 0 && !isCollapsed && (
          <div className="mt-0.5 space-y-0.5">{kids.map((child) => renderTreeItem(child, depth + 1))}</div>
        )}
      </div>
    );
  };

  if (sheetsQuery.isLoading) {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[288px_1fr]">
        <div className="glass-panel h-80 animate-pulse" />
        <div className="glass-panel h-[520px] animate-pulse" />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[288px_minmax(0,1fr)]">
      {/* Left Sidebar: Sheet Hierarchy */}
      <aside
        className={`glass-panel print-hide flex flex-col overflow-hidden ${
          mobileShowEditor && activeSheet ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 px-3.5 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Planning
            </h2>
            <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {sheets.length}
            </span>
          </div>

          {canCreate && (
            <div ref={templateMenuRef} className="relative">
              <div className="inline-flex rounded-lg shadow-xs">
                <button
                  type="button"
                  disabled={createMutation.isPending}
                  onClick={() => handleCreateFromTemplate(SHEET_TEMPLATES[0])}
                  className="inline-flex items-center gap-1 rounded-l-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New
                </button>
                <button
                  type="button"
                  disabled={createMutation.isPending}
                  aria-label="Create sheet from template"
                  onClick={() => setTemplateMenuOpen((open) => !open)}
                  className="inline-flex items-center rounded-r-lg border-l border-indigo-500 bg-indigo-600 px-1.5 py-1.5 text-white hover:bg-indigo-500 disabled:opacity-60"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
              </div>

              {templateMenuOpen && (
                <div className="popup-surface animate-popup absolute right-0 z-30 mt-1.5 w-60 p-1.5">
                  <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Start from template
                  </p>
                  {SHEET_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleCreateFromTemplate(tpl)}
                      className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-indigo-50 dark:hover:bg-indigo-500/15"
                    >
                      <span className="mt-0.5 text-base leading-none">{tpl.icon}</span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">{tpl.label}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{tpl.description}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="border-b border-slate-200/70 p-2.5 dark:border-slate-800">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search sheets..."
              className="glass-input w-full py-1.5 pl-8 pr-3 text-xs"
            />
          </div>
        </div>

        <div className="max-h-[580px] flex-1 space-y-0.5 overflow-y-auto p-2">
          {rootSheets.length === 0 ? (
            <div className="px-3 py-8 text-center">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {sheets.length === 0 ? 'No planning sheets yet.' : 'No sheets match your search.'}
              </p>
            </div>
          ) : (
            rootSheets.map((sheet) => renderTreeItem(sheet, 0))
          )}
        </div>
      </aside>

      {/* Right Canvas: Active Sheet Editor or Empty State */}
      <section
        className={`glass-panel flex min-h-[540px] flex-col overflow-hidden ${
          !mobileShowEditor && activeSheet ? 'hidden lg:flex' : 'flex'
        }`}
      >
        {!activeSheet ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/12 text-indigo-600 dark:bg-indigo-400/15 dark:text-indigo-300">
              <Sparkles className="h-6 w-6" />
            </div>
            <h3 className="mt-4 text-base font-bold text-slate-900 dark:text-white">
              Plan &amp; organize together in {project.name}
            </h3>
            <p className="mt-1.5 max-w-md text-xs leading-5 text-slate-500 dark:text-slate-400">
              Create Notion-like planning sheets with sub-pages, tables, images, checklists (convertible to tasks),
              comments, and version history.
            </p>

            {canCreate ? (
              <div className="mt-6 grid w-full max-w-xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                {SHEET_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    disabled={createMutation.isPending}
                    onClick={() => handleCreateFromTemplate(tpl)}
                    className="flex items-start gap-3 rounded-xl border border-slate-200/90 bg-slate-50/70 p-3.5 text-left transition hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/10"
                  >
                    <span className="text-xl leading-none">{tpl.icon}</span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">{tpl.label}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{tpl.description}</p>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-4 text-xs text-slate-400">This project is archived, so new sheets cannot be created.</p>
            )}
          </div>
        ) : (
          <>
            {/* Top Sheet Action Bar */}
            <div className="print-hide flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-2.5 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMobileShowEditor(false)}
                  className="glass-btn inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium lg:hidden"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Sheets
                </button>

                {activeSheet.permissions.canEdit ? (
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {saveState === 'saving' ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin text-indigo-500" />
                        <span>Saving...</span>
                      </>
                    ) : saveState === 'error' ? (
                      <span className="text-rose-600 dark:text-rose-400">Save conflict / error</span>
                    ) : isDirty ? (
                      <>
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                        <span>Unsaved changes</span>
                      </>
                    ) : saveState === 'saved' ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-500" />
                        <span className="text-emerald-600 dark:text-emerald-400">Saved</span>
                      </>
                    ) : (
                      <span>Updated {formatRelativeTime(activeSheet.updatedAt)}</span>
                    )}
                  </div>
                ) : project.status === 'ARCHIVED' ? (
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    Archived · Read-only
                  </span>
                ) : (
                  <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200">
                    View &amp; comment only · Created by {activeSheet.createdBy?.name ?? 'teammate'}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(activeSheet.permissions.canRename ?? activeSheet.permissions.canEdit) && (
                  <button type="button" disabled={isDirty || updateMutation.isPending} onClick={() => { setRenamingSheet(activeSheet); setRenameTitle(activeSheet.title); }} className="glass-btn inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium disabled:opacity-50">
                    <Pencil className="h-3.5 w-3.5" /> Rename
                  </button>
                )}
                {activeSheet.permissions.canEdit && isDirty && (
                  <button
                    type="button"
                    onClick={() => flushSave()}
                    disabled={updateMutation.isPending}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Save
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setCommentsOpen((open) => !open)}
                  className={`glass-btn inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium ${
                    commentsOpen ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200' : ''
                  }`}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Comments</span>
                  {(activeSheet.commentCount ?? 0) > 0 && (
                    <span className="rounded-full bg-indigo-100 px-1.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-500/30 dark:text-indigo-200">
                      {activeSheet.commentCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setHistoryOpen(true)}
                  title="Version history"
                  className="glass-btn inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium"
                >
                  <History className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">History</span>
                </button>

                <div ref={exportMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setExportMenuOpen((open) => !open)}
                    className="glass-btn inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Export</span>
                  </button>
                  {exportMenuOpen && (
                    <div className="popup-surface animate-popup absolute right-0 z-30 mt-1.5 w-48 p-1">
                      <button
                        type="button"
                        onClick={handleExportMarkdown}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Download className="h-3.5 w-3.5 text-slate-400" />
                        Download Markdown (.md)
                      </button>
                      <button
                        type="button"
                        onClick={handlePrintPdf}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Printer className="h-3.5 w-3.5 text-slate-400" />
                        Print / Save as PDF
                      </button>
                    </div>
                  )}
                </div>

                {activeSheet.permissions.canEdit && (
                  <button
                    type="button"
                    onClick={() => handleTogglePin(activeSheet)}
                    title={activeSheet.isPinned ? 'Unpin sheet' : 'Pin sheet to top'}
                    className={`glass-btn inline-flex items-center gap-1 px-2 py-1 text-xs font-medium ${
                      activeSheet.isPinned ? 'text-amber-600 dark:text-amber-400' : ''
                    }`}
                  >
                    {activeSheet.isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                  </button>
                )}

                {canCreate && (
                  <button
                    type="button"
                    onClick={() => handleDuplicate(activeSheet)}
                    disabled={createMutation.isPending}
                    title="Duplicate sheet"
                    className="glass-btn inline-flex items-center gap-1 px-2 py-1 text-xs font-medium"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                )}

                {activeSheet.permissions.canDelete && (
                  <button
                    type="button"
                    onClick={() => handleDelete(activeSheet)}
                    disabled={deleteMutation.isPending}
                    title="Delete sheet"
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-300/60 bg-rose-500/10 px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-500/20 dark:border-rose-500/30 dark:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Optimistic Concurrency Conflict Banner */}
            {conflictSheet && (
              <div className="print-hide flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/60 dark:text-amber-200">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    <strong>{conflictSheet.updatedBy?.name ?? 'Someone'}</strong> updated this sheet while you were editing.
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDraftTitle(conflictSheet.title);
                      setDraftIcon(conflictSheet.icon);
                      setDraftContent(conflictSheet.content);
                      setBaseUpdatedAt(conflictSheet.updatedAt);
                      setBaseVersion(conflictSheet.version);
                      setEditorResetKey((k) => k + 1);
                      setIsDirty(false);
                      setConflictSheet(null);
                      setSaveState('idle');
                    }}
                    className="rounded-lg bg-white px-2.5 py-1 font-semibold text-amber-900 shadow-2xs hover:bg-amber-100"
                  >
                    Load latest
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBaseUpdatedAt(conflictSheet.updatedAt);
                      setBaseVersion(conflictSheet.version);
                      setConflictSheet(null);
                      setIsDirty(true);
                      pendingDraftRef.current = { sheetId: conflictSheet.id, title: draftTitle, icon: draftIcon, content: draftContent, expectedUpdatedAt: conflictSheet.updatedAt, expectedVersion: conflictSheet.version };
                      flushSave();
                    }}
                    className="rounded-lg border border-amber-400 px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100 dark:text-amber-100"
                  >
                    Keep mine
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      createMutation.mutate({ title: `${draftTitle.trim() || 'Untitled Sheet'} (copy)`, icon: draftIcon, content: draftContent });
                      setConflictSheet(null);
                    }}
                    className="rounded-lg bg-amber-600 px-2.5 py-1 font-semibold text-white hover:bg-amber-500"
                  >
                    Save mine as a copy
                  </button>
                </div>
              </div>
            )}

            {/* Document Header (Emoji + Title + Collaborator Meta) */}
            <div className="px-6 pb-4 pt-6">
              <div className="flex items-start gap-3">
                <div ref={emojiPickerRef} className="relative">
                  <button
                    type="button"
                    disabled={!activeSheet.permissions.canEdit}
                    aria-label="Change sheet icon"
                    onClick={() => setEmojiPickerOpen((open) => !open)}
                    className="flex h-11 w-11 items-center justify-center rounded-xl text-2xl transition hover:bg-slate-100 disabled:cursor-default disabled:hover:bg-transparent dark:hover:bg-slate-800"
                  >
                    {draftIcon}
                  </button>
                  {emojiPickerOpen && activeSheet.permissions.canEdit && (
                    <div className="popup-surface animate-popup absolute left-0 z-30 mt-1 grid w-52 grid-cols-4 gap-1 p-2">
                      {SHEET_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => {
                            setDraftIcon(emoji);
                            setEmojiPickerOpen(false);
                            scheduleAutosave(activeSheet.id, draftTitle, emoji, draftContent);
                          }}
                          className={`flex h-10 w-10 items-center justify-center rounded-lg text-xl transition hover:bg-indigo-50 dark:hover:bg-indigo-500/20 ${
                            draftIcon === emoji ? 'bg-indigo-100 dark:bg-indigo-500/30' : ''
                          }`}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  {activeSheet.permissions.canEdit ? (
                    <input
                      type="text"
                      value={draftTitle}
                      maxLength={200}
                      placeholder="Untitled Sheet"
                      aria-label="Sheet title"
                      onChange={(e) => {
                        const nextTitle = e.target.value;
                        setDraftTitle(nextTitle);
                        scheduleAutosave(activeSheet.id, nextTitle, draftIcon, draftContent);
                      }}
                      className="w-full bg-transparent text-2xl font-bold tracking-tight text-slate-900 placeholder:text-slate-300 focus:outline-none dark:text-white dark:placeholder:text-slate-600"
                    />
                  ) : (
                    <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                      {activeSheet.title}
                    </h2>
                  )}

                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {activeSheet.createdBy && (
                      <span className="inline-flex items-center gap-1.5">
                        <Avatar
                          name={activeSheet.createdBy.name}
                          color={activeSheet.createdBy.avatarColor}
                          avatarUrl={activeSheet.createdBy.avatarUrl}
                          size="xs"
                        />
                        <span>Created by {activeSheet.createdBy.name}</span>
                      </span>
                    )}
                    {activeSheet.updatedBy && (
                      <span>
                        Last edited by{' '}
                        <strong className="font-medium text-slate-700 dark:text-slate-200">
                          {activeSheet.updatedBy.name}
                        </strong>{' '}
                        {formatRelativeTime(activeSheet.updatedAt)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Full-page Notion Editor + Optional Comments Panel */}
            <div className="flex flex-1 flex-col xl:flex-row">
              <div className="min-w-0 flex-1">
                {activeSheet.permissions.canEdit ? (
                  <NotionEditor
                    key={`${activeSheet.id}:${editorResetKey}`}
                    value={draftContent}
                    variant="sheet"
                    maxLength={SHEET_CONTENT_MAX}
                    placeholder="Start preparing your plan, or type '/' for headings, checklists, tables, images, callouts..."
                    onUploadImage={(file) => projectsApi.uploadSheetImage(project.id, file)}
                    onConvertTodoToTask={
                      project.permissions.canCreateTasks
                        ? (text) =>
                            openAssignModal({
                              projectId: project.id,
                              allowedAssigneeIds,
                              initialTitle: text.slice(0, 255),
                            })
                        : undefined
                    }
                    onChange={(nextContent) => {
                      setDraftContent(nextContent);
                      scheduleAutosave(activeSheet.id, draftTitle, draftIcon, nextContent);
                    }}
                  />
                ) : (
                  <div className="border-t border-slate-200/80 px-6 py-5 dark:border-slate-800">
                    <RichDescription value={activeSheet.content} />
                  </div>
                )}
              </div>

              {/* Collapsible Comments & @mentions panel */}
              {commentsOpen && (
                <div className="print-hide flex w-full shrink-0 flex-col border-t border-slate-200/80 bg-slate-50/50 xl:w-80 xl:border-l xl:border-t-0 dark:border-slate-800 dark:bg-slate-950/40">
                  <div className="flex items-center justify-between border-b border-slate-200/80 px-3.5 py-2.5 dark:border-slate-800">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      Discussion ({commentsQuery.data?.length ?? activeSheet.commentCount ?? 0})
                    </span>
                    <button
                      type="button"
                      onClick={() => setCommentsOpen(false)}
                      className="text-xs text-slate-400 hover:text-slate-600"
                    >
                      Close
                    </button>
                  </div>

                  <div className="max-h-96 flex-1 space-y-2.5 overflow-y-auto p-3">
                    {commentsQuery.isLoading ? (
                      <div className="h-16 animate-pulse rounded-lg bg-slate-200/60 dark:bg-slate-800" />
                    ) : (commentsQuery.data ?? []).length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-400">
                        No comments yet. Use @name to notify teammates.
                      </p>
                    ) : (
                      (commentsQuery.data ?? []).map((c) => (
                        <div
                          key={c.id}
                          className="rounded-xl border border-slate-200/80 bg-white p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <Avatar
                                name={c.user.name}
                                color={c.user.avatarColor}
                                avatarUrl={c.user.avatarUrl}
                                size="xs"
                              />
                              <span className="font-semibold text-slate-800 dark:text-slate-100">{c.user.name}</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] text-slate-400">{formatRelativeTime(c.createdAt)}</span>
                              {c.canDelete && (
                                <button
                                  type="button"
                                  aria-label="Delete comment"
                                  onClick={() => deleteCommentMutation.mutate({ sheetId: activeSheet.id, commentId: c.id })}
                                  className="text-slate-400 hover:text-rose-500"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="mt-1.5 whitespace-pre-wrap text-slate-600 dark:text-slate-300">{c.content}</p>
                        </div>
                      ))
                    )}
                  </div>

                  {activeSheet.permissions.canComment && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!commentText.trim() || addCommentMutation.isPending) return;
                        addCommentMutation.mutate({ sheetId: activeSheet.id, content: commentText.trim() });
                      }}
                      className="border-t border-slate-200/80 p-3 dark:border-slate-800"
                    >
                      <div className="mb-1.5 flex flex-wrap gap-1">
                        {projectMembers.slice(0, 6).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setCommentText((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}@${m.name.split(' ')[0]} `)}
                            className="rounded-md bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-indigo-100 hover:text-indigo-700 dark:bg-slate-800 dark:text-slate-300"
                          >
                            @{m.name.split(' ')[0]}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-end gap-1.5">
                        <textarea
                          rows={2}
                          value={commentText}
                          onChange={(e) => setCommentText(e.target.value)}
                          placeholder="Write a comment... (@mention teammates)"
                          className="glass-input flex-1 resize-none p-2 text-xs"
                        />
                        <button
                          type="submit"
                          disabled={!commentText.trim() || addCommentMutation.isPending}
                          aria-label="Send comment"
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50"
                        >
                          <Send className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </section>

      {/* Version History Modal */}
      <Modal
        open={historyOpen && Boolean(activeSheet)}
        onClose={() => setHistoryOpen(false)}
        title={`Version History — ${activeSheet?.title ?? ''}`}
        size="lg"
      >
        {revisionsQuery.isLoading ? (
          <div className="space-y-2 py-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
            ))}
          </div>
        ) : (revisionsQuery.data ?? []).length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            No previous snapshots yet. Snapshots are captured automatically as you edit and save.
          </p>
        ) : (
          <div className="max-h-[60vh] space-y-2.5 overflow-y-auto pr-1">
            {(revisionsQuery.data ?? []).map((rev) => (
              <div
                key={rev.id}
                className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                      {rev.icon} {rev.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Saved by {rev.savedBy?.name ?? 'Unknown'} · {formatRelativeTime(rev.createdAt)}
                    </p>
                  </div>
                  {activeSheet?.permissions.canEdit && (
                    <button
                      type="button"
                      disabled={restoreMutation.isPending}
                      onClick={() => {
                        if (!activeSheet) return;
                        if (!window.confirm('Restore this revision? Current content will be saved as a snapshot first.')) return;
                        restoreMutation.mutate({ sheetId: activeSheet.id, revisionId: rev.id });
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Restore
                    </button>
                  )}
                </div>
                <p className="mt-2 line-clamp-2 text-[11px] text-slate-600 dark:text-slate-400">
                  {descriptionToPlain(rev.content) || '(Empty content)'}
                </p>
              </div>
            ))}
          </div>
        )}
      </Modal>
      <Modal open={renamingSheet !== null} onClose={() => { if (!renameMutation.isPending) setRenamingSheet(null); }} title="Rename planning sheet" size="sm">
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (renamingSheet && renameTitle.trim() && !renameMutation.isPending) renameMutation.mutate({ sheet: renamingSheet, title: renameTitle }); }}>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
            Sheet title
            <input autoFocus required maxLength={200} value={renameTitle} disabled={renameMutation.isPending} onChange={(event) => setRenameTitle(event.target.value)} className="glass-input mt-2 w-full px-3 py-2 text-sm" />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" disabled={renameMutation.isPending} onClick={() => setRenamingSheet(null)} className="glass-btn px-3 py-2 text-xs font-semibold">Cancel</button>
            <button type="submit" disabled={!renameTitle.trim() || renameMutation.isPending} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{renameMutation.isPending ? 'Saving…' : 'Save title'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
