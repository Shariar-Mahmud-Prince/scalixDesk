import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Layers, Lock, Mail, Moon, Sun } from 'lucide-react';
import { authApi } from '../api/client';
import { PasswordInput } from '../components/ui/PasswordInput';
import { useAuthStore } from '../store/auth.store';
import { resolveIsDark, useUIStore } from '../store/ui.store';
import { getErrorMessage } from '../lib/api';

type AutofillBridge = { request?: () => void; commit?: () => void };

function autofillBridge(): AutofillBridge | undefined {
  return (window as Window & { ScalixAutofill?: AutofillBridge }).ScalixAutofill;
}

function notifyAutofill(action: keyof AutofillBridge): void {
  try {
    autofillBridge()?.[action]?.();
  } catch {
    // Google Password Manager is optional when the Android bridge is unavailable.
  }
}

function readField(id: string, fallback: string): string {
  const element = document.getElementById(id);
  if (element instanceof HTMLInputElement && element.value) return element.value;
  return fallback;
}

export function LoginPage() {
  const user = useAuthStore((s) => s.user);
  const setSessionAndPersist = useAuthStore((s) => s.setSessionAndPersist);
  const { theme, toggleTheme } = useUIStore();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || '/';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const syncAutofill = () => {
      const filledEmail = readField('username', '');
      const filledPassword = readField('password', '');
      if (filledEmail) setEmail(filledEmail);
      if (filledPassword) setPassword(filledPassword);
    };
    const timer = window.setInterval(syncAutofill, 400);
    document.addEventListener('focusout', syncAutofill);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('focusout', syncAutofill);
    };
  }, []);

  if (user) {
    return <Navigate to={from} replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const emailValue = readField('username', email).trim();
      const passwordValue = readField('password', password);
      const data = await authApi.login(emailValue, passwordValue);
      notifyAutofill('commit');
      window.setTimeout(() => {
        void setSessionAndPersist(data).then(() => navigate(from, { replace: true }));
      }, 400);
    } catch (err) {
      setError(getErrorMessage(err, 'Invalid credentials'));
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center px-4 py-12">
      <button
        type="button"
        onClick={toggleTheme}
        className="glass-btn absolute top-5 right-5 p-2.5"
        title="Toggle theme"
        aria-label="Toggle theme"
      >
        {resolveIsDark(theme) ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>

      <div className="w-full max-w-sm">
        <div className="mb-7 flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-sky-500 text-white shadow-xl shadow-indigo-600/30">
            <Layers className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Sign in to ScalixDesk
          </h1>
          <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
            Member boards, cross-team assignments &amp; private project spaces.
          </p>
        </div>

        <form method="post" action="/login" autoComplete="on" onSubmit={handleSubmit} className="glass-panel space-y-4 p-6">
          {error && (
            <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-200">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="username" className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Work Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="username"
                name="username"
                type="email"
                required
                autoFocus
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onInput={(e) => setEmail(e.currentTarget.value)}
                onFocus={() => notifyAutofill('request')}
                placeholder="you@company.com"
                className="glass-input w-full py-2.5 pr-3 pl-9 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="password" className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Password
            </label>
            <PasswordInput
              id="password"
              name="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onInput={(e) => setPassword(e.currentTarget.value)}
              onFocus={() => notifyAutofill('request')}
              placeholder="••••••••"
              leftIcon={<Lock className="h-4 w-4" />}
              className="glass-input"
              toggleLabel="password"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-600/30 transition hover:from-indigo-500 hover:to-violet-500 disabled:opacity-50"
          >
            {submitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p className="mt-5 text-center text-[11px] text-slate-500 dark:text-slate-400">
          Accounts are provisioned by your workspace administrator.
        </p>
      </div>
    </div>
  );
}
