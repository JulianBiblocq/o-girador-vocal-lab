/**
 * ScaleTuningCentsAndPicker.tsx
 * Contrôles compacts d'ajustement manuel en cents (`-5c / +5c / 0c Brut`) et sélecteur
 * enharmonique Tonique/Mode extraits de `ScaleTuningBanner.tsx` (<= 95 L utiles).
 */
import React from 'react';
import { Minus, Plus, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { ScaleType } from '../../audio/scaleQuantizer';
import {
  formatPitchClassLetter,
  formatPitchClassSolfege,
  shouldPreferFlatsForScale,
} from '../../utils/enharmonicNoteFormatter';
import { NOTE_NAMES } from '../../utils/noteUtils';
import { useLanguage } from '../../i18n/LanguageContext';

const MODE_LIST: Array<{ key: ScaleType; fr: string; br: string }> = [
  { key: 'natural_minor', fr: 'Mineur', br: 'Menor' },
  { key: 'major', fr: 'Majeur', br: 'Maior' },
  { key: 'dorian', fr: 'Dorien', br: 'Dórico' },
  { key: 'mixolydian', fr: 'Mixolydien', br: 'Mixolídio' },
  { key: 'pentatonic_minor', fr: 'Pentatonique Min.', br: 'Pentatônica Men.' },
  { key: 'pentatonic_major', fr: 'Pentatonique Maj.', br: 'Pentatônica Mai.' },
];

const formatCents = (c: number): string => (c === 0 ? '0c' : `${c > 0 ? '+' : ''}${c}c`);

export interface ScaleTuningCentsStepperProps {
  vocalTuningCents: number;
  canResetRaw: boolean;
  onAdjustDelta?: (deltaCents: number) => void;
  onChangeCents?: (cents: number) => void;
  onResetRaw?: () => void;
}

export const ScaleTuningCentsStepper: React.FC<ScaleTuningCentsStepperProps> = ({
  vocalTuningCents,
  canResetRaw,
  onAdjustDelta,
  onChangeCents,
  onResetRaw,
}) => {
  const { t } = useLanguage();
  return (
    <div className="flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--cordel-surface)] border border-[var(--cordel-border-sub)]">
      <SlidersHorizontal className="w-3 h-3 text-[#9a3412] dark:text-amber-300 shrink-0" />
      <span className="text-[11px] font-bold">{t('scaleBannerTuningLabel')}</span>
      <button
        type="button"
        onClick={() => (onAdjustDelta ? onAdjustDelta(-5) : onChangeCents?.(vocalTuningCents - 5))}
        className="px-1.5 py-0.5 rounded cordel-btn font-bold inline-flex items-center cursor-pointer"
        title="-5 cents"
      >
        <Minus className="w-2.5 h-2.5 mr-0.5" />5c
      </button>
      <span className="min-w-[42px] text-center font-black text-emerald-800 dark:text-emerald-300">
        {formatCents(vocalTuningCents)}
      </span>
      <button
        type="button"
        onClick={() => (onAdjustDelta ? onAdjustDelta(5) : onChangeCents?.(vocalTuningCents + 5))}
        className="px-1.5 py-0.5 rounded cordel-btn font-bold inline-flex items-center cursor-pointer"
        title="+5 cents"
      >
        <Plus className="w-2.5 h-2.5 mr-0.5" />5c
      </button>
      <button
        type="button"
        onClick={() => (onResetRaw ? onResetRaw() : onChangeCents?.(0))}
        disabled={!canResetRaw}
        className={`px-1.5 py-0.5 rounded border text-[10.5px] font-bold inline-flex items-center gap-0.5 ${
          !canResetRaw
            ? 'opacity-45 cursor-not-allowed border-transparent'
            : 'cordel-card-sm hover:border-amber-500 cursor-pointer'
        }`}
      >
        <RotateCcw className="w-2.5 h-2.5" />
        <span>{t('scaleBannerRawBtn')}</span>
      </button>
    </div>
  );
};

export interface ScaleTuningManualPickerProps {
  tonic: string;
  pickerMode: ScaleType;
  onSelectScale: (tonic: string, mode: ScaleType) => void;
}

export const ScaleTuningManualPicker: React.FC<ScaleTuningManualPickerProps> = ({
  tonic,
  pickerMode,
  onSelectScale,
}) => {
  const { language } = useLanguage();
  const isBr = language === 'br';
  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--cordel-border-sub)]">
      <select
        value={tonic}
        onChange={(e) => onSelectScale(e.target.value, pickerMode)}
        className="cordel-card-sm px-2 py-0.5 font-bold rounded cursor-pointer"
      >
        {NOTE_NAMES.map((n, i) => {
          const optFlats = shouldPreferFlatsForScale(i, pickerMode);
          return (
            <option key={n} value={n}>
              {formatPitchClassSolfege(i, language, optFlats)} ({formatPitchClassLetter(i, optFlats)})
            </option>
          );
        })}
      </select>
      <select
        value={pickerMode}
        onChange={(e) => onSelectScale(tonic, e.target.value as ScaleType)}
        className="cordel-card-sm px-2 py-0.5 font-bold rounded cursor-pointer"
      >
        {MODE_LIST.map((m) => (
          <option key={m.key} value={m.key}>{isBr ? m.br : m.fr}</option>
        ))}
      </select>
    </div>
  );
};
