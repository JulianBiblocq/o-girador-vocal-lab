/**
 * VoiceVsScoreControlBar.tsx
 * Barre principale claire du Livret 4 séparant strictement l'édition de partition
 * (« Voix 100 % naturelle ») de la retouche vocale TD-PSOLA, et affichant à droite le badge vert
 * « 0 doute — Toutes les notes de la phrase sont validées » lorsqu'aucune note '?' ne subsiste (<= 105 L utiles).
 */
import React from 'react';
import { CheckCircle2, X } from 'lucide-react';
import type { VoiceTuningRenderMode } from '../../types/toadaProject.types';
import { useLanguage } from '../../i18n/LanguageContext';
import { ScaleTuningRenderModeToggle } from './ScaleTuningRenderModeToggle';

export interface VoiceVsScoreControlBarProps {
  voiceTuningRenderMode: VoiceTuningRenderMode;
  referencePitchHz?: number;
  vocalTuningCents?: number;
  globalVariAudioPct: number;
  foldNotesView?: boolean;
  hasActiveNotes?: boolean;
  uncertainCount?: number;
  onChangeVoiceTuningRenderMode: (mode: VoiceTuningRenderMode) => void;
  onChangeGlobalVariAudioPct: (pct: number) => void;
  onPurgeVariAudio: () => void;
}

export const VoiceVsScoreControlBar: React.FC<VoiceVsScoreControlBarProps> = ({
  voiceTuningRenderMode,
  referencePitchHz,
  vocalTuningCents = 0,
  globalVariAudioPct,
  foldNotesView = false,
  hasActiveNotes = false,
  uncertainCount = 0,
  onChangeVoiceTuningRenderMode,
  onChangeGlobalVariAudioPct,
  onPurgeVariAudio,
}) => {
  const { t } = useLanguage();
  const isRetouchActive = voiceTuningRenderMode === 'tune_voice_to_ref' || globalVariAudioPct > 0;

  const handleSelectScoreOnly = () => {
    onChangeVoiceTuningRenderMode('natural_synth_match');
    if (globalVariAudioPct > 0) onPurgeVariAudio();
  };

  const handleSelectVoiceRetouch = () => {
    onChangeVoiceTuningRenderMode('tune_voice_to_ref');
    if (globalVariAudioPct === 0 && Math.abs(vocalTuningCents) < 3) {
      onChangeGlobalVariAudioPct(50);
    }
  };

  return (
    <div className="cordel-card px-2.5 py-1.5 rounded flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
      <div className="flex flex-wrap items-center gap-2">
        <ScaleTuningRenderModeToggle
          mode={voiceTuningRenderMode}
          referencePitchHz={referencePitchHz}
          isRetouchActive={isRetouchActive}
          variant="voice_vs_score"
          onSelectScoreOnly={handleSelectScoreOnly}
          onSelectVoiceRetouch={handleSelectVoiceRetouch}
        />

        {!isRetouchActive ? (
          <span className="px-2 py-0.5 rounded bg-emerald-700/12 border border-emerald-500/40 text-emerald-900 dark:text-emerald-300 text-[10.5px] font-bold">
            {t('voiceVsScoreNaturalBadge')}
          </span>
        ) : !foldNotesView && (
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-[var(--cordel-subcard-bg)] border border-[#9a3412]/50">
            <span className="font-bold text-[11px] text-theme-ink/90">{t('voiceVsScorePullLabel')}</span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={globalVariAudioPct}
              onChange={(e) => onChangeGlobalVariAudioPct(Number(e.target.value))}
              className="w-20 accent-[#9a3412] cursor-pointer"
            />
            <span className="font-bold text-[11px] min-w-[34px] text-[#9a3412] dark:text-amber-300">
              {globalVariAudioPct}%
            </span>
            <button
              type="button"
              onClick={handleSelectScoreOnly}
              title={t('voiceVsScoreScoreOnlyBtn')}
              className="p-0.5 rounded bg-red-600/15 text-red-700 dark:text-red-300 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {!foldNotesView && hasActiveNotes && uncertainCount === 0 && (
        <span className="px-2.5 py-1 rounded bg-emerald-700/10 border border-emerald-500/40 text-emerald-900 dark:text-emerald-300 text-[11px] font-mono font-bold inline-flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{t('voiceVsScoreAllValidatedBadge')}</span>
        </span>
      )}
    </div>
  );
};
