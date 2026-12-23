import { describe, expect, it } from 'vitest';
import { ProjectMemberRole, Role } from '@prisma/client';
import { advanceMatchesPayee, canManageProjectFinance, computeNetPay } from '../services/project-finance.service';
import {
  createFinanceEntrySchema,
  createSalaryAdvanceSchema,
  createSalaryEntrySchema,
  generateSalarySheetSchema,
} from '../validation/schemas';

describe('Project finance RBAC & payroll calculations', () => {
  const project = { createdById: 2 };

  it('restricts project finance and payroll strictly to admins and project owners/creators', () => {
    expect(canManageProjectFinance({ id: 1, role: Role.ADMIN }, project, null)).toBe(true);
    expect(canManageProjectFinance({ id: 2, role: Role.USER }, project, ProjectMemberRole.OWNER)).toBe(true);
    expect(canManageProjectFinance({ id: 3, role: Role.USER }, project, ProjectMemberRole.OWNER)).toBe(true);
    expect(canManageProjectFinance({ id: 4, role: Role.USER }, project, ProjectMemberRole.MEMBER)).toBe(false);
    expect(canManageProjectFinance({ id: 5, role: Role.USER }, project, null)).toBe(false);
  });

  it('computes net pay accurately and clamps at zero', () => {
    expect(computeNetPay(50000, 5000, 2500, 1500)).toBe(56000);
    expect(computeNetPay(1000, 0, 0, 1500)).toBe(0);
    expect(computeNetPay(1234.56, 100.11, 50.22, 10.33)).toBe(1374.56);
  });

  it('validates finance & salary schemas', () => {
    expect(
      createFinanceEntrySchema.safeParse({
        type: 'INCOME',
        title: 'Milestone 1',
        category: 'Client Payment',
        amount: 120000,
        entryDate: '2026-12-24',
      }).success,
    ).toBe(true);

    expect(
      createFinanceEntrySchema.safeParse({
        type: 'EXPENSE',
        title: 'Invalid zero',
        category: 'Hosting & Server',
        amount: 0,
        entryDate: '2026-12-24',
      }).success,
    ).toBe(false);

    expect(
      createSalaryEntrySchema.safeParse({
        payMonth: '2026-12',
        payeeName: 'Maya Editor',
        baseSalary: 45000,
      }).success,
    ).toBe(true);

    expect(generateSalarySheetSchema.safeParse({ payMonth: '2026-13' }).success).toBe(false);

    expect(
      createSalaryAdvanceSchema.safeParse({
        payeeName: 'Maya Editor',
        payMonth: '2026-12',
        advanceDate: '2026-12-10',
        amount: 15000,
      }).success,
    ).toBe(true);

    expect(
      advanceMatchesPayee({ userId: 2, payeeName: 'Maya' }, { userId: 2, payeeName: 'Maya Editor' }),
    ).toBe(true);
    expect(
      advanceMatchesPayee({ userId: null, payeeName: 'Alex Contractor' }, { userId: null, payeeName: 'alex contractor' }),
    ).toBe(true);
  });
});
