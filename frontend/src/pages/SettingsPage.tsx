import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Bell,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  Database,
  Image as ImageIcon,
  LayoutGrid,
  Layers,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MessageSquareText,
  Monitor,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  Send,
  Shield,
  Sun,
  Table2,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { adminApi, authApi, profileApi, workspaceApi } from '../api/client';
import { useAuthStore } from '../store/auth.store';
import { useUIStore } from '../store/ui.store';
import { getErrorMessage, resolveMediaUrl } from '../lib/api';
import { IMAGE_ACCEPT, normalizeImageFile } from '../lib/images';
import { Avatar } from '../components/ui/Avatar';
import { PasswordInput } from '../components/ui/PasswordInput';
import { DailyUpdatesPushTab } from '../components/settings/DailyUpdatesPushTab';
import {
  cleanupNativePushOnLogout,
  sendTestLocalNotification,
  triggerManualPushRegistration,
  usePushStatusStore,
} from '../mobile/pushNotifications';
import {
  DEFAULT_USER_PREFERENCES,
  type DefaultViewPreference,
  type ThemePreference,
  type UserPreferences,
} from '../types';

type SettingsTab = 'profile' | 'security' | 'appearance' | 'notifications' | 'workspace' | 'smtp' | 'daily-push';

export function SettingsPage() {
  const user = useAuthStore((s) => s.user);
  const [activeTab, setActiveTab] = useState<SettingsTab>('profile');

  const navItems: Array<{ id: SettingsTab; label: string; desc: string; icon: typeof User; adminOnly?: boolean }> = [
    { id: 'profile', label: 'Profile', desc: 'Photo, name & bio', icon: User },
    { id: 'security', label: 'Security', desc: 'Password & session', icon: Lock },
    { id: 'appearance', label: 'Appearance', desc: 'Theme, view & density', icon: Palette },
    { id: 'notifications', label: 'Notifications', desc: 'Alerts & triggers', icon: Bell },
    { id: 'workspace', label: 'Workspace', desc: 'Branding, depts & cache', icon: Building2, adminOnly: true },
    { id: 'smtp', label: 'SMTP & Email', desc: 'Mail server & tests', icon: Mail, adminOnly: true },
    { id: 'daily-push', label: 'Daily Updates & Push', desc: 'Reminders, cleanup & FCM', icon: MessageSquareText, adminOnly: true },
  ];

  const visibleTabs = navItems.filter((item) => !item.adminOnly || user?.role === 'ADMIN');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">Settings</h1>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Manage your profile, security, interface preferences, notifications, and workspace configuration.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Tabbed Navigation */}
        <aside className="lg:col-span-3">
          <nav className="glass-panel flex gap-1 overflow-x-auto p-1.5 lg:flex-col">
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-left transition ${
                    active
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-200'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'}`} />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold leading-4">{tab.label}</p>
                    <p className="hidden text-[11px] text-slate-400 lg:block">{tab.desc}</p>
                  </div>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Settings Panel */}
        <div className="lg:col-span-9">
          {activeTab === 'profile' && <ProfileTab />}
          {activeTab === 'security' && <SecurityTab />}
          {activeTab === 'appearance' && <AppearanceTab />}
          {activeTab === 'notifications' && <NotificationsTab />}
          {activeTab === 'workspace' && user?.role === 'ADMIN' && <WorkspaceTab />}
          {activeTab === 'smtp' && user?.role === 'ADMIN' && <SmtpTab />}
          {activeTab === 'daily-push' && user?.role === 'ADMIN' && <DailyUpdatesPushTab />}
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 1. PROFILE TAB
 * ========================================================================== */
function ProfileTab() {
  const user = useAuthStore((s) => s.user);
  const updateUser = useAuthStore((s) => s.updateUser);
  const pushToast = useUIStore((s) => s.pushToast);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState(user?.name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setName(user.name);
    setPhone(user.phone ?? '');
    setBio(user.bio ?? '');
  }, [user]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const invalidateEverywhere = () => {
    void queryClient.invalidateQueries({ queryKey: ['users'] });
    void queryClient.invalidateQueries({ queryKey: ['team-board'] });
    void queryClient.invalidateQueries({ queryKey: ['board'] });
    void queryClient.invalidateQueries({ queryKey: ['project'] });
    void queryClient.invalidateQueries({ queryKey: ['project-tasks'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const profileMutation = useMutation({
    mutationFn: profileApi.updateProfile,
    onSuccess: (updated) => {
      updateUser(updated);
      invalidateEverywhere();
      pushToast('success', 'Profile saved');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to save profile')),
  });

  const avatarUploadMutation = useMutation({
    mutationFn: profileApi.uploadAvatar,
    onSuccess: ({ user: updated }) => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      updateUser(updated);
      invalidateEverywhere();
      pushToast('success', 'Profile photo updated');
    },
    onError: (err) => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      pushToast('error', getErrorMessage(err, 'Failed to upload avatar'));
    },
  });

  const avatarDeleteMutation = useMutation({
    mutationFn: profileApi.deleteAvatar,
    onSuccess: (updated) => {
      updateUser(updated);
      invalidateEverywhere();
      pushToast('success', 'Profile photo removed');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to remove photo')),
  });

  if (!user) return null;

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const image = normalizeImageFile(file);
    if (!image) {
      pushToast('error', 'Please choose a JPEG, PNG, WebP, GIF, BMP, AVIF, HEIC, TIFF, or ICO image.');
      return;
    }
    if (image.size > 2 * 1024 * 1024) {
      pushToast('error', 'Image must be 2MB or smaller.');
      return;
    }
    setPreviewUrl(URL.createObjectURL(image));
    avatarUploadMutation.mutate(image);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    profileMutation.mutate({
      name: name.trim(),
      phone: phone.trim() || null,
      bio: bio.trim() || null,
    });
  };

  const effectiveAvatar = previewUrl ?? user.avatarUrl ?? null;

  return (
    <div className="glass-panel divide-y divide-slate-100 dark:divide-slate-800">
      {/* Avatar Upload Header */}
      <div className="p-6">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Profile Picture</h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Your photo appears across team boards, task cards, comments, and activity logs.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-5">
          <div className="relative">
            <Avatar
              name={user.name}
              color={user.avatarColor}
              avatarUrl={effectiveAvatar}
              size="xl"
              className="ring-4 ring-slate-100 dark:ring-slate-800"
            />
            <button
              type="button"
              disabled={avatarUploadMutation.isPending}
              onClick={() => fileInputRef.current?.click()}
              className="absolute right-0 bottom-0 flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600 text-white shadow-md ring-2 ring-white transition hover:bg-indigo-500 disabled:opacity-60 dark:ring-slate-900"
              title="Upload new photo"
              aria-label="Upload new photo"
            >
              <Camera className="h-3.5 w-3.5" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept={IMAGE_ACCEPT}
              onChange={handleFileChange}
              className="hidden"
            />
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={avatarUploadMutation.isPending}
                onClick={() => fileInputRef.current?.click()}
                className="glass-btn px-3 py-1.5 text-xs font-semibold"
              >
                {avatarUploadMutation.isPending ? 'Uploading...' : 'Upload Photo'}
              </button>
              {user.avatarUrl && (
                <button
                  type="button"
                  disabled={avatarDeleteMutation.isPending}
                  onClick={() => avatarDeleteMutation.mutate()}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove Photo
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-400">JPEG, PNG, or WebP. Max file size 2MB.</p>
          </div>
        </div>
      </div>

      {/* Editable Profile Form */}
      <form onSubmit={handleSubmit} className="space-y-5 p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">Full Name</label>
            <input
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="glass-input w-full px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">Phone</label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+1 (555) 000-0000"
              className="glass-input w-full px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">Short Bio</label>
            <span className="text-[11px] text-slate-400">{bio.length}/500</span>
          </div>
          <textarea
            rows={3}
            maxLength={500}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Tell your team what you work on, tools you use, or timezone..."
            className="glass-input w-full px-3 py-2 text-sm"
          />
        </div>

        {/* Read-only Organization Metadata */}
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">Workspace Role &amp; Department</h3>
            <span className="text-[11px] text-slate-400">Managed by Workspace Administrators</span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
              {user.email}
            </span>
            <span className="rounded-lg bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
              Role: {user.role}
            </span>
            {user.department && (
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                Department: {user.department}
              </span>
            )}
            {user.designation && (
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {user.designation}
              </span>
            )}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={profileMutation.isPending || !name.trim()}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-500 disabled:opacity-50"
          >
            {profileMutation.isPending ? 'Saving...' : 'Save Profile Changes'}
          </button>
        </div>
      </form>

      {user.role === 'ADMIN' && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Lock className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Secret Space (Admin Vault)</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Access encrypted server logins, hosting panels, API keys, and client credentials.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('/secret-space')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-500"
          >
            <Shield className="h-3.5 w-3.5" />
            Open Secret Space
          </button>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 2. SECURITY TAB
 * ========================================================================== */
function SecurityTab() {
  const user = useAuthStore((s) => s.user);
  const setAccessToken = useAuthStore((s) => s.setAccessToken);
  const clearSession = useAuthStore((s) => s.clearSession);
  const pushToast = useUIStore((s) => s.pushToast);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const mutation = useMutation({
    mutationFn: () => profileApi.updatePassword(currentPassword, newPassword),
    onSuccess: ({ accessToken, refreshToken }) => {
      setAccessToken(accessToken, refreshToken);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      pushToast('success', 'Password changed. All other active sessions have been signed out.');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to change password')),
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      pushToast('error', 'New password and confirmation do not match');
      return;
    }
    mutation.mutate();
  };

  const handleSignOut = async () => {
    try {
      await cleanupNativePushOnLogout();
      await authApi.logout();
    } catch {
      // ignore
    }
    clearSession();
    queryClient.clear();
    navigate('/login', { replace: true });
  };

  const hasMinLen = newPassword.length >= 8;
  const hasLetter = /[A-Za-z]/.test(newPassword);
  const hasNumber = /[0-9]/.test(newPassword);
  const passwordsMatch = confirmPassword.length > 0 && newPassword === confirmPassword;

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="glass-panel space-y-4 p-6">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Change Password</h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Update your password regularly. Changing your password revokes refresh tokens on other devices.
          </p>
        </div>

        <div className="max-w-md space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Current Password</label>
            <PasswordInput
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="glass-input"
              toggleLabel="current password"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">New Password</label>
            <PasswordInput
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="glass-input"
              toggleLabel="new password"
            />
            {newPassword.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                <span className={hasMinLen ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}>
                  {hasMinLen ? '✓' : '○'} 8+ chars
                </span>
                <span className={hasLetter ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}>
                  {hasLetter ? '✓' : '○'} Letter
                </span>
                <span className={hasNumber ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}>
                  {hasNumber ? '✓' : '○'} Number
                </span>
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Confirm New Password
            </label>
            <PasswordInput
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="glass-input"
              toggleLabel="confirm password"
            />
            {confirmPassword.length > 0 && (
              <p className={`mt-1 text-[11px] ${passwordsMatch ? 'text-emerald-600' : 'text-rose-500'}`}>
                {passwordsMatch ? 'Passwords match' : 'Passwords do not match'}
              </p>
            )}
          </div>
        </div>

        <div className="pt-2">
          <button
            type="submit"
            disabled={mutation.isPending || !hasMinLen || !hasLetter || !hasNumber || !passwordsMatch}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-500 disabled:opacity-50"
          >
            {mutation.isPending ? 'Updating...' : 'Update Password'}
          </button>
        </div>
      </form>

      {/* Account Session Card */}
      <div className="glass-panel flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Active Session</h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Signed in as <strong className="text-slate-700 dark:text-slate-200">{user?.email}</strong> · Account status:{' '}
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">Active</span>
          </p>
        </div>
        <button
          type="button"
          onClick={handleSignOut}
          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-400"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );
}

/* ============================================================================
 * 3. APPEARANCE & PREFERENCES TAB
 * ========================================================================== */
function AppearanceTab() {
  const user = useAuthStore((s) => s.user);
  const updateUser = useAuthStore((s) => s.updateUser);
  const { theme, setTheme, pushToast } = useUIStore();

  const prefs: UserPreferences = user?.preferences ?? DEFAULT_USER_PREFERENCES;

  const prefMutation = useMutation({
    mutationFn: profileApi.updatePreferences,
    onSuccess: ({ user: updated }) => {
      updateUser(updated);
      pushToast('success', 'Preferences updated');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to save preferences')),
  });

  const handleThemeSelect = (next: ThemePreference) => {
    setTheme(next);
    prefMutation.mutate({ theme: next });
  };

  const handleDefaultView = (next: DefaultViewPreference) => {
    prefMutation.mutate({ defaultView: next });
  };

  const handleDensity = (compactMode: boolean) => {
    prefMutation.mutate({ compactMode });
  };

  const themeCards: Array<{ id: ThemePreference; label: string; desc: string; icon: typeof Sun; preview: string }> = [
    {
      id: 'light',
      label: 'Light (Default)',
      desc: 'Crisp high-contrast SaaS workspace',
      icon: Sun,
      preview: 'bg-slate-50 border-slate-200',
    },
    {
      id: 'dark',
      label: 'Dark',
      desc: 'Low-glare slate surface for night work',
      icon: Moon,
      preview: 'bg-slate-950 border-slate-700',
    },
    {
      id: 'system',
      label: 'System',
      desc: 'Matches your operating system setting',
      icon: Monitor,
      preview: 'bg-gradient-to-r from-slate-50 via-slate-100 to-slate-900 border-slate-300',
    },
  ];

  return (
    <div className="glass-panel divide-y divide-slate-100 dark:divide-slate-800">
      {/* Theme Selection */}
      <div className="p-6">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Interface Theme</h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Choose how ScalixDesk looks across all your devices.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {themeCards.map((card) => {
            const Icon = card.icon;
            const active = theme === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => handleThemeSelect(card.id)}
                className={`rounded-xl border p-3.5 text-left transition ${
                  active
                    ? 'border-indigo-500 bg-indigo-50/40 ring-2 ring-indigo-500/20 dark:border-indigo-400 dark:bg-indigo-950/30'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                }`}
              >
                <div className={`mb-3 h-14 w-full rounded-lg border p-2 ${card.preview}`}>
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-indigo-500" />
                    <span className="h-1.5 w-10 rounded bg-slate-400/40" />
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-1.5">
                    <span className="h-5 rounded bg-white/80 shadow-2xs dark:bg-slate-800/80" />
                    <span className="h-5 rounded bg-white/80 shadow-2xs dark:bg-slate-800/80" />
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                    <Icon className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    {card.label}
                  </span>
                  {active && <Check className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />}
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{card.desc}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Default View */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Default Board View</h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Preferred layout when opening Team Boards or Project Spaces.
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-950">
          <button
            type="button"
            onClick={() => handleDefaultView('board')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              prefs.defaultView === 'board'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            Member Board
          </button>
          <button
            type="button"
            onClick={() => handleDefaultView('table')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              prefs.defaultView === 'table'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
            }`}
          >
            <Table2 className="h-3.5 w-3.5" />
            Table View
          </button>
        </div>
      </div>

      {/* Card Density */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Card Density</h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Compact mode fits more task cards and rows onto your screen.
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-950">
          <button
            type="button"
            onClick={() => handleDensity(false)}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              !prefs.compactMode
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
            }`}
          >
            Comfortable
          </button>
          <button
            type="button"
            onClick={() => handleDensity(true)}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              prefs.compactMode
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
            }`}
          >
            Compact
          </button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 4. NOTIFICATIONS TAB
 * ========================================================================== */
function NotificationsTab() {
  const user = useAuthStore((s) => s.user);
  const updateUser = useAuthStore((s) => s.updateUser);
  const pushToast = useUIStore((s) => s.pushToast);
  const queryClient = useQueryClient();
  const pushRegStatus = usePushStatusStore((s) => s.status);
  const pushLastError = usePushStatusStore((s) => s.lastError);

  const handleTestDrawerNotification = async () => {
    const res = await sendTestLocalNotification();
    pushToast(res.ok ? 'success' : 'error', res.message);
  };

  const handleReRegisterPush = async () => {
    const res = await triggerManualPushRegistration();
    pushToast(res.ok ? 'success' : 'error', res.message);
  };

  const notif = user?.preferences?.notifications ?? DEFAULT_USER_PREFERENCES.notifications;

  const mutation = useMutation({
    mutationFn: profileApi.updatePreferences,
    onSuccess: ({ user: updated }) => {
      updateUser(updated);
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      pushToast('success', 'Notification preferences saved');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to save notification settings')),
  });

  const toggle = (key: keyof typeof notif) => {
    mutation.mutate({ notifications: { [key]: !notif[key] } });
  };

  const rows: Array<{ key: keyof typeof notif; title: string; desc: string }> = [
    {
      key: 'taskAssigned',
      title: 'New task assigned to me',
      desc: 'Receive an alert in the notification bell when any team member assigns a task to your board.',
    },
    {
      key: 'statusChanged',
      title: 'Status updated on tasks I created',
      desc: 'Be notified when an assignee updates a task status (Pending → In Progress → In Review → Done).',
    },
    {
      key: 'comments',
      title: 'New comment on my tasks',
      desc: 'Get notified whenever someone comments on tasks assigned to you or created by you.',
    },
  ];

  return (
    <div className="glass-panel divide-y divide-slate-100 dark:divide-slate-800">
      <div className="p-6">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Notification Preferences</h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Choose which workspace events appear in your top header notification bell.
        </p>
      </div>

      {rows.map((row) => {
        const checked = notif[row.key];
        return (
          <div key={row.key} className="flex items-center justify-between gap-4 p-6">
            <div>
              <p className="text-xs font-semibold text-slate-900 dark:text-white">{row.title}</p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{row.desc}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={checked}
              disabled={mutation.isPending}
              onClick={() => toggle(row.key)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full transition ${
                checked ? 'bg-indigo-600' : 'bg-slate-200 dark:bg-slate-700'
              }`}
            >
              <span
                className={`mt-0.5 inline-block h-5 w-5 rounded-full bg-white shadow transition ${
                  checked ? 'translate-x-5.5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>
        );
      })}

      {/* Mobile Notification Drawer & FCM Diagnostics */}
      <div className="space-y-3 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-slate-900 dark:text-white">
              Android Notification Drawer &amp; Push Diagnostics
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Verify system drawer alerts, notification sound, and Firebase Cloud Messaging registration on this device.
            </p>
          </div>
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${
              pushRegStatus === 'registered'
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                : pushRegStatus === 'permission_denied'
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                  : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
            }`}
          >
            FCM:{' '}
            {pushRegStatus === 'registered'
              ? 'Registered'
              : pushRegStatus === 'permission_denied'
                ? 'Permission Denied'
                : 'Not Registered'}
          </span>
        </div>

        {pushLastError && (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
            Status detail: {pushLastError}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleTestDrawerNotification}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-500"
          >
            <Bell className="h-3.5 w-3.5" />
            Test Drawer Notification (Local)
          </button>
          <button
            type="button"
            onClick={handleReRegisterPush}
            className="glass-btn inline-flex min-h-[40px] items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Re-register Push Token
          </button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 5. WORKSPACE SETTINGS TAB (ADMIN ONLY)
 * ========================================================================== */
function WorkspaceTab() {
  const workspace = useAuthStore((s) => s.workspace);
  const setWorkspace = useAuthStore((s) => s.setWorkspace);
  const pushToast = useUIStore((s) => s.pushToast);
  const queryClient = useQueryClient();
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const workspaceQuery = useQuery({
    queryKey: ['workspace-settings'],
    queryFn: workspaceApi.getSettings,
  });

  const systemQuery = useQuery({
    queryKey: ['admin-system'],
    queryFn: adminApi.getSystem,
    refetchInterval: 15_000,
  });

  const activeWorkspace = workspaceQuery.data ?? workspace;

  const [workspaceName, setWorkspaceName] = useState(activeWorkspace.workspaceName);
  const [departments, setDepartments] = useState<string[]>(activeWorkspace.departments);
  const [newDepartment, setNewDepartment] = useState('');

  useEffect(() => {
    if (!workspaceQuery.data) return;
    setWorkspaceName(workspaceQuery.data.workspaceName);
    setDepartments(workspaceQuery.data.departments);
    setWorkspace(workspaceQuery.data);
  }, [workspaceQuery.data, setWorkspace]);

  const saveWorkspaceMutation = useMutation({
    mutationFn: workspaceApi.updateSettings,
    onSuccess: (updated) => {
      setWorkspace(updated);
      void queryClient.invalidateQueries({ queryKey: ['workspace-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['departments'] });
      pushToast('success', 'Workspace settings saved');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to save workspace settings')),
  });

  const logoUploadMutation = useMutation({
    mutationFn: workspaceApi.uploadLogo,
    onSuccess: ({ workspace: updated }) => {
      setWorkspace(updated);
      void queryClient.invalidateQueries({ queryKey: ['workspace-settings'] });
      pushToast('success', 'Workspace logo updated');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to upload logo')),
  });

  const logoDeleteMutation = useMutation({
    mutationFn: workspaceApi.deleteLogo,
    onSuccess: (updated) => {
      setWorkspace(updated);
      void queryClient.invalidateQueries({ queryKey: ['workspace-settings'] });
      pushToast('success', 'Custom workspace logo removed');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to remove logo')),
  });

  const flushMutation = useMutation({
    mutationFn: adminApi.flushCache,
    onSuccess: ({ flushedKeys }) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-system'] });
      pushToast('success', `Cleared ${flushedKeys} cached Redis key(s)`);
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to flush Redis cache')),
  });

  const handleLogoChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const image = normalizeImageFile(file);
    if (!image) {
      pushToast('error', 'Logo must be a JPEG, PNG, WebP, GIF, BMP, AVIF, HEIC, TIFF, or ICO image.');
      return;
    }
    if (image.size > 2 * 1024 * 1024) {
      pushToast('error', 'Logo must be 2MB or smaller.');
      return;
    }
    logoUploadMutation.mutate(image);
  };

  const addDepartment = () => {
    const clean = newDepartment.trim();
    if (!clean) return;
    if (departments.some((d) => d.toLowerCase() === clean.toLowerCase())) {
      pushToast('info', 'Department already exists');
      return;
    }
    const next = [...departments, clean];
    setDepartments(next);
    setNewDepartment('');
    saveWorkspaceMutation.mutate({ departments: next });
  };

  const removeDepartment = (dept: string) => {
    if (departments.length <= 1) {
      pushToast('error', 'Keep at least one department');
      return;
    }
    const next = departments.filter((d) => d !== dept);
    setDepartments(next);
    saveWorkspaceMutation.mutate({ departments: next });
  };

  const sys = systemQuery.data;

  return (
    <div className="space-y-6">
      {/* Branding Card */}
      <div className="glass-panel space-y-5 p-6">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Workspace Branding</h2>
        </div>

        {/* Custom Logo Upload */}
        <div className="flex flex-wrap items-center gap-4">
          {activeWorkspace.logoUrl ? (
            <img
              src={resolveMediaUrl(activeWorkspace.logoUrl) ?? ''}
              alt={activeWorkspace.workspaceName}
              className="h-14 w-14 rounded-xl border border-slate-200 bg-white object-contain p-1.5 shadow-2xs dark:border-slate-700 dark:bg-slate-950"
            />
          ) : (
            <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Layers className="h-6 w-6" />
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={logoUploadMutation.isPending}
                onClick={() => logoInputRef.current?.click()}
                className="glass-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                {logoUploadMutation.isPending ? 'Uploading...' : 'Upload Logo'}
              </button>
              {activeWorkspace.logoUrl && (
                <button
                  type="button"
                  disabled={logoDeleteMutation.isPending}
                  onClick={() => logoDeleteMutation.mutate()}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-400">Appears in the sidebar brand header. Common image formats, max 2MB.</p>
            <input
              ref={logoInputRef}
              type="file"
              accept={IMAGE_ACCEPT}
              onChange={handleLogoChange}
              className="hidden"
            />
          </div>
        </div>

        {/* Workspace Name */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (workspaceName.trim()) saveWorkspaceMutation.mutate({ workspaceName: workspaceName.trim() });
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <div className="min-w-[240px] flex-1">
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">Workspace Name</label>
            <input
              type="text"
              required
              minLength={2}
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              placeholder="e.g. ScalixDesk or ScalixWeb"
              className="glass-input w-full px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={saveWorkspaceMutation.isPending || !workspaceName.trim()}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-500 disabled:opacity-50"
          >
            Save Name
          </button>
        </form>
      </div>

      {/* Departments Manager */}
      <div className="glass-panel space-y-4 p-6">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Departments</h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Used for grouping team boards and department dropdowns across the workspace.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {departments.map((dept) => (
            <span
              key={dept}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {dept}
              <button
                type="button"
                onClick={() => removeDepartment(dept)}
                className="rounded-full p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60"
                title={`Remove ${dept}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={newDepartment}
            onChange={(e) => setNewDepartment(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addDepartment();
              }
            }}
            placeholder="Add department (e.g. Video Editing, Graphics Design)..."
            className="glass-input min-w-[240px] flex-1 px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={!newDepartment.trim() || saveWorkspaceMutation.isPending}
            onClick={addDepartment}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-500"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Department
          </button>
        </div>
      </div>

      {/* System Maintenance Card */}
      <div className="glass-panel p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">System Maintenance</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Live MySQL &amp; Redis health and one-click Redis cache clearing.
            </p>
          </div>
          <button
            type="button"
            disabled={flushMutation.isPending || !sys?.redis.ok}
            onClick={() => flushMutation.mutate()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${flushMutation.isPending ? 'animate-spin' : ''}`} />
            Clear Redis Cache
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center gap-2.5">
              <Database className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">MySQL Database</p>
                <p className="text-[11px] text-slate-500">
                  {sys?.mysql.latencyMs != null ? `${sys.mysql.latencyMs} ms ping` : 'Checking...'}
                </p>
              </div>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                sys?.mysql.ok
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
              }`}
            >
              {sys?.mysql.ok ? 'Connected' : 'Down'}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center gap-2.5">
              <Layers className="h-4 w-4 text-rose-500" />
              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Redis Cache</p>
                <p className="text-[11px] text-slate-500">
                  {sys?.redis.ok
                    ? `${sys.redis.cachedKeys ?? 0} keys · ${sys.redis.usedMemory ?? '—'}`
                    : 'Fallback mode'}
                </p>
              </div>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                sys?.redis.ok
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              {sys?.redis.ok ? 'Connected' : 'Fallback'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 6. SMTP & EMAIL SETTINGS TAB (ADMIN ONLY)
 * ========================================================================== */
function SmtpTab() {
  const user = useAuthStore((s) => s.user);
  const pushToast = useUIStore((s) => s.pushToast);
  const queryClient = useQueryClient();

  const smtpQuery = useQuery({
    queryKey: ['workspace-smtp'],
    queryFn: workspaceApi.getSmtp,
  });

  const [enabled, setEnabled] = useState(false);
  const [host, setHost] = useState('');
  const [port, setPort] = useState('587');
  const [secure, setSecure] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [fromName, setFromName] = useState('ScalixDesk');
  const [fromEmail, setFromEmail] = useState('');
  const [hasPassword, setHasPassword] = useState(false);

  const [testEmail, setTestEmail] = useState(user?.email ?? '');
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    const s = smtpQuery.data;
    if (!s) return;
    setEnabled(s.enabled);
    setHost(s.host);
    setPort(String(s.port));
    setSecure(s.secure);
    setUsername(s.username);
    setFromName(s.fromName || 'ScalixDesk');
    setFromEmail(s.fromEmail);
    setHasPassword(s.hasPassword);
    setPassword('');
  }, [smtpQuery.data]);

  const saveMutation = useMutation({
    mutationFn: workspaceApi.saveSmtp,
    onSuccess: (updated) => {
      setHasPassword(updated.hasPassword);
      setPassword('');
      void queryClient.invalidateQueries({ queryKey: ['workspace-smtp'] });
      pushToast('success', 'SMTP settings saved & encrypted');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to save SMTP settings')),
  });

  const testMutation = useMutation({
    mutationFn: () => workspaceApi.testSmtp(testEmail.trim()),
    onSuccess: (data) => {
      setTestResult({ ok: true, message: data.message || `Test email sent to ${testEmail}` });
      pushToast('success', 'Test email delivered!');
    },
    onError: (err) => {
      const msg = getErrorMessage(err, 'SMTP verification failed');
      setTestResult({ ok: false, message: msg });
      pushToast('error', 'SMTP test failed');
    },
  });

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    saveMutation.mutate({
      enabled,
      host: host.trim(),
      port: Number(port) || 587,
      secure,
      username: username.trim(),
      ...(password ? { password } : {}),
      fromName: fromName.trim() || 'ScalixDesk',
      fromEmail: fromEmail.trim(),
    });
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSave} className="glass-panel divide-y divide-slate-100 dark:divide-slate-800">
        {/* Master Enable Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-4 p-6">
          <div>
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">SMTP &amp; Email Notifications</h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Passwords are encrypted at rest with AES-256-GCM and emails dispatch asynchronously without slowing down the API.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {enabled ? 'Enabled' : 'Disabled'}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              onClick={() => setEnabled((v) => !v)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full transition ${
                enabled ? 'bg-indigo-600' : 'bg-slate-200 dark:bg-slate-700'
              }`}
            >
              <span
                className={`mt-0.5 inline-block h-5 w-5 rounded-full bg-white shadow transition ${
                  enabled ? 'translate-x-5.5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>
        </div>

        {/* SMTP Connection Fields */}
        <div className="space-y-4 p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">SMTP Host</label>
              <input
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="e.g. smtp.gmail.com, smtp.resend.com, mail.yourdomain.com"
                className="glass-input w-full px-3 py-2 text-sm"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">Port</label>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setPort('587');
                      setSecure(false);
                    }}
                    className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    587 TLS
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPort('465');
                      setSecure(true);
                    }}
                    className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    465 SSL
                  </button>
                </div>
              </div>
              <input
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(e.target.value)}
                className="glass-input w-full px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Direct SSL/TLS (`secure`)</p>
              <p className="text-[11px] text-slate-500">Enable for port 465 SSL; keep OFF for port 587 STARTTLS.</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={secure}
              onClick={() => setSecure((v) => !v)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full transition ${
                secure ? 'bg-indigo-600' : 'bg-slate-200 dark:bg-slate-700'
              }`}
            >
              <span
                className={`mt-0.5 inline-block h-5 w-5 rounded-full bg-white shadow transition ${
                  secure ? 'translate-x-5.5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">SMTP Username</label>
              <input
                type="text"
                autoComplete="off"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="notifications@yourdomain.com"
                className="glass-input w-full px-3 py-2 text-sm"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">SMTP Password</label>
                {hasPassword && (
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    Saved (encrypted)
                  </span>
                )}
              </div>
              <PasswordInput
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={hasPassword ? 'Leave blank to keep existing password' : 'App password or SMTP secret'}
                className="glass-input"
                toggleLabel="SMTP password"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">Sender Name</label>
              <input
                type="text"
                value={fromName}
                onChange={(e) => setFromName(e.target.value)}
                placeholder="ScalixDesk"
                className="glass-input w-full px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">Sender Email</label>
              <input
                type="email"
                value={fromEmail}
                onChange={(e) => setFromEmail(e.target.value)}
                placeholder="no-reply@yourdomain.com"
                className="glass-input w-full px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-500 disabled:opacity-50"
            >
              {saveMutation.isPending ? 'Saving...' : 'Save SMTP Settings'}
            </button>
          </div>
        </div>
      </form>

      {/* Test Connection & Send Test Email Card */}
      <div className="glass-panel space-y-4 p-6">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Test Connection &amp; Send Test Email</h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Save your settings above first, then send a verification email to confirm authentication and delivery.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!testEmail.trim()) return;
            setTestResult(null);
            testMutation.mutate();
          }}
          className="flex flex-wrap items-center gap-2.5"
        >
          <input
            type="email"
            required
            value={testEmail}
            onChange={(e) => setTestEmail(e.target.value)}
            placeholder="recipient@example.com"
            className="glass-input min-w-[240px] flex-1 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={testMutation.isPending || !testEmail.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-500"
          >
            {testMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {testMutation.isPending ? 'Verifying & Sending...' : 'Send Test Email'}
          </button>
        </form>

        {testResult && (
          <div
            className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-xs ${
              testResult.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            )}
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{testResult.ok ? 'SMTP Connection Verified' : 'SMTP Connection Failed'}</p>
              <p className="mt-0.5 font-mono text-[11px] break-all opacity-90">{testResult.message}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
