import type {
  PaymentMethod,
  ProjectFinanceEntryDTO,
  ProjectSalaryAdvanceDTO,
  ProjectSalaryEntryDTO,
  SupportedCurrency,
} from '../../types';

export const CURRENCY_META: Record<SupportedCurrency, { symbol: string; label: string }> = {
  BDT: { symbol: '৳', label: 'BDT (৳)' },
  USD: { symbol: '$', label: 'USD ($)' },
  EUR: { symbol: '€', label: 'EUR (€)' },
  GBP: { symbol: '£', label: 'GBP (£)' },
  INR: { symbol: '₹', label: 'INR (₹)' },
  CAD: { symbol: 'C$', label: 'CAD (C$)' },
  AUD: { symbol: 'A$', label: 'AUD (A$)' },
};

export const SUPPORTED_CURRENCIES: SupportedCurrency[] = ['BDT', 'USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD'];

export const INCOME_CATEGORIES = [
  'Client Payment',
  'Retainer',
  'Milestone',
  'Bonus',
  'Refund',
  'Other Income',
] as const;

export const EXPENSE_CATEGORIES = [
  'Software & SaaS',
  'Hosting & Server',
  'Marketing & Ads',
  'Contractor',
  'Equipment',
  'Travel',
  'Office & Ops',
  'Tax & Fees',
  'Other Expense',
] as const;

export const PAYMENT_METHODS: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'MOBILE_BANKING', label: 'Mobile Banking (bKash / Nagad)' },
  { value: 'CASH', label: 'Cash' },
  { value: 'CARD', label: 'Card' },
  { value: 'PAYPAL', label: 'PayPal' },
  { value: 'WISE', label: 'Wise' },
  { value: 'OTHER', label: 'Other' },
];

export function paymentMethodLabel(method: PaymentMethod): string {
  return PAYMENT_METHODS.find((m) => m.value === method)?.label ?? method;
}

export function formatMoney(amount: number, currency = 'BDT'): string {
  const meta = CURRENCY_META[currency as SupportedCurrency];
  const symbol = meta?.symbol ?? `${currency} `;
  const abs = Math.abs(amount);
  const formatted = abs.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return `${amount < 0 ? '-' : ''}${symbol}${formatted}`;
}

export function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function todayIsoDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatShortMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, {
    month: 'short',
    timeZone: 'UTC',
  });
}

function csvEscape(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadCsv(filename: string, rows: Array<Array<string | number | null | undefined>>) {
  const csv = rows.map((row) => row.map(csvEscape).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportLedgerCsv(projectName: string, currency: string, entries: ProjectFinanceEntryDTO[]) {
  const slug = projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
  downloadCsv(`${slug}-ledger.csv`, [
    ['Date', 'Type', 'Title', 'Category', `Amount (${currency})`, 'Status', 'Payment Method', 'Reference', 'Notes'],
    ...entries.map((e) => [
      e.entryDate,
      e.type,
      e.title,
      e.category,
      e.amount,
      e.status,
      paymentMethodLabel(e.paymentMethod),
      e.reference ?? '',
      e.notes ?? '',
    ]),
  ]);
}

export function exportSalarySheetCsv(
  projectName: string,
  payMonth: string,
  currency: string,
  salaries: ProjectSalaryEntryDTO[],
) {
  const slug = projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
  downloadCsv(`${slug}-salary-sheet-${payMonth}.csv`, [
    [
      'Month',
      'Payee',
      'Role',
      'Logged Hours',
      `Base (${currency})`,
      `Bonus (${currency})`,
      `Allowance (${currency})`,
      `Deductions (${currency})`,
      `Net Pay (${currency})`,
      `Advance Taken (${currency})`,
      `Balance Due (${currency})`,
      'Status',
      'Payment Method',
      'Reference',
      'Notes',
    ],
    ...salaries.map((s) => [
      s.payMonth,
      s.payeeName,
      s.payeeRole ?? '',
      s.loggedHours,
      s.baseSalary,
      s.bonus,
      s.allowance,
      s.deductions,
      s.netPay,
      s.advanceTaken,
      s.balancePayable,
      s.status,
      paymentMethodLabel(s.paymentMethod),
      s.reference ?? '',
      s.notes ?? '',
    ]),
  ]);
}

export function exportAdvancesCsv(projectName: string, currency: string, advances: ProjectSalaryAdvanceDTO[]) {
  const slug = projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
  downloadCsv(`${slug}-salary-advances.csv`, [
    ['Advance Date', 'Payee', 'Deduct From Month', `Amount (${currency})`, 'Status', 'Payment Method', 'Reference', 'Reason'],
    ...advances.map((a) => [
      a.advanceDate,
      a.payeeName,
      a.payMonth,
      a.amount,
      a.status,
      paymentMethodLabel(a.paymentMethod),
      a.reference ?? '',
      a.reason ?? '',
    ]),
  ]);
}
