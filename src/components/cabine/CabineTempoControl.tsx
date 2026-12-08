/**
 * CabineTempoControl.tsx
 * Contrôle « Tempo de prise » toujours déverrouillé en Cabine (Par bloc ET Prise continue),
 * avec pas -5 / -1 / saisie 30..240 / +1 / +5 / Tap, portée Ce bloc | Tout le chant
 * et badges d'écart Sequenciador + suspension éventuelle du bounce Batuque (< 120 L utiles).
 */
import React, { useCallback, useRef, useState } from 'react';
import { AlertTriangle, Drum, Hand, Lock } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { NumericDraftInput } from '../ui/NumericDraftInput';

export type CabineTempoScope = 'active' | 'all';

export interface CabineTempoControlProps {
  takeBpm: number;
  projectBpm: number;
  scope: CabineTempoScope;
  onChangeScope: (scope: CabineTempoScope) => void;
  onChangeTakeBpm: (nextBpm: number) => void;
  isSequenciadorLocked: boolean;
  isContinuousMode: boolean;
  isBackingSuspended?: boolean;
  backingReferenceBpm?: number | null;
  disabled?: boolean;
}

const MIN_TAKE_BPM = 30;
const MAX_TAKE_BPM = 240;

function clampTakeBpm(bpm: number): number {
  return Math.max(MIN_TAKE_BPM, Math.min(MAX_TAKE_BPM, Math.round(bpm)));
}

export const CabineTempoControl: React.FC<CabineTempoControlProps> = ({
  takeBpm,
  projectBpm,
  scope,
  onChangeScope,
  onChangeTakeBpm,
  isSequenciadorLocked,
  isContinuousMode,
  isBackingSuspended = false,
  backingReferenceBpm = null,
  disabled = false,
}) => {
  const { t } = useLanguage();
  const [tapCount, setTapCount] = useState(0);
  const tapTimesRef = useRef<number[]>([]);

  const applyBpm = useCallback(
    (next: number) => {
      if (disabled) return;
      onChangeTakeBpm(clampTakeBpm(next));
    },
    [disabled, onChangeTakeBpm]
  );

  const handleTap = useCallback(() => {
    if (disabled) return;
    const now = performance.now();
    const recent = [...tapTimesRef.current.filter((ts) => now - ts < 2600), now].slice(-6);
    tapTimesRef.current = recent;
    setTapCount(recent.length);
    if (recent.length >= 3) {
      const intervals = recent.slice(1).map((ts, idx) => ts - recent[idx]).sort((a, b) => a - b);
      const medianMs = Math.max(200, intervals[Math.floor(intervals.length / 2)]);
      applyBpm(60000 / medianMs);
    }
  }, [disabled, applyBpm]);

  const roundedTake = Math.round(takeBpm);
  const roundedProj = Math.round(projectBpm);
  const hasDivergence = roundedTake !== roundedProj;
  const effectiveScope: CabineTempoScope = isContinuousMode ? 'all' : scope;

  return (
    <div className="flex flex-col gap-1.5 px-2.5 py-2 rounded cordel-card-sm border border-[var(--cordel-border-sub)] text-[11px] font-mono select-none">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-theme-ink inline-flex items-center gap-1">
            <Drum className="w-3.5 h-3.5 text-[#9a3412] dark:text-amber-300 shrink-0" />
            <span>{t('cabineTakeTempoLabel')}</span>
          </span>

          <div className="inline-flex items-center rounded cordel-card-sm overflow-hidden">
            <button
              type="button"
              disabled={disabled}
              onClick={() => applyBpm(roundedTake - 5)}
              className="px-1.5 py-1 hover:bg-amber-500/20 font-bold cursor-pointer disabled:opacity-45"
            >
              -5
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => applyBpm(roundedTake - 1)}
              className="px-1.5 py-1 hover:bg-amber-500/20 font-bold cursor-pointer disabled:opacity-45 border-l border-[var(--cordel-border-sub)]"
            >
              -1
            </button>
            <NumericDraftInput
              min={MIN_TAKE_BPM}
              max={MAX_TAKE_BPM}
              value={roundedTake}
              disabled={disabled}
              onChange={applyBpm}
              className="w-12 bg-transparent text-center font-mono font-black text-xs py-0.5 text-[#9a3412] dark:text-amber-300 border-x border-[var(--cordel-border-sub)]"
            />
            <button
              type="button"
              disabled={disabled}
              onClick={() => applyBpm(roundedTake + 1)}
              className="px-1.5 py-1 hover:bg-amber-500/20 font-bold cursor-pointer disabled:opacity-45 border-r border-[var(--cordel-border-sub)]"
            >
              +1
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => applyBpm(roundedTake + 5)}
              className="px-1.5 py-1 hover:bg-amber-500/20 font-bold cursor-pointer disabled:opacity-45"
            >
              +5
            </button>
          </div>

          <button
            type="button"
            disabled={disabled}
            onClick={handleTap}
            className="px-2 py-1 cordel-btn font-bold inline-flex items-center gap-1 rounded cursor-pointer disabled:opacity-45"
          >
            <Hand className="w-3 h-3 text-theme-accent" />
            <span>Tap{tapCount >= 2 ? ` (${tapCount})` : ''}</span>
          </button>
        </div>

        <div className="inline-flex items-center rounded cordel-card-sm p-0.5">
          <button
            type="button"
            disabled={disabled || isContinuousMode}
            onClick={() => onChangeScope('active')}
            className={`px-2 py-0.5 rounded font-bold cursor-pointer disabled:opacity-45 ${
              effectiveScope === 'active'
                ? 'bg-theme-wood text-[var(--cordel-on-primary)]'
                : 'opacity-75 hover:opacity-100'
            }`}
          >
            {t('cabineScopeBlockBtn')}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChangeScope('all')}
            className={`px-2 py-0.5 rounded font-bold cursor-pointer disabled:opacity-45 ${
              effectiveScope === 'all'
                ? 'bg-theme-wood text-[var(--cordel-on-primary)]'
                : 'opacity-75 hover:opacity-100'
            }`}
          >
            {t('cabineScopeSongBtn')}
          </button>
        </div>
      </div>

      {(hasDivergence || (isBackingSuspended && backingReferenceBpm)) && (
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--cordel-border-sub)]">
          {hasDivergence && (
            <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/50 text-[#9a3412] dark:text-amber-300 font-bold inline-flex items-center gap-1">
              {isSequenciadorLocked && <Lock className="w-3 h-3 shrink-0" />}
              <span>
                {t(
                  isSequenciadorLocked
                    ? 'cabineTempoSeqDivergenceBadge'
                    : 'cabineTempoLocalDivergenceBadge',
                  { officialBpm: roundedProj, takeBpm: roundedTake }
                )}
              </span>
            </span>
          )}
          {isBackingSuspended && backingReferenceBpm && (
            <span className="px-2 py-0.5 rounded bg-amber-600/20 border border-amber-500/60 text-amber-900 dark:text-amber-200 font-bold inline-flex items-center gap-1">
              <AlertTriangle className="w-3 h-3 shrink-0" />
              <span>
                {t('cabineBackingSuspendedBadge', {
                  refBpm: Math.round(backingReferenceBpm),
                  takeBpm: roundedTake,
                })}
              </span>
            </span>
          )}
        </div>
      )}
    </div>
  );
};
