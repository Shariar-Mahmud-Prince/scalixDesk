import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { useUIStore } from '../../store/ui.store';

export function ToastContainer() {
  const { toasts, dismissToast } = useUIStore();
  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] left-4 z-[100] ml-auto flex max-w-sm flex-col gap-2 lg:bottom-4">
      {toasts.map((toast) => {
        const icon =
          toast.kind === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
          ) : toast.kind === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
          ) : (
            <Info className="h-4 w-4 shrink-0 text-indigo-500" />
          );

        return (
          <div
            key={toast.id}
            role={toast.kind === 'error' ? 'alert' : 'status'}
            className="glass-modal pointer-events-auto flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-sm text-slate-800 dark:text-slate-100"
          >
            <span className="mt-0.5">{icon}</span>
            <p className="flex-1 text-xs leading-5 font-medium">{toast.message}</p>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
