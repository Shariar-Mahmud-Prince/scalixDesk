import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QueryError } from '../components/ui/QueryError';
import {
  ArrowLeft,
  BellRing,
  MessageSquareText,
  Search,
  Send,
  Shield,
} from 'lucide-react';
import { dailyUpdatesApi } from '../api/client';
import { useAuthStore } from '../store/auth.store';
import { useUIStore } from '../store/ui.store';
import { getErrorMessage } from '../lib/api';
import { formatRelativeTime } from '../lib/format';
import { triggerHaptic } from '../lib/mobile';
import { Avatar } from '../components/ui/Avatar';
import type { DailyUpdateDTO } from '../types';

function formatWorkDateHeader(workDate: string, todayWorkDate: string): string {
  if (workDate === todayWorkDate) return 'Today';
  const [y, m, d] = workDate.split('-').map(Number);
  const [ty, tm, td] = todayWorkDate.split('-').map(Number);
  if (y && m && d && ty && tm && td) {
    const date = new Date(Date.UTC(y, m - 1, d));
    const today = new Date(Date.UTC(ty, tm - 1, td));
    const diffDays = Math.round((today.getTime() - date.getTime()) / 86_400_000);
    if (diffDays === 1) return 'Yesterday';
    return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  }
  return workDate;
}

function groupByDate(updates: DailyUpdateDTO[]): Array<[string, DailyUpdateDTO[]]> {
  const map = new Map<string, DailyUpdateDTO[]>();
  for (const u of updates) {
    const list = map.get(u.workDate) ?? [];
    list.push(u);
    map.set(u.workDate, list);
  }
  return [...map.entries()];
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// ============================================================================
// Regular Team Member View
// ============================================================================
function MemberDailyUpdatesView() {
  const pushToast = useUIStore((s) => s.pushToast);
  const queryClient = useQueryClient();
  const [message, setMessage] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['daily-updates-my'],
    queryFn: dailyUpdatesApi.getMy,
    refetchInterval: 20_000,
  });

  const submitMutation = useMutation({
    mutationFn: (text: string) => dailyUpdatesApi.submit(text),
    onSuccess: () => {
      setMessage('');
      triggerHaptic();
      void queryClient.invalidateQueries({ queryKey: ['daily-updates-my'] });
      void queryClient.invalidateQueries({ queryKey: ['daily-updates-status'] });
      pushToast('success', 'Message sent');
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to submit update')),
  });

  const updates = data?.updates ?? [];
  const grouped = useMemo(() => groupByDate(updates), [updates]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [updates.length]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (!trimmed || submitMutation.isPending) return;
    submitMutation.mutate(trimmed);
  };

  return (
    <div className="mx-auto flex h-[calc(100dvh-10.5rem)] max-w-3xl flex-col lg:h-[calc(100dvh-7rem)]">
      {/* Status Banner */}
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">Team Chat</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Quick messages with admins. Log tasks and hours on Daily Updates.
          </p>
        </div>
        <Link
          to="/daily-updates"
          className="inline-flex h-9 shrink-0 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          Daily Updates
        </Link>
      </div>

      {/* Chat Thread */}
      <div className="glass-panel flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex-1 space-y-5 overflow-y-auto p-4">
          {isLoading ? (
            <div className="py-12 text-center text-xs text-slate-400">Loading your updates...</div>
          ) : isError && !data ? (
            <QueryError title="Unable to load your conversation" onRetry={() => void refetch()} retrying={isFetching} />
          ) : updates.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                <MessageSquareText className="h-6 w-6" />
              </div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">Start a conversation</p>
              <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
                Send a message below. Admins can reply in this thread.
              </p>
            </div>
          ) : (
            grouped.map(([workDate, items]) => (
              <div key={workDate} className="space-y-3">
                <div className="flex items-center justify-center">
                  <span className="rounded-full bg-slate-100 px-3 py-0.5 text-[11px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    {formatWorkDateHeader(workDate, data?.workDate ?? workDate)}
                  </span>
                </div>
                {items.map((item) => {
                  const isMine = item.senderRole === 'USER';
                  return (
                    <div key={item.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm shadow-2xs sm:max-w-[75%] ${
                          isMine
                            ? 'rounded-br-sm bg-indigo-600 text-white'
                            : 'rounded-bl-sm border border-slate-200/80 bg-slate-50 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {!isMine && (
                          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                            <Shield className="h-3 w-3" />
                            <span>{item.sender.name} (Admin)</span>
                          </div>
                        )}
                        <p className="whitespace-pre-wrap break-words leading-relaxed">{item.message}</p>
                        <p
                          className={`mt-1 text-right text-[10px] ${
                            isMine ? 'text-indigo-100/80' : 'text-slate-400'
                          }`}
                        >
                          {formatTime(item.createdAt)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </div>

        {/* Sticky Bottom Composer */}
        <form
          onSubmit={handleSubmit}
          className="flex items-end gap-2 border-t border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
        >
          <textarea
            rows={2}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            placeholder="Write a message... (Ctrl+Enter to send)"
            className="glass-input min-h-[44px] flex-1 resize-none px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={!message.trim() || submitMutation.isPending}
            className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-500 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// Admin Chatbox Inbox View
// ============================================================================
function AdminDailyUpdatesInbox() {
  const pushToast = useUIStore((s) => s.pushToast);
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramUserId = Number(searchParams.get('userId')) || null;

  const [selectedUserId, setSelectedUserId] = useState<number | null>(paramUserId);

  // Sync selected member when deep-linked from a notification tap or Back button
  useEffect(() => {
    setSelectedUserId(paramUserId);
  }, [paramUserId]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending' | 'submitted'>('all');
  const [replyText, setReplyText] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const { data: inboxData, isLoading: inboxLoading, isError: inboxError, refetch: refetchInbox, isFetching: inboxFetching } = useQuery({
    queryKey: ['daily-updates-admin-inbox'],
    queryFn: dailyUpdatesApi.getAdminInbox,
    refetchInterval: 20_000,
  });

  const { data: threadData, isLoading: threadLoading, isError: threadError, refetch: refetchThread, isFetching: threadFetching } = useQuery({
    queryKey: ['daily-updates-admin-thread', selectedUserId],
    queryFn: () => dailyUpdatesApi.getAdminThread(selectedUserId!),
    enabled: selectedUserId !== null,
    refetchInterval: 15_000,
  });

  // Sync unread count after opening a thread
  useEffect(() => {
    if (threadData) {
      void queryClient.invalidateQueries({ queryKey: ['daily-updates-admin-inbox'] });
      void queryClient.invalidateQueries({ queryKey: ['daily-updates-status'] });
    }
  }, [threadData, queryClient]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [threadData?.updates.length, selectedUserId]);

  const replyMutation = useMutation({
    mutationFn: ({ userId, text }: { userId: number; text: string }) => dailyUpdatesApi.adminReply(userId, text),
    onSuccess: () => {
      setReplyText('');
      triggerHaptic();
      void queryClient.invalidateQueries({ queryKey: ['daily-updates-admin-thread', selectedUserId] });
      void queryClient.invalidateQueries({ queryKey: ['daily-updates-admin-inbox'] });
    },
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to send reply')),
  });

  const nudgeMutation = useMutation({
    mutationFn: (userId: number) => dailyUpdatesApi.adminNudge(userId),
    onSuccess: (res) => pushToast('success', res.message),
    onError: (err) => pushToast('error', getErrorMessage(err, 'Failed to send nudge')),
  });

  const filteredInbox = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (inboxData?.inbox ?? []).filter((item) => {
      if (filter === 'pending' && item.submittedToday) return false;
      if (filter === 'submitted' && !item.submittedToday) return false;
      if (!q) return true;
      return `${item.user.name} ${item.user.department ?? ''} ${item.user.designation ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [inboxData?.inbox, search, filter]);

  const selectMember = (userId: number) => {
    setSelectedUserId(userId);
    setSearchParams({ userId: String(userId) }, { replace: true });
  };

  const clearSelection = () => {
    setSelectedUserId(null);
    setSearchParams({}, { replace: true });
  };

  const handleReply = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedUserId || !replyText.trim() || replyMutation.isPending) return;
    replyMutation.mutate({ userId: selectedUserId, text: replyText.trim() });
  };

  const groupedThread = useMemo(
    () => groupByDate(threadData?.updates ?? []),
    [threadData?.updates],
  );

  return (
    <div className="flex h-[calc(100dvh-10.5rem)] flex-col lg:h-[calc(100dvh-7rem)]">
      {/* Header Summary Strip */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">Team Chat</h1>
            <Link to="/daily-updates" className="text-xs font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-300">
              Daily Updates
            </Link>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {inboxData
              ? `${inboxData.summary.submittedTodayCount}/${inboxData.summary.totalMembers} logged work for ${inboxData.workDate} (${inboxData.timezone})`
              : 'Loading team status...'}
          </p>
        </div>
        {inboxData && (
          <div className="flex items-center gap-2 text-xs">
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
              {inboxData.summary.submittedTodayCount} Logged
            </span>
            <span className="rounded-full bg-amber-50 px-2.5 py-1 font-semibold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
              {inboxData.summary.pendingTodayCount} Pending
            </span>
          </div>
        )}
      </div>

      {/* Split Chatbox Container */}
      <div className="glass-panel flex min-h-0 flex-1 overflow-hidden">
        {/* Left Pane: Team Member List */}
        <div
          className={`flex w-full flex-col border-r border-slate-200/80 md:w-80 lg:w-96 dark:border-slate-800 ${
            selectedUserId !== null ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="space-y-2 border-b border-slate-200/80 p-3 dark:border-slate-800">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search team member..."
                className="glass-input h-9 w-full pr-3 pl-8 text-xs"
              />
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
              {(['all', 'pending', 'submitted'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`rounded-md py-1.5 text-[11px] font-semibold capitalize transition ${
                    filter === tab
                      ? 'bg-white text-indigo-600 shadow-2xs dark:bg-slate-900 dark:text-indigo-300'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  {tab === 'pending' ? 'Not logged' : tab === 'submitted' ? 'Logged' : 'All'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
            {inboxLoading ? (
              <p className="py-10 text-center text-xs text-slate-400">Loading team inbox...</p>
            ) : inboxError && !inboxData ? (
              <QueryError title="Unable to load the team inbox" onRetry={() => void refetchInbox()} retrying={inboxFetching} />
            ) : filteredInbox.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">No matching team members</p>
            ) : (
              filteredInbox.map((item) => {
                const isSelected = selectedUserId === item.user.id;
                return (
                  <div
                    key={item.user.id}
                    className={`flex items-center gap-2 px-3 py-2.5 transition ${
                      isSelected
                        ? 'bg-indigo-50/80 dark:bg-indigo-950/50'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => selectMember(item.user.id)}
                      className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                    >
                      <div className="relative shrink-0">
                        <Avatar
                          name={item.user.name}
                          color={item.user.avatarColor}
                          avatarUrl={item.user.avatarUrl}
                          size="md"
                        />
                        <span
                          title={item.submittedToday ? 'Logged today' : 'Not logged today'}
                          className={`absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full ring-2 ring-white dark:ring-slate-900 ${
                            item.submittedToday ? 'bg-emerald-500' : 'bg-amber-400'
                          }`}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                            {item.user.name}
                          </p>
                          {item.lastMessage && (
                            <span className="shrink-0 text-[10px] text-slate-400">
                              {formatRelativeTime(item.lastMessage.createdAt)}
                            </span>
                          )}
                        </div>
                        <p className="truncate text-[10px] text-slate-400">
                          {[item.user.department, item.user.designation].filter(Boolean).join(' · ') || item.user.email}
                        </p>
                        <p className="mt-1 truncate text-xs text-slate-600 dark:text-slate-300">
                          {item.lastMessage ? item.lastMessage.message : 'No messages yet'}
                        </p>
                      </div>
                    </button>

                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      {item.unreadCount > 0 && (
                        <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-indigo-600 px-1.5 text-[10px] font-bold text-white">
                          {item.unreadCount}
                        </span>
                      )}
                      {!item.submittedToday && (
                        <button
                          type="button"
                          onClick={() => nudgeMutation.mutate(item.user.id)}
                          disabled={nudgeMutation.isPending}
                          title={`Send daily update reminder nudge to ${item.user.name}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700 transition hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300"
                        >
                          <BellRing className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Pane: Active Member Thread */}
        <div
          className={`flex min-w-0 flex-1 flex-col ${selectedUserId === null ? 'hidden md:flex' : 'flex'}`}
        >
          {selectedUserId === null ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-slate-800">
                <MessageSquareText className="h-6 w-6" />
              </div>
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Select a team member</p>
              <p className="mt-1 text-xs text-slate-400">
                Choose a member to read messages, reply, or nudge them to log today's work.
              </p>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 px-4 py-3 dark:border-slate-800">
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={clearSelection}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 md:hidden dark:hover:bg-slate-800"
                    aria-label="Back to inbox"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  {threadData?.user && (
                    <>
                      <Avatar
                        name={threadData.user.name}
                        color={threadData.user.avatarColor}
                        avatarUrl={threadData.user.avatarUrl}
                        size="md"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {threadData.user.name}
                        </p>
                        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {threadData.submittedToday ? 'Logged today' : 'Not logged today'}
                          {threadData.user.department ? ` · ${threadData.user.department}` : ''}
                        </p>
                      </div>
                    </>
                  )}
                </div>

                {threadData && !threadData.submittedToday && (
                  <button
                    type="button"
                    onClick={() => nudgeMutation.mutate(selectedUserId)}
                    disabled={nudgeMutation.isPending}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-700 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300"
                  >
                    <BellRing className="h-3.5 w-3.5" />
                    Nudge
                  </button>
                )}
              </div>

              {/* Messages */}
              <div className="flex-1 space-y-5 overflow-y-auto p-4">
                {threadLoading ? (
                  <p className="py-10 text-center text-xs text-slate-400">Loading conversation...</p>
                ) : threadError && !threadData ? (
                  <QueryError title="Unable to load this conversation" onRetry={() => void refetchThread()} retrying={threadFetching} />
                ) : (threadData?.updates.length ?? 0) === 0 ? (
                  <p className="py-12 text-center text-xs text-slate-400">
                    No messages yet. Send one below, or nudge them to log today's work.
                  </p>
                ) : (
                  groupedThread.map(([workDate, items]) => (
                    <div key={workDate} className="space-y-3">
                      <div className="flex items-center justify-center">
                        <span className="rounded-full bg-slate-100 px-3 py-0.5 text-[11px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                          {formatWorkDateHeader(workDate, threadData?.workDate ?? workDate)}
                        </span>
                      </div>
                      {items.map((item) => {
                        const isAdminMsg = item.senderRole === 'ADMIN';
                        return (
                          <div key={item.id} className={`flex ${isAdminMsg ? 'justify-end' : 'justify-start'}`}>
                            <div
                              className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm shadow-2xs sm:max-w-[75%] ${
                                isAdminMsg
                                  ? 'rounded-br-sm bg-indigo-600 text-white'
                                  : 'rounded-bl-sm border border-slate-200/80 bg-slate-50 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                              }`}
                            >
                              <p className="whitespace-pre-wrap break-words leading-relaxed">{item.message}</p>
                              <p
                                className={`mt-1 text-right text-[10px] ${
                                  isAdminMsg ? 'text-indigo-100/80' : 'text-slate-400'
                                }`}
                              >
                                {formatTime(item.createdAt)}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))
                )}
                <div ref={bottomRef} />
              </div>

              {/* Admin Reply Box */}
              <form
                onSubmit={handleReply}
                className="flex items-end gap-2 border-t border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
              >
                <textarea
                  rows={2}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      handleReply(e);
                    }
                  }}
                  placeholder="Write a reply... (sends a push notification)"
                  className="glass-input min-h-[44px] flex-1 resize-none px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={!replyText.trim() || replyMutation.isPending}
                  className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-500 disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  <span className="hidden sm:inline">Reply</span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function TeamChatPage() {
  const user = useAuthStore((s) => s.user);
  if (user?.role === 'ADMIN') {
    return <AdminDailyUpdatesInbox />;
  }
  return <MemberDailyUpdatesView />;
}
