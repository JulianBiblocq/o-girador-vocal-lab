/**
 * ScaleTuningBanner.tsx
 * Bandeau Cordel bilingue (FR / PT-BR) de Tonalité & Accordage :
 * - Replié automatiquement en barre compacte 1 ligne lorsque la tonalité est confirmée ;
 * - Dépliable à la demande via « Ajuster » pour éditer tonalité, alternatives et cents (<= 160 L utiles).
 */
import React, { useState } from 'react';
import { Check, ChevronDown, Lock, Music2, RefreshCw, Unlock, X } from 'lucide-react';
import type { ProjectScaleSuggestion, VoiceTuningRenderMode } from '../../types/toadaProject.types';
import type { ScaleType } from '../../audio/scaleQuantizer';
import { formatProjectScaleLabel, getKeySignatureInfo } from '../../audio/projectScaleAnalyzer';
import { sanitizePitchHz } from '../../utils/pitchHzContract';
import { NOTE_NAMES } from '../../utils/noteUtils';
import { useLanguage } from '../../i18n/LanguageContext';
import { ScaleTuningCentsStepper, ScaleTuningManualPicker } from './ScaleTuningCentsAndPicker';

export interface ScaleTuningBannerProps {
  isOpen: boolean;
  tonic: string;
  scaleType: ScaleType;
  scaleLockEnabled: boolean;
  vocalTuningCents: number;
  voiceTuningRenderMode?: VoiceTuningRenderMode;
  referencePitchHz?: number;
  hasAnyNonZeroTuning?: boolean;
  pendingConfirmation: boolean;
  suggestion?: ProjectScaleSuggestion | null;
  onConfirm: () => void;
  onSelectScale: (tonic: string, mode: ScaleType, cents?: number) => void;
  onChangeVocalTuningCents?: (cents: number) => void;
  onAdjustVocalTuningDelta?: (deltaCents: number) => void;
  onResetVocalTuningRaw?: () => void;
  onChangeVoiceTuningRenderMode?: (mode: VoiceTuningRenderMode) => void;
  onToggleChromaticFree: () => void;
  onAutoDetect: () => void;
  onOpen?: () => void;
  onClose: () => void;
}

const formatCents = (c: number): string => (c === 0 ? '0c' : `${c > 0 ? '+' : ''}${c}c`);
const formatSigned = (c: number): string => (c > 0 ? `+${c}` : `${c}`);

export const ScaleTuningBanner: React.FC<ScaleTuningBannerProps> = ({
  isOpen, tonic, scaleType, scaleLockEnabled, vocalTuningCents,
  voiceTuningRenderMode = 'natural_synth_match', referencePitchHz, hasAnyNonZeroTuning,
  pendingConfirmation, suggestion, onConfirm, onSelectScale, onChangeVocalTuningCents,
  onAdjustVocalTuningDelta, onResetVocalTuningRaw,
  onToggleChromaticFree, onAutoDetect, onOpen, onClose,
}) => {
  const { t, language } = useLanguage();
  const [showManualPicker, setShowManualPicker] = useState(false);

  const rootPc = Math.max(0, (NOTE_NAMES as readonly string[]).indexOf(tonic));
  const sig = getKeySignatureInfo(rootPc, scaleType);
  const scaleLabel = formatProjectScaleLabel(tonic, scaleType, language);
  const refHzLabel = String(Math.round(sanitizePitchHz(referencePitchHz)));
  const canResetRaw = hasAnyNonZeroTuning ?? vocalTuningCents !== 0;
  const alternatives = (suggestion?.alternatives || []).filter(
    (alt) => alt.root !== tonic || alt.mode !== scaleType
  );
  const tuningBadgeText =
    Math.abs(vocalTuningCents) < 1
      ? t('scaleBannerRawVoiceInfo')
      : voiceTuningRenderMode === 'tune_voice_to_ref'
        ? t('scaleBannerTunedCentsInfo', { cents: formatSigned(vocalTuningCents), hz: refHzLabel })
        : t('scaleBannerNaturalMatchInfo', { synthCents: formatSigned(-vocalTuningCents) });
  const pickerMode: ScaleType = scaleType === 'chromatic' ? 'natural_minor' : scaleType;

  // Barre compacte d'une seule ligne lorsque la tonalité est déjà confirmée et le détail replié
  if (!isOpen && !pendingConfirmation) {
    return (
      <div className="cordel-card px-2.5 py-1.5 rounded flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Music2 className="w-3.5 h-3.5 text-[#9a3412] dark:text-amber-300 shrink-0" />
          {scaleLockEnabled ? (
            <span className="font-bold text-theme-ink">
              {t('scaleBannerActiveTitle')}{' '}
              <strong className="text-[#9a3412] dark:text-amber-300">
                {scaleLabel} ({sig.badge})
              </strong>
            </span>
          ) : (
            <span className="font-bold text-theme-ink">{t('scaleBannerChromaticTitle')}</span>
          )}
          <span className="px-1.5 py-0.5 rounded bg-[var(--cordel-subcard-bg)] border border-[var(--cordel-border-sub)] text-[10.5px] font-bold text-emerald-800 dark:text-emerald-300">
            {tuningBadgeText} • A4={refHzLabel}Hz
          </span>
        </div>
        {onOpen && (
          <button
            type="button"
            onClick={onOpen}
            title={t('scaleBannerToolbarBadgeTitle')}
            className="px-2 py-0.5 rounded cordel-btn text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <span>{t('scaleBannerAdjustBtn')}</span>
            <ChevronDown className="w-3 h-3" />
          </button>
        )}
      </div>
    );
  }

  if (!isOpen) return null;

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
            {tuningBadgeText} • A4={refHzLabel}Hz
          </span>
        </div>
        <button type="button" onClick={onClose} className="px-1.5 py-0.5 rounded cordel-card-sm opacity-80 hover:opacity-100 cursor-pointer inline-flex items-center gap-1 text-[10.5px] font-bold" title={t('scaleBannerCollapseBtn')}>
          <X className="w-3.5 h-3.5" />
          <span>{t('scaleBannerCollapseBtn')}</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {pendingConfirmation && (
          <button type="button" onClick={onConfirm} className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer shadow-2xs">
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

        <ScaleTuningCentsStepper
          vocalTuningCents={vocalTuningCents}
          canResetRaw={canResetRaw}
          onAdjustDelta={onAdjustVocalTuningDelta}
          onChangeCents={onChangeVocalTuningCents}
          onResetRaw={onResetVocalTuningRaw}
        />

        <button type="button" onClick={() => setShowManualPicker((v) => !v)} className="px-2 py-1 rounded cordel-btn font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer">
          <RefreshCw className="w-3 h-3 text-[#9a3412] dark:text-amber-300" />
          <span>{t('scaleBannerChangeToggle')}</span>
        </button>

        <button type="button" onClick={onAutoDetect} className="px-2 py-1 rounded cordel-card-sm hover:border-amber-500 font-bold text-[11px] cursor-pointer">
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
        <ScaleTuningManualPicker
          tonic={tonic}
          pickerMode={pickerMode}
          onSelectScale={(nextTonic, nextMode) => onSelectScale(nextTonic, nextMode)}
        />
      )}
    </div>
  );
};
