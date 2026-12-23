import { AlertTriangle, RefreshCw } from 'lucide-react';

interface QueryErrorProps {
  title: string;
  onRetry: () => void;
  retrying?: boolean;
}

export function QueryError({ title, onRetry, retrying = false }: QueryErrorProps) {
  return (
    <div role="alert" className="glass-panel flex flex-col items-center gap-3 p-8 text-center">
      <AlertTriangle className="h-8 w-8 text-amber-500" aria-hidden="true" />
      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">{title}</h2>
      <p className="text-xs text-slate-500 dark:text-slate-400">Check your connection and try again.</p>
      <button type="button" onClick={onRetry} disabled={retrying} className="glass-btn inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold disabled:opacity-50">
        <RefreshCw className={`h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`} aria-hidden="true" />
        {retrying ? 'Retrying…' : 'Try again'}
      </button>
    </div>
  );
}
