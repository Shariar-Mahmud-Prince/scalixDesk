import { z } from 'zod';
import {
  DevicePlatform,
  FinanceEntryStatus,
  FinanceEntryType,
  PaymentMethod,
  ProjectMemberRole,
  ProjectStatus,
  Role,
  SalaryAdvanceStatus,
  SalaryStatus,
  TaskPriority,
  TaskStatus,
} from '@prisma/client';
import { isValidTimeZone } from '../utils/timezone';

export const idParam = z.object({ id: z.coerce.number().int().positive() });
export const userIdParam = z.object({ userId: z.coerce.number().int().positive() });
export const projectMemberParams = z.object({
  id: z.coerce.number().int().positive(),
  userId: z.coerce.number().int().positive(),
});
export const projectSheetParams = z.object({
  id: z.coerce.number().int().positive(),
  sheetId: z.coerce.number().int().positive(),
});
export const projectSheetRevisionParams = z.object({
  id: z.coerce.number().int().positive(),
  sheetId: z.coerce.number().int().positive(),
  revisionId: z.coerce.number().int().positive(),
});
export const projectSheetCommentParams = z.object({
  id: z.coerce.number().int().positive(),
  sheetId: z.coerce.number().int().positive(),
  commentId: z.coerce.number().int().positive(),
});
export const projectFinanceEntryParams = z.object({
  id: z.coerce.number().int().positive(),
  entryId: z.coerce.number().int().positive(),
});
export const projectSalaryEntryParams = z.object({
  id: z.coerce.number().int().positive(),
  salaryId: z.coerce.number().int().positive(),
});
export const projectSalaryAdvanceParams = z.object({
  id: z.coerce.number().int().positive(),
  advanceId: z.coerce.number().int().positive(),
});
export const taskSubtaskParams = z.object({
  id: z.coerce.number().int().positive(),
  subtaskId: z.coerce.number().int().positive(),
});
export const taskDependencyParams = z.object({
  id: z.coerce.number().int().positive(),
  dependsOnId: z.coerce.number().int().positive(),
});
export const taskCommentParams = z.object({
  id: z.coerce.number().int().positive(),
  commentId: z.coerce.number().int().positive(),
});
export const taskAttachmentParams = z.object({
  id: z.coerce.number().int().positive(),
  attachmentId: z.coerce.number().int().positive(),
});

const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value === undefined ? undefined : value ? value : null));

const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128)
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/[0-9]/, 'Password must contain a number');

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Must be a hex color like #4f46e5');

/** Accepts `YYYY-MM-DD` (preferred) or a full ISO timestamp; stored as a DATE column. */
const dueDate = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.string().datetime({ offset: true })])
  .nullish()
  .transform((value, ctx) => {
    if (value === undefined) return undefined;
    if (value === null || value === '') return null;
    const date = new Date(value.length === 10 ? `${value}T00:00:00.000Z` : value);
    if (Number.isNaN(date.getTime())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid date' });
      return z.NEVER;
    }
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  });

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(191),
  password: z.string().min(1).max(128),
  clientPlatform: z.string().trim().max(32).optional(),
  deviceName: z.string().trim().max(120).optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: password,
});

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

export const createUserSchema = z.object({
  name: trimmed(2, 120),
  email: z.string().trim().toLowerCase().email().max(191),
  password,
  role: z.nativeEnum(Role).default(Role.USER),
  department: optionalText(100),
  designation: optionalText(100),
  avatarColor: hexColor.optional(),
  monthlySalary: z.union([z.coerce.number().finite().min(0).max(999_999_999.99), z.null()]).optional(),
  salaryCurrency: z.enum(['BDT', 'USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD']).optional(),
  sendWelcomeEmail: z.boolean().optional(),
});

export const updateUserSchema = z
  .object({
    name: trimmed(2, 120).optional(),
    email: z.string().trim().toLowerCase().email().max(191).optional(),
    password: password.optional(),
    role: z.nativeEnum(Role).optional(),
    department: optionalText(100).optional(),
    designation: optionalText(100).optional(),
    avatarColor: hexColor.optional(),
    monthlySalary: z.union([z.coerce.number().finite().min(0).max(999_999_999.99), z.null()]).optional(),
    salaryCurrency: z.enum(['BDT', 'USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD']).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, { message: 'No fields to update' });

export const deleteUserQuery = z.object({
  transferToUserId: z.coerce.number().int().positive().optional(),
});

// ---------------------------------------------------------------------------
// Departments
// ---------------------------------------------------------------------------

export const nameSchema = z.object({ name: trimmed(1, 100) });

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export const updateSettingsSchema = z.object({
  allowAssigneeStatusUpdate: z.boolean().optional(),
});

export const updateProfileSchema = z
  .object({
    name: trimmed(2, 120).optional(),
    phone: optionalText(40).optional(),
    bio: optionalText(500).optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), { message: 'No profile fields to update' });

export const updatePreferencesSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  defaultView: z.enum(['board', 'table']).optional(),
  compactMode: z.boolean().optional(),
  notifications: z
    .object({
      taskAssigned: z.boolean().optional(),
      statusChanged: z.boolean().optional(),
      comments: z.boolean().optional(),
    })
    .optional(),
});

export const updateWorkspaceSettingsSchema = z
  .object({
    workspaceName: trimmed(2, 120).optional(),
    departments: z.array(trimmed(1, 100)).min(1).max(100).optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), { message: 'No workspace fields to update' });

export const smtpSettingsSchema = z
  .object({
    enabled: z.boolean(),
    host: z.string().trim().max(255),
    port: z.coerce.number().int().min(1).max(65535).default(587),
    secure: z.boolean().default(false),
    username: z.string().trim().max(255).default(''),
    password: z.string().max(512).optional(),
    fromName: trimmed(1, 120).default('ScalixDesk'),
    fromEmail: z.union([z.literal(''), z.string().trim().email().max(191)]).default(''),
  })
  .superRefine((data, ctx) => {
    if (data.enabled) {
      if (!data.host) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['host'], message: 'SMTP host is required when email is enabled' });
      }
      if (!data.fromEmail) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['fromEmail'], message: 'Sender email is required when email is enabled' });
      }
    }
  });

export const testSmtpSchema = z.object({
  testEmail: z.string().trim().email().max(191),
});

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export const createProjectSchema = z.object({
  name: trimmed(2, 150),
  description: optionalText(5000),
  status: z.nativeEnum(ProjectStatus).default(ProjectStatus.ACTIVE),
  memberIds: z.array(z.number().int().positive()).max(200).default([]),
});

export const updateProjectSchema = z
  .object({
    name: trimmed(2, 150).optional(),
    description: optionalText(5000).optional(),
    status: z.nativeEnum(ProjectStatus).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, { message: 'No fields to update' });

export const addMemberSchema = z.object({
  userId: z.number().int().positive(),
  role: z.nativeEnum(ProjectMemberRole).default(ProjectMemberRole.MEMBER),
});

export const updateMemberSchema = z.object({
  role: z.nativeEnum(ProjectMemberRole),
});

export const SHEET_CONTENT_MAX = 100000;

export const createProjectSheetSchema = z.object({
  title: trimmed(1, 200).default('Untitled Sheet'),
  icon: z.string().trim().min(1).max(16).default('📄'),
  content: z.string().max(SHEET_CONTENT_MAX).default(''),
  isPinned: z.boolean().default(false),
  parentId: z.number().int().positive().nullable().optional(),
});

export const updateProjectSheetSchema = z
  .object({
    title: trimmed(1, 200).optional(),
    icon: z.string().trim().min(1).max(16).optional(),
    content: z.string().max(SHEET_CONTENT_MAX).optional(),
    isPinned: z.boolean().optional(),
    parentId: z.number().int().positive().nullable().optional(),
    expectedUpdatedAt: z.string().datetime().optional(),
    expectedVersion: z.number().int().positive(),
    force: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.title !== undefined ||
      data.icon !== undefined ||
      data.content !== undefined ||
      data.isPinned !== undefined ||
      data.parentId !== undefined,
    { message: 'No fields to update' },
  );

export const createSheetCommentSchema = z.object({
  content: trimmed(1, 5000),
});

export const createSubtaskSchema = z.object({
  title: trimmed(1, 255),
});

export const updateSubtaskSchema = z
  .object({
    title: trimmed(1, 255).optional(),
    isDone: z.boolean().optional(),
  })
  .refine((data) => data.title !== undefined || data.isDone !== undefined, { message: 'No fields to update' });

export const addDependencySchema = z.object({
  dependsOnId: z.number().int().positive(),
});

export const createLabelSchema = z.object({
  name: trimmed(1, 50),
  color: hexColor.default('#6366f1'),
  projectId: z.number().int().positive().nullable().optional(),
});

export const setTaskLabelsSchema = z.object({
  labelIds: z.array(z.number().int().positive()).max(20),
});

// ---------------------------------------------------------------------------
// Project Finance (Income, Expenses & Salary Sheets)
// ---------------------------------------------------------------------------

export const SUPPORTED_CURRENCIES = ['BDT', 'USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD'] as const;
const moneyAmount = z.coerce.number().finite().min(0).max(999_999_999.99);
const positiveMoneyAmount = z.coerce.number().finite().positive().max(999_999_999.99);
const payMonthString = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be YYYY-MM');
const isoDateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');

export const updateProjectFinanceSettingsSchema = z
  .object({
    currency: z.enum(SUPPORTED_CURRENCIES).optional(),
    budget: z.union([z.coerce.number().finite().min(0).max(999_999_999.99), z.null()]).optional(),
  })
  .refine((d) => d.currency !== undefined || d.budget !== undefined, { message: 'No finance settings to update' });

export const createFinanceEntrySchema = z.object({
  type: z.nativeEnum(FinanceEntryType),
  title: trimmed(1, 200),
  category: trimmed(1, 60),
  amount: positiveMoneyAmount,
  entryDate: isoDateString,
  status: z.nativeEnum(FinanceEntryStatus).default(FinanceEntryStatus.PAID),
  paymentMethod: z.nativeEnum(PaymentMethod).default(PaymentMethod.BANK_TRANSFER),
  reference: optionalText(120),
  notes: optionalText(1000),
});

export const updateFinanceEntrySchema = z
  .object({
    type: z.nativeEnum(FinanceEntryType).optional(),
    title: trimmed(1, 200).optional(),
    category: trimmed(1, 60).optional(),
    amount: positiveMoneyAmount.optional(),
    entryDate: isoDateString.optional(),
    status: z.nativeEnum(FinanceEntryStatus).optional(),
    paymentMethod: z.nativeEnum(PaymentMethod).optional(),
    reference: optionalText(120).optional(),
    notes: optionalText(1000).optional(),
  })
  .refine((d) => Object.values(d).some((v) => v !== undefined), { message: 'No fields to update' });

export const createSalaryEntrySchema = z.object({
  payMonth: payMonthString,
  userId: z.number().int().positive().nullable().optional(),
  payeeName: trimmed(1, 120),
  payeeRole: optionalText(100),
  baseSalary: moneyAmount,
  bonus: moneyAmount.default(0),
  allowance: moneyAmount.default(0),
  deductions: moneyAmount.default(0),
  status: z.nativeEnum(SalaryStatus).default(SalaryStatus.DRAFT),
  paymentMethod: z.nativeEnum(PaymentMethod).default(PaymentMethod.BANK_TRANSFER),
  reference: optionalText(120),
  notes: optionalText(1000),
});

export const updateSalaryEntrySchema = z
  .object({
    payMonth: payMonthString.optional(),
    userId: z.number().int().positive().nullable().optional(),
    payeeName: trimmed(1, 120).optional(),
    payeeRole: optionalText(100).optional(),
    baseSalary: moneyAmount.optional(),
    bonus: moneyAmount.optional(),
    allowance: moneyAmount.optional(),
    deductions: moneyAmount.optional(),
    status: z.nativeEnum(SalaryStatus).optional(),
    paymentMethod: z.nativeEnum(PaymentMethod).optional(),
    reference: optionalText(120).optional(),
    notes: optionalText(1000).optional(),
  })
  .refine((d) => Object.values(d).some((v) => v !== undefined), { message: 'No fields to update' });

export const generateSalarySheetSchema = z.object({
  payMonth: payMonthString,
  copyFromMonth: payMonthString.optional(),
});

export const updateMemberSalarySchema = z.object({
  monthlySalary: z.union([moneyAmount, z.null()]),
  salaryCurrency: z.enum(SUPPORTED_CURRENCIES).optional(),
});

export const createSalaryAdvanceSchema = z.object({
  userId: z.number().int().positive().nullable().optional(),
  payeeName: trimmed(1, 120),
  payMonth: payMonthString,
  advanceDate: isoDateString,
  amount: positiveMoneyAmount,
  paymentMethod: z.nativeEnum(PaymentMethod).default(PaymentMethod.BANK_TRANSFER),
  reference: optionalText(120),
  reason: optionalText(500),
});

export const updateSalaryAdvanceSchema = z
  .object({
    userId: z.number().int().positive().nullable().optional(),
    payeeName: trimmed(1, 120).optional(),
    payMonth: payMonthString.optional(),
    advanceDate: isoDateString.optional(),
    amount: positiveMoneyAmount.optional(),
    paymentMethod: z.nativeEnum(PaymentMethod).optional(),
    reference: optionalText(120).optional(),
    reason: optionalText(500).optional(),
    status: z.nativeEnum(SalaryAdvanceStatus).optional(),
  })
  .refine((d) => Object.values(d).some((v) => v !== undefined), { message: 'No fields to update' });

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export const createTaskSchema = z.object({
  title: trimmed(1, 255),
  description: optionalText(20000),
  status: z.nativeEnum(TaskStatus).default(TaskStatus.PENDING),
  priority: z.nativeEnum(TaskPriority).default(TaskPriority.MEDIUM),
  dueDate,
  assignedToId: z.number().int().positive(),
  projectId: z.number().int().positive().nullish(),
});

export const updateTaskStatusSchema = z.object({
  status: z.nativeEnum(TaskStatus),
});

export const updateTaskSchema = z
  .object({
    title: trimmed(1, 255).optional(),
    description: optionalText(20000).optional(),
    status: z.nativeEnum(TaskStatus).optional(),
    priority: z.nativeEnum(TaskPriority).optional(),
    dueDate,
    assignedToId: z.number().int().positive().optional(),
    projectId: z.number().int().positive().nullable().optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), { message: 'No fields to update' });

export const moveTaskSchema = z.object({
  status: z.nativeEnum(TaskStatus),
  prevTaskId: z.number().int().positive().nullish(),
  nextTaskId: z.number().int().positive().nullish(),
});

export const bulkCreateTaskSchema = createTaskSchema.omit({ assignedToId: true }).extend({
  assigneeIds: z.array(z.number().int().positive()).min(1).max(100),
});

export const bulkReassignSchema = z.object({
  taskIds: z.array(z.number().int().positive()).min(1).max(500),
  assignedToId: z.number().int().positive(),
});

export const createCommentSchema = z.object({
  content: trimmed(1, 5000),
});

export const activityQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  before: z.coerce.number().int().positive().optional(),
});

// ---------------------------------------------------------------------------
// Daily Work Updates & Push Notifications
// ---------------------------------------------------------------------------

export const createDailyUpdateSchema = z.object({
  message: trimmed(1, 5000),
});

const workDateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');

const optionalHttpUrl = z
  .union([z.string().max(500), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined) return undefined;
    if (value === null) return null;
    const trimmedValue = value.trim();
    return trimmedValue ? trimmedValue : null;
  })
  .refine((value) => value === undefined || value === null || /^https?:\/\/\S+$/i.test(value), {
    message: 'Enter a valid http(s) URL',
  });

function isQuarterHour(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value * 4 - Math.round(value * 4)) < 1e-6;
}

export const workLogSchema = z
  .object({
    workDate: workDateString,
    taskTitle: trimmed(1, 255),
    hours: z.coerce.number(),
    projectId: z.number().int().positive().nullable().optional(),
    productName: z.string().trim().max(150).nullable().optional(),
    notes: optionalText(1000),
    videoUrl: optionalHttpUrl,
    taskUrl: optionalHttpUrl,
    taskId: z.number().int().positive().nullable().optional(),
  })
  .superRefine((value, ctx) => {
    if (!isQuarterHour(value.hours) || value.hours < 0.25 || value.hours > 24) {
      ctx.addIssue({
        code: 'custom',
        path: ['hours'],
        message: 'Hours must be between 0.25 and 24 in 0.25 steps',
      });
    }
    const product = value.productName?.trim() ?? '';
    if (!value.projectId && product.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['productName'],
        message: 'Choose a project or enter a product name',
      });
    }
  });

export const workLogListQuerySchema = z.object({
  from: workDateString.optional(),
  to: workDateString.optional(),
  userId: z.coerce.number().int().positive().optional(),
  projectId: z.coerce.number().int().positive().optional(),
});

export const registerDeviceSchema = z.object({
  token: trimmed(10, 512),
  platform: z.nativeEnum(DevicePlatform).default(DevicePlatform.ANDROID),
  deviceName: optionalText(150),
});

export const unregisterDeviceSchema = z.object({
  token: trimmed(10, 512),
});

export const updateDailyUpdateSettingsSchema = z.object({
  dailyReminderEnabled: z.boolean().optional(),
  dailyReminderTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Reminder time must be in 24h HH:mm format')
    .optional(),
  dailyReminderTimezone: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine((tz) => isValidTimeZone(tz), { message: 'Invalid IANA timezone' })
    .optional(),
  dailyReminderDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  dailyReminderTitle: trimmed(1, 120).optional(),
  dailyReminderBody: trimmed(1, 255).optional(),
  dailyAutoDeleteEnabled: z.boolean().optional(),
  dailyRetentionDays: z.coerce.number().int().min(1).max(365).optional(),
  firebaseServiceAccountJson: z.string().max(25000).nullable().optional(),
});
