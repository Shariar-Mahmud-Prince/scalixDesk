import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, Clock, MessageSquare, Sparkles } from 'lucide-react';
import { notificationsApi } from '../api/client';
import { useUIStore } from '../store/ui.store';
import { formatRelativeTime } from '../lib/format';
import { QueryError } from '../components/ui/QueryError';
import { getErrorMessage } from '../lib/api';
import type { PersistedNotificationDTO } from '../types';

const TYPE_STYLES: Record<string, { bg: string; label: string }> = {
  TASK_ASSIGNED: { bg: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300', label: 'Task Assigned' },
  STATUS_CHANGED: { bg: 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300', label: 'Status Update' },
  COMMENT: { bg: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300', label: 'Comment' },
  DAILY_REMINDER: { bg: 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300', label: 'Daily Reminder' },
  DAILY_UPDATE: { bg: 'bg-violet-100 text-violet-700 dark:bg-violet-950/70 dark:text-violet-300', label: 'Daily Update' },
};

export function NotificationsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { openTaskDrawer, pushToast } = useUIStore();
  const [unreadOnly, setUnreadOnly] = useState(false);

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['notifications', { unreadOnly, limit: 60 }],
    queryFn: () => notificationsApi.list({ limit: 60, unreadOnly }),
    refetchInterval: 20_000,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: number) => notificationsApi.markRead(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
    onError: (error) => pushToast('error', getErrorMessage(error, 'Unable to mark notification as read')),
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
    onError: (error) => pushToast('error', getErrorMessage(error, 'Unable to mark notifications as read')),
  });

  const handleOpen = (notif: PersistedNotificationDTO) => {
    if (!notif.isRead) markReadMutation.mutate(notif.id);
    const taskId = notif.data?.taskId ? Number(notif.data.taskId) : null;
    if (taskId && Number.isInteger(taskId)) {
      openTaskDrawer(taskId);
      return;
    }
    if (notif.data?.route) {
      navigate(notif.data.route);
    }
  };

  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unreadCount ?? 0;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">Notifications &amp; Alerts</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Task assignments, comments, status changes, and daily work update alerts.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200/80 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setUnreadOnly(false)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                !unreadOnly ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setUnreadOnly(true)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                unreadOnly ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Unread {unreadCount > 0 ? `(${unreadCount})` : ''}
            </button>
          </div>

          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => markAllReadMutation.mutate()}
              disabled={markAllReadMutation.isPending}
              className="glass-btn inline-flex h-9 items-center gap-1.5 px-3 text-xs font-semibold"
            >
              <CheckCheck className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              Mark all read
            </button>
          )}
        </div>
      </div>

      <div className="glass-panel divide-y divide-slate-100 overflow-hidden dark:divide-slate-800">
        {isLoading ? (
          <div className="py-12 text-center text-xs text-slate-400">Loading notifications...</div>
        ) : isError && !data ? (
          <QueryError title="Unable to load notifications" onRetry={() => void refetch()} retrying={isFetching} />
        ) : notifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-slate-800">
              <Bell className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              {unreadOnly ? 'No unread notifications' : 'No notifications yet'}
            </p>
            <p className="mt-1 text-xs text-slate-400">You&apos;re completely caught up.</p>
          </div>
        ) : (
          notifications.map((item) => {
            const meta = TYPE_STYLES[item.type] ?? { bg: 'bg-slate-100 text-slate-600', label: item.type };
            const Icon =
              item.type === 'DAILY_REMINDER'
                ? Clock
                : item.type === 'COMMENT' || item.type === 'DAILY_UPDATE'
                  ? MessageSquare
                  : Sparkles;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleOpen(item)}
                className={`flex min-h-[64px] w-full items-start gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                  !item.isRead ? 'bg-indigo-50/40 dark:bg-indigo-950/20' : ''
                }`}
              >
                <span className={`mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${meta.bg}`}>
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{item.title}</p>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.bg}`}>{meta.label}</span>
                  </div>
                  <p className="mt-0.5 text-xs leading-5 text-slate-600 dark:text-slate-300">{item.body}</p>
                  <p className="mt-1 text-[11px] text-slate-400">{formatRelativeTime(item.createdAt)}</p>
                </div>
                {!item.isRead && <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-indigo-600" />}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
