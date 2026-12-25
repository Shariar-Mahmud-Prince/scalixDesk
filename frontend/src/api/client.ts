import { api } from '../lib/api';
import { getMobileDeviceName, isNativeMobile } from '../lib/authStorage';
import { useAuthStore } from '../store/auth.store';
import type {
  AuthUser,
  CommentDTO,
  DailyUpdateDTO,
  WorkLogEntryDTO,
  WorkLogListResponse,
  WorkLogWritePayload,
  DailyUpdateInboxResponse,
  DailyUpdateMyResponse,
  DailyUpdateSettingsDTO,
  DailyUpdateStatusResponse,
  DailyUpdateThreadResponse,
  DashboardResponse,
  DepartmentDTO,
  DevicePlatform,
  FinanceEntryStatus,
  FinanceEntryType,
  GlobalSearchResponse,
  NotificationDTO,
  PaymentMethod,
  PersistedNotificationDTO,
  ProjectDetail,
  ProjectFinanceEntryDTO,
  ProjectFinanceOverviewDTO,
  ProjectHoursSummaryDTO,
  ProjectListItem,
  ProjectMemberRole,
  ProjectSalaryAdvanceDTO,
  ProjectSalaryEntryDTO,
  ProjectSheetCommentDTO,
  ProjectSheetDTO,
  ProjectSheetRevisionDTO,
  ProjectStatus,
  Role,
  SalaryAdvanceStatus,
  SalaryStatus,
  SecretCategory,
  SecretItemDTO,
  SecretRevealResponse,
  SmtpSettingsDTO,
  SupportedCurrency,
  SystemHealthResponse,
  SystemSettings,
  TaskAttachmentDTO,
  TaskDependencyDTO,
  TaskLabelDTO,
  TaskPriority,
  TaskStatus,
  TaskSubtaskDTO,
  TaskView,
  UserDTO,
  UserPreferences,
  WorkspaceSettingsDTO,
} from '../types';

export const authApi = {
  login: async (email: string, password: string) => {
    const mobileFields = isNativeMobile()
      ? { clientPlatform: 'mobile', deviceName: getMobileDeviceName() }
      : {};
    const { data } = await api.post<{
      accessToken: string;
      refreshToken?: string;
      user: AuthUser;
      settings: SystemSettings;
      workspace?: WorkspaceSettingsDTO;
    }>('/auth/login', { email, password, ...mobileFields });
    return data;
  },
  logout: async () => {
    const refreshToken = useAuthStore.getState().refreshToken;
    const body: Record<string, string> = {};
    if (refreshToken) body.refreshToken = refreshToken;
    if (isNativeMobile()) body.clientPlatform = 'mobile';
    await api.post('/auth/logout', body);
  },
  me: async () => {
    const { data } = await api.get<{
      user: AuthUser;
      settings: SystemSettings;
      workspace?: WorkspaceSettingsDTO;
    }>('/auth/me');
    return data;
  },
  changePassword: async (currentPassword: string, newPassword: string) => {
    const mobileFields = isNativeMobile()
      ? { clientPlatform: 'mobile', deviceName: getMobileDeviceName() }
      : {};
    const { data } = await api.patch<{ accessToken: string; refreshToken?: string }>('/users/me/password', {
      currentPassword,
      newPassword,
      ...mobileFields,
    });
    return data;
  },
};

export const profileApi = {
  get: async () => {
    const { data } = await api.get<{ user: UserDTO }>('/users/me');
    return data.user;
  },
  updateProfile: async (payload: { name?: string; phone?: string | null; bio?: string | null }) => {
    const { data } = await api.patch<{ user: UserDTO }>('/users/me/profile', payload);
    return data.user;
  },
  updatePreferences: async (
    payload: Partial<Omit<UserPreferences, 'notifications'>> & {
      notifications?: Partial<UserPreferences['notifications']>;
    },
  ) => {
    const { data } = await api.patch<{ user: AuthUser; preferences: UserPreferences }>('/users/me/preferences', payload);
    return data;
  },
  updatePassword: async (currentPassword: string, newPassword: string) => {
    const mobileFields = isNativeMobile()
      ? { clientPlatform: 'mobile', deviceName: getMobileDeviceName() }
      : {};
    const { data } = await api.patch<{ accessToken: string; refreshToken?: string }>('/users/me/password', {
      currentPassword,
      newPassword,
      ...mobileFields,
    });
    return data;
  },
  uploadAvatar: async (file: File) => {
    const formData = new FormData();
    formData.append('avatar', file);
    const { data } = await api.post<{ user: UserDTO; avatarUrl: string }>('/users/me/avatar', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return data;
  },
  deleteAvatar: async () => {
    const { data } = await api.delete<{ user: UserDTO }>('/users/me/avatar');
    return data.user;
  },
};

export const workspaceApi = {
  getSettings: async () => {
    const { data } = await api.get<{ workspace: WorkspaceSettingsDTO }>('/workspace/settings');
    return data.workspace;
  },
  updateSettings: async (payload: { workspaceName?: string; departments?: string[] }) => {
    const { data } = await api.patch<{ workspace: WorkspaceSettingsDTO }>('/workspace/settings', payload);
    return data.workspace;
  },
  uploadLogo: async (file: File) => {
    const formData = new FormData();
    formData.append('logo', file);
    const { data } = await api.post<{ workspace: WorkspaceSettingsDTO; logoUrl: string }>('/workspace/logo', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return data;
  },
  deleteLogo: async () => {
    const { data } = await api.delete<{ workspace: WorkspaceSettingsDTO }>('/workspace/logo');
    return data.workspace;
  },
  getSmtp: async () => {
    const { data } = await api.get<{ smtp: SmtpSettingsDTO }>('/workspace/smtp');
    return data.smtp;
  },
  saveSmtp: async (payload: {
    enabled: boolean;
    host: string;
    port: number;
    secure: boolean;
    username: string;
    password?: string;
    fromName: string;
    fromEmail: string;
  }) => {
    const { data } = await api.put<{ smtp: SmtpSettingsDTO }>('/workspace/smtp', payload);
    return data.smtp;
  },
  testSmtp: async (testEmail: string) => {
    const { data } = await api.post<{ ok: boolean; message: string; messageId?: string }>('/workspace/smtp/test', {
      testEmail,
    });
    return data;
  },
  getDailySettings: async () => {
    const { data } = await api.get<{ settings: DailyUpdateSettingsDTO }>('/workspace/daily-updates-settings');
    return data.settings;
  },
  saveDailySettings: async (payload: {
    dailyReminderEnabled?: boolean;
    dailyReminderTime?: string;
    dailyReminderTimezone?: string;
    dailyReminderDays?: number[];
    dailyReminderTitle?: string;
    dailyReminderBody?: string;
    dailyAutoDeleteEnabled?: boolean;
    dailyRetentionDays?: number;
    firebaseServiceAccountJson?: string | null;
  }) => {
    const { data } = await api.put<{ settings: DailyUpdateSettingsDTO }>('/workspace/daily-updates-settings', payload);
    return data.settings;
  },
  testPush: async () => {
    const { data } = await api.post<{ ok: boolean; message: string; sent: number; failed: number; deviceCount: number }>(
      '/workspace/push/test',
    );
    return data;
  },
};

export const notificationsApi = {
  list: async (params?: { limit?: number; unreadOnly?: boolean }) => {
    const { data } = await api.get<{ unreadCount: number; notifications: PersistedNotificationDTO[] }>('/notifications', {
      params: params
        ? {
            ...(params.limit ? { limit: params.limit } : {}),
            ...(params.unreadOnly ? { unreadOnly: 'true' } : {}),
          }
        : undefined,
    });
    return data;
  },
  markRead: async (id: number) => {
    const { data } = await api.patch<{ notification: PersistedNotificationDTO }>(`/notifications/${id}/read`);
    return data.notification;
  },
  markAllRead: async () => {
    const { data } = await api.post<{ updatedCount: number }>('/notifications/read-all');
    return data;
  },
  registerDevice: async (payload: { token: string; platform?: DevicePlatform; deviceName?: string }) => {
    const { data } = await api.post('/notifications/devices/register', payload);
    return data;
  },
  unregisterDevice: async (token: string) => {
    await api.delete('/notifications/devices/unregister', { data: { token } });
  },
};

export const dailyUpdatesApi = {
  getMy: async () => {
    const { data } = await api.get<DailyUpdateMyResponse>('/daily-updates/my');
    return data;
  },
  getStatus: async () => {
    const { data } = await api.get<DailyUpdateStatusResponse>('/daily-updates/status');
    return data;
  },
  submit: async (message: string) => {
    const { data } = await api.post<{ update: DailyUpdateDTO; workDate: string }>('/daily-updates', { message });
    return data;
  },
  getAdminInbox: async () => {
    const { data } = await api.get<DailyUpdateInboxResponse>('/daily-updates/admin/inbox');
    return data;
  },
  getAdminThread: async (userId: number) => {
    const { data } = await api.get<DailyUpdateThreadResponse>(`/daily-updates/admin/thread/${userId}`);
    return data;
  },
  adminReply: async (userId: number, message: string) => {
    const { data } = await api.post<{ update: DailyUpdateDTO }>(`/daily-updates/admin/reply/${userId}`, { message });
    return data.update;
  },
  adminNudge: async (userId: number) => {
    const { data } = await api.post<{ ok: boolean; message: string; pushSent: number }>(`/daily-updates/admin/nudge/${userId}`);
    return data;
  },
  adminCleanup: async () => {
    const { data } = await api.delete<{ ok: boolean; deletedCount: number; retentionDays: number }>('/daily-updates/admin/cleanup');
    return data;
  },
};

export const workLogsApi = {
  list: async (params?: { from?: string; to?: string; userId?: number; projectId?: number }) => {
    const { data } = await api.get<WorkLogListResponse>('/work-logs', { params });
    return data;
  },
  create: async (payload: WorkLogWritePayload) => {
    const { data } = await api.post<{ entry: WorkLogEntryDTO }>('/work-logs', payload);
    return data.entry;
  },
  update: async (id: number, payload: WorkLogWritePayload) => {
    const { data } = await api.patch<{ entry: WorkLogEntryDTO }>(`/work-logs/${id}`, payload);
    return data.entry;
  },
  remove: async (id: number) => {
    await api.delete(`/work-logs/${id}`);
  },
};

export const dashboardApi = {
  get: async () => {
    const { data } = await api.get<DashboardResponse>('/dashboard');
    return data;
  },
  getNotifications: async () => {
    const { data } = await api.get<{ notifications: NotificationDTO[] }>('/dashboard/notifications');
    return data.notifications;
  },
  search: async (q: string) => {
    const { data } = await api.get<GlobalSearchResponse>('/dashboard/search', { params: { q } });
    return data;
  },
};

export const usersApi = {
  list: async () => {
    const { data } = await api.get<{ users: UserDTO[] }>('/users');
    return data.users;
  },
  create: async (payload: {
    name: string;
    email: string;
    password: string;
    role: Role;
    department?: string | null;
    designation?: string | null;
    avatarColor?: string;
    monthlySalary?: number | null;
    salaryCurrency?: SupportedCurrency;
    sendWelcomeEmail?: boolean;
  }) => {
    const { data } = await api.post<{ user: UserDTO }>('/users', payload);
    return data.user;
  },
  update: async (
    id: number,
    payload: {
      name?: string;
      email?: string;
      password?: string;
      role?: Role;
      department?: string | null;
      designation?: string | null;
      avatarColor?: string;
      monthlySalary?: number | null;
      salaryCurrency?: SupportedCurrency;
      isActive?: boolean;
    },
  ) => {
    const { data } = await api.patch<{ user: UserDTO }>(`/users/${id}`, payload);
    return data.user;
  },
  delete: async (id: number, transferToUserId?: number) => {
    await api.delete(`/users/${id}`, { params: transferToUserId ? { transferToUserId } : undefined });
  },
};

export const departmentsApi = {
  list: async () => {
    const { data } = await api.get<{ departments: DepartmentDTO[] }>('/departments');
    return data.departments;
  },
  create: async (name: string) => {
    const { data } = await api.post('/departments', { name });
    return data;
  },
  rename: async (id: number, name: string) => {
    const { data } = await api.patch(`/departments/${id}`, { name });
    return data;
  },
  delete: async (id: number) => {
    await api.delete(`/departments/${id}`);
  },
  createDesignation: async (departmentId: number, name: string) => {
    const { data } = await api.post(`/departments/${departmentId}/designations`, { name });
    return data;
  },
  renameDesignation: async (id: number, name: string) => {
    const { data } = await api.patch(`/departments/designations/${id}`, { name });
    return data;
  },
  deleteDesignation: async (id: number) => {
    await api.delete(`/departments/designations/${id}`);
  },
};

export const boardsApi = {
  getAll: async () => {
    const { data } = await api.get<{ members: UserDTO[]; tasks: TaskView[] }>('/boards');
    return data;
  },
  get: async (userId: number) => {
    const { data } = await api.get<{ boardOwner: UserDTO; tasks: TaskView[] }>(`/boards/${userId}`);
    return data;
  },
};

export const projectsApi = {
  list: async () => {
    const { data } = await api.get<{ projects: ProjectListItem[] }>('/projects');
    return data.projects;
  },
  get: async (id: number) => {
    const { data } = await api.get<{ project: ProjectDetail }>(`/projects/${id}`);
    return data.project;
  },
  getTasks: async (id: number) => {
    const { data } = await api.get<{ tasks: TaskView[] }>(`/projects/${id}/tasks`);
    return data.tasks;
  },
  create: async (payload: { name: string; description?: string | null; status?: ProjectStatus; memberIds?: number[] }) => {
    const { data } = await api.post<{ project: ProjectDetail }>('/projects', payload);
    return data.project;
  },
  update: async (id: number, payload: { name?: string; description?: string | null; status?: ProjectStatus }) => {
    const { data } = await api.patch<{ project: ProjectDetail }>(`/projects/${id}`, payload);
    return data.project;
  },
  delete: async (id: number) => {
    await api.delete(`/projects/${id}`);
  },
  addMember: async (projectId: number, userId: number, role: ProjectMemberRole = 'MEMBER') => {
    const { data } = await api.post<{ project: ProjectDetail }>(`/projects/${projectId}/members`, { userId, role });
    return data.project;
  },
  updateMemberRole: async (projectId: number, userId: number, role: ProjectMemberRole) => {
    const { data } = await api.patch<{ project: ProjectDetail }>(`/projects/${projectId}/members/${userId}`, { role });
    return data.project;
  },
  removeMember: async (projectId: number, userId: number) => {
    await api.delete(`/projects/${projectId}/members/${userId}`);
  },
  getHours: async (projectId: number) => {
    const { data } = await api.get<ProjectHoursSummaryDTO>(`/projects/${projectId}/hours`);
    return data;
  },
  listSheets: async (projectId: number) => {
    const { data } = await api.get<{ sheets: ProjectSheetDTO[] }>(`/projects/${projectId}/sheets`);
    return data.sheets;
  },
  getSheet: async (projectId: number, sheetId: number) => {
    const { data } = await api.get<{ sheet: ProjectSheetDTO }>(`/projects/${projectId}/sheets/${sheetId}`);
    return data.sheet;
  },
  createSheet: async (
    projectId: number,
    payload: { title?: string; icon?: string; content?: string; isPinned?: boolean; parentId?: number | null },
  ) => {
    const { data } = await api.post<{ sheet: ProjectSheetDTO }>(`/projects/${projectId}/sheets`, payload);
    return data.sheet;
  },
  updateSheet: async (
    projectId: number,
    sheetId: number,
    payload: {
      title?: string;
      icon?: string;
      content?: string;
      isPinned?: boolean;
      parentId?: number | null;
      expectedUpdatedAt?: string;
      expectedVersion?: number;
      force?: boolean;
    },
  ) => {
    const { data } = await api.patch<{ sheet: ProjectSheetDTO }>(`/projects/${projectId}/sheets/${sheetId}`, payload);
    return data.sheet;
  },
  deleteSheet: async (projectId: number, sheetId: number) => {
    await api.delete(`/projects/${projectId}/sheets/${sheetId}`);
  },
  uploadSheetImage: async (projectId: number, file: File) => {
    const formData = new FormData();
    formData.append('image', file);
    const { data } = await api.post<{ imageUrl: string; fileName: string }>(
      `/projects/${projectId}/sheets/upload-image`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } },
    );
    return data.imageUrl;
  },
  listSheetRevisions: async (projectId: number, sheetId: number) => {
    const { data } = await api.get<{ revisions: ProjectSheetRevisionDTO[] }>(
      `/projects/${projectId}/sheets/${sheetId}/revisions`,
    );
    return data.revisions;
  },
  restoreSheetRevision: async (projectId: number, sheetId: number, revisionId: number) => {
    const { data } = await api.post<{ sheet: ProjectSheetDTO }>(
      `/projects/${projectId}/sheets/${sheetId}/revisions/${revisionId}/restore`,
    );
    return data.sheet;
  },
  listSheetComments: async (projectId: number, sheetId: number) => {
    const { data } = await api.get<{ comments: ProjectSheetCommentDTO[] }>(
      `/projects/${projectId}/sheets/${sheetId}/comments`,
    );
    return data.comments;
  },
  addSheetComment: async (projectId: number, sheetId: number, content: string) => {
    const { data } = await api.post<{ comment: ProjectSheetCommentDTO }>(
      `/projects/${projectId}/sheets/${sheetId}/comments`,
      { content },
    );
    return data.comment;
  },
  deleteSheetComment: async (projectId: number, sheetId: number, commentId: number) => {
    await api.delete(`/projects/${projectId}/sheets/${sheetId}/comments/${commentId}`);
  },
  getFinance: async (projectId: number, params?: { month?: string | null; payrollMonth?: string | null }) => {
    const { data } = await api.get<ProjectFinanceOverviewDTO>(`/projects/${projectId}/finance`, {
      params: {
        ...(params?.month ? { month: params.month } : {}),
        ...(params?.payrollMonth ? { payrollMonth: params.payrollMonth } : {}),
      },
    });
    return data;
  },
  updateFinanceSettings: async (projectId: number, payload: { currency?: SupportedCurrency; budget?: number | null }) => {
    const { data } = await api.patch<{ currency: string; budget: number | null }>(`/projects/${projectId}/finance/settings`, payload);
    return data;
  },
  createFinanceEntry: async (
    projectId: number,
    payload: {
      type: FinanceEntryType;
      title: string;
      category: string;
      amount: number;
      entryDate: string;
      status?: FinanceEntryStatus;
      paymentMethod?: PaymentMethod;
      reference?: string | null;
      notes?: string | null;
    },
  ) => {
    const { data } = await api.post<{ entry: ProjectFinanceEntryDTO }>(`/projects/${projectId}/finance/entries`, payload);
    return data.entry;
  },
  updateFinanceEntry: async (
    projectId: number,
    entryId: number,
    payload: Partial<{
      type: FinanceEntryType;
      title: string;
      category: string;
      amount: number;
      entryDate: string;
      status: FinanceEntryStatus;
      paymentMethod: PaymentMethod;
      reference: string | null;
      notes: string | null;
    }>,
  ) => {
    const { data } = await api.patch<{ entry: ProjectFinanceEntryDTO }>(
      `/projects/${projectId}/finance/entries/${entryId}`,
      payload,
    );
    return data.entry;
  },
  deleteFinanceEntry: async (projectId: number, entryId: number) => {
    await api.delete(`/projects/${projectId}/finance/entries/${entryId}`);
  },
  createSalaryEntry: async (
    projectId: number,
    payload: {
      payMonth: string;
      userId?: number | null;
      payeeName: string;
      payeeRole?: string | null;
      baseSalary: number;
      bonus?: number;
      allowance?: number;
      deductions?: number;
      status?: SalaryStatus;
      paymentMethod?: PaymentMethod;
      reference?: string | null;
      notes?: string | null;
    },
  ) => {
    const { data } = await api.post<{ salary: ProjectSalaryEntryDTO }>(`/projects/${projectId}/finance/salaries`, payload);
    return data.salary;
  },
  generateSalarySheet: async (projectId: number, payload: { payMonth: string; copyFromMonth?: string }) => {
    const { data } = await api.post<{ createdCount: number }>(`/projects/${projectId}/finance/salaries/generate`, payload);
    return data;
  },
  updateSalaryEntry: async (
    projectId: number,
    salaryId: number,
    payload: Partial<{
      payMonth: string;
      userId: number | null;
      payeeName: string;
      payeeRole: string | null;
      baseSalary: number;
      bonus: number;
      allowance: number;
      deductions: number;
      status: SalaryStatus;
      paymentMethod: PaymentMethod;
      reference: string | null;
      notes: string | null;
    }>,
  ) => {
    const { data } = await api.patch<{ salary: ProjectSalaryEntryDTO }>(
      `/projects/${projectId}/finance/salaries/${salaryId}`,
      payload,
    );
    return data.salary;
  },
  deleteSalaryEntry: async (projectId: number, salaryId: number) => {
    await api.delete(`/projects/${projectId}/finance/salaries/${salaryId}`);
  },
  createSalaryAdvance: async (
    projectId: number,
    payload: {
      userId?: number | null;
      payeeName: string;
      payMonth: string;
      advanceDate: string;
      amount: number;
      paymentMethod?: PaymentMethod;
      reference?: string | null;
      reason?: string | null;
    },
  ) => {
    const { data } = await api.post<{ advance: ProjectSalaryAdvanceDTO }>(
      `/projects/${projectId}/finance/advances`,
      payload,
    );
    return data.advance;
  },
  updateSalaryAdvance: async (
    projectId: number,
    advanceId: number,
    payload: Partial<{
      userId: number | null;
      payeeName: string;
      payMonth: string;
      advanceDate: string;
      amount: number;
      paymentMethod: PaymentMethod;
      reference: string | null;
      reason: string | null;
      status: SalaryAdvanceStatus;
    }>,
  ) => {
    const { data } = await api.patch<{ advance: ProjectSalaryAdvanceDTO }>(
      `/projects/${projectId}/finance/advances/${advanceId}`,
      payload,
    );
    return data.advance;
  },
  deleteSalaryAdvance: async (projectId: number, advanceId: number) => {
    await api.delete(`/projects/${projectId}/finance/advances/${advanceId}`);
  },
  updateMemberSalary: async (
    projectId: number,
    userId: number,
    payload: { monthlySalary: number | null; salaryCurrency?: SupportedCurrency },
  ) => {
    const { data } = await api.patch<{ userId: number; monthlySalary: number | null; salaryCurrency: string }>(
      `/projects/${projectId}/finance/member-salary/${userId}`,
      payload,
    );
    return data;
  },
};

export const tasksApi = {
  get: async (id: number) => {
    const { data } = await api.get<{
      task: TaskView;
      comments: CommentDTO[];
      subtasks?: TaskSubtaskDTO[];
      dependencies?: TaskDependencyDTO[];
    }>(`/tasks/${id}`);
    return data;
  },
  create: async (payload: {
    title: string;
    description?: string | null;
    status?: TaskStatus;
    priority?: TaskPriority;
    dueDate?: string | null;
    assignedToId: number;
    projectId?: number | null;
  }) => {
    const { data } = await api.post<{ task: TaskView }>('/tasks', payload);
    return data.task;
  },
  bulkCreate: async (payload: {
    title: string;
    description?: string | null;
    status?: TaskStatus;
    priority?: TaskPriority;
    dueDate?: string | null;
    assigneeIds: number[];
    projectId?: number | null;
  }) => {
    const { data } = await api.post<{ tasks: TaskView[] }>('/tasks/bulk', payload);
    return data.tasks;
  },
  update: async (
    id: number,
    payload: {
      title?: string;
      description?: string | null;
      status?: TaskStatus;
      priority?: TaskPriority;
      dueDate?: string | null;
      assignedToId?: number;
      projectId?: number | null;
    },
  ) => {
    const { data } = await api.put<{ task: TaskView }>(`/tasks/${id}`, payload);
    return data.task;
  },
  updateStatus: async (id: number, status: TaskStatus) => {
    const { data } = await api.patch<{ task: TaskView }>(`/tasks/${id}/status`, { status });
    return data.task;
  },
  move: async (id: number, payload: { status: TaskStatus; prevTaskId?: number | null; nextTaskId?: number | null }) => {
    const { data } = await api.patch<{ task: TaskView }>(`/tasks/${id}/move`, payload);
    return data.task;
  },
  delete: async (id: number) => {
    await api.delete(`/tasks/${id}`);
  },
  addComment: async (taskId: number, content: string) => {
    const { data } = await api.post<{ comment: CommentDTO }>(`/tasks/${taskId}/comments`, { content });
    return data.comment;
  },
  deleteComment: async (taskId: number, commentId: number) => {
    await api.delete(`/tasks/${taskId}/comments/${commentId}`);
  },
  uploadAttachments: async (taskId: number, files: File[]) => {
    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file);
    }
    const { data } = await api.post<{ attachments: TaskAttachmentDTO[] }>(`/tasks/${taskId}/attachments`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return data.attachments;
  },
  deleteAttachment: async (taskId: number, attachmentId: number) => {
    await api.delete(`/tasks/${taskId}/attachments/${attachmentId}`);
  },
  addSubtask: async (taskId: number, title: string) => {
    const { data } = await api.post<{ subtask: TaskSubtaskDTO }>(`/tasks/${taskId}/subtasks`, { title });
    return data.subtask;
  },
  updateSubtask: async (taskId: number, subtaskId: number, payload: { title?: string; isDone?: boolean }) => {
    const { data } = await api.patch<{ subtask: TaskSubtaskDTO }>(`/tasks/${taskId}/subtasks/${subtaskId}`, payload);
    return data.subtask;
  },
  deleteSubtask: async (taskId: number, subtaskId: number) => {
    await api.delete(`/tasks/${taskId}/subtasks/${subtaskId}`);
  },
  addDependency: async (taskId: number, dependsOnId: number) => {
    const { data } = await api.post<{ dependency: TaskDependencyDTO }>(`/tasks/${taskId}/dependencies`, { dependsOnId });
    return data.dependency;
  },
  removeDependency: async (taskId: number, dependsOnId: number) => {
    await api.delete(`/tasks/${taskId}/dependencies/${dependsOnId}`);
  },
  setLabels: async (taskId: number, labelIds: number[]) => {
    const { data } = await api.put<{ task: TaskView }>(`/tasks/${taskId}/labels`, { labelIds });
    return data.task;
  },
};

export const labelsApi = {
  list: async (projectId?: number) => {
    const { data } = await api.get<{ labels: TaskLabelDTO[] }>('/labels', {
      params: projectId ? { projectId } : undefined,
    });
    return data.labels;
  },
  create: async (payload: { name: string; color: string; projectId?: number | null }) => {
    const { data } = await api.post<{ label: TaskLabelDTO }>('/labels', payload);
    return data.label;
  },
  delete: async (id: number) => {
    await api.delete(`/labels/${id}`);
  },
};

export const adminApi = {
  getSystem: async () => {
    const { data } = await api.get<SystemHealthResponse>('/admin/system');
    return data;
  },
  getSettings: async () => {
    const { data } = await api.get<{ settings: SystemSettings }>('/admin/settings');
    return data.settings;
  },
  updateSettings: async (payload: Partial<SystemSettings>) => {
    const { data } = await api.patch<{ settings: SystemSettings }>('/admin/settings', payload);
    return data.settings;
  },
  flushCache: async () => {
    const { data } = await api.post<{ flushedKeys: number }>('/admin/cache/flush');
    return data;
  },
};

export const secretSpaceApi = {
  unlock: async (password: string) => {
    const { data } = await api.post<{ vaultToken: string; expiresAt: string }>('/secret-space/unlock', { password });
    return data;
  },
  list: async (vaultToken: string) => {
    const { data } = await api.get<{ items: SecretItemDTO[] }>('/secret-space', {
      headers: { 'X-Vault-Token': vaultToken },
    });
    return data.items;
  },
  reveal: async (id: number, vaultToken: string) => {
    const { data } = await api.get<SecretRevealResponse>(`/secret-space/${id}/reveal`, {
      headers: { 'X-Vault-Token': vaultToken },
    });
    return data;
  },
  create: async (
    payload: {
      title: string;
      category: SecretCategory;
      url?: string | null;
      username?: string | null;
      secret: string;
      notes?: string | null;
    },
    vaultToken: string,
  ) => {
    const { data } = await api.post<{ item: SecretItemDTO }>('/secret-space', payload, {
      headers: { 'X-Vault-Token': vaultToken },
    });
    return data.item;
  },
  update: async (
    id: number,
    payload: {
      title?: string;
      category?: SecretCategory;
      url?: string | null;
      username?: string | null;
      secret?: string;
      notes?: string | null;
    },
    vaultToken: string,
  ) => {
    const { data } = await api.put<{ item: SecretItemDTO }>(`/secret-space/${id}`, payload, {
      headers: { 'X-Vault-Token': vaultToken },
    });
    return data.item;
  },
  delete: async (id: number, vaultToken: string) => {
    await api.delete(`/secret-space/${id}`, {
      headers: { 'X-Vault-Token': vaultToken },
    });
  },
};
