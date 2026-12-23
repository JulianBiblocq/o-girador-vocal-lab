/**
 * CordelToastHost.tsx
 * Récepteur global des notifications `app-toast`, file empilable bornée à 4 éléments,
 * auto-fermeture 4 s, bouton fermer et esthétique Cordel Jour/Nuit.
 */
import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import {
  MAX_VISIBLE_TOASTS,
  TOAST_BORDER_BY_TYPE,
  normalizeAppToastDetail,
  type AppToastType,
  type NormalizedAppToast,
} from './cordelToastHelpers';

export { normalizeAppToastDetail, type AppToastType, type NormalizedAppToast };

interface ToastQueueItem extends NormalizedAppToast {
  id: string;
}

function renderToastIcon(type: AppToastType): React.ReactNode {
  if (type === 'success') return <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />;
  if (type === 'warning') return <AlertTriangle className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />;
  if (type === 'error') return <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />;
  return <Info className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />;
}

export const CordelToastHost: React.FC = () => {
  const { t } = useLanguage();
  const [toasts, setToasts] = useState<ToastQueueItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());
  const seqRef = useRef<number>(0);

  const clearTimer = (id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
  };

  const dismissToast = (id: string) => {
    clearTimer(id);
    setToasts((prev) => prev.filter((item) => item.id !== id));
  };

  useEffect(() => {
    const timers = timersRef.current;
    const onToast = (event: Event) => {
      const normalized = normalizeAppToastDetail((event as CustomEvent<unknown>).detail);
      if (!normalized) return;
      seqRef.current += 1;
      const id = `toast-${Date.now()}-${seqRef.current}`;
      timers.set(id, window.setTimeout(() => dismissToast(id), normalized.durationMs));
      setToasts((prev) => {
        const next = [...prev, { ...normalized, id }];
        while (next.length > MAX_VISIBLE_TOASTS) {
          const evicted = next.shift();
          if (evicted) clearTimer(evicted.id);
        }
        return next;
      });
    };
    window.addEventListener('app-toast', onToast);
    return () => {
      window.removeEventListener('app-toast', onToast);
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="false"
      className="fixed bottom-4 right-4 z-[600] flex flex-col gap-2 max-w-[360px] w-[calc(100vw-2rem)] pointer-events-none font-mono text-xs"
    >
      {toasts.map((item) => (
        <div
          key={item.id}
          className={`pointer-events-auto cordel-card bg-[var(--cordel-surface)] text-[var(--cordel-text)] border border-[var(--cordel-border)] shadow-xl rounded px-3 py-2.5 flex items-start gap-2 ${TOAST_BORDER_BY_TYPE[item.type]}`}
        >
          {renderToastIcon(item.type)}
          <span className="flex-1 leading-snug break-words">{item.message}</span>
          <button
            type="button"
            onClick={() => dismissToast(item.id)}
            aria-label={t('toastCloseLabel')}
            className="p-0.5 rounded opacity-70 hover:opacity-100 hover:bg-black/10 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};
