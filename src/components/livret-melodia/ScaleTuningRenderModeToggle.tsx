/**
 * ScaleTuningRenderModeToggle.tsx
 * Bascule explicite Cordel bilingue (FR / PT-BR) du mode de rendu d'accordage vocal :
 * - `'natural_synth_match'` (défaut) : voix brute 100 % bit-exacte intacte + synthé/accords accordés
 * - `'tune_voice_to_ref'` : accordage continu de la voix sur le diapason de référence (`referencePitchHz`).
 */
import React from 'react';
import { Mic, SlidersHorizontal } from 'lucide-react';
import type { VoiceTuningRenderMode } from '../../types/toadaProject.types';
import { sanitizePitchHz } from '../../utils/pitchHzContract';
import { useLanguage } from '../../i18n/LanguageContext';

export interface ScaleTuningRenderModeToggleProps {
  mode: VoiceTuningRenderMode;
  referencePitchHz?: number;
  onChangeMode: (mode: VoiceTuningRenderMode) => void;
}

export const ScaleTuningRenderModeToggle: React.FC<ScaleTuningRenderModeToggleProps> = ({
  mode,
  referencePitchHz,
  onChangeMode,
}) => {
  const { t } = useLanguage();
  const hzLabel = String(Math.round(sanitizePitchHz(referencePitchHz)));
  const isNatural = mode !== 'tune_voice_to_ref';

  return (
    <div
      className="inline-flex items-center rounded border border-[var(--cordel-border-sub)] bg-[var(--cordel-surface)] overflow-hidden"
      role="group"
    >
      <button
        type="button"
        onClick={() => onChangeMode('natural_synth_match')}
        title={t('scaleBannerRenderModeNaturalTitle')}
        className={`px-2 py-0.5 text-[11px] font-bold inline-flex items-center gap-1 border-r border-[var(--cordel-border-sub)] cursor-pointer transition-colors ${
          isNatural
            ? 'bg-emerald-700 text-white'
            : 'text-[var(--cordel-text)] opacity-75 hover:opacity-100'
        }`}
      >
        <Mic className="w-3 h-3 shrink-0" />
        <span>{t('scaleBannerRenderModeNaturalBtn')}</span>
      </button>
      <button
        type="button"
        onClick={() => onChangeMode('tune_voice_to_ref')}
        title={t('scaleBannerRenderModeTuneVoiceTitle', { hz: hzLabel })}
        className={`px-2 py-0.5 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
          !isNatural
            ? 'bg-[#9a3412] text-[#f4ecd8]'
            : 'text-[var(--cordel-text)] opacity-75 hover:opacity-100'
        }`}
      >
        <SlidersHorizontal className="w-3 h-3 shrink-0" />
        <span>{t('scaleBannerRenderModeTuneVoiceBtn', { hz: hzLabel })}</span>
      </button>
    </div>
  );
};
