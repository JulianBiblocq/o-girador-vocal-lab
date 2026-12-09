/**
 * TripleSyncTargetBadge.tsx
 * Pastille d'état SVG monochrome réutilisable pour les cartes du Bilan Triple Sync (< 55 L utiles).
 */
import React from 'react';
import { AlertTriangle, CheckCircle2, Circle, Loader2 } from 'lucide-react';
import type { TripleSyncTargetState } from '../../utils/tripleSyncStatusHelper';
import type { SyncStepStatus } from '../../hooks/useTripleSyncRunner';

export const TripleSyncTargetBadge: React.FC<{
  state: TripleSyncTargetState;
  stepStatus: SyncStepStatus;
  t: (k: any) => string;
}> = ({ state, stepStatus, t }) => {
  if (stepStatus === 'running') {
    return (
      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/50 text-[#9a3412] dark:text-amber-300 text-[10px] font-bold inline-flex items-center gap-1">
        <Loader2 className="w-3 h-3 animate-spin shrink-0" />
      </span>
    );
  }
  if (stepStatus === 'error') {
    return (
      <span className="px-1.5 py-0.5 rounded bg-red-600/15 border border-red-500/50 text-red-700 dark:text-red-300 text-[10px] font-bold inline-flex items-center gap-1">
        <AlertTriangle className="w-3 h-3 shrink-0" />
      </span>
    );
  }
  if (state === 'synced' || stepStatus === 'done') {
    return (
      <span className="px-1.5 py-0.5 rounded bg-emerald-700/15 border border-emerald-600/50 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold inline-flex items-center gap-1">
        <CheckCircle2 className="w-3 h-3 shrink-0" />
        <span>{t('tripleSyncStateSynced')}</span>
      </span>
    );
  }
  if (state === 'ready') {
    return (
      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/50 text-[#9a3412] dark:text-amber-300 text-[10px] font-bold inline-flex items-center gap-1">
        <Circle className="w-2.5 h-2.5 fill-current shrink-0" />
        <span>{t('tripleSyncStateReady')}</span>
      </span>
    );
  }
  return (
    <span className="px-1.5 py-0.5 rounded border border-[var(--cordel-border-sub)] text-[var(--cordel-secondary-text)] text-[10px] font-bold inline-flex items-center gap-1">
      <Circle className="w-2.5 h-2.5 shrink-0" />
      <span>{t('tripleSyncStateIncomplete')}</span>
    </span>
  );
};
