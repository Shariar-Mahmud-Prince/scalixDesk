import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { dailyUpdatesApi, workspaceApi } from '../../api/client';
import { useUIStore } from '../../store/ui.store';
import { getErrorMessage } from '../../lib/api';
import {
  sendTestLocalNotification,
  triggerManualPushRegistration,
  usePushStatusStore,
} from '../../mobile/pushNotifications';
import { AppDropdown, type DropdownOption } from '../ui/Popups';
import { Modal } from '../ui/Modal';

const DAY_BUTTONS: Array<{ value: number; short: string; label: string }> = [
  { value: 0, short: 'Sun', label: 'Sunday' },
  { value: 1, short: 'Mon', label: 'Monday' },
  { value: 2, short: 'Tue', label: 'Tuesday' },
  { value: 3, short: 'Wed', label: 'Wednesday' },
  { value: 4, short: 'Thu', label: 'Thursday' },
  { value: 5, short: 'Fri', label: 'Friday' },
  { value: 6, short: 'Sat', label: 'Saturday' },
];

const TIMEZONE_OPTIONS: DropdownOption<string>[] = [
  { value: 'Asia/Dhaka', label: 'Asia/Dhaka (UTC+6)', subtitle: 'Bangladesh Standard Time' },
  { value: 'Asia/Kolkata', label: 'Asia/Kolkata (UTC+5:30)', subtitle: 'India Standard Time' },
  { value: 'Asia/Karachi', label: 'Asia/Karachi (UTC+5)', subtitle: 'Pakistan Standard Time' },
  { value: 'Asia/Dubai', label: 'Asia/Dubai (UTC+4)', subtitle: 'Gulf Standard Time' },
  { value: 'Asia/Singapore', label: 'Asia/Singapore (UTC+8)', subtitle: 'Singapore Time' },
  { value: 'Asia/Tokyo', label: 'Asia/Tokyo (UTC+9)', subtitle: 'Japan Standard Time' },
  { value: 'Europe/London', label: 'Europe/London (UTC+0/+1)', subtitle: 'GMT / BST' },
  { value: 'Europe/Berlin', label: 'Europe/Berlin (UTC+1/+2)', subtitle: 'CET / CEST' },
  { value: 'America/New_York', label: 'America/New_York (UTC-5/-4)', subtitle: 'Eastern Time' },
  { value: 'America/Chicago', label: 'America/Chicago (UTC-6/-5)', subtitle: 'Central Time' },
  { value: 'America/Los_Angeles', label: 'America/Los_Angeles (UTC-8/-7)', subtitle: 'Pacific Time' },
  { value: 'Australia/Sydney', label: 'Australia/Sydney (UTC+10/+11)', subtitle: 'AEST / AEDT' },
  { value: 'UTC', label: 'UTC (UTC+0)', subtitle: 'Coordinated Universal Time' },
];

export function DailyUpdatesPushTab() {
  const pushToast = useUIStore((s) => s.pushToast);
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [reminderTime, setReminderTime] = useState('18:00');
  const [reminderTimezone, setReminderTimezone] = useState('Asia/Dhaka');
  const [reminderDays, setReminderDays] = useState<number[]>([0, 1, 2, 3, 4]);
  const [reminderTitle, setReminderTitle] = useState('Daily Work Update Reminder');
  const [reminderBody, setReminderBody] = useState(
    'Please submit your daily work update before wrapping up today.',
  );

  const [autoDeleteEnabled, setAutoDeleteEnabled] = useState(true);
  const [retentionDays, setRetentionDays] = useState(30);

  const [firebaseJson, setFirebaseJson] = useState('');
  const [clearFirebase, setClearFirebase] = useState(false);
  const [cleanupModalOpen, setCleanupModalOpen] = useState(false);
  const [pushTestStatus, setPushTestStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const pushRegStatus = usePushStatusStore((s) => s.status);
  const pushLastError = usePushStatusStore((s) => s.lastError);

  const handleTestLocalDrawer = async () => {
    const res = await sendTestLocalNotification();
    setPushTestStatus({ type: res.ok ? 'success' : 'error', message: res.message });
    pushToast(res.ok ? 'success' : 'error', res.message);
  };

  const handleRetryFcmRegister = async () => {
    const res = await triggerManualPushRegistration();
    pushToast(res.ok ? 'success' : 'error', res.message);
  };

  const { data: settings, isLoading } = useQuery({
    queryKey: ['daily-updates-settings'],
    queryFn: workspaceApi.getDailySettings,
  });

  useEffect(() => {
    if (!settings) return;
    setReminderEnabled(settings.dailyReminderEnabled);
    setReminderTime(settings.dailyReminderTime);
    setReminderTimezone(settings.dailyReminderTimezone);
    setReminderDays(settings.dailyReminderDays);
    setReminderTitle(settings.dailyReminderTitle);
    setReminderBody(settings.dailyReminderBody);
    setAutoDeleteEnabled(settings.dailyAutoDeleteEnabled);
    setRetentionDays(settings.dailyRetentionDays);
    setFirebaseJson('');
    setClearFirebase(false);
  }, [settings]);

  const saveMutation = useMutation({
    mutationFn: workspaceApi.saveDailySettings,
    onSuccess: (saved) => {
      queryClient.setQueryData(['daily-updates-settings'], saved);
      setFirebaseJson('');
      setClearFirebase(false);
      pushToast('success', 'Daily Updates & Push settings saved');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to save settings')),
  });

  const cleanupMutation = useMutation({
    mutationFn: dailyUpdatesApi.adminCleanup,
    onSuccess: (res) => {
      setCleanupModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['daily-updates-admin-inbox'] });
      pushToast(
        'success',
        `Cleaned ${res.deletedCount} daily update${res.deletedCount === 1 ? '' : 's'} older than ${res.retentionDays} days`,
      );
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Cleanup failed')),
  });

  const testPushMutation = useMutation({
    mutationFn: workspaceApi.testPush,
    onSuccess: (res) => {
      setPushTestStatus({ type: 'success', message: res.message });
      pushToast('success', res.message);
    },
    onError: (err) => {
      const msg = getErrorMessage(err, 'Test push notification failed');
      setPushTestStatus({ type: 'error', message: msg });
      pushToast('error', msg);
    },
  });

  const toggleDay = (day: number) => {
    setReminderDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b),
    );
  };

  const handleFirebaseFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFirebaseJson(reader.result);
        setClearFirebase(false);
        pushToast('success', `Loaded ${file.name} — click Save Settings to encrypt & apply`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    saveMutation.mutate({
      dailyReminderEnabled: reminderEnabled,
      dailyReminderTime: reminderTime,
      dailyReminderTimezone: reminderTimezone,
      dailyReminderDays: reminderDays,
      dailyReminderTitle: reminderTitle.trim(),
      dailyReminderBody: reminderBody.trim(),
      dailyAutoDeleteEnabled: autoDeleteEnabled,
      dailyRetentionDays: Number(retentionDays) || 30,
      ...(clearFirebase
        ? { firebaseServiceAccountJson: null }
        : firebaseJson.trim()
          ? { firebaseServiceAccountJson: firebaseJson.trim() }
          : {}),
    });
  };

  if (isLoading) {
    return <div className="glass-panel p-8 text-center text-xs text-slate-400">Loading settings...</div>;
  }

  return (
    <form onSubmit={handleSave} className="space-y-5">
      {/* 1. Missing-Update Reminder Scheduler */}
      <section className="glass-panel p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Clock className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Daily Update Reminder Scheduler</h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Automatically send high-priority push &amp; email reminders to team members who haven&apos;t submitted
                their daily update.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={reminderEnabled}
            onClick={() => setReminderEnabled((v) => !v)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition ${
              reminderEnabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                reminderEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Reminder Time (24h)
            </label>
            <input
              type="time"
              value={reminderTime}
              onChange={(e) => setReminderTime(e.target.value)}
              className="glass-input h-9.5 w-full px-3 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Workspace Timezone
            </label>
            <AppDropdown
              value={reminderTimezone}
              options={TIMEZONE_OPTIONS}
              onChange={setReminderTimezone}
              searchable
              ariaLabel="Workspace Timezone"
              className="w-full"
            />
          </div>
        </div>

        <div className="mt-4">
          <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">Working Days</label>
          <div className="flex flex-wrap gap-1.5">
            {DAY_BUTTONS.map((day) => {
              const active = reminderDays.includes(day.value);
              return (
                <button
                  key={day.value}
                  type="button"
                  onClick={() => toggleDay(day.value)}
                  title={day.label}
                  className={`min-h-[38px] min-w-[48px] rounded-lg border px-3 text-xs font-semibold transition ${
                    active
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-2xs'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {day.short}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Reminder Notification Title
            </label>
            <input
              type="text"
              maxLength={120}
              value={reminderTitle}
              onChange={(e) => setReminderTitle(e.target.value)}
              className="glass-input h-9.5 w-full px-3 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Reminder Message Body
            </label>
            <textarea
              rows={2}
              maxLength={255}
              value={reminderBody}
              onChange={(e) => setReminderBody(e.target.value)}
              className="glass-input w-full px-3 py-2 text-sm"
            />
          </div>
        </div>
      </section>

      {/* 2. 30-Day Auto-Cleanup Policy */}
      <section className="glass-panel p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
              <Trash2 className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">30-Day Auto-Cleanup Policy</h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Automatically purge old Team Chat messages daily at 03:00 AM. The Daily Updates work log is kept.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={autoDeleteEnabled}
            onClick={() => setAutoDeleteEnabled((v) => !v)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition ${
              autoDeleteEnabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                autoDeleteEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <div className="w-48">
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Retention Period (Days)
            </label>
            <input
              type="number"
              min={1}
              max={365}
              value={retentionDays}
              onChange={(e) => setRetentionDays(Math.max(1, Math.min(365, Number(e.target.value) || 30)))}
              className="glass-input h-9.5 w-full px-3 text-sm"
            />
          </div>

          <button
            type="button"
            onClick={() => setCleanupModalOpen(true)}
            className="inline-flex h-9.5 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clean Old Updates Now
          </button>
        </div>
      </section>

      {/* 3. Mobile Push Notifications (Firebase FCM) */}
      <section className="glass-panel p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <Smartphone className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Mobile Push Notifications (Firebase FCM)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Upload or paste your Firebase Admin Service Account JSON. Stored encrypted at rest with AES-256-GCM.
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              settings?.hasFirebaseConfig && !clearFirebase
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
            }`}
          >
            {settings?.hasFirebaseConfig && !clearFirebase ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                Firebase Configured
              </>
            ) : (
              <>
                <AlertCircle className="h-3.5 w-3.5" />
                Not Configured
              </>
            )}
          </span>
        </div>

        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleFirebaseFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="glass-btn inline-flex h-9 items-center gap-1.5 px-3 text-xs font-semibold"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload Service Account .json
            </button>

            {settings?.hasFirebaseConfig && !clearFirebase && (
              <button
                type="button"
                onClick={() => {
                  setClearFirebase(true);
                  setFirebaseJson('');
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-200 px-3 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-400"
              >
                Remove Stored Key
              </button>
            )}

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleTestLocalDrawer}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                <BellRing className="h-3.5 w-3.5" />
                Test Drawer Notification (Local)
              </button>

              <button
                type="button"
                onClick={() => testPushMutation.mutate()}
                disabled={testPushMutation.isPending}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-300"
              >
                {testPushMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <BellRing className="h-3.5 w-3.5" />
                )}
                Send Test Push
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-700 dark:text-slate-300">This Device FCM Status:</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                  pushRegStatus === 'registered'
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : pushRegStatus === 'permission_denied'
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                      : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                {pushRegStatus === 'registered'
                  ? 'Registered'
                  : pushRegStatus === 'permission_denied'
                    ? 'Permission Denied'
                    : 'Not Registered'}
              </span>
              {pushLastError && (
                <span className="text-[11px] text-slate-500 dark:text-slate-400">({pushLastError})</span>
              )}
            </div>
            <button
              type="button"
              onClick={handleRetryFcmRegister}
              className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Re-register Device
            </button>
          </div>

          <textarea
            rows={4}
            value={firebaseJson}
            onChange={(e) => {
              setFirebaseJson(e.target.value);
              if (e.target.value.trim()) setClearFirebase(false);
            }}
            placeholder={
              settings?.hasFirebaseConfig && !clearFirebase
                ? 'Firebase Service Account JSON is securely stored. Paste a new JSON here only if you want to replace it.'
                : '{"type": "service_account", "project_id": "...", "private_key": "...", "client_email": "..."}'
            }
            className="glass-input w-full px-3 py-2 font-mono text-xs"
          />

          {pushTestStatus && (
            <div
              className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
                pushTestStatus.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                  : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200'
              }`}
            >
              {pushTestStatus.type === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>{pushTestStatus.message}</span>
            </div>
          )}
        </div>
      </section>

      {/* Save Bar */}
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saveMutation.isPending}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-500 disabled:opacity-50"
        >
          {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          Save Daily Updates &amp; Push Settings
        </button>
      </div>

      {/* Confirm Manual Cleanup Modal */}
      <Modal
        open={cleanupModalOpen}
        onClose={() => setCleanupModalOpen(false)}
        title="Clean old Team Chat messages"
        subtitle="This permanently deletes expired Team Chat messages. The Daily Updates work log is kept."
        size="sm"
      >
        <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">
          Team Chat messages older than <strong>{retentionDays} days</strong> will be permanently removed. Recent
          messages and the Daily Updates work log stay in place.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setCleanupModalOpen(false)}
            className="glass-btn h-9 px-3.5 text-xs font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={cleanupMutation.isPending}
            onClick={() => cleanupMutation.mutate()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
          >
            {cleanupMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Delete Old Updates
          </button>
        </div>
      </Modal>
    </form>
  );
}
