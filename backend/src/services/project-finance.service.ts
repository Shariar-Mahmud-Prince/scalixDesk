import {
  FinanceEntryStatus,
  FinanceEntryType,
  PaymentMethod,
  Prisma,
  ProjectMemberRole,
  Role,
  SalaryAdvanceStatus,
  SalaryStatus,
} from '@prisma/client';
import { prisma } from '../lib/prisma';
import { userSummarySelect, type UserSummary } from './dto';
import type { AuthUser } from '../types/auth';

export interface ProjectFinanceEntryDTO {
  id: number;
  projectId: number;
  type: FinanceEntryType;
  title: string;
  category: string;
  amount: number;
  entryDate: string;
  status: FinanceEntryStatus;
  paymentMethod: PaymentMethod;
  reference: string | null;
  notes: string | null;
  createdBy: UserSummary | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSalaryEntryDTO {
  id: number;
  projectId: number;
  payMonth: string;
  userId: number | null;
  payeeName: string;
  payeeRole: string | null;
  baseSalary: number;
  bonus: number;
  allowance: number;
  deductions: number;
  netPay: number;
  advanceTaken: number;
  balancePayable: number;
  loggedHours: number;
  status: SalaryStatus;
  paymentMethod: PaymentMethod;
  reference: string | null;
  notes: string | null;
  paidAt: string | null;
  user: UserSummary | null;
  createdBy: UserSummary | null;
  approvedBy: UserSummary | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSalaryAdvanceDTO {
  id: number;
  projectId: number;
  userId: number | null;
  payeeName: string;
  payMonth: string;
  advanceDate: string;
  amount: number;
  paymentMethod: PaymentMethod;
  reference: string | null;
  reason: string | null;
  status: SalaryAdvanceStatus;
  salaryEntryId: number | null;
  user: UserSummary | null;
  createdBy: UserSummary | null;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceSummaryDTO {
  totalIncomePaid: number;
  totalIncomePending: number;
  totalExpensePaid: number;
  totalExpensePending: number;
  totalPayrollPaid: number;
  totalPayrollCommitted: number;
  totalAdvancesOutstanding: number;
  totalOutflowPaid: number;
  netProfit: number;
  profitMarginPct: number | null;
  budget: number | null;
  budgetUtilizationPct: number | null;
}

export interface MemberSalaryProfileDTO {
  user: UserSummary;
  monthlySalary: number | null;
  salaryCurrency: string;
}

export interface ProjectFinanceOverviewDTO {
  currency: string;
  budget: number | null;
  selectedMonth: string | null;
  summary: FinanceSummaryDTO;
  expenseByCategory: Array<{ category: string; amount: number }>;
  incomeByCategory: Array<{ category: string; amount: number }>;
  monthlyTrend: Array<{ month: string; income: number; expenses: number; payroll: number; net: number }>;
  entries: ProjectFinanceEntryDTO[];
  salaries: ProjectSalaryEntryDTO[];
  advances: ProjectSalaryAdvanceDTO[];
  memberSalaries: MemberSalaryProfileDTO[];
  availableMonths: string[];
}

/**
 * Strict Enterprise RBAC: Only Workspace Admins, Project Creators, and Project Owners
 * can access project P&L, income/expenses, and team salary sheets.
 */
export function canManageProjectFinance(
  user: Pick<AuthUser, 'id' | 'role'>,
  project: { createdById: number },
  myRole: ProjectMemberRole | null,
): boolean {
  return user.role === Role.ADMIN || project.createdById === user.id || myRole === ProjectMemberRole.OWNER;
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeNetPay(baseSalary: number, bonus: number, allowance: number, deductions: number): number {
  return roundMoney(Math.max(0, baseSalary + bonus + allowance - deductions));
}

function dec(value: Prisma.Decimal | null | undefined): number {
  if (!value) return 0;
  return Number(value.toString());
}

export const financeEntryInclude = {
  createdBy: { select: userSummarySelect },
} satisfies Prisma.ProjectFinanceEntryInclude;

export const salaryEntryInclude = {
  user: { select: userSummarySelect },
  createdBy: { select: userSummarySelect },
  approvedBy: { select: userSummarySelect },
} satisfies Prisma.ProjectSalaryEntryInclude;

export const salaryAdvanceInclude = {
  user: { select: userSummarySelect },
  createdBy: { select: userSummarySelect },
} satisfies Prisma.ProjectSalaryAdvanceInclude;

type FinanceRow = Prisma.ProjectFinanceEntryGetPayload<{ include: typeof financeEntryInclude }>;
type SalaryRow = Prisma.ProjectSalaryEntryGetPayload<{ include: typeof salaryEntryInclude }>;
type AdvanceRow = Prisma.ProjectSalaryAdvanceGetPayload<{ include: typeof salaryAdvanceInclude }>;

export function toFinanceEntryDTO(row: FinanceRow): ProjectFinanceEntryDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    type: row.type,
    title: row.title,
    category: row.category,
    amount: dec(row.amount),
    entryDate: row.entryDate,
    status: row.status,
    paymentMethod: row.paymentMethod,
    reference: row.reference,
    notes: row.notes,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toSalaryEntryDTO(row: SalaryRow, loggedHours = 0, advanceTaken = 0): ProjectSalaryEntryDTO {
  const netPay = dec(row.netPay);
  const cleanAdvance = roundMoney(Math.max(0, advanceTaken));
  return {
    id: row.id,
    projectId: row.projectId,
    payMonth: row.payMonth,
    userId: row.userId,
    payeeName: row.payeeName,
    payeeRole: row.payeeRole,
    baseSalary: dec(row.baseSalary),
    bonus: dec(row.bonus),
    allowance: dec(row.allowance),
    deductions: dec(row.deductions),
    netPay,
    advanceTaken: cleanAdvance,
    balancePayable: roundMoney(Math.max(0, netPay - cleanAdvance)),
    loggedHours: roundMoney(loggedHours),
    status: row.status,
    paymentMethod: row.paymentMethod,
    reference: row.reference,
    notes: row.notes,
    paidAt: row.paidAt ? row.paidAt.toISOString() : null,
    user: row.user,
    createdBy: row.createdBy,
    approvedBy: row.approvedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toSalaryAdvanceDTO(row: AdvanceRow): ProjectSalaryAdvanceDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    userId: row.userId,
    payeeName: row.payeeName,
    payMonth: row.payMonth,
    advanceDate: row.advanceDate,
    amount: dec(row.amount),
    paymentMethod: row.paymentMethod,
    reference: row.reference,
    reason: row.reason,
    status: row.status,
    salaryEntryId: row.salaryEntryId,
    user: row.user,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function advanceMatchesPayee(
  advance: { userId: number | null; payeeName: string },
  salary: { userId: number | null; payeeName: string },
): boolean {
  if (advance.userId && salary.userId) return advance.userId === salary.userId;
  return advance.payeeName.trim().toLowerCase() === salary.payeeName.trim().toLowerCase();
}

/** When a salary row is paid, settle any matching OUTSTANDING advances for that pay month. */
export async function settleAdvancesForSalary(
  projectId: number,
  salary: { id: number; payMonth: string; userId: number | null; payeeName: string },
): Promise<number> {
  const candidates = await prisma.projectSalaryAdvance.findMany({
    where: { projectId, payMonth: salary.payMonth, status: SalaryAdvanceStatus.OUTSTANDING },
    select: { id: true, userId: true, payeeName: true },
  });
  const matchingIds = candidates.filter((a) => advanceMatchesPayee(a, salary)).map((a) => a.id);
  if (matchingIds.length === 0) return 0;
  await prisma.projectSalaryAdvance.updateMany({
    where: { id: { in: matchingIds } },
    data: { status: SalaryAdvanceStatus.DEDUCTED, salaryEntryId: salary.id },
  });
  return matchingIds.length;
}

function recentSixMonths(anchorMonth?: string): string[] {
  const now = new Date();
  let y = now.getUTCFullYear();
  let m = now.getUTCMonth() + 1;
  if (anchorMonth && /^\d{4}-\d{2}$/.test(anchorMonth)) {
    const [ay, am] = anchorMonth.split('-').map(Number);
    y = ay;
    m = am;
  }
  const months: string[] = [];
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return months;
}

export async function getProjectFinanceOverview(
  projectId: number,
  options: { month?: string | null; payrollMonth?: string | null } = {},
): Promise<ProjectFinanceOverviewDTO> {
  const filterMonth = options.month && /^\d{4}-\d{2}$/.test(options.month) ? options.month : null;
  const payrollMonth =
    options.payrollMonth && /^\d{4}-\d{2}$/.test(options.payrollMonth)
      ? options.payrollMonth
      : filterMonth ?? `${new Date().getUTCFullYear()}-${String(new Date().getUTCMonth() + 1).padStart(2, '0')}`;

  const [project, allEntries, allSalaries, allAdvances, workLogs] = await Promise.all([
    prisma.project.findUniqueOrThrow({
      where: { id: projectId },
      select: {
        currency: true,
        budget: true,
        createdBy: { select: { ...userSummarySelect, monthlySalary: true, salaryCurrency: true } },
        members: {
          include: { user: { select: { ...userSummarySelect, monthlySalary: true, salaryCurrency: true } } },
          orderBy: [{ role: 'asc' }, { addedAt: 'asc' }],
        },
      },
    }),
    prisma.projectFinanceEntry.findMany({
      where: { projectId },
      include: financeEntryInclude,
      orderBy: [{ entryDate: 'desc' }, { id: 'desc' }],
    }),
    prisma.projectSalaryEntry.findMany({
      where: { projectId },
      include: salaryEntryInclude,
      orderBy: [{ payMonth: 'desc' }, { payeeName: 'asc' }],
    }),
    prisma.projectSalaryAdvance.findMany({
      where: { projectId },
      include: salaryAdvanceInclude,
      orderBy: [{ advanceDate: 'desc' }, { id: 'desc' }],
    }),
    prisma.workLogEntry.findMany({
      where: { projectId, workDate: { startsWith: payrollMonth } },
      select: { userId: true, hours: true },
    }),
  ]);

  const hoursByUser = new Map<number, number>();
  for (const wl of workLogs) {
    hoursByUser.set(wl.userId, (hoursByUser.get(wl.userId) ?? 0) + dec(wl.hours));
  }

  // Filter entries, salaries & advances for summary when a specific month is selected
  const scopedEntries = filterMonth ? allEntries.filter((e) => e.entryDate.startsWith(filterMonth)) : allEntries;
  const scopedSalaries = filterMonth ? allSalaries.filter((s) => s.payMonth === filterMonth) : allSalaries;
  const scopedAdvances = filterMonth
    ? allAdvances.filter((a) => a.payMonth === filterMonth || a.advanceDate.startsWith(filterMonth))
    : allAdvances;
  const payrollSheetRows = allSalaries.filter((s) => s.payMonth === payrollMonth);
  const payrollMonthAdvances = allAdvances.filter(
    (a) => a.payMonth === payrollMonth && a.status !== SalaryAdvanceStatus.REPAID,
  );

  let totalIncomePaid = 0;
  let totalIncomePending = 0;
  let totalExpensePaid = 0;
  let totalExpensePending = 0;
  let totalPayrollPaid = 0;
  let totalPayrollCommitted = 0;
  let totalAdvancesOutstanding = 0;

  const expenseCatMap = new Map<string, number>();
  const incomeCatMap = new Map<string, number>();

  for (const e of scopedEntries) {
    if (e.status === FinanceEntryStatus.CANCELLED) continue;
    const amt = dec(e.amount);
    if (e.type === FinanceEntryType.INCOME) {
      if (e.status === FinanceEntryStatus.PAID) {
        totalIncomePaid += amt;
        incomeCatMap.set(e.category, (incomeCatMap.get(e.category) ?? 0) + amt);
      } else {
        totalIncomePending += amt;
      }
    } else {
      if (e.status === FinanceEntryStatus.PAID) {
        totalExpensePaid += amt;
        expenseCatMap.set(e.category, (expenseCatMap.get(e.category) ?? 0) + amt);
      } else {
        totalExpensePending += amt;
      }
    }
  }

  for (const s of scopedSalaries) {
    const net = dec(s.netPay);
    if (s.status === SalaryStatus.PAID) {
      totalPayrollPaid += net;
    } else {
      totalPayrollCommitted += net;
    }
  }

  for (const a of scopedAdvances) {
    if (a.status === SalaryAdvanceStatus.OUTSTANDING) {
      totalAdvancesOutstanding += dec(a.amount);
    }
  }

  if (totalPayrollPaid > 0) {
    expenseCatMap.set('Payroll / Salaries', (expenseCatMap.get('Payroll / Salaries') ?? 0) + totalPayrollPaid);
  }
  if (totalAdvancesOutstanding > 0) {
    expenseCatMap.set(
      'Salary Advances (Outstanding)',
      (expenseCatMap.get('Salary Advances (Outstanding)') ?? 0) + totalAdvancesOutstanding,
    );
  }

  const totalOutflowPaid = roundMoney(totalExpensePaid + totalPayrollPaid + totalAdvancesOutstanding);
  const netProfit = roundMoney(totalIncomePaid - totalOutflowPaid);
  const profitMarginPct = totalIncomePaid > 0 ? Math.round((netProfit / totalIncomePaid) * 1000) / 10 : null;
  const budget = project.budget ? dec(project.budget) : null;
  const totalCommittedSpend = totalOutflowPaid + totalExpensePending + Math.max(0, totalPayrollCommitted - totalAdvancesOutstanding);
  const budgetUtilizationPct = budget && budget > 0 ? Math.round((totalCommittedSpend / budget) * 1000) / 10 : null;

  // Build 6-month trend (always across allEntries / allSalaries / outstanding advances)
  const trendMonths = recentSixMonths(filterMonth ?? payrollMonth);
  const monthlyTrend = trendMonths.map((m) => {
    let income = 0;
    let expenses = 0;
    let payroll = 0;
    for (const e of allEntries) {
      if (e.status !== FinanceEntryStatus.PAID || !e.entryDate.startsWith(m)) continue;
      if (e.type === FinanceEntryType.INCOME) income += dec(e.amount);
      else expenses += dec(e.amount);
    }
    for (const s of allSalaries) {
      if (s.status === SalaryStatus.PAID && s.payMonth === m) payroll += dec(s.netPay);
    }
    for (const a of allAdvances) {
      if (a.status === SalaryAdvanceStatus.OUTSTANDING && a.advanceDate.startsWith(m)) payroll += dec(a.amount);
    }
    return {
      month: m,
      income: roundMoney(income),
      expenses: roundMoney(expenses),
      payroll: roundMoney(payroll),
      net: roundMoney(income - expenses - payroll),
    };
  });

  const monthSet = new Set<string>([payrollMonth]);
  for (const e of allEntries) monthSet.add(e.entryDate.slice(0, 7));
  for (const s of allSalaries) monthSet.add(s.payMonth);
  for (const a of allAdvances) monthSet.add(a.payMonth);

  return {
    currency: project.currency,
    budget,
    selectedMonth: filterMonth,
    summary: {
      totalIncomePaid: roundMoney(totalIncomePaid),
      totalIncomePending: roundMoney(totalIncomePending),
      totalExpensePaid: roundMoney(totalExpensePaid),
      totalExpensePending: roundMoney(totalExpensePending),
      totalPayrollPaid: roundMoney(totalPayrollPaid),
      totalPayrollCommitted: roundMoney(totalPayrollCommitted),
      totalAdvancesOutstanding: roundMoney(totalAdvancesOutstanding),
      totalOutflowPaid,
      netProfit,
      profitMarginPct,
      budget,
      budgetUtilizationPct,
    },
    expenseByCategory: [...expenseCatMap.entries()]
      .map(([category, amount]) => ({ category, amount: roundMoney(amount) }))
      .sort((a, b) => b.amount - a.amount),
    incomeByCategory: [...incomeCatMap.entries()]
      .map(([category, amount]) => ({ category, amount: roundMoney(amount) }))
      .sort((a, b) => b.amount - a.amount),
    monthlyTrend,
    entries: scopedEntries.map(toFinanceEntryDTO),
    salaries: payrollSheetRows.map((s) => {
      const advSum = payrollMonthAdvances
        .filter((a) => advanceMatchesPayee(a, s))
        .reduce((sum, a) => sum + dec(a.amount), 0);
      return toSalaryEntryDTO(s, s.userId ? hoursByUser.get(s.userId) ?? 0 : 0, advSum);
    }),
    advances: allAdvances.map(toSalaryAdvanceDTO),
    memberSalaries: (() => {
      const seen = new Map<number, MemberSalaryProfileDTO>();
      const push = (u: typeof project.createdBy) => {
        if (seen.has(u.id)) return;
        const { monthlySalary, salaryCurrency, ...summaryUser } = u;
        seen.set(u.id, {
          user: summaryUser,
          monthlySalary: monthlySalary !== null ? dec(monthlySalary) : null,
          salaryCurrency,
        });
      };
      push(project.createdBy);
      for (const m of project.members) push(m.user);
      return [...seen.values()];
    })(),
    availableMonths: [...monthSet].sort().reverse(),
  };
}
