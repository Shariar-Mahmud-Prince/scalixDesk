import { useEffect, useState } from 'react';
import { Bookmark, Calendar, LayoutGrid, Search, Table2, X } from 'lucide-react';
import type { TaskLabelDTO, TaskPriority, TaskStatus, UserSummary } from '../../types';
import { PRIORITY_META, STATUS_META, TASK_STATUSES } from '../../lib/format';
import { AppDropdown, AssigneePopup } from '../ui/Popups';

export type ViewMode = 'board' | 'table' | 'calendar';

export interface TaskFilters {
  search: string;
  status: TaskStatus | 'ALL';
  priority: TaskPriority | 'ALL';
  createdById: number | 'ALL';
  department?: string | 'ALL';
  labelId?: number | 'ALL';
}

interface SavedFilterPreset {
  id: string;
  name: string;
  filters: TaskFilters;
}

function isSavedFilterPreset(value: unknown): value is SavedFilterPreset {
  if (!value || typeof value !== 'object') return false;
  const preset = value as Partial<SavedFilterPreset>;
  const filters = preset.filters;
  const isId = (id: unknown) => id === 'ALL' || (typeof id === 'number' && Number.isInteger(id) && id > 0);
  return typeof preset.id === 'string' && typeof preset.name === 'string' &&
    Boolean(filters && typeof filters === 'object' &&
      typeof filters.search === 'string' &&
      ['ALL', ...TASK_STATUSES].includes(filters.status) &&
      ['ALL', 'URGENT', 'HIGH', 'MEDIUM', 'LOW'].includes(filters.priority) &&
      isId(filters.createdById) &&
      (filters.labelId === undefined || isId(filters.labelId)) &&
      (filters.department === undefined || typeof filters.department === 'string'));
}

interface TaskFilterBarProps {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  filters: TaskFilters;
  onFiltersChange: (next: TaskFilters) => void;
  creators: UserSummary[];
  departments?: string[];
  labels?: TaskLabelDTO[];
  presetKey?: string;
  totalCount: number;
  filteredCount: number;
}

export function TaskFilterBar({
  viewMode,
  onViewModeChange,
  filters,
  onFiltersChange,
  creators,
  departments,
  labels,
  presetKey = 'default',
  totalCount,
  filteredCount,
}: TaskFilterBarProps) {
  const storageKey = `sd-saved-filters:${presetKey}`;
  const [presets, setPresets] = useState<SavedFilterPreset[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      setPresets(Array.isArray(parsed) ? parsed.filter(isSavedFilterPreset).slice(-8) : []);
    } catch {
      setPresets([]);
    }
  }, [storageKey]);

  const persistPresets = (next: SavedFilterPreset[]) => {
    setPresets(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const hasFilters =
    filters.search.trim() !== '' ||
    filters.status !== 'ALL' ||
    filters.priority !== 'ALL' ||
    filters.createdById !== 'ALL' ||
    (Boolean(filters.labelId) && filters.labelId !== 'ALL') ||
    (Boolean(departments) && Boolean(filters.department) && filters.department !== 'ALL');

  const departmentOptions = [
    { value: 'ALL', label: 'All Departments' },
    ...(departments ?? []).map((dept) => ({ value: dept, label: dept })),
  ];

  const statusOptions = [
    { value: 'ALL' as const, label: 'All Statuses' },
    ...TASK_STATUSES.map((st) => ({
      value: st,
      label: STATUS_META[st].label,
      dotClass: STATUS_META[st].dot,
    })),
  ];

  const priorityOptions = [
    { value: 'ALL' as const, label: 'All Priorities' },
    ...(['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as TaskPriority[]).map((pr) => ({
      value: pr,
      label: PRIORITY_META[pr].label,
      dotClass: PRIORITY_META[pr].dot,
    })),
  ];

  const labelOptions = [
    { value: 'ALL', label: 'All Labels' },
    ...(labels ?? []).map((l) => ({ value: String(l.id), label: l.name })),
  ];

  const handleSavePreset = () => {
    const name = window.prompt('Name this saved filter preset:');
    if (!name?.trim()) return;
    const next: SavedFilterPreset[] = [
      ...presets.slice(-7),
      { id: `${Date.now()}`, name: name.trim().slice(0, 40), filters },
    ];
    persistPresets(next);
  };

  return (
    <div className="glass-panel space-y-2.5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={filters.search}
              onChange={(e) => onFiltersChange({ ...filters, search: e.target.value })}
              aria-label="Search tasks"
              placeholder="Search tasks..."
              className="glass-input h-8 w-44 pr-3 pl-8 text-xs sm:w-52"
            />
          </div>

          {departments && departments.length > 0 && (
            <AppDropdown
              size="sm"
              ariaLabel="Filter by department"
              value={filters.department ?? 'ALL'}
              options={departmentOptions}
              onChange={(val) => onFiltersChange({ ...filters, department: val })}
              className="min-w-[140px]"
            />
          )}

          <AppDropdown
            size="sm"
            ariaLabel="Filter by status"
            value={filters.status}
            options={statusOptions}
            onChange={(val) => onFiltersChange({ ...filters, status: val })}
            className="min-w-[130px]"
          />

          <AppDropdown
            size="sm"
            ariaLabel="Filter by priority"
            value={filters.priority}
            options={priorityOptions}
            onChange={(val) => onFiltersChange({ ...filters, priority: val })}
            className="min-w-[130px]"
          />

          {labels && labels.length > 0 && (
            <AppDropdown
              size="sm"
              ariaLabel="Filter by label"
              value={filters.labelId && filters.labelId !== 'ALL' ? String(filters.labelId) : 'ALL'}
              options={labelOptions}
              onChange={(val) => onFiltersChange({ ...filters, labelId: val === 'ALL' ? 'ALL' : Number(val) })}
              className="min-w-[120px]"
            />
          )}

          <AssigneePopup
            size="sm"
            users={creators}
            value={filters.createdById === 'ALL' ? null : filters.createdById}
            allowEmptyLabel="Assigned By: Anyone"
            onChange={(userId) => onFiltersChange({ ...filters, createdById: userId ?? 'ALL' })}
            className="min-w-[155px]"
          />

          {hasFilters && (
            <>
              <button
                type="button"
                onClick={handleSavePreset}
                className="glass-btn inline-flex h-8 items-center gap-1 px-2.5 text-xs font-medium"
                title="Save current filter preset"
              >
                <Bookmark className="h-3.5 w-3.5 text-indigo-500" />
                Save
              </button>
              <button
                type="button"
                onClick={() =>
                  onFiltersChange({
                    search: '',
                    status: 'ALL',
                    priority: 'ALL',
                    createdById: 'ALL',
                    ...(departments ? { department: 'ALL' } : {}),
                    ...(labels ? { labelId: 'ALL' } : {}),
                  })
                }
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <X className="h-3.5 w-3.5" />
                Clear ({filteredCount}/{totalCount})
              </button>
            </>
          )}
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-950">
          <button
            type="button"
            onClick={() => onViewModeChange('board')}
            aria-pressed={viewMode === 'board'}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
              viewMode === 'board'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            Board
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('table')}
            aria-pressed={viewMode === 'table'}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
              viewMode === 'table'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Table2 className="h-3.5 w-3.5" />
            Table
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('calendar')}
            aria-pressed={viewMode === 'calendar'}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
              viewMode === 'calendar'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            Calendar
          </button>
        </div>
      </div>

      {presets.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-2 dark:border-slate-800">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Saved:</span>
          {presets.map((preset) => (
            <span
              key={preset.id}
              className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50/80 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-200"
            >
              <button type="button" onClick={() => onFiltersChange(preset.filters)} className="hover:underline">
                {preset.name}
              </button>
              <button
                type="button"
                aria-label={`Delete preset ${preset.name}`}
                onClick={() => persistPresets(presets.filter((p) => p.id !== preset.id))}
                className="text-indigo-400 hover:text-rose-500"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
