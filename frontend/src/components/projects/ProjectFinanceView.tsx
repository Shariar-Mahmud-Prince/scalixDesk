import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileSpreadsheet,
  HandCoins,
  Pencil,
  Plus,
  Printer,
  Receipt,
  Search,
  Settings2,
  ShieldAlert,
  Trash2,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { projectsApi } from '../../api/client';
import { getErrorMessage } from '../../lib/api';
import { useUIStore } from '../../store/ui.store';
import { Avatar } from '../ui/Avatar';
import { Modal } from '../ui/Modal';
import {
  CURRENCY_META,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  PAYMENT_METHODS,
  SUPPORTED_CURRENCIES,
  currentMonthKey,
  exportAdvancesCsv,
  exportLedgerCsv,
  exportSalarySheetCsv,
  formatMoney,
  formatMonthLabel,
  formatShortMonth,
  paymentMethodLabel,
  shiftMonth,
  todayIsoDate,
} from './financeHelpers';
import type {
  FinanceEntryStatus,
  FinanceEntryType,
  PaymentMethod,
  ProjectDetail,
  ProjectFinanceEntryDTO,
  ProjectFinanceOverviewDTO,
  ProjectSalaryAdvanceDTO,
  ProjectSalaryEntryDTO,
  SalaryAdvanceStatus,
  SalaryStatus,
  SupportedCurrency,
  UserSummary,
} from '../../types';

interface ProjectFinanceViewProps {
  project: ProjectDetail;
}

type FinanceSubTab = 'ledger' | 'payroll' | 'advances';
type SalaryAmountField = 'baseSalary' | 'bonus' | 'allowance' | 'deductions';
type SalaryAmounts = Record<SalaryAmountField, number>;
type SalaryAmountDraft = Record<SalaryAmountField, string>;

const ADVANCE_STATUS_BADGE: Record<SalaryAdvanceStatus, string> = {
  OUTSTANDING: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800',
  DEDUCTED: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800',
  REPAID: 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800',
};

const STATUS_BADGE: Record<FinanceEntryStatus, string> = {
  PAID: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800',
  PENDING: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800',
  CANCELLED: 'bg-slate-100 text-slate-500 ring-1 ring-inset ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700',
};

const SALARY_STATUS_BADGE: Record<SalaryStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
  APPROVED: 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800',
  PAID: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800',
};

export function ProjectFinanceView({ project }: ProjectFinanceViewProps) {
  const queryClient = useQueryClient();
  const { pushToast } = useUIStore();

  const [subTab, setSubTab] = useState<FinanceSubTab>('ledger');
  const [filterMonth, setFilterMonth] = useState<string>(''); // '' = All Time
  const [payrollMonth, setPayrollMonth] = useState<string>(currentMonthKey());

  // Ledger filters
  const [typeFilter, setTypeFilter] = useState<'ALL' | FinanceEntryType>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | FinanceEntryStatus>('ALL');
  const [search, setSearch] = useState('');

  // Modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [currencyDraft, setCurrencyDraft] = useState<SupportedCurrency>('BDT');
  const [budgetDraft, setBudgetDraft] = useState('');

  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<ProjectFinanceEntryDTO | null>(null);
  const [entryType, setEntryType] = useState<FinanceEntryType>('INCOME');
  const [entryTitle, setEntryTitle] = useState('');
  const [entryCategory, setEntryCategory] = useState<string>(INCOME_CATEGORIES[0]);
  const [entryAmount, setEntryAmount] = useState('');
  const [entryDate, setEntryDate] = useState(todayIsoDate());
  const [entryStatus, setEntryStatus] = useState<FinanceEntryStatus>('PAID');
  const [entryMethod, setEntryMethod] = useState<PaymentMethod>('BANK_TRANSFER');
  const [entryRef, setEntryRef] = useState('');
  const [entryNotes, setEntryNotes] = useState('');

  const [salaryModalOpen, setSalaryModalOpen] = useState(false);
  const [editingSalary, setEditingSalary] = useState<ProjectSalaryEntryDTO | null>(null);
  const [salUserId, setSalUserId] = useState<string>('');
  const [salName, setSalName] = useState('');
  const [salRole, setSalRole] = useState('');
  const [salBase, setSalBase] = useState('');
  const [salBonus, setSalBonus] = useState('0');
  const [salAllowance, setSalAllowance] = useState('0');
  const [salDeductions, setSalDeductions] = useState('0');
  const [salStatus, setSalStatus] = useState<SalaryStatus>('DRAFT');
  const [salMethod, setSalMethod] = useState<PaymentMethod>('BANK_TRANSFER');
  const [salRef, setSalRef] = useState('');
  const [salNotes, setSalNotes] = useState('');

  const [payslipEntry, setPayslipEntry] = useState<ProjectSalaryEntryDTO | null>(null);
  const [teamSalariesOpen, setTeamSalariesOpen] = useState(false);
  const [memberSalaryDrafts, setMemberSalaryDrafts] = useState<Record<number, string>>({});
  const [inlineSalary, setInlineSalary] = useState<{ id: number; values: SalaryAmountDraft } | null>(null);

  // Salary Advances state & modal
  const [advanceStatusFilter, setAdvanceStatusFilter] = useState<'ALL' | SalaryAdvanceStatus>('ALL');
  const [advanceModalOpen, setAdvanceModalOpen] = useState(false);
  const [editingAdvance, setEditingAdvance] = useState<ProjectSalaryAdvanceDTO | null>(null);
  const [advUserId, setAdvUserId] = useState('');
  const [advName, setAdvName] = useState('');
  const [advPayMonth, setAdvPayMonth] = useState(currentMonthKey());
  const [advDate, setAdvDate] = useState(todayIsoDate());
  const [advAmount, setAdvAmount] = useState('');
  const [advMethod, setAdvMethod] = useState<PaymentMethod>('BANK_TRANSFER');
  const [advRef, setAdvRef] = useState('');
  const [advReason, setAdvReason] = useState('');
  const [advStatus, setAdvStatus] = useState<SalaryAdvanceStatus>('OUTSTANDING');

  const projectMembers = useMemo<UserSummary[]>(() => {
    const seen = new Map<number, UserSummary>();
    seen.set(project.createdBy.id, project.createdBy);
    for (const m of project.members) seen.set(m.user.id, m.user);
    return [...seen.values()];
  }, [project]);

  const financeQuery = useQuery({
    queryKey: ['project-finance', project.id, filterMonth || 'all', payrollMonth],
    queryFn: () =>
      projectsApi.getFinance(project.id, {
        month: filterMonth || null,
        payrollMonth,
      }),
    retry: (count, err) => {
      if (axios.isAxiosError(err) && err.response?.status === 403) return false;
      return count < 1;
    },
  });

  const invalidateFinance = () => {
    void queryClient.invalidateQueries({ queryKey: ['project-finance', project.id] });
  };

  const inlineSalaryMutation = useMutation({
    mutationFn: ({ id, amounts }: { id: number; amounts: SalaryAmounts }) => projectsApi.updateSalaryEntry(project.id, id, amounts),
    onSuccess: (updated) => {
      queryClient.setQueriesData<ProjectFinanceOverviewDTO>({ queryKey: ['project-finance', project.id] }, (previous) => {
        if (!previous) return previous;
        return { ...previous, salaries: previous.salaries.map((salary) => salary.id !== updated.id ? salary : {
          ...salary, baseSalary: updated.baseSalary, bonus: updated.bonus, allowance: updated.allowance,
          deductions: updated.deductions, netPay: updated.netPay,
          balancePayable: Math.round(Math.max(0, updated.netPay - salary.advanceTaken) * 100) / 100,
        }) };
      });
      setInlineSalary(null);
      invalidateFinance();
      pushToast('success', 'Salary amounts saved');
    },
    onError: (error) => pushToast('error', getErrorMessage(error, 'Unable to save salary amounts')),
  });

  const settingsMutation = useMutation({
    mutationFn: () =>
      projectsApi.updateFinanceSettings(project.id, {
        currency: currencyDraft,
        budget: budgetDraft.trim() === '' ? null : Number(budgetDraft),
      }),
    onSuccess: () => {
      setSettingsOpen(false);
      invalidateFinance();
      pushToast('success', 'Finance settings updated');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to update settings')),
  });

  const saveEntryMutation = useMutation({
    mutationFn: () => {
      const payload = {
        type: entryType,
        title: entryTitle.trim(),
        category: entryCategory.trim(),
        amount: Number(entryAmount),
        entryDate,
        status: entryStatus,
        paymentMethod: entryMethod,
        reference: entryRef.trim() || null,
        notes: entryNotes.trim() || null,
      };
      return editingEntry
        ? projectsApi.updateFinanceEntry(project.id, editingEntry.id, payload)
        : projectsApi.createFinanceEntry(project.id, payload);
    },
    onSuccess: () => {
      setEntryModalOpen(false);
      setEditingEntry(null);
      invalidateFinance();
      pushToast('success', editingEntry ? 'Entry updated' : `${entryType === 'INCOME' ? 'Income' : 'Expense'} recorded`);
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to save entry')),
  });

  const quickUpdateEntryMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: FinanceEntryStatus }) =>
      projectsApi.updateFinanceEntry(project.id, id, { status }),
    onSuccess: () => {
      invalidateFinance();
      pushToast('success', 'Entry marked as paid');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to update entry')),
  });

  const deleteEntryMutation = useMutation({
    mutationFn: (entryId: number) => projectsApi.deleteFinanceEntry(project.id, entryId),
    onSuccess: () => {
      invalidateFinance();
      pushToast('success', 'Entry deleted');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to delete entry')),
  });

  const saveSalaryMutation = useMutation({
    mutationFn: () => {
      const payload = {
        payMonth: payrollMonth,
        userId: salUserId ? Number(salUserId) : null,
        payeeName: salName.trim(),
        payeeRole: salRole.trim() || null,
        baseSalary: Number(salBase || 0),
        bonus: Number(salBonus || 0),
        allowance: Number(salAllowance || 0),
        deductions: Number(salDeductions || 0),
        status: salStatus,
        paymentMethod: salMethod,
        reference: salRef.trim() || null,
        notes: salNotes.trim() || null,
      };
      return editingSalary
        ? projectsApi.updateSalaryEntry(project.id, editingSalary.id, payload)
        : projectsApi.createSalaryEntry(project.id, payload);
    },
    onSuccess: () => {
      setSalaryModalOpen(false);
      setEditingSalary(null);
      invalidateFinance();
      pushToast('success', editingSalary ? 'Salary row updated' : 'Added to salary sheet');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to save salary entry')),
  });

  const quickSalaryStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: SalaryStatus }) =>
      projectsApi.updateSalaryEntry(project.id, id, { status }),
    onSuccess: (_res, vars) => {
      invalidateFinance();
      pushToast('success', vars.status === 'PAID' ? 'Salary marked as paid' : 'Salary approved');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to update salary status')),
  });

  const deleteSalaryMutation = useMutation({
    mutationFn: (salaryId: number) => projectsApi.deleteSalaryEntry(project.id, salaryId),
    onSuccess: () => {
      invalidateFinance();
      pushToast('success', 'Salary row removed');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to delete salary row')),
  });

  const generateSalaryMutation = useMutation({
    mutationFn: (copyFromMonth?: string) =>
      projectsApi.generateSalarySheet(project.id, { payMonth: payrollMonth, copyFromMonth }),
    onSuccess: ({ createdCount }) => {
      invalidateFinance();
      if (createdCount === 0) {
        pushToast('info', 'All members or previous entries are already on this month’s salary sheet');
      } else {
        pushToast('success', `Added ${createdCount} row${createdCount === 1 ? '' : 's'} to ${formatMonthLabel(payrollMonth)}`);
      }
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to generate salary sheet')),
  });

  const saveAdvanceMutation = useMutation({
    mutationFn: () => {
      const payload = {
        userId: advUserId ? Number(advUserId) : null,
        payeeName: advName.trim(),
        payMonth: advPayMonth,
        advanceDate: advDate,
        amount: Number(advAmount),
        paymentMethod: advMethod,
        reference: advRef.trim() || null,
        reason: advReason.trim() || null,
        ...(editingAdvance ? { status: advStatus } : {}),
      };
      return editingAdvance
        ? projectsApi.updateSalaryAdvance(project.id, editingAdvance.id, payload)
        : projectsApi.createSalaryAdvance(project.id, payload);
    },
    onSuccess: () => {
      setAdvanceModalOpen(false);
      setEditingAdvance(null);
      invalidateFinance();
      pushToast('success', editingAdvance ? 'Salary advance updated' : 'Salary advance recorded');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to save salary advance')),
  });

  const quickAdvanceStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: SalaryAdvanceStatus }) =>
      projectsApi.updateSalaryAdvance(project.id, id, { status }),
    onSuccess: (_res, vars) => {
      invalidateFinance();
      pushToast('success', vars.status === 'DEDUCTED' ? 'Advance marked deducted' : 'Advance marked repaid');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to update advance status')),
  });

  const deleteAdvanceMutation = useMutation({
    mutationFn: (advanceId: number) => projectsApi.deleteSalaryAdvance(project.id, advanceId),
    onSuccess: () => {
      invalidateFinance();
      pushToast('success', 'Salary advance deleted');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to delete salary advance')),
  });

  const updateMemberSalaryMutation = useMutation({
    mutationFn: ({ userId, monthlySalary }: { userId: number; monthlySalary: number | null }) =>
      projectsApi.updateMemberSalary(project.id, userId, {
        monthlySalary,
        salaryCurrency: (financeQuery.data?.currency as SupportedCurrency) || 'BDT',
      }),
    onSuccess: () => {
      invalidateFinance();
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      pushToast('success', 'Member monthly salary updated');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to update member salary')),
  });

  const openNewAdvance = (preset?: { userId?: number | null; payeeName?: string; payMonth?: string }) => {
    setEditingAdvance(null);
    setAdvUserId(preset?.userId ? String(preset.userId) : '');
    setAdvName(preset?.payeeName ?? '');
    setAdvPayMonth(preset?.payMonth ?? payrollMonth);
    setAdvDate(todayIsoDate());
    setAdvAmount('');
    setAdvMethod('BANK_TRANSFER');
    setAdvRef('');
    setAdvReason('');
    setAdvStatus('OUTSTANDING');
    setAdvanceModalOpen(true);
  };

  const openEditAdvance = (adv: ProjectSalaryAdvanceDTO) => {
    setEditingAdvance(adv);
    setAdvUserId(adv.userId ? String(adv.userId) : '');
    setAdvName(adv.payeeName);
    setAdvPayMonth(adv.payMonth);
    setAdvDate(adv.advanceDate);
    setAdvAmount(String(adv.amount));
    setAdvMethod(adv.paymentMethod);
    setAdvRef(adv.reference ?? '');
    setAdvReason(adv.reason ?? '');
    setAdvStatus(adv.status);
    setAdvanceModalOpen(true);
  };

  const openNewEntry = (type: FinanceEntryType) => {
    setEditingEntry(null);
    setEntryType(type);
    setEntryTitle('');
    setEntryCategory(type === 'INCOME' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0]);
    setEntryAmount('');
    setEntryDate(todayIsoDate());
    setEntryStatus('PAID');
    setEntryMethod('BANK_TRANSFER');
    setEntryRef('');
    setEntryNotes('');
    setEntryModalOpen(true);
  };

  const openEditEntry = (entry: ProjectFinanceEntryDTO) => {
    setEditingEntry(entry);
    setEntryType(entry.type);
    setEntryTitle(entry.title);
    setEntryCategory(entry.category);
    setEntryAmount(String(entry.amount));
    setEntryDate(entry.entryDate);
    setEntryStatus(entry.status);
    setEntryMethod(entry.paymentMethod);
    setEntryRef(entry.reference ?? '');
    setEntryNotes(entry.notes ?? '');
    setEntryModalOpen(true);
  };

  const openNewSalary = () => {
    setEditingSalary(null);
    setSalUserId('');
    setSalName('');
    setSalRole('');
    setSalBase('');
    setSalBonus('0');
    setSalAllowance('0');
    setSalDeductions('0');
    setSalStatus('DRAFT');
    setSalMethod('BANK_TRANSFER');
    setSalRef('');
    setSalNotes('');
    setSalaryModalOpen(true);
  };

  const openEditSalary = (sal: ProjectSalaryEntryDTO) => {
    setEditingSalary(sal);
    setSalUserId(sal.userId ? String(sal.userId) : '');
    setSalName(sal.payeeName);
    setSalRole(sal.payeeRole ?? '');
    setSalBase(String(sal.baseSalary));
    setSalBonus(String(sal.bonus));
    setSalAllowance(String(sal.allowance));
    setSalDeductions(String(sal.deductions));
    setSalStatus(sal.status);
    setSalMethod(sal.paymentMethod);
    setSalRef(sal.reference ?? '');
    setSalNotes(sal.notes ?? '');
    setSalaryModalOpen(true);
  };

  if (financeQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="glass-panel h-24 animate-pulse" />
          ))}
        </div>
        <div className="glass-panel h-80 animate-pulse" />
      </div>
    );
  }

  if (financeQuery.isError || !financeQuery.data) {
    const isForbidden = axios.isAxiosError(financeQuery.error) && financeQuery.error.response?.status === 403;
    return (
      <div className="glass-panel flex flex-col items-center justify-center p-12 text-center">
        <ShieldAlert className="h-10 w-10 text-amber-500" />
        <h3 className="mt-3 text-base font-bold text-slate-900 dark:text-white">
          {isForbidden ? 'Finance & Payroll Access Restricted' : 'Unable to Load Finance Data'}
        </h3>
        <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
          {isForbidden
            ? 'To protect salary privacy and financial confidentiality, only Project Owners and Administrators can view or manage this project’s finances and salary sheets.'
            : getErrorMessage(financeQuery.error, 'Something went wrong loading project finances.')}
        </p>
      </div>
    );
  }

  const data = financeQuery.data;
  const { summary, currency } = data;

  const filteredEntries = data.entries.filter((e) => {
    if (typeFilter !== 'ALL' && e.type !== typeFilter) return false;
    if (statusFilter !== 'ALL' && e.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = `${e.title} ${e.category} ${e.reference ?? ''} ${e.notes ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const inlineAmountsValid = !inlineSalary || Object.values(inlineSalary.values).every((value) =>
    Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 999_999_999.99 && /^\d*(\.\d{0,2})?$/.test(value),
  );
  const displaySalaries = data.salaries.map((salary) => {
    if (inlineSalary?.id !== salary.id || !inlineAmountsValid) return salary;
    const amounts = Object.fromEntries(Object.entries(inlineSalary.values).map(([key, value]) => [key, Number(value)])) as SalaryAmounts;
    const netPay = Math.round(Math.max(0, amounts.baseSalary + amounts.bonus + amounts.allowance - amounts.deductions) * 100) / 100;
    return { ...salary, ...amounts, netPay, balancePayable: Math.round(Math.max(0, netPay - salary.advanceTaken) * 100) / 100 };
  });

  const saveInlineSalary = () => {
    if (!inlineSalary || !inlineAmountsValid || inlineSalaryMutation.isPending) return;
    const amounts = Object.fromEntries(Object.entries(inlineSalary.values).map(([key, value]) => [key, Number(value)])) as SalaryAmounts;
    inlineSalaryMutation.mutate({ id: inlineSalary.id, amounts });
  };

  const salaryAmountCell = (salary: ProjectSalaryEntryDTO, field: SalaryAmountField, label: string, text: string) =>
    inlineSalary?.id === salary.id ? (
      <input type="number" min="0" max="999999999.99" step="0.01" aria-label={`${label} for ${salary.payeeName}`} aria-invalid={!inlineAmountsValid} disabled={inlineSalaryMutation.isPending}
        value={inlineSalary.values[field]} onChange={(event) => { const value = event.target.value; setInlineSalary((previous) => previous ? { ...previous, values: { ...previous.values, [field]: value } } : null); }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); saveInlineSalary(); }
          if (event.key === 'Escape' && !inlineSalaryMutation.isPending) { event.preventDefault(); event.stopPropagation(); setInlineSalary(null); }
        }}
        className="glass-input w-28 px-2 py-1.5 text-right text-xs" />
    ) : text;

  const payrollTotals = displaySalaries.reduce(
    (acc, s) => ({
      base: acc.base + s.baseSalary,
      bonus: acc.bonus + s.bonus,
      allowance: acc.allowance + s.allowance,
      deductions: acc.deductions + s.deductions,
      net: acc.net + s.netPay,
      advance: acc.advance + s.advanceTaken,
      balance: acc.balance + s.balancePayable,
      paid: acc.paid + (s.status === 'PAID' ? s.netPay : 0),
      hours: acc.hours + s.loggedHours,
    }),
    { base: 0, bonus: 0, allowance: 0, deductions: 0, net: 0, advance: 0, balance: 0, paid: 0, hours: 0 },
  );

  const advancesList = data.advances ?? [];
  const outstandingAdvancesCount = advancesList.filter((a) => a.status === 'OUTSTANDING').length;
  const filteredAdvances = advancesList.filter((a) => {
    if (advanceStatusFilter !== 'ALL' && a.status !== advanceStatusFilter) return false;
    return true;
  });

  const maxTrendValue = Math.max(
    1,
    ...data.monthlyTrend.flatMap((m) => [m.income, m.expenses + m.payroll]),
  );

  const previewNetPay = Math.max(
    0,
    Number(salBase || 0) + Number(salBonus || 0) + Number(salAllowance || 0) - Number(salDeductions || 0),
  );

  const handleSubmitEntry = (e: FormEvent) => {
    e.preventDefault();
    if (!entryTitle.trim() || !entryAmount || Number(entryAmount) <= 0) return;
    saveEntryMutation.mutate();
  };

  const handleSubmitSalary = (e: FormEvent) => {
    e.preventDefault();
    if (!salName.trim()) return;
    saveSalaryMutation.mutate();
  };

  return (
    <div className="space-y-5">
      {/* Top Toolbar: Period Filter + Budget Settings */}
      <div className="print-hide flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">P&amp;L Period:</span>
          <select
            aria-label="Filter P&L period"
            value={filterMonth}
            onChange={(e) => setFilterMonth(e.target.value)}
            className="glass-input h-8 px-2.5 text-xs font-medium"
          >
            <option value="">All Time</option>
            {data.availableMonths.map((m) => (
              <option key={m} value={m}>
                {formatMonthLabel(m)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCurrencyDraft((currency as SupportedCurrency) || 'BDT');
              setBudgetDraft(data.budget !== null ? String(data.budget) : '');
              setSettingsOpen(true);
            }}
            className="glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
          >
            <Settings2 className="h-3.5 w-3.5 text-indigo-500" />
            Budget &amp; Currency ({currency})
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / PDF
          </button>
        </div>
      </div>

      {/* Executive KPI Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="glass-panel p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Income</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
            {formatMoney(summary.totalIncomePaid, currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {summary.totalIncomePending > 0
              ? `+ ${formatMoney(summary.totalIncomePending, currency)} pending / invoiced`
              : 'All recorded income received'}
          </p>
        </div>

        <div className="glass-panel p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Expenses &amp; Payroll</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/12 text-rose-600 dark:text-rose-400">
              <TrendingDown className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
            {formatMoney(summary.totalOutflowPaid, currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Ops: {formatMoney(summary.totalExpensePaid, currency)} · Payroll: {formatMoney(summary.totalPayrollPaid, currency)}
            {(summary.totalAdvancesOutstanding ?? 0) > 0
              ? ` · Adv: ${formatMoney(summary.totalAdvancesOutstanding, currency)}`
              : ''}
          </p>
        </div>

        <div className="glass-panel p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Net Profit / Balance</span>
            <span
              className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                summary.netProfit >= 0
                  ? 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400'
                  : 'bg-rose-500/12 text-rose-600 dark:text-rose-400'
              }`}
            >
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <p
            className={`mt-2 text-2xl font-bold ${
              summary.netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatMoney(summary.netProfit, currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {summary.profitMarginPct !== null ? `Profit margin: ${summary.profitMarginPct}%` : 'No paid income recorded yet'}
          </p>
        </div>

        <div className="glass-panel p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Project Budget</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/12 text-amber-600 dark:text-amber-400">
              <Banknote className="h-4 w-4" />
            </span>
          </div>
          {summary.budget !== null ? (
            <>
              <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                {formatMoney(summary.budget, currency)}
              </p>
              <div className="mt-2">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all ${
                      (summary.budgetUtilizationPct ?? 0) > 95
                        ? 'bg-rose-500'
                        : (summary.budgetUtilizationPct ?? 0) > 75
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.min(100, summary.budgetUtilizationPct ?? 0)}%` }}
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  {summary.budgetUtilizationPct ?? 0}% committed/spent
                </p>
              </div>
            </>
          ) : (
            <>
              <p className="mt-2 text-sm font-semibold text-slate-400">Not set</p>
              <button
                type="button"
                onClick={() => {
                  setCurrencyDraft((currency as SupportedCurrency) || 'BDT');
                  setBudgetDraft('');
                  setSettingsOpen(true);
                }}
                className="mt-2 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                + Set project budget
              </button>
            </>
          )}
        </div>
      </div>

      {/* 6-Month Cashflow Chart + Spending Breakdown */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="glass-panel p-4 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              6-Month Cashflow Trend
            </h3>
            <div className="flex items-center gap-3 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />
                Income
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-rose-500" />
                Expenses &amp; Payroll
              </span>
            </div>
          </div>

          <div className="mt-4 grid h-40 grid-cols-6 items-end gap-3 pt-2">
            {data.monthlyTrend.map((m) => {
              const outflow = m.expenses + m.payroll;
              const incH = Math.max(4, Math.round((m.income / maxTrendValue) * 100));
              const outH = Math.max(4, Math.round((outflow / maxTrendValue) * 100));
              return (
                <div key={m.month} className="flex h-full flex-col items-center justify-end gap-1.5">
                  <div className="flex h-28 w-full items-end justify-center gap-1.5">
                    <div
                      title={`Income (${formatMonthLabel(m.month)}): ${formatMoney(m.income, currency)}`}
                      className="w-4 rounded-t-md bg-emerald-500/85 transition-all hover:bg-emerald-500 sm:w-5"
                      style={{ height: `${m.income > 0 ? incH : 3}%`, opacity: m.income > 0 ? 1 : 0.2 }}
                    />
                    <div
                      title={`Outflow (${formatMonthLabel(m.month)}): ${formatMoney(outflow, currency)} (Ops ${formatMoney(m.expenses, currency)} + Payroll ${formatMoney(m.payroll, currency)})`}
                      className="w-4 rounded-t-md bg-rose-500/85 transition-all hover:bg-rose-500 sm:w-5"
                      style={{ height: `${outflow > 0 ? outH : 3}%`, opacity: outflow > 0 ? 1 : 0.2 }}
                    />
                  </div>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {formatShortMonth(m.month)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="glass-panel p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Cost Breakdown
          </h3>
          {data.expenseByCategory.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-400">No paid expenses or payroll yet.</p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {data.expenseByCategory.slice(0, 6).map((cat) => {
                const pct = summary.totalOutflowPaid > 0 ? Math.round((cat.amount / summary.totalOutflowPaid) * 100) : 0;
                return (
                  <div key={cat.category}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="truncate font-medium text-slate-700 dark:text-slate-200">{cat.category}</span>
                      <span className="shrink-0 font-semibold text-slate-900 dark:text-white">
                        {formatMoney(cat.amount, currency)} <span className="text-[10px] text-slate-400">({pct}%)</span>
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div className="h-full rounded-full bg-indigo-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Sub-Tabs: Income & Expenses Ledger vs Monthly Salary Sheet */}
      <div className="glass-panel overflow-hidden">
        <div className="print-hide flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-4 py-3 dark:border-slate-800">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setSubTab('ledger')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                subTab === 'ledger'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Receipt className="h-3.5 w-3.5" />
              Income &amp; Expenses ({data.entries.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('payroll')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                subTab === 'payroll'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Salary Sheet ({data.salaries.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('advances')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                subTab === 'advances'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <HandCoins className="h-3.5 w-3.5" />
              Salary Advances
              {outstandingAdvancesCount > 0 && (
                <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {outstandingAdvancesCount}
                </span>
              )}
            </button>
          </div>

          {subTab === 'ledger' ? (
            <div className="flex flex-wrap items-center gap-2">
              {filteredEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => exportLedgerCsv(project.name, currency, filteredEntries)}
                  className="glass-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              )}
              <button
                type="button"
                onClick={() => openNewEntry('INCOME')}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                <ArrowDownLeft className="h-3.5 w-3.5" />
                Add Income
              </button>
              <button
                type="button"
                onClick={() => openNewEntry('EXPENSE')}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
              >
                <ArrowUpRight className="h-3.5 w-3.5" />
                Add Expense
              </button>
            </div>
          ) : subTab === 'advances' ? (
            <div className="flex flex-wrap items-center gap-2">
              {filteredAdvances.length > 0 && (
                <button
                  type="button"
                  onClick={() => exportAdvancesCsv(project.name, currency, filteredAdvances)}
                  className="glass-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              )}
              <button
                type="button"
                onClick={() => openNewAdvance()}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
              >
                <HandCoins className="h-3.5 w-3.5" />
                Give Advance
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                <button
                  type="button"
                  aria-label="Previous pay month"
                  onClick={() => setPayrollMonth((m) => shiftMonth(m, -1))}
                  className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="px-2.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                  {formatMonthLabel(payrollMonth)}
                </span>
                <button
                  type="button"
                  aria-label="Next pay month"
                  onClick={() => setPayrollMonth((m) => shiftMonth(m, 1))}
                  className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  const initial: Record<number, string> = {};
                  for (const ms of data.memberSalaries ?? []) {
                    initial[ms.user.id] = ms.monthlySalary !== null ? String(ms.monthlySalary) : '';
                  }
                  setMemberSalaryDrafts(initial);
                  setTeamSalariesOpen(true);
                }}
                title="View or set each project member's default monthly salary"
                className="glass-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold"
              >
                <Banknote className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                Team Salaries
              </button>

              <button
                type="button"
                disabled={generateSalaryMutation.isPending}
                onClick={() => generateSalaryMutation.mutate(undefined)}
                title="Add all project members to this month's salary sheet"
                className="glass-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold"
              >
                <Users className="h-3.5 w-3.5 text-indigo-500" />
                Auto-fill Members
              </button>

              <button
                type="button"
                disabled={generateSalaryMutation.isPending}
                onClick={() => generateSalaryMutation.mutate(shiftMonth(payrollMonth, -1))}
                title="Copy base salaries and allowances from the previous month"
                className="glass-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold"
              >
                <Copy className="h-3.5 w-3.5 text-indigo-500" />
                Copy Last Month
              </button>

              {data.salaries.length > 0 && (
                <button
                  type="button"
                  onClick={() => exportSalarySheetCsv(project.name, payrollMonth, currency, data.salaries)}
                  className="glass-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold"
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </button>
              )}

              <button
                type="button"
                onClick={() => openNewAdvance()}
                className="glass-btn inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300"
              >
                <HandCoins className="h-3.5 w-3.5" />
                Give Advance
              </button>

              <button
                type="button"
                onClick={openNewSalary}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Payee
              </button>
            </div>
          )}
        </div>

        {/* LEDGER VIEW */}
        {subTab === 'ledger' ? (
          <div>
            <div className="print-hide flex flex-wrap items-center gap-2 border-b border-slate-200/70 bg-slate-50/50 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search description, category, ref..."
                  className="glass-input h-8 w-56 pl-8 pr-3 text-xs"
                />
              </div>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'ALL' | FinanceEntryType)}
                className="glass-input h-8 px-2.5 text-xs"
              >
                <option value="ALL">All Types</option>
                <option value="INCOME">Income Only</option>
                <option value="EXPENSE">Expenses Only</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | FinanceEntryStatus)}
                className="glass-input h-8 px-2.5 text-xs"
              >
                <option value="ALL">All Statuses</option>
                <option value="PAID">Paid</option>
                <option value="PENDING">Pending</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>

            {filteredEntries.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <Receipt className="mx-auto h-9 w-9 text-slate-300" />
                <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">No transactions yet</p>
                <p className="mt-1 text-xs text-slate-500">
                  Record client payments, retainers, vendor bills, software subscriptions, and operational costs here.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Description</th>
                      <th className="px-4 py-2.5">Category</th>
                      <th className="px-4 py-2.5">Method / Ref</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Amount</th>
                      <th className="print-hide px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                    {filteredEntries.map((entry) => (
                      <tr key={entry.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-600 dark:text-slate-300">
                          {entry.entryDate}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span
                              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
                                entry.type === 'INCOME'
                                  ? 'bg-emerald-500/12 text-emerald-600'
                                  : 'bg-rose-500/12 text-rose-600'
                              }`}
                            >
                              {entry.type === 'INCOME' ? (
                                <ArrowDownLeft className="h-3.5 w-3.5" />
                              ) : (
                                <ArrowUpRight className="h-3.5 w-3.5" />
                              )}
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 dark:text-white">{entry.title}</p>
                              {entry.notes && (
                                <p className="max-w-xs truncate text-[11px] text-slate-400">{entry.notes}</p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-300">
                          {entry.category}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-500 dark:text-slate-400">
                          <div>{paymentMethodLabel(entry.paymentMethod)}</div>
                          {entry.reference && <div className="text-[10px] text-slate-400">Ref: {entry.reference}</div>}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_BADGE[entry.status]}`}>
                            {entry.status}
                          </span>
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-3 text-right font-bold ${
                            entry.type === 'INCOME'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {entry.type === 'INCOME' ? '+' : '-'}
                          {formatMoney(entry.amount, currency)}
                        </td>
                        <td className="print-hide whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            {entry.status === 'PENDING' && (
                              <button
                                type="button"
                                title="Mark as Paid"
                                onClick={() => quickUpdateEntryMutation.mutate({ id: entry.id, status: 'PAID' })}
                                className="rounded-md bg-emerald-50 p-1.5 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              title="Edit"
                              onClick={() => openEditEntry(entry)}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Delete"
                              onClick={() => {
                                if (window.confirm(`Delete "${entry.title}"?`)) deleteEntryMutation.mutate(entry.id);
                              }}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : subTab === 'payroll' ? (
          /* SALARY SHEET VIEW */
          <div>
            {data.salaries.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <FileSpreadsheet className="mx-auto h-9 w-9 text-slate-300" />
                <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
                  No salary sheet for {formatMonthLabel(payrollMonth)} yet
                </p>
                <p className="mt-1 max-w-md mx-auto text-xs text-slate-500">
                  Auto-fill from project members, copy base salaries from last month, or add payees individually.
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={generateSalaryMutation.isPending}
                    onClick={() => generateSalaryMutation.mutate(undefined)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    <Users className="h-3.5 w-3.5" />
                    Auto-fill Project Members
                  </button>
                  <button
                    type="button"
                    disabled={generateSalaryMutation.isPending}
                    onClick={() => generateSalaryMutation.mutate(shiftMonth(payrollMonth, -1))}
                    className="glass-btn inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy {formatMonthLabel(shiftMonth(payrollMonth, -1))}
                  </button>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Payee / Member</th>
                      <th className="px-3 py-2.5 text-right">Logged Hrs</th>
                      <th className="px-3 py-2.5 text-right">Base</th>
                      <th className="px-3 py-2.5 text-right">Bonus</th>
                      <th className="px-3 py-2.5 text-right">Allowance</th>
                      <th className="px-3 py-2.5 text-right">Deductions</th>
                      <th className="px-3 py-2.5 text-right">Net Pay</th>
                      <th className="px-3 py-2.5 text-right">Advance</th>
                      <th className="px-3 py-2.5 text-right">Balance Due</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="print-hide px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                    {displaySalaries.map((sal) => (
                      <tr key={sal.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <Avatar
                              name={sal.user?.name ?? sal.payeeName}
                              color={sal.user?.avatarColor ?? '#4f46e5'}
                              avatarUrl={sal.user?.avatarUrl}
                              size="xs"
                            />
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 dark:text-white">{sal.payeeName}</p>
                              <p className="text-[11px] text-slate-400">
                                {sal.payeeRole || sal.user?.designation || 'Team Member'}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-medium text-slate-500">
                          {sal.loggedHours > 0 ? `${sal.loggedHours}h` : '—'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-medium text-slate-700 dark:text-slate-200">
                          {salaryAmountCell(sal, 'baseSalary', 'Base salary', formatMoney(sal.baseSalary, currency))}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right text-emerald-600 dark:text-emerald-400">
                          {salaryAmountCell(sal, 'bonus', 'Bonus', sal.bonus > 0 ? `+${formatMoney(sal.bonus, currency)}` : '—')}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right text-sky-600 dark:text-sky-400">
                          {salaryAmountCell(sal, 'allowance', 'Allowance', sal.allowance > 0 ? `+${formatMoney(sal.allowance, currency)}` : '—')}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right text-rose-600 dark:text-rose-400">
                          {salaryAmountCell(sal, 'deductions', 'Deductions', sal.deductions > 0 ? `-${formatMoney(sal.deductions, currency)}` : '—')}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-semibold text-slate-800 dark:text-slate-100">
                          {formatMoney(sal.netPay, currency)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-medium text-amber-600 dark:text-amber-400">
                          {sal.advanceTaken > 0 ? `-${formatMoney(sal.advanceTaken, currency)}` : '—'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-indigo-700 dark:text-indigo-300">
                          {formatMoney(sal.balancePayable, currency)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${SALARY_STATUS_BADGE[sal.status]}`}>
                            {sal.status}
                          </span>
                        </td>
                        <td className="print-hide whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            {inlineSalary?.id === sal.id ? (
                              <div className="space-y-2">
                                {!inlineAmountsValid && <p role="alert" className="max-w-44 whitespace-normal text-left text-rose-600">Enter amounts from 0 to 999,999,999.99 with up to two decimals.</p>}
                                <p className="text-[10px] text-amber-600">Unsaved amounts · totals preview</p>
                                <button type="button" disabled={!inlineAmountsValid || inlineSalaryMutation.isPending} onClick={saveInlineSalary} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{inlineSalaryMutation.isPending ? 'Saving…' : 'Save amounts'}</button>
                                <button type="button" disabled={inlineSalaryMutation.isPending} onClick={() => setInlineSalary(null)} className="glass-btn ml-2 px-3 py-1.5 text-xs">Cancel</button>
                              </div>
                            ) : <>

                            {sal.status === 'DRAFT' && (
                              <button
                                type="button"
                                title="Approve salary"
                                onClick={() => quickSalaryStatusMutation.mutate({ id: sal.id, status: 'APPROVED' })}
                                className="rounded-md bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-300"
                              >
                                Approve
                              </button>
                            )}
                            {sal.status !== 'PAID' && (
                              <button
                                type="button"
                                title="Mark as Paid"
                                onClick={() => quickSalaryStatusMutation.mutate({ id: sal.id, status: 'PAID' })}
                                className="inline-flex items-center gap-0.5 rounded-md bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Pay
                              </button>
                            )}
                            <button
                              type="button"
                              title="View / Print Payslip"
                              onClick={() => setPayslipEntry(sal)}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-500/20"
                            >
                              <Printer className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Edit"
                              aria-label={`Edit amounts for ${sal.payeeName}`}
                              disabled={inlineSalary !== null}
                              onClick={() => setInlineSalary({ id: sal.id, values: { baseSalary: String(sal.baseSalary), bonus: String(sal.bonus), allowance: String(sal.allowance), deductions: String(sal.deductions) } })}
                              className="glass-btn inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-[11px] disabled:opacity-40"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit amounts
                            </button>
                            <button type="button" disabled={inlineSalary !== null} onClick={() => openEditSalary(sal)} className="glass-btn px-2 py-1 text-[11px]" aria-label={`Edit details for ${sal.payeeName}`}>Details</button>
                            <button
                              type="button"
                              title="Delete"
                              onClick={() => {
                                if (window.confirm(`Remove ${sal.payeeName} from ${formatMonthLabel(payrollMonth)}?`)) {
                                  deleteSalaryMutation.mutate(sal.id);
                                }
                              }}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                            </>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t-2 border-slate-200 bg-slate-50/90 font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-950/80 dark:text-white">
                    <tr>
                      <td className="px-4 py-3">
                        Totals ({data.salaries.length} payee{data.salaries.length === 1 ? '' : 's'})
                      </td>
                      <td className="px-3 py-3 text-right text-slate-500">
                        {payrollTotals.hours > 0 ? `${Math.round(payrollTotals.hours * 100) / 100}h` : '—'}
                      </td>
                      <td className="px-3 py-3 text-right">{formatMoney(payrollTotals.base, currency)}</td>
                      <td className="px-3 py-3 text-right text-emerald-600 dark:text-emerald-400">
                        {formatMoney(payrollTotals.bonus, currency)}
                      </td>
                      <td className="px-3 py-3 text-right text-sky-600 dark:text-sky-400">
                        {formatMoney(payrollTotals.allowance, currency)}
                      </td>
                      <td className="px-3 py-3 text-right text-rose-600 dark:text-rose-400">
                        {formatMoney(payrollTotals.deductions, currency)}
                      </td>
                      <td className="px-3 py-3 text-right">{formatMoney(payrollTotals.net, currency)}</td>
                      <td className="px-3 py-3 text-right text-amber-600 dark:text-amber-400">
                        {payrollTotals.advance > 0 ? `-${formatMoney(payrollTotals.advance, currency)}` : '—'}
                      </td>
                      <td className="px-3 py-3 text-right text-indigo-700 dark:text-indigo-300">
                        {formatMoney(payrollTotals.balance, currency)}
                      </td>
                      <td className="px-3 py-3 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        Paid: {formatMoney(payrollTotals.paid, currency)}
                      </td>
                      <td className="print-hide" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {/* SALARY ADVANCES VIEW */}
        {subTab === 'advances' && (
          <div>
            <div className="print-hide flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 bg-slate-50/50 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter advance status"
                  value={advanceStatusFilter}
                  onChange={(e) => setAdvanceStatusFilter(e.target.value as 'ALL' | SalaryAdvanceStatus)}
                  className="glass-input h-8 px-2.5 text-xs"
                >
                  <option value="ALL">All Advances ({advancesList.length})</option>
                  <option value="OUTSTANDING">Outstanding ({outstandingAdvancesCount})</option>
                  <option value="DEDUCTED">Deducted on Payday</option>
                  <option value="REPAID">Repaid Directly</option>
                </select>
              </div>
              <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                Outstanding to deduct: {formatMoney(summary.totalAdvancesOutstanding ?? 0, currency)}
              </div>
            </div>

            {filteredAdvances.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <HandCoins className="mx-auto h-9 w-9 text-slate-300" />
                <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
                  No salary advances recorded
                </p>
                <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
                  When you give an advance before payday, record it here. It automatically deducts from the employee’s
                  Balance Due on that month’s salary sheet and settles automatically when you mark their salary Paid.
                </p>
                <button
                  type="button"
                  onClick={() => openNewAdvance()}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-500"
                >
                  <HandCoins className="h-3.5 w-3.5" />
                  Give Salary Advance
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Date Given</th>
                      <th className="px-4 py-2.5">Payee</th>
                      <th className="px-3 py-2.5">Deduct From</th>
                      <th className="px-3 py-2.5">Method / Ref</th>
                      <th className="px-3 py-2.5">Reason</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-right">Amount</th>
                      <th className="print-hide px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                    {filteredAdvances.map((adv) => (
                      <tr key={adv.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-600 dark:text-slate-300">
                          {adv.advanceDate}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <Avatar
                              name={adv.user?.name ?? adv.payeeName}
                              color={adv.user?.avatarColor ?? '#d97706'}
                              avatarUrl={adv.user?.avatarUrl}
                              size="xs"
                            />
                            <span className="font-semibold text-slate-900 dark:text-white">{adv.payeeName}</span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-medium text-slate-700 dark:text-slate-200">
                          {formatMonthLabel(adv.payMonth)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-slate-500 dark:text-slate-400">
                          <div>{paymentMethodLabel(adv.paymentMethod)}</div>
                          {adv.reference && <div className="text-[10px] text-slate-400">Ref: {adv.reference}</div>}
                        </td>
                        <td className="max-w-xs truncate px-3 py-3 text-slate-500 dark:text-slate-400">
                          {adv.reason || '—'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${ADVANCE_STATUS_BADGE[adv.status]}`}
                          >
                            {adv.status}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-amber-700 dark:text-amber-300">
                          {formatMoney(adv.amount, currency)}
                        </td>
                        <td className="print-hide whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            {adv.status === 'OUTSTANDING' && (
                              <>
                                <button
                                  type="button"
                                  title="Mark Deducted"
                                  onClick={() => quickAdvanceStatusMutation.mutate({ id: adv.id, status: 'DEDUCTED' })}
                                  className="rounded-md bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300"
                                >
                                  Deducted
                                </button>
                                <button
                                  type="button"
                                  title="Mark Repaid Directly"
                                  onClick={() => quickAdvanceStatusMutation.mutate({ id: adv.id, status: 'REPAID' })}
                                  className="rounded-md bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-300"
                                >
                                  Repaid
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              title="Edit"
                              onClick={() => openEditAdvance(adv)}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Delete"
                              onClick={() => {
                                if (window.confirm(`Delete salary advance for ${adv.payeeName}?`)) {
                                  deleteAdvanceMutation.mutate(adv.id);
                                }
                              }}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Budget & Currency Settings Modal */}
      <Modal open={settingsOpen} onClose={() => setSettingsOpen(false)} title="Project Finance Settings" size="sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            settingsMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Currency</label>
            <select
              value={currencyDraft}
              onChange={(e) => setCurrencyDraft(e.target.value as SupportedCurrency)}
              className="glass-input w-full px-3 py-2 text-xs"
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {CURRENCY_META[c].label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Total Project Budget (optional)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={budgetDraft}
              onChange={(e) => setBudgetDraft(e.target.value)}
              placeholder="e.g. 250000"
              className="glass-input w-full px-3 py-2 text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setSettingsOpen(false)} className="glass-btn px-3 py-2 text-xs font-semibold">
              Cancel
            </button>
            <button
              type="submit"
              disabled={settingsMutation.isPending}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
            >
              Save Settings
            </button>
          </div>
        </form>
      </Modal>

      {/* Add / Edit Income or Expense Entry Modal */}
      <Modal
        open={entryModalOpen}
        onClose={() => setEntryModalOpen(false)}
        title={editingEntry ? 'Edit Transaction' : entryType === 'INCOME' ? 'Record Income' : 'Record Expense'}
        size="md"
      >
        <form onSubmit={handleSubmitEntry} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setEntryType('INCOME');
                if (!INCOME_CATEGORIES.includes(entryCategory as (typeof INCOME_CATEGORIES)[number])) {
                  setEntryCategory(INCOME_CATEGORIES[0]);
                }
              }}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                entryType === 'INCOME'
                  ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'border-slate-200 text-slate-500 dark:border-slate-700'
              }`}
            >
              Income
            </button>
            <button
              type="button"
              onClick={() => {
                setEntryType('EXPENSE');
                if (!EXPENSE_CATEGORIES.includes(entryCategory as (typeof EXPENSE_CATEGORIES)[number])) {
                  setEntryCategory(EXPENSE_CATEGORIES[0]);
                }
              }}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                entryType === 'EXPENSE'
                  ? 'border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                  : 'border-slate-200 text-slate-500 dark:border-slate-700'
              }`}
            >
              Expense
            </button>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Title / Description *</label>
            <input
              required
              type="text"
              maxLength={200}
              value={entryTitle}
              onChange={(e) => setEntryTitle(e.target.value)}
              placeholder={entryType === 'INCOME' ? 'e.g. Client Milestone 1 Payment' : 'e.g. AWS Cloud Hosting'}
              className="glass-input w-full px-3 py-2 text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Amount ({currency}) *
              </label>
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                value={entryAmount}
                onChange={(e) => setEntryAmount(e.target.value)}
                placeholder="0.00"
                className="glass-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Date *</label>
              <input
                required
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="glass-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Category</label>
              <select
                value={entryCategory}
                onChange={(e) => setEntryCategory(e.target.value)}
                className="glass-input w-full px-3 py-2 text-xs"
              >
                {(entryType === 'INCOME' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Status</label>
              <select
                value={entryStatus}
                onChange={(e) => setEntryStatus(e.target.value as FinanceEntryStatus)}
                className="glass-input w-full px-3 py-2 text-xs"
              >
                <option value="PAID">Paid / Received</option>
                <option value="PENDING">Pending / Invoiced</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Payment Method</label>
              <select
                value={entryMethod}
                onChange={(e) => setEntryMethod(e.target.value as PaymentMethod)}
                className="glass-input w-full px-3 py-2 text-xs"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Invoice / Reference #
              </label>
              <input
                type="text"
                maxLength={120}
                value={entryRef}
                onChange={(e) => setEntryRef(e.target.value)}
                placeholder="INV-2026-001"
                className="glass-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Notes</label>
            <textarea
              rows={2}
              maxLength={1000}
              value={entryNotes}
              onChange={(e) => setEntryNotes(e.target.value)}
              placeholder="Optional notes..."
              className="glass-input w-full px-3 py-2 text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEntryModalOpen(false)} className="glass-btn px-3 py-2 text-xs font-semibold">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveEntryMutation.isPending}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
            >
              {editingEntry ? 'Save Changes' : 'Save Entry'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add / Edit Salary Row Modal */}
      <Modal
        open={salaryModalOpen}
        onClose={() => setSalaryModalOpen(false)}
        title={`${editingSalary ? 'Edit' : 'Add'} Salary Entry — ${formatMonthLabel(payrollMonth)}`}
        size="md"
      >
        <form onSubmit={handleSubmitSalary} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Link Project Member (optional)
            </label>
            <select
              value={salUserId}
              onChange={(e) => {
                const val = e.target.value;
                setSalUserId(val);
                const found = projectMembers.find((m) => String(m.id) === val);
                if (found) {
                  setSalName(found.name);
                  setSalRole(found.designation || found.department || '');
                  const profile = (data.memberSalaries ?? []).find((ms) => ms.user.id === found.id);
                  if (profile?.monthlySalary !== null && profile?.monthlySalary !== undefined) {
                    setSalBase(String(profile.monthlySalary));
                  }
                }
              }}
              className="glass-input w-full px-3 py-2 text-xs"
            >
              <option value="">External contractor / custom payee</option>
              {projectMembers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} {m.designation ? `(${m.designation})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Payee Name *</label>
              <input
                required
                type="text"
                maxLength={120}
                value={salName}
                onChange={(e) => setSalName(e.target.value)}
                placeholder="Full name"
                className="glass-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Role / Designation</label>
              <input
                type="text"
                maxLength={100}
                value={salRole}
                onChange={(e) => setSalRole(e.target.value)}
                placeholder="e.g. Senior Developer"
                className="glass-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Base *</label>
              <input
                required
                type="number"
                min="0"
                step="0.01"
                value={salBase}
                onChange={(e) => setSalBase(e.target.value)}
                className="glass-input w-full px-2.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Bonus</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={salBonus}
                onChange={(e) => setSalBonus(e.target.value)}
                className="glass-input w-full px-2.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Allowance</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={salAllowance}
                onChange={(e) => setSalAllowance(e.target.value)}
                className="glass-input w-full px-2.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Deductions</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={salDeductions}
                onChange={(e) => setSalDeductions(e.target.value)}
                className="glass-input w-full px-2.5 py-2 text-xs"
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 dark:border-indigo-500/30 dark:bg-indigo-500/10">
            <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-200">Net Payable</span>
            <span className="text-base font-bold text-indigo-900 dark:text-white">
              {formatMoney(previewNetPay, currency)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Status</label>
              <select
                value={salStatus}
                onChange={(e) => setSalStatus(e.target.value as SalaryStatus)}
                className="glass-input w-full px-3 py-2 text-xs"
              >
                <option value="DRAFT">Draft</option>
                <option value="APPROVED">Approved</option>
                <option value="PAID">Paid</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Payment Method</label>
              <select
                value={salMethod}
                onChange={(e) => setSalMethod(e.target.value as PaymentMethod)}
                className="glass-input w-full px-3 py-2 text-xs"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Transaction Ref</label>
              <input
                type="text"
                maxLength={120}
                value={salRef}
                onChange={(e) => setSalRef(e.target.value)}
                placeholder="TXN / Slip #"
                className="glass-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Notes</label>
              <input
                type="text"
                maxLength={1000}
                value={salNotes}
                onChange={(e) => setSalNotes(e.target.value)}
                placeholder="Optional note..."
                className="glass-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setSalaryModalOpen(false)} className="glass-btn px-3 py-2 text-xs font-semibold">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveSalaryMutation.isPending}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
            >
              {editingSalary ? 'Save Changes' : 'Add to Sheet'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Printable Payslip Modal */}
      <Modal
        open={Boolean(payslipEntry)}
        onClose={() => setPayslipEntry(null)}
        title={`Payslip — ${payslipEntry ? formatMonthLabel(payslipEntry.payMonth) : ''}`}
        size="md"
      >
        {payslipEntry && (
          <div className="space-y-4 text-xs">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div>
                <p className="text-base font-bold text-slate-900 dark:text-white">{project.name}</p>
                <p className="text-slate-500">Pay Period: {formatMonthLabel(payslipEntry.payMonth)}</p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${SALARY_STATUS_BADGE[payslipEntry.status]}`}>
                {payslipEntry.status}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-950/60">
              <div>
                <p className="text-[10px] font-bold uppercase text-slate-400">Payee</p>
                <p className="font-semibold text-slate-900 dark:text-white">{payslipEntry.payeeName}</p>
                {payslipEntry.payeeRole && <p className="text-slate-500">{payslipEntry.payeeRole}</p>}
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase text-slate-400">Payment Details</p>
                <p className="font-semibold text-slate-800 dark:text-slate-200">
                  {paymentMethodLabel(payslipEntry.paymentMethod)}
                </p>
                {payslipEntry.reference && <p className="text-slate-500">Ref: {payslipEntry.reference}</p>}
              </div>
            </div>

            <div className="space-y-1.5 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-300">Base Salary</span>
                <span className="font-semibold">{formatMoney(payslipEntry.baseSalary, currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-300">Bonus / Incentive</span>
                <span className="font-semibold text-emerald-600">+{formatMoney(payslipEntry.bonus, currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-300">Allowance / Overtime</span>
                <span className="font-semibold text-sky-600">+{formatMoney(payslipEntry.allowance, currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-300">Deductions / Tax</span>
                <span className="font-semibold text-rose-600">-{formatMoney(payslipEntry.deductions, currency)}</span>
              </div>
              <div className="mt-2 flex justify-between border-t border-slate-200 pt-2.5 text-sm font-bold text-slate-900 dark:border-slate-700 dark:text-white">
                <span>Net Pay</span>
                <span>{formatMoney(payslipEntry.netPay, currency)}</span>
              </div>
              {payslipEntry.advanceTaken > 0 && (
                <>
                  <div className="flex justify-between text-amber-600 dark:text-amber-400">
                    <span>Less: Salary Advance(s) Paid Earlier</span>
                    <span className="font-semibold">-{formatMoney(payslipEntry.advanceTaken, currency)}</span>
                  </div>
                  <div className="flex justify-between border-t border-dashed border-slate-200 pt-2 text-sm font-bold text-indigo-700 dark:border-slate-700 dark:text-indigo-300">
                    <span>Balance Paid on Payday</span>
                    <span>{formatMoney(payslipEntry.balancePayable, currency)}</span>
                  </div>
                </>
              )}
            </div>

            {payslipEntry.notes && (
              <p className="text-[11px] text-slate-500">
                <strong>Notes:</strong> {payslipEntry.notes}
              </p>
            )}

            <div className="print-hide flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayslipEntry(null)} className="glass-btn px-3 py-2 font-semibold">
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-500"
              >
                <Printer className="h-3.5 w-3.5" />
                Print / Save PDF
              </button>
            </div>
          </div>
        )}
      </Modal>
      {/* Give / Edit Salary Advance Modal */}
      <Modal
        open={advanceModalOpen}
        onClose={() => setAdvanceModalOpen(false)}
        title={editingAdvance ? 'Edit Salary Advance' : 'Give Salary Advance'}
        size="md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!advName.trim() || !advAmount || Number(advAmount) <= 0) return;
            saveAdvanceMutation.mutate();
          }}
          className="space-y-3.5"
        >
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Select Project Member (optional)
            </label>
            <select
              value={advUserId}
              onChange={(e) => {
                const val = e.target.value;
                setAdvUserId(val);
                const found = projectMembers.find((m) => String(m.id) === val);
                if (found) setAdvName(found.name);
              }}
              className="glass-input w-full px-3 py-2 text-xs"
            >
              <option value="">External contractor / custom payee</option>
              {projectMembers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} {m.designation ? `(${m.designation})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Payee Name *</label>
              <input
                required
                type="text"
                maxLength={120}
                value={advName}
                onChange={(e) => setAdvName(e.target.value)}
                placeholder="Full name"
                className="glass-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Amount ({currency}) *
              </label>
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                value={advAmount}
                onChange={(e) => setAdvAmount(e.target.value)}
                placeholder="0.00"
                className="glass-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Date Given *</label>
              <input
                required
                type="date"
                value={advDate}
                onChange={(e) => setAdvDate(e.target.value)}
                className="glass-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Deduct From Salary Month *
              </label>
              <input
                required
                type="month"
                value={advPayMonth}
                onChange={(e) => setAdvPayMonth(e.target.value)}
                className="glass-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Payment Method</label>
              <select
                value={advMethod}
                onChange={(e) => setAdvMethod(e.target.value as PaymentMethod)}
                className="glass-input w-full px-3 py-2 text-xs"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Reference #</label>
              <input
                type="text"
                maxLength={120}
                value={advRef}
                onChange={(e) => setAdvRef(e.target.value)}
                placeholder="TXN / Receipt #"
                className="glass-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>

          {editingAdvance && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Status</label>
              <select
                value={advStatus}
                onChange={(e) => setAdvStatus(e.target.value as SalaryAdvanceStatus)}
                className="glass-input w-full px-3 py-2 text-xs"
              >
                <option value="OUTSTANDING">Outstanding (Deduct on Payday)</option>
                <option value="DEDUCTED">Deducted</option>
                <option value="REPAID">Repaid Directly</option>
              </select>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Reason / Notes</label>
            <input
              type="text"
              maxLength={500}
              value={advReason}
              onChange={(e) => setAdvReason(e.target.value)}
              placeholder="e.g. Mid-month salary advance"
              className="glass-input w-full px-3 py-2 text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAdvanceModalOpen(false)} className="glass-btn px-3 py-2 text-xs font-semibold">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveAdvanceMutation.isPending}
              className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-60"
            >
              {editingAdvance ? 'Save Changes' : 'Record Advance'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Team Base Salaries Modal */}
      <Modal
        open={teamSalariesOpen}
        onClose={() => setTeamSalariesOpen(false)}
        title={`Team Monthly Salaries — ${project.name}`}
        subtitle="Saved monthly salaries automatically pre-fill when generating or adding to monthly salary sheets."
        size="lg"
      >
        <div className="space-y-2.5">
          {(data.memberSalaries ?? []).length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">No project members found.</p>
          ) : (
            (data.memberSalaries ?? []).map((ms) => {
              const draft = memberSalaryDrafts[ms.user.id] ?? (ms.monthlySalary !== null ? String(ms.monthlySalary) : '');
              const currentStr = ms.monthlySalary !== null ? String(ms.monthlySalary) : '';
              const changed = draft.trim() !== currentStr;
              return (
                <div
                  key={ms.user.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar
                      name={ms.user.name}
                      color={ms.user.avatarColor}
                      avatarUrl={ms.user.avatarUrl}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">{ms.user.name}</p>
                      <p className="truncate text-[11px] text-slate-500">
                        {ms.user.designation || ms.user.department || ms.user.role}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-400">{currency}</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      aria-label={`Monthly salary for ${ms.user.name}`}
                      value={draft}
                      placeholder="Not set"
                      onChange={(e) =>
                        setMemberSalaryDrafts((prev) => ({ ...prev, [ms.user.id]: e.target.value }))
                      }
                      className="glass-input h-8 w-32 px-2.5 text-right text-xs font-semibold"
                    />
                    <button
                      type="button"
                      disabled={!changed || updateMemberSalaryMutation.isPending}
                      onClick={() =>
                        updateMemberSalaryMutation.mutate({
                          userId: ms.user.id,
                          monthlySalary: draft.trim() === '' ? null : Number(draft),
                        })
                      }
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
                    >
                      Save
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Modal>
    </div>
  );
}
