/**
 * VoiceVsScoreControlBar.tsx
 * Barre principale claire du Livret 4 séparant strictement l'édition de partition
 * (« Voix 100 % naturelle ») de la retouche vocale TD-PSOLA, avec sélecteur d'écoute rapide
 * [ Voix | Voix + Guide MIDI | Guide MIDI seul ] (<= 115 L utiles).
 */
import React from 'react';
import { Music, X } from 'lucide-react';
import type { MelodicPlayMode } from '../../audio/MelodicPreviewPlayer';
import type { VoiceTuningRenderMode } from '../../types/toadaProject.types';
import { useLanguage } from '../../i18n/LanguageContext';
import { CordelMic, CordelPiano } from '../common/CordelIcons';
import { ScaleTuningRenderModeToggle } from './ScaleTuningRenderModeToggle';

export interface VoiceVsScoreControlBarProps {
  voiceTuningRenderMode: VoiceTuningRenderMode;
  referencePitchHz?: number;
  vocalTuningCents?: number;
  globalVariAudioPct: number;
  playMode: MelodicPlayMode;
  foldNotesView?: boolean;
  onChangeVoiceTuningRenderMode: (mode: VoiceTuningRenderMode) => void;
  onChangeGlobalVariAudioPct: (pct: number) => void;
  onPurgeVariAudio: () => void;
  onSetPlayMode: (mode: MelodicPlayMode) => void;
}

export const VoiceVsScoreControlBar: React.FC<VoiceVsScoreControlBarProps> = ({
  voiceTuningRenderMode,
  referencePitchHz,
  vocalTuningCents = 0,
  globalVariAudioPct,
  playMode,
  foldNotesView = false,
  onChangeVoiceTuningRenderMode,
  onChangeGlobalVariAudioPct,
  onPurgeVariAudio,
  onSetPlayMode,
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

  const listenModes: Array<{ id: MelodicPlayMode; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'voice', label: t('quickListenVoiceBtn'), icon: CordelMic },
    { id: 'duo', label: t('quickListenDuoBtn'), icon: Music },
    { id: 'synth', label: t('quickListenMidiBtn'), icon: CordelPiano },
  ];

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

      <div
        className="inline-flex items-center border border-[var(--cordel-border-sub)] rounded overflow-hidden bg-[var(--cordel-surface)]"
        role="group"
      >
        {listenModes.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => onSetPlayMode(id)}
            className={`px-2 py-1 text-[11px] font-mono inline-flex items-center gap-1 border-r last:border-r-0 border-[var(--cordel-border-sub)] cursor-pointer transition-colors ${
              playMode === id
                ? 'bg-theme-wood text-[#f4ecd8] font-bold'
                : 'text-theme-ink/75 hover:bg-white/10'
            }`}
          >
            <Icon className="w-3 h-3 shrink-0" />
            <span>{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
