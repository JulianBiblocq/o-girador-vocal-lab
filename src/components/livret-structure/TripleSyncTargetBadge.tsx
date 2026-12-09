/**
 * TripleSyncTargetBadge.tsx
 * Pastille d'état SVG monochrome lisible (icône + libellé court explicite + info-bulle FR/PT-BR)
 * pour les 3 cartes du Bilan Triple Sync — zéro badge muet (< 80 L utiles).
 */
import React from 'react';
import { AlertTriangle, CheckCircle2, Circle, Loader2 } from 'lucide-react';
import type { TripleSyncTargetBadgeInfo, TripleSyncTargetState } from '../../utils/tripleSyncStatusHelper';
import type { SyncStepStatus } from '../../hooks/useTripleSyncRunner';

interface TripleSyncTargetBadgeProps {
  state: TripleSyncTargetState;
  stepStatus: SyncStepStatus;
  badge?: TripleSyncTargetBadgeInfo;
  errorMessage?: string;
  t: (k: any, params?: Record<string, string | number>) => string;
}

export const TripleSyncTargetBadge: React.FC<TripleSyncTargetBadgeProps> = ({
  state,
  stepStatus,
  badge,
  errorMessage,
  t,
}) => {
  if (stepStatus === 'running') {
    const label = t('tripleSyncStateRunning');
    const tip = t('tripleSyncTipRunning');
    return (
      <span
        title={tip}
        aria-label={`${label} — ${tip}`}
        className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/50 text-[#9a3412] dark:text-amber-300 text-[10px] font-bold inline-flex items-center gap-1 shrink-0"
      >
        <Loader2 className="w-3 h-3 animate-spin shrink-0" />
        <span>{label}</span>
      </span>
    );
  }

  if (stepStatus === 'error') {
    const label = t('tripleSyncStateError');
    const tip = errorMessage ? t('tripleSyncTipError', { err: errorMessage }) : t('tripleSyncTipErrorGeneric');
    return (
      <span
        title={tip}
        aria-label={`${label} — ${tip}`}
        className="px-1.5 py-0.5 rounded bg-red-600/15 border border-red-500/50 text-red-700 dark:text-red-300 text-[10px] font-bold inline-flex items-center gap-1 shrink-0"
      >
        <AlertTriangle className="w-3 h-3 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }

  if (stepStatus === 'awaiting_modal') {
    const label = t('tripleSyncStateAwaitingModal');
    const tip = t('tripleSyncTipAwaitingModal');
    return (
      <span
        title={tip}
        aria-label={`${label} — ${tip}`}
        className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/50 text-[#9a3412] dark:text-amber-300 text-[10px] font-bold inline-flex items-center gap-1 shrink-0"
      >
        <AlertTriangle className="w-3 h-3 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }

  if (stepStatus === 'done') {
    const label = t('tripleSyncStateSynced');
    const tip = badge?.tooltip || t('tripleSyncTipDone');
    return (
      <span
        title={tip}
        aria-label={`${label} — ${tip}`}
        className="px-1.5 py-0.5 rounded bg-emerald-700/15 border border-emerald-600/50 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold inline-flex items-center gap-1 shrink-0"
      >
        <CheckCircle2 className="w-3 h-3 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }

  const tone = badge?.tone ?? (state === 'synced' ? 'synced' : state === 'ready' ? 'ready' : 'incomplete');
  const label = badge?.label
    || (state === 'synced' ? t('tripleSyncStateSynced') : state === 'ready' ? t('tripleSyncStateReady') : t('tripleSyncStateIncomplete'));
  const tip = badge?.tooltip || label;

  if (tone === 'synced') {
    return (
      <span
        title={tip}
        aria-label={`${label} — ${tip}`}
        className="px-1.5 py-0.5 rounded bg-emerald-700/15 border border-emerald-600/50 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold inline-flex items-center gap-1 shrink-0"
      >
        <CheckCircle2 className="w-3 h-3 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }

  if (tone === 'warning') {
    return (
      <span
        title={tip}
        aria-label={`${label} — ${tip}`}
        className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/55 text-[#9a3412] dark:text-amber-300 text-[10px] font-bold inline-flex items-center gap-1 shrink-0"
      >
        <AlertTriangle className="w-3 h-3 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }

  if (tone === 'ready') {
    return (
      <span
        title={tip}
        aria-label={`${label} — ${tip}`}
        className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/50 text-[#9a3412] dark:text-amber-300 text-[10px] font-bold inline-flex items-center gap-1 shrink-0"
      >
        <Circle className="w-2.5 h-2.5 fill-current shrink-0" />
        <span>{label}</span>
      </span>
    );
  }

  return (
    <span
      title={tip}
      aria-label={`${label} — ${tip}`}
      className="px-1.5 py-0.5 rounded border border-[var(--cordel-border-sub)] text-[var(--cordel-secondary-text)] text-[10px] font-bold inline-flex items-center gap-1 shrink-0"
    >
      <Circle className="w-2.5 h-2.5 shrink-0" />
      <span>{label}</span>
    </span>
  );
};
