import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectFinanceView } from './ProjectFinanceView';
import { projectsApi } from '../../api/client';
import type { ProjectDetail, ProjectFinanceOverviewDTO, UserSummary } from '../../types';

vi.mock('../../api/client', () => ({
  projectsApi: {
    getFinance: vi.fn(),
    updateFinanceSettings: vi.fn(),
    createFinanceEntry: vi.fn(),
    updateFinanceEntry: vi.fn(),
    deleteFinanceEntry: vi.fn(),
    createSalaryEntry: vi.fn(),
    updateSalaryEntry: vi.fn(),
    deleteSalaryEntry: vi.fn(),
    generateSalarySheet: vi.fn(),
  },
}));

const owner: UserSummary = {
  id: 2,
  name: 'Maya Editor',
  email: 'maya@example.com',
  role: 'USER',
  department: 'Product',
  designation: 'PM',
  avatarColor: '#4f46e5',
  avatarUrl: null,
  isActive: true,
};

const project: ProjectDetail = {
  id: 10,
  name: 'Client Portal',
  description: null,
  status: 'ACTIVE',
  createdById: owner.id,
  createdBy: owner,
  memberCount: 2,
  taskCount: 4,
  doneTaskCount: 2,
  sheetCount: 1,
  myRole: 'OWNER',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
  members: [],
  permissions: { canEdit: true, canDelete: true, canManageMembers: true, canCreateTasks: true },
};

const mockOverview: ProjectFinanceOverviewDTO = {
  currency: 'BDT',
  budget: 300000,
  selectedMonth: null,
  summary: {
    totalIncomePaid: 200000,
    totalIncomePending: 50000,
    totalExpensePaid: 30000,
    totalExpensePending: 0,
    totalPayrollPaid: 80000,
    totalPayrollCommitted: 0,
    totalAdvancesOutstanding: 15000,
    totalOutflowPaid: 125000,
    netProfit: 90000,
    profitMarginPct: 45,
    budget: 300000,
    budgetUtilizationPct: 36.7,
  },
  expenseByCategory: [
    { category: 'Payroll / Salaries', amount: 80000 },
    { category: 'Hosting & Server', amount: 30000 },
  ],
  incomeByCategory: [{ category: 'Client Payment', amount: 200000 }],
  monthlyTrend: [
    { month: '2026-12', income: 200000, expenses: 30000, payroll: 80000, net: 90000 },
  ],
  entries: [
    {
      id: 1,
      projectId: 10,
      type: 'INCOME',
      title: 'Milestone 1 Payment',
      category: 'Client Payment',
      amount: 200000,
      entryDate: '2026-12-10',
      status: 'PAID',
      paymentMethod: 'BANK_TRANSFER',
      reference: 'INV-001',
      notes: null,
      createdBy: owner,
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    },
  ],
  salaries: [
    {
      id: 5,
      projectId: 10,
      payMonth: '2026-12',
      userId: owner.id,
      payeeName: 'Maya Editor',
      payeeRole: 'PM',
      baseSalary: 75000,
      bonus: 5000,
      allowance: 0,
      deductions: 0,
      netPay: 80000,
      advanceTaken: 15000,
      balancePayable: 65000,
      loggedHours: 42,
      status: 'PAID',
      paymentMethod: 'BANK_TRANSFER',
      reference: 'SAL-12',
      notes: null,
      paidAt: '2026-12-20T00:00:00.000Z',
      user: owner,
      createdBy: owner,
      approvedBy: owner,
      createdAt: '2026-12-15T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    },
  ],
  advances: [
    {
      id: 9,
      projectId: 10,
      userId: owner.id,
      payeeName: 'Maya Editor',
      payMonth: '2026-12',
      advanceDate: '2026-12-10',
      amount: 15000,
      paymentMethod: 'BANK_TRANSFER',
      reference: 'ADV-1',
      reason: 'Mid-month advance',
      status: 'OUTSTANDING',
      salaryEntryId: null,
      user: owner,
      createdBy: owner,
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    },
  ],
  availableMonths: ['2026-12'],
};

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe('ProjectFinanceView', () => {
  it('renders executive P&L KPIs, ledger entries, and monthly salary sheet', async () => {
    const user = userEvent.setup();
    vi.mocked(projectsApi.getFinance).mockResolvedValue(mockOverview);

    renderWithQuery(<ProjectFinanceView project={project} />);

    expect(await screen.findByText('Milestone 1 Payment')).toBeInTheDocument();
    expect(screen.getByText(/Profit margin: 45%/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Salary Sheet/i }));
    expect(await screen.findByText('Maya Editor')).toBeInTheDocument();
    expect(screen.getAllByText('42h')).toHaveLength(2);
    expect(screen.getAllByText('৳65,000')).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: /Salary Advances/i }));
    expect(await screen.findByText('Mid-month advance')).toBeInTheDocument();
  });
});
