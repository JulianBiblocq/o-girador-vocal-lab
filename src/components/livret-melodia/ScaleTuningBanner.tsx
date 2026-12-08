/**
 * ScaleTuningBanner.tsx
 * Bandeau Cordel bilingue (FR / PT-BR) d'affichage et de pilotage direct de la Tonalité
 * et de l'accordage vocal studio en cents (`vocalTuningCents`) au-dessus du Piano Roll (<= 180 L utiles).
 */
import React, { useState } from 'react';
import { Check, Lock, Minus, Music2, Plus, RefreshCw, RotateCcw, SlidersHorizontal, Unlock, X } from 'lucide-react';
import type { ProjectScaleSuggestion } from '../../types/toadaProject.types';
import type { ScaleType } from '../../audio/scaleQuantizer';
import { formatProjectScaleLabel, getKeySignatureInfo, SOLFEGE_NOTE_NAMES, SOLFEGE_NOTE_NAMES_BR } from '../../audio/projectScaleAnalyzer';
import { NOTE_NAMES } from '../../utils/noteUtils';
import { useLanguage } from '../../i18n/LanguageContext';

export interface ScaleTuningBannerProps {
  isOpen: boolean;
  tonic: string;
  scaleType: ScaleType;
  scaleLockEnabled: boolean;
  vocalTuningCents: number;
  activePhraseTuningCents?: number;
  hasAnyNonZeroTuning?: boolean;
  pendingConfirmation: boolean;
  suggestion?: ProjectScaleSuggestion | null;
  onConfirm: () => void;
  onSelectScale: (tonic: string, mode: ScaleType, cents?: number) => void;
  onChangeVocalTuningCents?: (cents: number) => void;
  onAdjustVocalTuningDelta?: (deltaCents: number) => void;
  onResetVocalTuningRaw?: () => void;
  onToggleChromaticFree: () => void;
  onAutoDetect: () => void;
  onClose: () => void;
}

const MODE_LIST: Array<{ key: ScaleType; fr: string; br: string }> = [
  { key: 'natural_minor', fr: 'Mineur', br: 'Menor' }, { key: 'major', fr: 'Majeur', br: 'Maior' },
  { key: 'dorian', fr: 'Dorien', br: 'Dórico' }, { key: 'mixolydian', fr: 'Mixolydien', br: 'Mixolídio' },
  { key: 'pentatonic_minor', fr: 'Pentatonique Min.', br: 'Pentatônica Men.' }, { key: 'pentatonic_major', fr: 'Pentatonique Maj.', br: 'Pentatônica Mai.' },
];

const formatCents = (c: number): string => (c === 0 ? '0c' : `${c > 0 ? '+' : ''}${c}c`);
const formatSigned = (c: number): string => (c > 0 ? `+${c}` : `${c}`);

export const ScaleTuningBanner: React.FC<ScaleTuningBannerProps> = ({
  isOpen, tonic, scaleType, scaleLockEnabled, vocalTuningCents, activePhraseTuningCents, hasAnyNonZeroTuning,
  pendingConfirmation, suggestion, onConfirm, onSelectScale, onChangeVocalTuningCents,
  onAdjustVocalTuningDelta, onResetVocalTuningRaw, onToggleChromaticFree, onAutoDetect, onClose,
}) => {
  const { t, language } = useLanguage();
  const isBr = language === 'br';
  const [showManualPicker, setShowManualPicker] = useState(false);

  if (!isOpen) return null;

  const solfege = isBr ? SOLFEGE_NOTE_NAMES_BR : SOLFEGE_NOTE_NAMES;
  const rootPc = Math.max(0, (NOTE_NAMES as readonly string[]).indexOf(tonic));
  const sig = getKeySignatureInfo(rootPc, scaleType);
  const scaleLabel = formatProjectScaleLabel(tonic, scaleType, language);
  const effPhraseCents = activePhraseTuningCents ?? vocalTuningCents;
  const hasPhraseDiff = Math.abs(effPhraseCents - vocalTuningCents) >= 1;
  const canResetRaw = hasAnyNonZeroTuning ?? (effPhraseCents !== 0 || vocalTuningCents !== 0);
  const alternatives = (suggestion?.alternatives || []).filter(
    (alt) => alt.root !== tonic || alt.mode !== scaleType
  );

  return (
    <div className="cordel-card p-2.5 rounded border-2 border-amber-500/65 bg-amber-500/10 flex flex-col gap-2 text-xs font-mono shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Music2 className="w-4 h-4 text-[#9a3412] dark:text-amber-300 shrink-0" />
          {scaleLockEnabled ? (
            <span className="font-bold text-theme-ink">
              {pendingConfirmation ? t('scaleBannerDetectedTitle') : t('scaleBannerActiveTitle')}{' '}
              <strong className="text-[#9a3412] dark:text-amber-300">
                {scaleLabel} ({sig.badge})
              </strong>
            </span>
          ) : (
            <span className="font-bold text-theme-ink">{t('scaleBannerChromaticTitle')}</span>
          )}
          <span className="px-1.5 py-0.5 rounded bg-[var(--cordel-subcard-bg)] border border-[var(--cordel-border-sub)] text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
            {hasPhraseDiff
              ? t('scaleBannerPhraseTunedInfo', {
                  phraseCents: formatSigned(effPhraseCents),
                  globalCents: formatSigned(vocalTuningCents),
                })
              : Math.abs(effPhraseCents) >= 1
                ? t('scaleBannerTunedCentsInfo', { cents: formatSigned(effPhraseCents) })
                : t('scaleBannerRawVoiceInfo')}
          </span>
        </div>
        <button type="button" onClick={onClose} className="p-0.5 opacity-65 hover:opacity-100 cursor-pointer" title={t('dialogCancel')}>
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {pendingConfirmation && (
          <button
            type="button"
            onClick={onConfirm}
            className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer shadow-2xs"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{t('scaleBannerValidateBtn')}</span>
          </button>
        )}

        {alternatives.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[10.5px] opacity-75">{t('scaleBannerAlternativesLabel')}</span>
            {alternatives.slice(0, 2).map((alt) => {
              const altLabel = formatProjectScaleLabel(alt.root, alt.mode as ScaleType, language);
              return (
                <button
                  key={`${alt.root}_${alt.mode}`}
                  type="button"
                  onClick={() => onSelectScale(alt.root, alt.mode as ScaleType, alt.vocalTuningCents)}
                  className="px-2 py-1 rounded cordel-card-sm hover:border-amber-500 font-bold text-[11px] cursor-pointer"
                >
                  {altLabel} ({formatCents(alt.vocalTuningCents)})
                </button>
              );
            })}
          </div>
        )}

        <div className="flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--cordel-surface)] border border-[var(--cordel-border-sub)]">
          <SlidersHorizontal className="w-3 h-3 text-[#9a3412] dark:text-amber-300 shrink-0" />
          <span className="text-[11px] font-bold">{t('scaleBannerTuningLabel')}</span>
          <button
            type="button"
            onClick={() => (onAdjustVocalTuningDelta ? onAdjustVocalTuningDelta(-5) : onChangeVocalTuningCents?.(effPhraseCents - 5))}
            className="px-1.5 py-0.5 rounded cordel-btn font-bold inline-flex items-center cursor-pointer"
            title="-5 cents"
          >
            <Minus className="w-2.5 h-2.5 mr-0.5" />5c
          </button>
          <span className="min-w-[42px] text-center font-black text-emerald-800 dark:text-emerald-300">
            {formatCents(effPhraseCents)}
          </span>
          <button
            type="button"
            onClick={() => (onAdjustVocalTuningDelta ? onAdjustVocalTuningDelta(5) : onChangeVocalTuningCents?.(effPhraseCents + 5))}
            className="px-1.5 py-0.5 rounded cordel-btn font-bold inline-flex items-center cursor-pointer"
            title="+5 cents"
          >
            <Plus className="w-2.5 h-2.5 mr-0.5" />5c
          </button>
          <button
            type="button"
            onClick={() => (onResetVocalTuningRaw ? onResetVocalTuningRaw() : onChangeVocalTuningCents?.(0))}
            disabled={!canResetRaw}
            className={`px-1.5 py-0.5 rounded border text-[10.5px] font-bold inline-flex items-center gap-0.5 ${!canResetRaw ? 'opacity-45 cursor-not-allowed border-transparent' : 'cordel-card-sm hover:border-amber-500 cursor-pointer'}`}
          >
            <RotateCcw className="w-2.5 h-2.5" />
            <span>{t('scaleBannerRawBtn')}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowManualPicker((v) => !v)}
          className="px-2 py-1 rounded cordel-btn font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
        >
          <RefreshCw className="w-3 h-3 text-[#9a3412] dark:text-amber-300" />
          <span>{t('scaleBannerChangeToggle')}</span>
        </button>

        <button
          type="button"
          onClick={onAutoDetect}
          className="px-2 py-1 rounded cordel-card-sm hover:border-amber-500 font-bold text-[11px] cursor-pointer"
        >
          {t('scaleBannerAutoDetectBtn')}
        </button>

        <button
          type="button"
          onClick={onToggleChromaticFree}
          className={`px-2.5 py-1 rounded font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer border ${!scaleLockEnabled ? 'bg-theme-wood text-[#f4ecd8] border-amber-500' : 'bg-[#451a03] text-[#f4ecd8] border-[#9a3412] hover:opacity-90'}`}
        >
          {scaleLockEnabled ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
          <span>{scaleLockEnabled ? t('scaleBannerChromaticBtn') : t('scaleBannerReLockBtn')}</span>
        </button>
      </div>

      {showManualPicker && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--cordel-border-sub)]">
          <select
            value={tonic}
            onChange={(e) => onSelectScale(e.target.value, scaleType === 'chromatic' ? 'natural_minor' : scaleType)}
            className="cordel-card-sm px-2 py-0.5 font-bold rounded cursor-pointer"
          >
            {NOTE_NAMES.map((n, i) => (
              <option key={n} value={n}>{solfege[i]} ({n})</option>
            ))}
          </select>
          <select
            value={scaleType === 'chromatic' ? 'natural_minor' : scaleType}
            onChange={(e) => onSelectScale(tonic, e.target.value as ScaleType)}
            className="cordel-card-sm px-2 py-0.5 font-bold rounded cursor-pointer"
          >
            {MODE_LIST.map((m) => (
              <option key={m.key} value={m.key}>{isBr ? m.br : m.fr}</option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
};
