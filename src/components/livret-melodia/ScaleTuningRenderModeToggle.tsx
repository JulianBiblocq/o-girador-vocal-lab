/**
 * ScaleTuningRenderModeToggle.tsx
 * Bascule explicite Cordel bilingue (FR / PT-BR) entre l'édition pure de la partition
 * (« Partition seule — Voix 100 % naturelle ») et la retouche acoustique TD-PSOLA sur les briques.
 */
import React from 'react';
import { FileMusic, SlidersHorizontal } from 'lucide-react';
import type { VoiceTuningRenderMode } from '../../types/toadaProject.types';
import { sanitizePitchHz } from '../../utils/pitchHzContract';
import { useLanguage } from '../../i18n/LanguageContext';

export interface ScaleTuningRenderModeToggleProps {
  mode: VoiceTuningRenderMode;
  referencePitchHz?: number;
  isRetouchActive?: boolean;
  variant?: 'voice_vs_score' | 'diapason';
  onChangeMode?: (mode: VoiceTuningRenderMode) => void;
  onSelectScoreOnly?: () => void;
  onSelectVoiceRetouch?: () => void;
}

export const ScaleTuningRenderModeToggle: React.FC<ScaleTuningRenderModeToggleProps> = ({
  mode,
  referencePitchHz,
  isRetouchActive,
  variant = 'voice_vs_score',
  onChangeMode,
  onSelectScoreOnly,
  onSelectVoiceRetouch,
}) => {
  const { t } = useLanguage();
  const hzLabel = String(Math.round(sanitizePitchHz(referencePitchHz)));
  const retouchOn = isRetouchActive ?? mode === 'tune_voice_to_ref';
  const isScoreOnly = !retouchOn;

  const handleScoreOnly = () => {
    if (onSelectScoreOnly) onSelectScoreOnly();
    else onChangeMode?.('natural_synth_match');
  };

  const handleRetouch = () => {
    if (onSelectVoiceRetouch) onSelectVoiceRetouch();
    else onChangeMode?.('tune_voice_to_ref');
  };

  const firstLabel = variant === 'diapason'
    ? t('scaleBannerRenderModeNaturalBtn')
    : t('voiceVsScoreScoreOnlyBtn');
  const firstTitle = variant === 'diapason'
    ? t('scaleBannerRenderModeNaturalTitle')
    : t('voiceVsScoreScoreOnlyTitle');
  const secondLabel = variant === 'diapason'
    ? t('scaleBannerRenderModeTuneVoiceBtn', { hz: hzLabel })
    : t('voiceVsScoreRetouchBtn');
  const secondTitle = variant === 'diapason'
    ? t('scaleBannerRenderModeTuneVoiceTitle', { hz: hzLabel })
    : t('voiceVsScoreRetouchTitle');

  return (
    <div
      className="inline-flex flex-wrap items-center rounded border border-[var(--cordel-border-sub)] bg-[var(--cordel-surface)] overflow-hidden"
      role="group"
      aria-label={t('voiceVsScoreLabel')}
    >
      <button
        type="button"
        onClick={handleScoreOnly}
        title={firstTitle}
        className={`px-2.5 py-1 text-[11px] font-mono font-bold inline-flex items-center gap-1.5 border-r border-[var(--cordel-border-sub)] cursor-pointer transition-colors ${
          isScoreOnly
            ? 'bg-emerald-700 text-white'
            : 'text-[var(--cordel-text)] opacity-75 hover:opacity-100'
        }`}
      >
        <FileMusic className="w-3.5 h-3.5 shrink-0" />
        <span>{firstLabel}</span>
      </button>
      <button
        type="button"
        onClick={handleRetouch}
        title={secondTitle}
        className={`px-2.5 py-1 text-[11px] font-mono font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
          !isScoreOnly
            ? 'bg-[#9a3412] text-[#f4ecd8]'
            : 'text-[var(--cordel-text)] opacity-75 hover:opacity-100'
        }`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
        <span>{secondLabel}</span>
      </button>
    </div>
  );
};
