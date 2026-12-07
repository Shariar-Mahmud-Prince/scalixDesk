import { LayoutGrid, Search, Table2, X } from 'lucide-react';
import type { TaskPriority, TaskStatus, UserSummary } from '../../types';
import { PRIORITY_META, STATUS_META, TASK_STATUSES } from '../../lib/format';
import { AppDropdown, AssigneePopup } from '../ui/Popups';

export type ViewMode = 'board' | 'table';

export interface TaskFilters {
  search: string;
  status: TaskStatus | 'ALL';
  priority: TaskPriority | 'ALL';
  createdById: number | 'ALL';
  department?: string | 'ALL';
}

interface TaskFilterBarProps {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  filters: TaskFilters;
  onFiltersChange: (next: TaskFilters) => void;
  creators: UserSummary[];
  departments?: string[];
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
  totalCount,
  filteredCount,
}: TaskFilterBarProps) {
  const hasFilters =
    filters.search.trim() !== '' ||
    filters.status !== 'ALL' ||
    filters.priority !== 'ALL' ||
    filters.createdById !== 'ALL' ||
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

  return (
    <div className="glass-panel flex flex-wrap items-center justify-between gap-3 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => onFiltersChange({ ...filters, search: e.target.value })}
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

        <AssigneePopup
          size="sm"
          users={creators}
          value={filters.createdById === 'ALL' ? null : filters.createdById}
          allowEmptyLabel="Assigned By: Anyone"
          onChange={(userId) => onFiltersChange({ ...filters, createdById: userId ?? 'ALL' })}
          className="min-w-[155px]"
        />

        {hasFilters && (
          <button
            type="button"
            onClick={() =>
              onFiltersChange({
                search: '',
                status: 'ALL',
                priority: 'ALL',
                createdById: 'ALL',
                ...(departments ? { department: 'ALL' } : {}),
              })
            }
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" />
            Clear ({filteredCount}/{totalCount})
          </button>
        )}
      </div>

      <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-950">
        <button
          type="button"
          onClick={() => onViewModeChange('board')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition ${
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
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition ${
            viewMode === 'table'
              ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
              : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
          }`}
        >
          <Table2 className="h-3.5 w-3.5" />
          Table
        </button>
      </div>
    </div>
  );
}
