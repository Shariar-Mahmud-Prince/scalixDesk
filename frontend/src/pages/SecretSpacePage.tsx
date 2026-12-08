import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import {
  Check,
  Clock,
  Copy,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Search,
  Server,
  Share2,
  Shield,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { secretSpaceApi } from '../api/client';
import { getErrorMessage } from '../lib/api';
import { useUIStore } from '../store/ui.store';
import { Modal } from '../components/ui/Modal';
import { PasswordInput } from '../components/ui/PasswordInput';
import type { SecretCategory, SecretItemDTO } from '../types';

const CATEGORIES: Array<{
  value: SecretCategory;
  label: string;
  badgeClass: string;
  icon: typeof Server;
}> = [
  {
    value: 'SERVER',
    label: 'Server',
    badgeClass: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300',
    icon: Server,
  },
  {
    value: 'HOSTING',
    label: 'Hosting',
    badgeClass: 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
    icon: Globe,
  },
  {
    value: 'DOMAIN',
    label: 'Domain',
    badgeClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
    icon: Globe,
  },
  {
    value: 'DATABASE',
    label: 'Database',
    badgeClass: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
    icon: Database,
  },
  {
    value: 'API_KEY',
    label: 'API Key',
    badgeClass: 'bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300',
    icon: KeyRound,
  },
  {
    value: 'SOCIAL',
    label: 'Social',
    badgeClass: 'bg-pink-50 text-pink-700 dark:bg-pink-950/60 dark:text-pink-300',
    icon: Share2,
  },
  {
    value: 'CLIENT',
    label: 'Client',
    badgeClass: 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300',
    icon: Users,
  },
  {
    value: 'OTHER',
    label: 'Other',
    badgeClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    icon: Shield,
  },
];

function getCategoryMeta(cat: SecretCategory) {
  return CATEGORIES.find((c) => c.value === cat) ?? CATEGORIES[CATEGORIES.length - 1];
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

async function triggerHapticTap() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {
    // ignore if haptics unsupported
  }
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function SecretSpacePage() {
  const pushToast = useUIStore((s) => s.pushToast);
  const queryClient = useQueryClient();

  // In-memory only vault session (never persisted to localStorage)
  const [vaultToken, setVaultToken] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(0);

  // Unlock form
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);

  // Filter & search
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | SecretCategory>('ALL');

  // Revealed secrets cache (in memory only, cleared on lock)
  const [revealedMap, setRevealedMap] = useState<Record<number, { secret: string; notes: string | null }>>({});
  const [visibleIds, setVisibleIds] = useState<Record<number, boolean>>({});
  const [revealingId, setRevealingId] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Create/Edit/Delete modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<SecretItemDTO | null>(null);
  const [deletingItem, setDeletingItem] = useState<SecretItemDTO | null>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<SecretCategory>('SERVER');
  const [url, setUrl] = useState('');
  const [username, setUsername] = useState('');
  const [secretValue, setSecretValue] = useState('');
  const [notes, setNotes] = useState('');

  const lockVault = useCallback(
    (reason?: string) => {
      setVaultToken(null);
      setExpiresAt(null);
      setRemainingSec(0);
      setRevealedMap({});
      setVisibleIds({});
      setModalOpen(false);
      setEditingItem(null);
      setDeletingItem(null);
      queryClient.removeQueries({ queryKey: ['secret-space-items'] });
      if (reason) pushToast('info', reason);
    },
    [pushToast, queryClient],
  );

  // Countdown timer & auto-lock on expiry
  useEffect(() => {
    if (!vaultToken || !expiresAt) return;
    const tick = () => {
      const left = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
      setRemainingSec(left);
      if (left <= 0) {
        lockVault('Secret Space auto-locked after 15 minutes');
      }
    };
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [vaultToken, expiresAt, lockVault]);

  const handleVaultError = useCallback(
    (err: unknown, fallback: string) => {
      if (axios.isAxiosError(err) && err.response?.data?.error?.code === 'VAULT_LOCKED') {
        lockVault('Vault session expired. Please unlock again.');
        return;
      }
      pushToast('error', getErrorMessage(err, fallback));
    },
    [lockVault, pushToast],
  );

  const unlockMutation = useMutation({
    mutationFn: () => secretSpaceApi.unlock(unlockPassword),
    onSuccess: (data) => {
      setVaultToken(data.vaultToken);
      setExpiresAt(new Date(data.expiresAt).getTime());
      setUnlockPassword('');
      setUnlockError(null);
      pushToast('success', 'Secret Space unlocked for 15 minutes');
    },
    onError: (err) => {
      setUnlockError(getErrorMessage(err, 'Incorrect admin password'));
    },
  });

  const itemsQuery = useQuery({
    queryKey: ['secret-space-items', vaultToken],
    queryFn: () => secretSpaceApi.list(vaultToken!),
    enabled: Boolean(vaultToken),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });

  useEffect(() => {
    if (itemsQuery.error) {
      handleVaultError(itemsQuery.error, 'Failed to load Secret Space items');
    }
  }, [itemsQuery.error, handleVaultError]);

  const createMutation = useMutation({
    mutationFn: () =>
      secretSpaceApi.create(
        {
          title: title.trim(),
          category,
          url: url.trim() || null,
          username: username.trim() || null,
          secret: secretValue,
          notes: notes.trim() || null,
        },
        vaultToken!,
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['secret-space-items'] });
      setModalOpen(false);
      pushToast('success', 'Credential encrypted and saved');
    },
    onError: (err) => handleVaultError(err, 'Failed to save credential'),
  });

  const updateMutation = useMutation({
    mutationFn: () =>
      secretSpaceApi.update(
        editingItem!.id,
        {
          title: title.trim(),
          category,
          url: url.trim() || null,
          username: username.trim() || null,
          ...(secretValue ? { secret: secretValue } : {}),
          notes: notes.trim() || null,
        },
        vaultToken!,
      ),
    onSuccess: (updated) => {
      setRevealedMap((prev) => {
        const next = { ...prev };
        delete next[updated.id];
        return next;
      });
      setVisibleIds((prev) => ({ ...prev, [updated.id]: false }));
      void queryClient.invalidateQueries({ queryKey: ['secret-space-items'] });
      setModalOpen(false);
      setEditingItem(null);
      pushToast('success', 'Credential updated');
    },
    onError: (err) => handleVaultError(err, 'Failed to update credential'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => secretSpaceApi.delete(id, vaultToken!),
    onSuccess: (_res, deletedId) => {
      setRevealedMap((prev) => {
        const next = { ...prev };
        delete next[deletedId];
        return next;
      });
      void queryClient.invalidateQueries({ queryKey: ['secret-space-items'] });
      setDeletingItem(null);
      pushToast('success', 'Credential deleted permanently');
    },
    onError: (err) => handleVaultError(err, 'Failed to delete credential'),
  });

  const ensureRevealed = async (id: number): Promise<{ secret: string; notes: string | null } | null> => {
    if (!vaultToken) return null;
    if (revealedMap[id]) return revealedMap[id];
    setRevealingId(id);
    try {
      const res = await secretSpaceApi.reveal(id, vaultToken);
      const entry = { secret: res.secret, notes: res.notes };
      setRevealedMap((prev) => ({ ...prev, [id]: entry }));
      return entry;
    } catch (err) {
      handleVaultError(err, 'Failed to reveal credential');
      return null;
    } finally {
      setRevealingId(null);
    }
  };

  const handleToggleReveal = async (id: number) => {
    if (visibleIds[id]) {
      setVisibleIds((prev) => ({ ...prev, [id]: false }));
      return;
    }
    const revealed = await ensureRevealed(id);
    if (revealed) {
      setVisibleIds((prev) => ({ ...prev, [id]: true }));
    }
  };

  const handleCopyText = async (value: string, key: string, label: string) => {
    const ok = await copyToClipboard(value);
    if (ok) {
      await triggerHapticTap();
      setCopiedKey(key);
      pushToast('success', `${label} copied to clipboard`);
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
    } else {
      pushToast('error', `Could not copy ${label.toLowerCase()}`);
    }
  };

  const handleCopySecret = async (id: number) => {
    const revealed = await ensureRevealed(id);
    if (!revealed) return;
    await handleCopyText(revealed.secret, `secret-${id}`, 'Secret');
  };

  const openCreateModal = () => {
    setEditingItem(null);
    setTitle('');
    setCategory('SERVER');
    setUrl('');
    setUsername('');
    setSecretValue('');
    setNotes('');
    setModalOpen(true);
  };

  const openEditModal = async (item: SecretItemDTO) => {
    setEditingItem(item);
    setTitle(item.title);
    setCategory(item.category);
    setUrl(item.url ?? '');
    setUsername(item.username ?? '');
    setSecretValue('');
    if (item.hasNotes) {
      const revealed = await ensureRevealed(item.id);
      setNotes(revealed?.notes ?? '');
    } else {
      setNotes('');
    }
    setModalOpen(true);
  };

  const handleSaveForm = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (!editingItem && !secretValue) return;
    if (editingItem) {
      updateMutation.mutate();
    } else {
      createMutation.mutate();
    }
  };

  const items = itemsQuery.data ?? [];
  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedCategory !== 'ALL' && item.category !== selectedCategory) return false;
      if (!q) return true;
      return `${item.title} ${item.category} ${item.url ?? ''} ${item.username ?? ''}`.toLowerCase().includes(q);
    });
  }, [items, search, selectedCategory]);

  const formattedCountdown = `${String(Math.floor(remainingSec / 60)).padStart(2, '0')}:${String(remainingSec % 60).padStart(2, '0')}`;

  // ============================================================================
  // LOCKED STATE — VAULT UNLOCK SCREEN
  // ============================================================================
  if (!vaultToken) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center px-2 py-8">
        <div className="glass-panel w-full max-w-md p-6 sm:p-8">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-600/25">
              <ShieldCheck className="h-7 w-7" />
            </div>
            <h1 className="mt-4 text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              Secret Space
            </h1>
            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
              Admin-only AES-256-GCM encrypted credential vault. Re-enter your administrator password to unlock for 15
              minutes.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!unlockPassword) return;
              setUnlockError(null);
              unlockMutation.mutate();
            }}
            className="mt-6 space-y-4"
          >
            {unlockError && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                {unlockError}
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Admin Password
              </label>
              <PasswordInput
                required
                autoFocus
                autoComplete="current-password"
                value={unlockPassword}
                onChange={(e) => setUnlockPassword(e.target.value)}
                placeholder="Enter your account password"
                leftIcon={<Lock className="h-4 w-4" />}
                className="glass-input"
                toggleLabel="admin password"
              />
            </div>

            <button
              type="submit"
              disabled={unlockMutation.isPending || !unlockPassword}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {unlockMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Unlocking Vault...
                </>
              ) : (
                <>
                  <KeyRound className="h-4 w-4" />
                  Unlock Secret Space
                </>
              )}
            </button>
          </form>

          <p className="mt-4 text-center text-[11px] text-slate-400">
            Secrets are encrypted at rest, never cached in Redis, and auto-lock after 15 minutes.
          </p>
        </div>
      </div>
    );
  }

  // ============================================================================
  // UNLOCKED STATE — CREDENTIAL VAULT
  // ============================================================================
  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="glass-panel flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">Secret Space</h1>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                <Clock className="h-3 w-3" />
                Unlocked · {formattedCountdown}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Encrypted VPS logins, hosting panels, API keys, and client credentials.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => lockVault('Secret Space locked')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Lock className="h-3.5 w-3.5 text-amber-500" />
            Lock Now
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-500"
          >
            <Plus className="h-4 w-4" />
            Add Secret
          </button>
        </div>
      </div>

      {/* Search + Category Pills */}
      <div className="space-y-3">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, URL, username, or category..."
            className="glass-input min-h-[42px] w-full pr-3 pl-9 text-sm"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedCategory('ALL')}
            className={`min-h-[34px] rounded-full px-3 text-xs font-semibold transition ${
              selectedCategory === 'ALL'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            All ({items.length})
          </button>
          {CATEGORIES.map((cat) => {
            const count = items.filter((i) => i.category === cat.value).length;
            const active = selectedCategory === cat.value;
            return (
              <button
                key={cat.value}
                type="button"
                onClick={() => setSelectedCategory(cat.value)}
                className={`min-h-[34px] rounded-full px-3 text-xs font-semibold transition ${
                  active
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {cat.label}
                {count > 0 ? ` (${count})` : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* Credential Cards */}
      {itemsQuery.isLoading ? (
        <div className="glass-panel flex items-center justify-center gap-2 p-10 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
          Loading encrypted vault...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="glass-panel flex flex-col items-center justify-center p-10 text-center">
          <KeyRound className="h-9 w-9 text-slate-300 dark:text-slate-600" />
          <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
            {items.length === 0 ? 'No credentials stored yet' : 'No matching credentials'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {items.length === 0
              ? 'Add your first server login, hosting panel, domain registrar, or API key.'
              : 'Try adjusting your search or category filter.'}
          </p>
          {items.length === 0 && (
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Add First Secret
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredItems.map((item) => {
            const catMeta = getCategoryMeta(item.category);
            const CatIcon = catMeta.icon;
            const revealed = revealedMap[item.id];
            const isVisible = Boolean(visibleIds[item.id]);
            const isLoadingReveal = revealingId === item.id;

            return (
              <div
                key={item.id}
                className="glass-panel flex flex-col justify-between gap-3.5 p-4 transition hover:border-indigo-200 dark:hover:border-indigo-900/60"
              >
                <div className="space-y-3">
                  {/* Top Row: Title + Category + Actions */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${catMeta.badgeClass}`}
                      >
                        <CatIcon className="h-3 w-3" />
                        {catMeta.label}
                      </span>
                      <h3 className="mt-1.5 truncate text-sm font-bold text-slate-900 dark:text-white">
                        {item.title}
                      </h3>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void openEditModal(item)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
                        title="Edit credential"
                        aria-label="Edit credential"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingItem(item)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                        title="Delete credential"
                        aria-label="Delete credential"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* URL */}
                  {item.url && (
                    <a
                      href={normalizeUrl(item.url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-full items-center gap-1.5 truncate text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{item.url}</span>
                    </a>
                  )}

                  {/* Username */}
                  {item.username && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">Username</p>
                        <p className="truncate font-mono text-xs text-slate-800 dark:text-slate-200">
                          {item.username}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(item.username!, `user-${item.id}`, 'Username')}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-white hover:text-indigo-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
                        title="Copy username"
                        aria-label="Copy username"
                      >
                        {copiedKey === `user-${item.id}` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  )}

                  {/* Secret Field with Eye Reveal + 1-Tap Copy */}
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                        Secret / Password
                      </p>
                      <p className="mt-0.5 truncate font-mono text-xs text-slate-900 dark:text-slate-100">
                        {isVisible && revealed ? revealed.secret : '••••••••••••'}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={isLoadingReveal}
                        onClick={() => void handleToggleReveal(item.id)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-white hover:text-indigo-600 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
                        title={isVisible ? 'Hide secret' : 'Reveal secret'}
                        aria-label={isVisible ? 'Hide secret' : 'Reveal secret'}
                      >
                        {isLoadingReveal ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : isVisible ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={isLoadingReveal}
                        onClick={() => void handleCopySecret(item.id)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-white hover:text-indigo-600 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
                        title="Copy secret"
                        aria-label="Copy secret"
                      >
                        {copiedKey === `secret-${item.id}` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Encrypted Notes Preview */}
                  {item.hasNotes && (
                    <div className="rounded-lg border border-slate-100 bg-white/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900/60">
                      <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                        <FileText className="h-3 w-3" />
                        Notes
                      </div>
                      {isVisible && revealed?.notes ? (
                        <p className="mt-1 whitespace-pre-wrap text-xs text-slate-700 dark:text-slate-300">
                          {revealed.notes}
                        </p>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleToggleReveal(item.id)}
                          className="mt-1 text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                        >
                          Tap eye or here to view encrypted notes
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-400 dark:border-slate-800">
                  <span>Updated {new Date(item.updatedAt).toLocaleDateString()}</span>
                  <span className="truncate">by {item.updatedBy.name}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Secret Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingItem ? `Edit Secret — ${editingItem.title}` : 'Add New Secret'}
        subtitle={
          editingItem
            ? 'Leave the secret field blank to keep the existing encrypted value.'
            : 'All secrets and notes are encrypted at rest with AES-256-GCM.'
        }
        size="md"
      >
        <form onSubmit={handleSaveForm} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Title *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Production VPS Root"
                className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as SecretCategory)}
                className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                URL / Host (Optional)
              </label>
              <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://panel.example.com"
                className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Username / Email (Optional)
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="root or admin@domain.com"
                className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Secret / Password / API Key {editingItem ? '(Leave blank to keep existing)' : '*'}
            </label>
            <PasswordInput
              required={!editingItem}
              autoComplete="new-password"
              value={secretValue}
              onChange={(e) => setSecretValue(e.target.value)}
              placeholder={editingItem ? 'Enter new secret to replace existing' : 'Enter password, token, or key'}
              toggleLabel="credential secret"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Encrypted Notes (Optional)
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="SSH port, recovery codes, billing notes..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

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
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {(createMutation.isPending || updateMutation.isPending) && (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              )}
              {editingItem ? 'Save Changes' : 'Encrypt & Save'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deletingItem)}
        onClose={() => setDeletingItem(null)}
        title={`Delete "${deletingItem?.title ?? ''}"?`}
        subtitle="This permanently deletes the encrypted credential from Secret Space."
        size="sm"
      >
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => setDeletingItem(null)}
            className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleteMutation.isPending}
            onClick={() => deletingItem && deleteMutation.mutate(deletingItem.id)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
          >
            {deleteMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Delete Permanently
          </button>
        </div>
      </Modal>
    </div>
  );
}
