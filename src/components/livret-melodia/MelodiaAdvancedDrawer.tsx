/**
 * MelodiaAdvancedDrawer.tsx
 * Tiroir repliable fermé par défaut regroupant les outils occasionnels du Livret 4 :
 * simplification mélodique, ré-analyse complète, ré-extraction brute, Letra, Tap/MIDI, Harmonie & Copie (< 95 L utiles).
 */
import React, { useMemo } from 'react';
import { Globe, RefreshCw, Sparkles } from 'lucide-react';
import type { PitchCurvePoint, VocalStepData } from '../../types/vocalPack.types';
import type { HarmonyConfig } from '../../types/harmony.types';
import { useToadaProject } from '../../context/ToadaProjectContext';
import { useLanguage } from '../../i18n/LanguageContext';
import { confirmAsync } from '../../stores/useCordelDialogStore';
import { CordelAccordion } from '../common/CordelAccordion';
import { LetraEditorPanel } from './LetraEditorPanel';
import { RhythmTapBar } from './RhythmTapBar';
import { HarmonyProfileSelector } from '../common/HarmonyProfileSelector';
import { SequenciadorExportBar } from '../common/SequenciadorExportBar';
import { PatternInjectionBar } from '../conductor/PatternInjectionBar';

interface Props {
  allSteps: VocalStepData[]; rawPitchCurve: PitchCurvePoint[]; rawPCM: Float32Array; sampleRate: number;
  bpm: number; beatsPerMeasure: number; resPerBeat: number; hasAnac: boolean; totalDurationSec: number;
  allowedPitchClasses: Set<number> | null; isPlaying: boolean; getPlayheadSec: () => number;
  harmonyConfig: HarmonyConfig; onUpdateHarmonyConfig: (cfg: HarmonyConfig) => void;
  onStartVoicePlayback: () => void; onStopVoicePlayback: () => void;
  onUpdateSteps: (newSteps: VocalStepData[], commit?: boolean) => void; onCommitHistory?: () => void;
  onSimplifyMelody?: () => void;
  onAnalyzeFullSongMelody?: () => void;
  onReExtractNotes?: () => void;
}

export const MelodiaAdvancedDrawer: React.FC<Props> = (p) => {
  const { project, activePattern, injectPatternIntoTarget, mirrorPatternToRole } = useToadaProject();
  const { t } = useLanguage();
  const coroPatterns = useMemo(() => project.patterns.filter((x) => x.role === 'coro'), [project.patterns]);

  const handleConfirmReExtract = async () => {
    if (!p.onReExtractNotes) return;
    const ok = await confirmAsync({
      title: t('reExtractNotes'),
      message: t('reExtractNotesConfirm'),
      confirmLabel: t('dialogConfirm'),
      cancelLabel: t('dialogCancel'),
      variant: 'warning',
    });
    if (ok) p.onReExtractNotes();
  };

  return (
    <CordelAccordion title={t('drawerMelodiaAdvancedTitle')} defaultOpen={false}>
      <div className="flex flex-col gap-3 pt-2">
        {(p.onSimplifyMelody || p.onAnalyzeFullSongMelody || p.onReExtractNotes) && (
          <div className="cordel-card-sm p-2 rounded flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <span className="font-bold text-[var(--cordel-secondary-text)]">
              {t('advancedMelodyToolsTitle')}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {p.onSimplifyMelody && (
                <button
                  type="button"
                  onClick={p.onSimplifyMelody}
                  title={t('advancedSimplifyMelodyTitle')}
                  className="px-2.5 py-1 rounded cordel-btn text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#9a3412] dark:text-amber-300" />
                  <span>{t('advancedSimplifyMelodyBtn')}</span>
                </button>
              )}
              {p.onAnalyzeFullSongMelody && (
                <button
                  type="button"
                  onClick={p.onAnalyzeFullSongMelody}
                  title={t('advancedAnalyzeAllTitle')}
                  className="px-2.5 py-1 rounded border border-teal-500/60 bg-teal-600/15 text-teal-900 dark:text-teal-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{t('advancedAnalyzeAllBtn')}</span>
                </button>
              )}
              {p.onReExtractNotes && (
                <button
                  type="button"
                  onClick={() => void handleConfirmReExtract()}
                  title={t('advancedReExtractTitle')}
                  className="px-2.5 py-1 rounded border border-amber-500/50 bg-amber-500/15 text-amber-900 dark:text-amber-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{t('advancedReExtractBtn')}</span>
                </button>
              )}
            </div>
          </div>
        )}
        <LetraEditorPanel allSteps={p.allSteps} onUpdateSteps={p.onUpdateSteps} onCommitHistory={p.onCommitHistory} />
        <RhythmTapBar
          allSteps={p.allSteps} pitchCurve={p.rawPitchCurve} pcm={p.rawPCM} sampleRate={p.sampleRate}
          bpm={p.bpm} beatsPerMeasure={p.beatsPerMeasure} stepsPerBeat={p.resPerBeat}
          gridStartSec={p.hasAnac ? 0 : 0.15} totalDurationSec={p.totalDurationSec}
          allowedPitchClasses={p.allowedPitchClasses ?? new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])}
          lyricsText={activePattern.assignedLyricsText} isPlaying={p.isPlaying} getPlayheadSec={p.getPlayheadSec}
          onStartVoicePlayback={p.onStartVoicePlayback} onStopVoicePlayback={p.onStopVoicePlayback}
          onUpdateSteps={p.onUpdateSteps} onCommitHistory={p.onCommitHistory}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <HarmonyProfileSelector config={p.harmonyConfig} onChange={p.onUpdateHarmonyConfig} />
          <SequenciadorExportBar />
        </div>
        {project.patterns.length > 1 && (
          <PatternInjectionBar sourcePattern={activePattern} coroPatterns={coroPatterns} onInject={injectPatternIntoTarget} onCreateMirror={(srcId) => mirrorPatternToRole(srcId, 'coro')} defaultAudioChecked={false} />
        )}
      </div>
    </CordelAccordion>
  );
};
