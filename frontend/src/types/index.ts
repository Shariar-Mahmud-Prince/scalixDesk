export type Role = 'ADMIN' | 'USER';
export type ProjectStatus = 'ACTIVE' | 'ARCHIVED' | 'COMPLETED';
export type ProjectMemberRole = 'OWNER' | 'MEMBER';
export type TaskStatus = 'PENDING' | 'IN_PROGRESS' | 'IN_REVIEW' | 'DONE';
export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type ThemePreference = 'light' | 'dark' | 'system';
export type DefaultViewPreference = 'board' | 'table';

export interface NotificationPreferences {
  taskAssigned: boolean;
  statusChanged: boolean;
  comments: boolean;
}

export interface UserPreferences {
  theme: ThemePreference;
  defaultView: DefaultViewPreference;
  compactMode: boolean;
  notifications: NotificationPreferences;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  theme: 'light',
  defaultView: 'board',
  compactMode: false,
  notifications: {
    taskAssigned: true,
    statusChanged: true,
    comments: true,
  },
};

export interface UserSummary {
  id: number;
  name: string;
  email: string;
  role: Role;
  department: string | null;
  designation: string | null;
  avatarColor: string;
  avatarUrl?: string | null;
  isActive: boolean;
}

export interface AuthUser extends UserSummary {
  phone?: string | null;
  bio?: string | null;
  preferences?: UserPreferences;
}

export interface UserDTO extends AuthUser {
  monthlySalary?: number | null;
  salaryCurrency?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceSettingsDTO {
  workspaceName: string;
  logoUrl: string | null;
  departments: string[];
  updatedAt: string;
}

export interface SmtpSettingsDTO {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  hasPassword: boolean;
  fromName: string;
  fromEmail: string;
  updatedAt: string | null;
}

export interface TaskAttachmentDTO {
  id: number;
  taskId: number;
  fileName: string;
  fileUrl: string;
  mimeType: string;
  fileSize: number;
  uploadedById: number;
  uploadedBy: UserSummary;
  createdAt: string;
  canDelete: boolean;
}

export interface SystemSettings {
  allowAssigneeStatusUpdate: boolean;
}

export interface TaskProjectRef {
  id: number;
  name: string;
  status: ProjectStatus;
}

export interface TaskPermissions {
  canView: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canUpdateStatus: boolean;
  canReassign: boolean;
  canUploadAttachment: boolean;
  canMove: boolean;
  canComment: boolean;
}

export interface TaskLabelDTO {
  id: number;
  name: string;
  color: string;
  projectId: number | null;
}

export interface TaskSubtaskDTO {
  id: number;
  taskId: number;
  title: string;
  isDone: boolean;
  position: number;
  createdAt: string;
}

export interface TaskDependencyDTO {
  id: number;
  taskId: number;
  dependsOnId: number;
  dependsOn: {
    id: number;
    title: string;
    status: TaskStatus;
    priority: TaskPriority;
  };
  createdAt: string;
}

export interface TaskView {
  id: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  position: number;
  assignedToId: number;
  createdById: number | null;
  projectId: number | null;
  assignedTo: UserSummary;
  createdBy: UserSummary | null;
  project: TaskProjectRef | null;
  attachments: TaskAttachmentDTO[];
  labels?: TaskLabelDTO[];
  subtaskCount?: number;
  subtaskDoneCount?: number;
  commentCount: number;
  createdAt: string;
  updatedAt: string;
  isMasked: boolean;
  permissions: TaskPermissions;
}

export interface ProjectListItem {
  id: number;
  name: string;
  description: string | null;
  status: ProjectStatus;
  createdById: number;
  createdBy: UserSummary;
  memberCount: number;
  taskCount: number;
  doneTaskCount: number;
  sheetCount: number;
  myRole: ProjectMemberRole | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectMemberDTO {
  id: number;
  userId: number;
  role: ProjectMemberRole;
  addedAt: string;
  user: UserSummary;
}

export interface ProjectPermissions {
  canEdit: boolean;
  canDelete: boolean;
  canManageMembers: boolean;
  canCreateTasks: boolean;
}

export interface ProjectDetail extends ProjectListItem {
  members: ProjectMemberDTO[];
  permissions: ProjectPermissions;
}

export interface ProjectSheetPermissions {
  canEdit: boolean;
  canRename?: boolean;
  canComment: boolean;
  canDelete: boolean;
}

export interface ProjectSheetDTO {
  id: number;
  projectId: number;
  parentId: number | null;
  title: string;
  icon: string;
  content: string;
  isPinned: boolean;
    version: number;
  commentCount: number;
  revisionCount: number;
  createdById: number | null;
  updatedById: number | null;
  createdBy: UserSummary | null;
  updatedBy: UserSummary | null;
  createdAt: string;
  updatedAt: string;
  permissions: ProjectSheetPermissions;
}

export interface ProjectSheetRevisionDTO {
  id: number;
  sheetId: number;
  title: string;
  icon: string;
  content: string;
  savedBy: UserSummary | null;
  createdAt: string;
}

export interface ProjectSheetCommentDTO {
  id: number;
  sheetId: number;
  content: string;
  user: UserSummary;
  createdAt: string;
  canDelete: boolean;
}

export interface ProjectHoursSummaryDTO {
  totalHours: number;
  entryCount: number;
  byMember: Array<{ user: UserSummary; hours: number; entryCount: number }>;
  byTask: Array<{ taskId: number | null; taskTitle: string; hours: number; entryCount: number }>;
}

export interface GlobalSearchResponse {
  projects: Array<{ id: number; name: string; status: ProjectStatus }>;
  sheets: Array<{ id: number; projectId: number; title: string; icon: string; projectName: string }>;
  tasks: Array<{ id: number; title: string; status: TaskStatus; priority: TaskPriority; project: { id: number; name: string } | null }>;
  users: UserSummary[];
}

export type FinanceEntryType = 'INCOME' | 'EXPENSE';
export type FinanceEntryStatus = 'PAID' | 'PENDING' | 'CANCELLED';
export type PaymentMethod = 'BANK_TRANSFER' | 'CASH' | 'CARD' | 'MOBILE_BANKING' | 'PAYPAL' | 'WISE' | 'OTHER';
export type SalaryStatus = 'DRAFT' | 'APPROVED' | 'PAID';
export type SalaryAdvanceStatus = 'OUTSTANDING' | 'DEDUCTED' | 'REPAID';
export type SupportedCurrency = 'BDT' | 'USD' | 'EUR' | 'GBP' | 'INR' | 'CAD' | 'AUD';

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
  memberSalaries?: MemberSalaryProfileDTO[];
  availableMonths: string[];
}

export interface CommentDTO {
  id: number;
  taskId: number;
  content: string;
  createdAt: string;
  user: UserSummary;
  canDelete: boolean;
}

export interface ActivityDTO {
  id: number;
  action: string;
  entityType: string;
  entityId: number;
  projectId: number | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  user: UserSummary | null;
}

export interface NotificationDTO {
  id: number;
  action: string;
  taskId: number;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  user: UserSummary | null;
}

export type NotificationType = 'TASK_ASSIGNED' | 'STATUS_CHANGED' | 'COMMENT' | 'DAILY_REMINDER' | 'DAILY_UPDATE';
export type DevicePlatform = 'ANDROID' | 'IOS' | 'WEB';

export interface PersistedNotificationDTO {
  id: number;
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, string> | null;
  isRead: boolean;
  createdAt: string;
}

export interface DailyUpdateDTO {
  id: number;
  userId: number;
  targetUserId: number;
  workDate: string;
  message: string;
  senderRole: Role;
  isReadByAdmin: boolean;
  isReadByUser: boolean;
  createdAt: string;
  sender: UserSummary;
}

export interface DailyUpdateMyResponse {
  workDate: string;
  timezone: string;
  submittedToday: boolean;
  updates: DailyUpdateDTO[];
}

export interface DailyUpdateStatusResponse {
  workDate: string;
  submittedToday: boolean;
  unreadCount: number;
  pendingTodayCount: number;
}

export interface DailyUpdateInboxItem {
  user: UserSummary;
  submittedToday: boolean;
  unreadCount: number;
  lastMessage: {
    id: number;
    message: string;
    senderRole: Role;
    workDate: string;
    createdAt: string;
  } | null;
}

export interface DailyUpdateInboxResponse {
  workDate: string;
  timezone: string;
  summary: {
    totalMembers: number;
    submittedTodayCount: number;
    pendingTodayCount: number;
    totalUnread: number;
  };
  inbox: DailyUpdateInboxItem[];
}

export interface DailyUpdateThreadResponse {
  user: UserSummary;
  workDate: string;
  submittedToday: boolean;
  updates: DailyUpdateDTO[];
}

export interface WorkLogEntryDTO {
  id: number;
  userId: number;
  workDate: string;
  taskTitle: string;
  hours: number;
  projectId: number | null;
  productName: string;
  notes: string | null;
  videoUrl: string | null;
  taskUrl: string | null;
  taskId: number | null;
  createdAt: string;
  updatedAt: string;
  user: UserSummary;
  project: { id: number; name: string } | null;
  task: { id: number; title: string } | null;
}

export interface WorkLogListResponse {
  workDate: string;
  timezone: string;
  from: string;
  to: string;
  totalHours: number;
  todayHours: number;
  submittedToday: boolean;
  team: {
    totalMembers: number;
    submittedTodayCount: number;
    pendingTodayCount: number;
  } | null;
  entries: WorkLogEntryDTO[];
}

export interface WorkLogWritePayload {
  workDate: string;
  taskTitle: string;
  hours: number;
  projectId?: number | null;
  productName?: string | null;
  notes?: string | null;
  videoUrl?: string | null;
  taskUrl?: string | null;
  taskId?: number | null;
}

export interface DailyUpdateSettingsDTO {
  dailyReminderEnabled: boolean;
  dailyReminderTime: string;
  dailyReminderTimezone: string;
  dailyReminderDays: number[];
  dailyReminderTitle: string;
  dailyReminderBody: string;
  dailyAutoDeleteEnabled: boolean;
  dailyRetentionDays: number;
  hasFirebaseConfig: boolean;
  updatedAt: string;
}

export interface DepartmentDTO {
  id: number;
  name: string;
  userCount: number;
  designations: Array<{ id: number; name: string; userCount: number }>;
}

export interface DashboardResponse {
  stats: {
    myAssignedTotal: number;
    myAssignedByStatus: Record<TaskStatus, number>;
    assignedToOthersCount: number;
    overdueCount: number;
    activeProjectsCount: number;
    totalProjectsCount: number;
  };
  myUpcomingTasks: TaskView[];
  delegatedTasks: TaskView[];
  activeProjects: ProjectListItem[];
  recentActivity: ActivityDTO[];
}

export interface SystemHealthResponse {
  uptimeSeconds: number;
  nodeVersion: string;
  memoryUsageMb: number;
  mysql: { ok: boolean; latencyMs: number | null };
  redis: {
    ok: boolean;
    status: string;
    latencyMs: number | null;
    version: string | null;
    usedMemory: string | null;
    cachedKeys: number | null;
    uptimeSeconds: number | null;
  };
  totals: {
    users: number;
    activeUsers: number;
    projects: number;
    tasks: number;
    comments: number;
  };
}

export type SecretCategory =
  | 'SERVER'
  | 'HOSTING'
  | 'DOMAIN'
  | 'DATABASE'
  | 'API_KEY'
  | 'SOCIAL'
  | 'CLIENT'
  | 'OTHER';

export interface SecretItemDTO {
  id: number;
  title: string;
  category: SecretCategory;
  url: string | null;
  username: string | null;
  hasNotes: boolean;
  createdById: number;
  updatedById: number;
  createdBy: UserSummary;
  updatedBy: UserSummary;
  createdAt: string;
  updatedAt: string;
}

export interface SecretRevealResponse {
  id: number;
  secret: string;
  notes: string | null;
}
