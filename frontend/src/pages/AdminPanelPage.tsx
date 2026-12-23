import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Building2,
  Check,
  Database,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Server,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react';
import { adminApi, departmentsApi, projectsApi, tasksApi, usersApi } from '../api/client';
import { useAuthStore } from '../store/auth.store';
import { useUIStore } from '../store/ui.store';
import { getErrorMessage } from '../lib/api';
import { Avatar } from '../components/ui/Avatar';
import { Modal } from '../components/ui/Modal';
import { PasswordInput } from '../components/ui/PasswordInput';
import { AppDropdown, AssigneePopup } from '../components/ui/Popups';
import { PRIORITY_META, STATUS_META, TASK_STATUSES } from '../lib/format';
import { CURRENCY_META, SUPPORTED_CURRENCIES, formatMoney } from '../components/projects/financeHelpers';
import type { Role, SupportedCurrency, TaskPriority, TaskStatus, UserDTO } from '../types';

type AdminTab = 'users' | 'departments' | 'bulk' | 'system';

const AVATAR_PALETTE = ['#4f46e5', '#0891b2', '#059669', '#d97706', '#dc2626', '#db2777', '#7c3aed', '#2563eb'];

export function AdminPanelPage() {
  const [tab, setTab] = useState<AdminTab>('users');

  const tabs: Array<{ id: AdminTab; label: string; icon: typeof Users }> = [
    { id: 'users', label: 'Users & Roles', icon: Users },
    { id: 'departments', label: 'Departments', icon: Building2 },
    { id: 'bulk', label: 'Bulk Assignment', icon: Send },
    { id: 'system', label: 'System Health & Policy', icon: Activity },
  ];

  return (
    <div className="space-y-5">
      <div className="glass-panel flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-amber-500" />
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">Admin Panel</h1>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Manage team accounts, departments, bulk assignments, permissions, and infrastructure health.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-white/60 dark:border-white/10">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                active
                  ? 'border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'users' && <UsersTab />}
      {tab === 'departments' && <DepartmentsTab />}
      {tab === 'bulk' && <BulkAssignTab />}
      {tab === 'system' && <SystemHealthTab />}
    </div>
  );
}

/* ============================================================================
 * 1. USERS & ROLES TAB
 * ========================================================================== */
function UsersTab() {
  const currentUser = useAuthStore((s) => s.user);
  const pushToast = useUIStore((s) => s.pushToast);
  const queryClient = useQueryClient();

  const { data: users = [], isLoading } = useQuery({ queryKey: ['users'], queryFn: usersApi.list });
  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: departmentsApi.list });

  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserDTO | null>(null);
  const [deletingUser, setDeletingUser] = useState<UserDTO | null>(null);
  const [transferToId, setTransferToId] = useState<number | null>(null);

  // Form state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('USER');
  const [department, setDepartment] = useState('');
  const [designation, setDesignation] = useState('');
  const [avatarColor, setAvatarColor] = useState(AVATAR_PALETTE[0]);
  const [monthlySalary, setMonthlySalary] = useState('');
  const [salaryCurrency, setSalaryCurrency] = useState<SupportedCurrency>('BDT');
  const [sendWelcomeEmail, setSendWelcomeEmail] = useState(false);

  const selectedDeptObj = departments.find((d) => d.name === department);

  const openCreate = () => {
    setEditingUser(null);
    setName('');
    setEmail('');
    setPassword('');
    setRole('USER');
    setDepartment(departments[0]?.name ?? '');
    setDesignation('');
    setAvatarColor(AVATAR_PALETTE[users.length % AVATAR_PALETTE.length]);
    setMonthlySalary('');
    setSalaryCurrency('BDT');
    setSendWelcomeEmail(false);
    setModalOpen(true);
  };

  const openEdit = (u: UserDTO) => {
    setEditingUser(u);
    setName(u.name);
    setEmail(u.email);
    setPassword('');
    setRole(u.role);
    setDepartment(u.department ?? '');
    setDesignation(u.designation ?? '');
    setAvatarColor(u.avatarColor);
    setMonthlySalary(u.monthlySalary !== null && u.monthlySalary !== undefined ? String(u.monthlySalary) : '');
    setSalaryCurrency((u.salaryCurrency as SupportedCurrency) || 'BDT');
    setModalOpen(true);
  };

  const refreshUsers = () => {
    void queryClient.invalidateQueries({ queryKey: ['users'] });
    void queryClient.invalidateQueries({ queryKey: ['departments'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const createMutation = useMutation({
    mutationFn: usersApi.create,
    onSuccess: (u) => {
      refreshUsers();
      setModalOpen(false);
      pushToast('success', `User "${u.name}" created with their dedicated board`);
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to create user')),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: Parameters<typeof usersApi.update>[1] }) =>
      usersApi.update(id, payload),
    onSuccess: (u) => {
      refreshUsers();
      setModalOpen(false);
      pushToast('success', `Updated "${u.name}"`);
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to update user')),
  });

  const deleteMutation = useMutation({
    mutationFn: ({ id, transfer }: { id: number; transfer?: number }) => usersApi.delete(id, transfer),
    onSuccess: () => {
      refreshUsers();
      setDeletingUser(null);
      setTransferToId(null);
      pushToast('success', 'User deleted');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to delete user')),
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsedSalary = monthlySalary.trim() === '' ? null : Number(monthlySalary);
    if (editingUser) {
      updateMutation.mutate({
        id: editingUser.id,
        payload: {
          name: name.trim(),
          email: email.trim(),
          ...(password ? { password } : {}),
          role,
          department: department.trim() || null,
          designation: designation.trim() || null,
          avatarColor,
          monthlySalary: parsedSalary,
          salaryCurrency,
        },
      });
    } else {
      createMutation.mutate({
        name: name.trim(),
        email: email.trim(),
        password,
        role,
        department: department.trim() || null,
        designation: designation.trim() || null,
        avatarColor,
        monthlySalary: parsedSalary,
        salaryCurrency,
        sendWelcomeEmail,
      });
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) =>
      `${u.name} ${u.email} ${u.department ?? ''} ${u.designation ?? ''} ${u.role}`.toLowerCase().includes(q),
    );
  }, [users, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search users by name, email, department..."
            className="h-9 w-64 rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none sm:w-80 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-500"
        >
          <UserPlus className="h-3.5 w-3.5" />
          Add User
        </button>
      </div>

      <div className="glass-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200/60 text-left text-xs dark:divide-white/10">
            <thead className="bg-white/40 text-[11px] tracking-wider text-slate-500 uppercase dark:bg-slate-950/30 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Member</th>
                <th className="px-4 py-3">Department</th>
                <th className="px-4 py-3">Designation</th>
                <th className="px-4 py-3">Monthly Salary</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    Loading users...
                  </td>
                </tr>
              ) : (
                filtered.map((u) => {
                  const isSelf = u.id === currentUser?.id;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <Avatar name={u.name} color={u.avatarColor} avatarUrl={u.avatarUrl} size="sm" />
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {u.name}
                              {isSelf && <span className="ml-1 text-[10px] font-normal text-indigo-500">(you)</span>}
                            </p>
                            <p className="text-[11px] text-slate-500">{u.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{u.department || '—'}</td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{u.designation || '—'}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-semibold text-slate-800 dark:text-slate-200">
                        {u.monthlySalary !== null && u.monthlySalary !== undefined
                          ? formatMoney(u.monthlySalary, u.salaryCurrency || 'BDT')
                          : <span className="font-normal text-slate-400">Not set</span>}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            u.role === 'ADMIN'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            u.isActive
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${u.isActive ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                          {u.isActive ? 'Active' : 'Deactivated'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(u)}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
                            title="Edit user"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          {!isSelf && (
                            <>
                              <button
                                type="button"
                                onClick={() => updateMutation.mutate({ id: u.id, payload: { isActive: !u.isActive } })}
                                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-amber-600 dark:hover:bg-slate-800 dark:hover:text-amber-400"
                                title={u.isActive ? 'Deactivate account' : 'Reactivate account'}
                              >
                                {u.isActive ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDeletingUser(u);
                                  setTransferToId(null);
                                }}
                                className="rounded-md p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                                title="Delete user"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit User Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingUser ? `Edit User — ${editingUser.name}` : 'Add Team Member'}
        subtitle={
          editingUser
            ? 'Leave password empty to keep the existing password.'
            : 'A dedicated User Board is automatically created for every new user.'
        }
        size="md"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Full Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Alex Rivera"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Email *</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="alex@company.com"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Password {editingUser ? '(Optional reset)' : '*'}
              </label>
              <PasswordInput
                required={!editingUser}
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 8 chars, letters + numbers"
                toggleLabel="user password"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Role</label>
              <AppDropdown
                value={role}
                disabled={editingUser?.id === currentUser?.id}
                options={[
                  { value: 'USER' as Role, label: 'User (Standard)' },
                  { value: 'ADMIN' as Role, label: 'Admin (Full access)' },
                ]}
                onChange={setRole}
                className="w-full"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Department</label>
              <input
                type="text"
                list="dept-options"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="e.g. Creative"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <datalist id="dept-options">
                {departments.map((d) => (
                  <option key={d.id} value={d.name} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Designation</label>
              <input
                type="text"
                list="desig-options"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                placeholder="e.g. Video Editor"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <datalist id="desig-options">
                {(selectedDeptObj?.designations ?? []).map((ds) => (
                  <option key={ds.id} value={ds.name} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Default Monthly Salary
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={monthlySalary}
                onChange={(e) => setMonthlySalary(e.target.value)}
                placeholder="e.g. 50000"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Salary Currency
              </label>
              <select
                value={salaryCurrency}
                onChange={(e) => setSalaryCurrency(e.target.value as SupportedCurrency)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {CURRENCY_META[c].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">Avatar Color</label>
            <div className="flex flex-wrap gap-2">
              {AVATAR_PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setAvatarColor(hex)}
                  style={{ backgroundColor: hex }}
                  className={`h-7 w-7 rounded-full transition ${avatarColor === hex ? 'ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-slate-900' : ''}`}
                  aria-label={`Select color ${hex}`}
                />
              ))}
            </div>
          </div>

          {!editingUser && (
            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
              <input
                type="checkbox"
                checked={sendWelcomeEmail}
                onChange={(e) => setSendWelcomeEmail(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span className="text-slate-700 dark:text-slate-300">
                Send welcome email with login credentials (requires SMTP enabled in Settings)
              </span>
            </label>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending || updateMutation.isPending}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {editingUser ? 'Save Changes' : 'Create User'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete User Modal (supports safe ownership transfer) */}
      <Modal
        open={Boolean(deletingUser)}
        onClose={() => setDeletingUser(null)}
        title={`Delete User — ${deletingUser?.name ?? ''}`}
        subtitle="If this user owns tasks or projects, select an active user to transfer ownership before deletion."
        size="sm"
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Transfer Tasks &amp; Projects To (Optional if user has none)
            </label>
            <AssigneePopup
              users={users.filter((u) => u.isActive && u.id !== deletingUser?.id)}
              value={transferToId}
              allowEmptyLabel="No transfer (only if user has no tasks/projects)"
              onChange={setTransferToId}
              className="w-full"
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setDeletingUser(null)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleteMutation.isPending}
              onClick={() =>
                deletingUser &&
                deleteMutation.mutate({
                  id: deletingUser.id,
                  transfer: transferToId ?? undefined,
                })
              }
              className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              {deleteMutation.isPending ? 'Deleting...' : 'Delete Permanently'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* ============================================================================
 * 2. DEPARTMENTS & DESIGNATIONS TAB
 * ========================================================================== */
function DepartmentsTab() {
  const pushToast = useUIStore((s) => s.pushToast);
  const queryClient = useQueryClient();
  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: departmentsApi.list });

  const [newDeptName, setNewDeptName] = useState('');
  const [newDesigByDept, setNewDesigByDept] = useState<Record<number, string>>({});

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['departments'] });
    void queryClient.invalidateQueries({ queryKey: ['users'] });
  };

  const createDept = useMutation({
    mutationFn: departmentsApi.create,
    onSuccess: () => {
      setNewDeptName('');
      refresh();
      pushToast('success', 'Department added');
    },
    onError: (err) => pushToast('error', getErrorMessage(err)),
  });

  const deleteDept = useMutation({
    mutationFn: departmentsApi.delete,
    onSuccess: () => {
      refresh();
      pushToast('success', 'Department removed');
    },
    onError: (err) => pushToast('error', getErrorMessage(err)),
  });

  const createDesig = useMutation({
    mutationFn: ({ departmentId, name }: { departmentId: number; name: string }) =>
      departmentsApi.createDesignation(departmentId, name),
    onSuccess: (_res, vars) => {
      setNewDesigByDept((prev) => ({ ...prev, [vars.departmentId]: '' }));
      refresh();
      pushToast('success', 'Designation added');
    },
    onError: (err) => pushToast('error', getErrorMessage(err)),
  });

  const deleteDesig = useMutation({
    mutationFn: departmentsApi.deleteDesignation,
    onSuccess: () => {
      refresh();
      pushToast('success', 'Designation removed');
    },
    onError: (err) => pushToast('error', getErrorMessage(err)),
  });

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (newDeptName.trim()) createDept.mutate(newDeptName.trim());
        }}
        className="glass-panel flex flex-wrap items-center gap-2 p-4"
      >
        <input
          type="text"
          value={newDeptName}
          onChange={(e) => setNewDeptName(e.target.value)}
          placeholder="New department name (e.g. Marketing, Operations)..."
          className="min-w-[240px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        />
        <button
          type="submit"
          disabled={createDept.isPending || !newDeptName.trim()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Department
        </button>
      </form>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {departments.map((dept) => (
          <div
            key={dept.id}
            className="glass-panel flex flex-col p-4"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{dept.name}</h3>
                <p className="text-[11px] text-slate-500">{dept.userCount} assigned member(s)</p>
              </div>
              <button
                type="button"
                onClick={() => deleteDept.mutate(dept.id)}
                className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                title="Delete department"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="my-3 flex-1 space-y-1.5">
              {dept.designations.length === 0 ? (
                <p className="text-xs text-slate-400">No designations yet.</p>
              ) : (
                dept.designations.map((ds) => (
                  <div
                    key={ds.id}
                    className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs dark:bg-slate-950/60"
                  >
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      {ds.name}
                      <span className="ml-1.5 text-[10px] text-slate-400">({ds.userCount})</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => deleteDesig.mutate(ds.id)}
                      className="text-slate-400 hover:text-rose-600"
                      title="Remove designation"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const val = (newDesigByDept[dept.id] ?? '').trim();
                if (val) createDesig.mutate({ departmentId: dept.id, name: val });
              }}
              className="flex gap-1.5 pt-2"
            >
              <input
                type="text"
                value={newDesigByDept[dept.id] ?? ''}
                onChange={(e) => setNewDesigByDept((prev) => ({ ...prev, [dept.id]: e.target.value }))}
                placeholder="Add designation..."
                className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="submit"
                className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 dark:bg-indigo-600 dark:hover:bg-indigo-500"
              >
                Add
              </button>
            </form>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ============================================================================
 * 3. BULK / GLOBAL TASK ASSIGNMENT TAB
 * ========================================================================== */
function BulkAssignTab() {
  const pushToast = useUIStore((s) => s.pushToast);
  const queryClient = useQueryClient();
  const { data: users = [] } = useQuery({ queryKey: ['users'], queryFn: usersApi.list });
  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: projectsApi.list });

  const activeUsers = users.filter((u) => u.isActive);
  const departments = [...new Set(activeUsers.map((u) => u.department).filter(Boolean))] as string[];

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('MEDIUM');
  const [status, setStatus] = useState<TaskStatus>('PENDING');
  const [dueDate, setDueDate] = useState('');
  const [projectId, setProjectId] = useState('');
  const [assigneeIds, setAssigneeIds] = useState<number[]>([]);

  const toggleUser = (id: number) => {
    setAssigneeIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectDepartment = (dept: string) => {
    const deptIds = activeUsers.filter((u) => u.department === dept).map((u) => u.id);
    setAssigneeIds((prev) => [...new Set([...prev, ...deptIds])]);
  };

  const mutation = useMutation({
    mutationFn: tasksApi.bulkCreate,
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      for (const t of created) {
        void queryClient.invalidateQueries({ queryKey: ['board', t.assignedToId] });
      }
      setTitle('');
      setDescription('');
      setAssigneeIds([]);
      pushToast('success', `Assigned task to ${created.length} team member(s)`);
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Bulk assignment failed')),
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || assigneeIds.length === 0) return;
    mutation.mutate({
      title: title.trim(),
      description: description.trim() || null,
      priority,
      status,
      dueDate: dueDate || null,
      projectId: projectId ? Number(projectId) : null,
      assigneeIds,
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="glass-panel grid grid-cols-1 gap-6 p-5 lg:grid-cols-2"
    >
      <div className="space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Task Template</h2>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Title *</label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Submit weekly sprint timesheet"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Description</label>
          <textarea
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Priority</label>
            <AppDropdown
              value={priority}
              options={(['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as TaskPriority[]).map((p) => ({
                value: p,
                label: PRIORITY_META[p].label,
                dotClass: PRIORITY_META[p].dot,
              }))}
              onChange={setPriority}
              className="w-full"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Initial Status</label>
            <AppDropdown
              value={status}
              options={TASK_STATUSES.map((st) => ({
                value: st,
                label: STATUS_META[st].label,
                dotClass: STATUS_META[st].dot,
              }))}
              onChange={setStatus}
              className="w-full"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Due Date</label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="glass-input h-9.5 w-full px-3 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Project Space</label>
            <AppDropdown
              value={projectId}
              options={[
                { value: '', label: 'No Project' },
                ...projects
                  .filter((p) => p.status !== 'ARCHIVED')
                  .map((p) => ({ value: String(p.id), label: p.name })),
              ]}
              onChange={setProjectId}
              className="w-full"
            />
          </div>
        </div>
      </div>

      <div className="flex flex-col space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Recipients ({assigneeIds.length} selected)
          </h2>
          <div className="flex gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => setAssigneeIds(activeUsers.map((u) => u.id))}
              className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Select All
            </button>
            <button
              type="button"
              onClick={() => setAssigneeIds([])}
              className="font-medium text-slate-500 hover:underline"
            >
              Clear
            </button>
          </div>
        </div>

        {departments.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {departments.map((dept) => (
              <button
                key={dept}
                type="button"
                onClick={() => selectDepartment(dept)}
                className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
              >
                + {dept}
              </button>
            ))}
          </div>
        )}

        <div className="max-h-72 flex-1 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-slate-800">
          {activeUsers.map((u) => {
            const checked = assigneeIds.includes(u.id);
            return (
              <button
                key={u.id}
                type="button"
                onClick={() => toggleUser(u.id)}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left transition ${
                  checked ? 'bg-indigo-50 dark:bg-indigo-950/60' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Avatar name={u.name} color={u.avatarColor} avatarUrl={u.avatarUrl} size="sm" />
                  <div>
                    <p className="text-xs font-medium text-slate-800 dark:text-slate-100">{u.name}</p>
                    <p className="text-[11px] text-slate-500">
                      {[u.department, u.designation].filter(Boolean).join(' · ') || u.email}
                    </p>
                  </div>
                </div>
                <span
                  className={`flex h-4 w-4 items-center justify-center rounded border ${
                    checked ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {checked && <Check className="h-3 w-3" />}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="submit"
          disabled={mutation.isPending || !title.trim() || assigneeIds.length === 0}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
          {mutation.isPending
            ? 'Assigning...'
            : `Assign to ${assigneeIds.length} User Board${assigneeIds.length === 1 ? '' : 's'}`}
        </button>
      </div>
    </form>
  );
}

/* ============================================================================
 * 4. SYSTEM HEALTH & POLICY TAB
 * ========================================================================== */
function SystemHealthTab() {
  const pushToast = useUIStore((s) => s.pushToast);
  const queryClient = useQueryClient();

  const systemQuery = useQuery({
    queryKey: ['admin-system'],
    queryFn: adminApi.getSystem,
    refetchInterval: 15_000,
  });

  const flushMutation = useMutation({
    mutationFn: adminApi.flushCache,
    onSuccess: ({ flushedKeys }) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-system'] });
      pushToast('success', `Cleared ${flushedKeys} cached Redis key(s)`);
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to flush Redis cache')),
  });

  const sys = systemQuery.data;

  return (
    <div className="space-y-5">
      {/* RBAC Policy Summary Card */}
      <div className="glass-panel p-5">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">Workspace RBAC Policy</h2>
        <div className="mt-2.5 grid grid-cols-1 gap-3 text-xs text-slate-600 sm:grid-cols-3 dark:text-slate-300">
          <div className="rounded-xl border border-white/60 bg-white/40 p-3 dark:border-white/10 dark:bg-white/[0.04]">
            <p className="font-semibold text-slate-900 dark:text-white">Inline Status Updates</p>
            <p className="mt-1 text-[11px] leading-4">
              Assigned member &amp; Admin can update status (`Pending`, `In Progress`, `In Review`, `Done`). Others see a read-only pill.
            </p>
          </div>
          <div className="rounded-xl border border-white/60 bg-white/40 p-3 dark:border-white/10 dark:bg-white/[0.04]">
            <p className="font-semibold text-slate-900 dark:text-white">Full Task Edits &amp; Drag Reassign</p>
            <p className="mt-1 text-[11px] leading-4">
              Strictly Admin-only (`PUT /api/tasks/:id`). Regular users cannot edit task fields or drag cards across member columns.
            </p>
          </div>
          <div className="rounded-xl border border-white/60 bg-white/40 p-3 dark:border-white/10 dark:bg-white/[0.04]">
            <p className="font-semibold text-slate-900 dark:text-white">Task Deletion &amp; Project Privacy</p>
            <p className="mt-1 text-[11px] leading-4">
              Only Admin or the Task Creator can delete tasks. Private Project Spaces are strictly isolated to members &amp; Admins.
            </p>
          </div>
        </div>
      </div>

      {/* Infrastructure Health Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="glass-panel p-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <Database className="h-4 w-4 text-indigo-500" />
              MySQL Database
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                sys?.mysql.ok
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
              }`}
            >
              {sys?.mysql.ok ? 'Connected' : 'Down'}
            </span>
          </div>
          <dl className="mt-4 space-y-2 text-xs">
            <div className="flex justify-between">
              <dt className="text-slate-500">Ping Latency</dt>
              <dd className="font-mono font-medium">{sys?.mysql.latencyMs != null ? `${sys.mysql.latencyMs} ms` : '—'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Users / Active</dt>
              <dd className="font-medium">
                {sys ? `${sys.totals.users} (${sys.totals.activeUsers} active)` : '—'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Projects / Tasks</dt>
              <dd className="font-medium">
                {sys ? `${sys.totals.projects} / ${sys.totals.tasks}` : '—'}
              </dd>
            </div>
          </dl>
        </div>

        <div className="glass-panel p-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <Layers className="h-4 w-4 text-rose-500" />
              Redis Cache
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                sys?.redis.ok
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              {sys?.redis.ok ? 'Connected' : 'Fallback Mode'}
            </span>
          </div>
          <dl className="mt-4 space-y-2 text-xs">
            <div className="flex justify-between">
              <dt className="text-slate-500">Latency / Version</dt>
              <dd className="font-mono font-medium">
                {sys?.redis.latencyMs != null ? `${sys.redis.latencyMs} ms` : '—'}
                {sys?.redis.version ? ` · v${sys.redis.version}` : ''}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Memory Used</dt>
              <dd className="font-medium">{sys?.redis.usedMemory ?? '—'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Cached Keys</dt>
              <dd className="font-mono font-medium">{sys?.redis.cachedKeys ?? '—'}</dd>
            </div>
          </dl>
          <button
            type="button"
            disabled={flushMutation.isPending || !sys?.redis.ok}
            onClick={() => flushMutation.mutate()}
            className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${flushMutation.isPending ? 'animate-spin' : ''}`} />
            Flush Cache Namespace
          </button>
        </div>

        <div className="glass-panel p-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <Server className="h-4 w-4 text-emerald-500" />
              API Runtime
            </span>
            <button
              type="button"
              onClick={() => void systemQuery.refetch()}
              className="text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Refresh
            </button>
          </div>
          <dl className="mt-4 space-y-2 text-xs">
            <div className="flex justify-between">
              <dt className="text-slate-500">Node.js</dt>
              <dd className="font-mono font-medium">{sys?.nodeVersion ?? '—'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">RSS Memory</dt>
              <dd className="font-mono font-medium">{sys ? `${sys.memoryUsageMb} MB` : '—'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Process Uptime</dt>
              <dd className="font-mono font-medium">
                {sys ? `${Math.floor(sys.uptimeSeconds / 60)}m ${sys.uptimeSeconds % 60}s` : '—'}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}
