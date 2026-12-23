/**
 * LivretPrise.tsx
 * Livret 2 : Cabine d'enregistrement autour de « A Fita — Cabine », Onde Live/Enregistrée,
 * Témoin Micro 1er plan, [▶ Réécouter] et tiroir d'options avancées (< 130 lignes).
 */
import React, { useMemo, useCallback, useState, useSyncExternalStore } from 'react';
import { Compass } from 'lucide-react';
import { useToadaProject } from '../../context/ToadaProjectContext';
import { useAudioHardware } from '../../context/AudioHardwareContext';
import { useLanguage } from '../../i18n/LanguageContext';
import { useVocalTransportStore } from '../../stores/useVocalTransportStore';
import { useResetAllProjectTakes } from '../../hooks/useResetAllProjectTakes';
import { AFitaFrame } from '../fita/AFitaFrame';
import { CabineMonitoringAndPunchBar } from './CabineMonitoringAndPunchBar';
import type { ComfortMonitoringPreset } from '../../audio/ComfortMonitoringNode';
import { getActiveBackingTrack, subscribeBackingTrack } from '../../utils/backingTrackStorage';
import { shouldSuspendBackingTrackForTakeTempo } from '../../audio/BackingTrackEngine';
import { isProjectDrivenBySequenciador } from '../../utils/sequenciadorMasterLock';
import { CabineTempoControl, type CabineTempoScope } from '../cabine/CabineTempoControl';
import { CabinePuxadorReminderBar } from './CabinePuxadorReminderBar';
import { CabineTimelineRibbon } from './CabineTimelineRibbon';
import { CabineTransportRow } from './CabineTransportRow';
import { CabineTakeActionsRow } from './CabineTakeActionsRow';
import { patternHasAnyAudio } from './cabineTimelineDrawer';
import { useCabineLiveWaveAndMic } from './useCabineLiveWaveAndMic';
import { CuePatternSelector } from './CuePatternSelector';
import { CordelAccordion } from '../common/CordelAccordion';
import { PatternVariantSelector } from './PatternVariantSelector';
import { TakeModeSelector } from './TakeModeSelector';
import { ContinuousPrompterBanner } from './ContinuousPrompterBanner';
import { useContinuousTakeController } from './useContinuousTakeController';
import { usePriseRecorder } from './usePriseRecorder';
import { getBeatsPerMeasure, transposePitchNote } from '../../utils/musicalMath';
import { resolveProjectExtractionOptions } from '../../utils/projectExtractionOptions';

export const LivretPrise: React.FC = () => {
  const {
    project, activePattern, activeVariant, updatePattern, updateVariant,
    updatePatternAndVariant, cueMode, getPreviousConductorPattern, loadProject, updateScopedBpm,
  } = useToadaProject();
  const { engine, recorder, selectedDeviceId, selectedOutputDeviceId, listeningMode, recordedSampleRate, setRecordedSampleRate } = useAudioHardware();
  const { t, language } = useLanguage();
  const activeLivret = useVocalTransportStore((s) => s.activeLivret), setActiveLivret = useVocalTransportStore((s) => s.setActiveLivret);

  const [comfortPreset, setComfortPreset] = useState<ComfortMonitoringPreset>('off');
  const [comfortMix, setComfortMix] = useState<number>(0.35);
  const [backingInHeadphones, setBackingInHeadphones] = useState<boolean>(true);
  const [cabineScope, setCabineScope] = useState<CabineTempoScope>('active');
  const [cabineTakeOverride, setCabineTakeOverride] = useState<{
    patternId: string;
    patBpm?: number;
    projBpm: number;
    bpm: number;
  } | null>(null);
  const [punchState, setPunchState] = useState<{ patternId: string; index: number | null }>({ patternId: activePattern.id, index: null });
  const punchMeasureIndex = punchState.patternId === activePattern.id ? punchState.index : null;
  const setPunchMeasureIndex = useCallback(
    (index: number | null) => setPunchState({ patternId: activePattern.id, index }),
    [activePattern.id]
  );
  const activeBackingTrack = useSyncExternalStore(
    subscribeBackingTrack,
    () => getActiveBackingTrack(project.id),
    () => null
  );
  const hasBackingTrack = Boolean(activeBackingTrack?.enabled);

  const isSeqDriven = isProjectDrivenBySequenciador(project);
  const projectGlobalBpm = project.bpm ?? 88;
  const defaultPatternTakeBpm =
    typeof activePattern.bpm === 'number' &&
    Math.round(activePattern.bpm) !== Math.round(projectGlobalBpm)
      ? activePattern.bpm
      : (activePattern.recordedBpm ?? activePattern.bpm ?? activePattern.baseBpm ?? projectGlobalBpm);
  const hasValidOverride = Boolean(
    cabineTakeOverride &&
    cabineTakeOverride.patternId === activePattern.id &&
    cabineTakeOverride.patBpm === activePattern.bpm &&
    cabineTakeOverride.projBpm === projectGlobalBpm
  );
  const bpm = hasValidOverride ? cabineTakeOverride!.bpm : defaultPatternTakeBpm;
  const referencePitch = activePattern.referencePitch ?? 'C4';
  const timeSignature = project.timeSignature, measuresCount = activePattern.measuresCount, hasAnacrusis = activePattern.hasAnacrusis !== false;
  const beatsPerMeasure = getBeatsPerMeasure(timeSignature), effectiveBpm = Math.max(30, Math.round(bpm * activeVariant.speedRatio));
  const isBackingSuspended = Boolean(
    activeBackingTrack?.enabled &&
    shouldSuspendBackingTrackForTakeTempo(effectiveBpm, activeBackingTrack.referenceBpm)
  );
  const effectivePitch = useMemo(() => transposePitchNote(referencePitch, activeVariant.pitchShiftSemitones), [referencePitch, activeVariant.pitchShiftSemitones]);
  const extractionOpts = useMemo(() => resolveProjectExtractionOptions(project, activePattern), [project, activePattern]);
  const beatDuration = 60 / effectiveBpm;

  const { isCycleActive, handleToggleRecord, peakDb, registerPeakListener, hasClipped, resetClipIndicator } = usePriseRecorder({
    engine, recorder, activePattern, activeVariant, cueMode, getPreviousConductorPattern,
    projectPatterns: project.patterns, timeSignature, measuresCount, hasAnacrusis,
    beatsPerMeasure, beatDuration, effectiveBpm, effectivePitch, listeningMode,
    selectedDeviceId, selectedOutputDeviceId, updateVariant, updatePattern, updatePatternAndVariant, recordedSampleRate,
    setRecordedSampleRate, activeLivret, harmonyConfig: project.harmonyConfig, referencePitchHz: project.referencePitchHz, extractionOpts,
    project, loadProject, language,
    comfortPreset, comfortMix, backingInHeadphones, punchMeasureIndex,
  });

  const { takeMode, setTakeMode, isContinuousActive, prompterInfo, counterRoleCueEnabled, setCounterRoleCueEnabled, getContinuousLiveStatus, handleToggleContinuous } = useContinuousTakeController({
    project, loadProject, engine, recorder, listeningMode, selectedDeviceId, selectedOutputDeviceId, activeLivret, takeBpm: bpm, backingInHeadphones,
  });

  const handleChangeTakeBpm = useCallback(
    (nextBpm: number) => {
      const clamped = Math.max(30, Math.min(240, Math.round(nextBpm)));
      const effectiveScope: CabineTempoScope = takeMode === 'pattern' ? cabineScope : 'all';
      setCabineTakeOverride({
        patternId: activePattern.id,
        patBpm: clamped,
        projBpm: isSeqDriven ? projectGlobalBpm : (effectiveScope === 'all' ? clamped : projectGlobalBpm),
        bpm: clamped,
      });
      updateScopedBpm(clamped, effectiveScope, { preserveProjectMasterBpm: isSeqDriven });
    },
    [takeMode, cabineScope, activePattern.id, isSeqDriven, projectGlobalBpm, updateScopedBpm]
  );

  const isRecordingAny = isCycleActive || isContinuousActive;
  const { livePeakBinsRef, sampleAnalyserPeak, micLevelRef, isMicProbeActive, startIdleProbe, stopIdleProbe, isReplaying, toggleReplay } = useCabineLiveWaveAndMic({
    recorder, selectedDeviceId, isRecordingAny, activePattern, recordedSampleRate,
  });

  const effectiveCuePattern = useMemo(
    () => (cueMode === 'none' ? null : cueMode === 'auto_previous' ? getPreviousConductorPattern() : project.patterns.find((p) => p.id === cueMode) ?? null),
    [cueMode, getPreviousConductorPattern, project.patterns]
  );

  const hasRecording = activeVariant.recordingResult !== null && activeVariant.recordingResult.pcm.length > 0;
  const hasExistingAudio = patternHasAnyAudio(activePattern);
  const { hasAnyProjectTake, handleResetAllTakes } = useResetAllProjectTakes(project, loadProject);
  const recordedCount = Object.values(activePattern.variants || {}).filter((v) => v.recordingResult !== null).length;

  const onStartOrStopRecord = useCallback(() => {
    stopIdleProbe();
    if (takeMode === 'pattern') handleToggleRecord(); else handleToggleContinuous();
  }, [stopIdleProbe, takeMode, handleToggleRecord, handleToggleContinuous]);

  return (
    <div className="flex flex-col gap-5 w-full my-2">
      <TakeModeSelector mode={takeMode} onChangeMode={setTakeMode} disabled={isRecordingAny} />
      {takeMode !== 'pattern' && <ContinuousPrompterBanner info={prompterInfo} isActive={isContinuousActive} />}

      <AFitaFrame
        title={t('fitaTitleCabine')}
        isSpinning={isRecordingAny || isReplaying}
        showPatternNav={takeMode === 'pattern'}
        headerRight={
          <button type="button" onClick={() => useVocalTransportStore.getState().setDictationModalOpen(true)} title={t('dialOpenDictationTitle')} className="cordel-card-sm px-2.5 py-1 text-xs font-mono font-bold inline-flex items-center gap-1.5 cursor-pointer hover:border-amber-500/60">
            <Compass className="w-3.5 h-3.5 text-[#9a3412] dark:text-amber-300" /><span>{t('dialOpenDictationBtn')}</span>
          </button>
        }
      >
        <CabineTimelineRibbon
          frameless engine={engine} isActive={isRecordingAny} takeMode={takeMode} project={project} activePattern={activePattern}
          cuePattern={effectiveCuePattern} beatsPerMeasure={beatsPerMeasure} isPunchIn={Boolean(punchMeasureIndex && punchMeasureIndex >= 1 && hasRecording)}
          counterRoleCueEnabled={counterRoleCueEnabled} onToggleCounterRoleCue={() => setCounterRoleCueEnabled((v) => !v)}
          getContinuousLiveStatus={getContinuousLiveStatus} livePeakBinsRef={livePeakBinsRef} sampleLivePeak={sampleAnalyserPeak}
        >
          <CabinePuxadorReminderBar disabled={isRecordingAny} />
          <CabineTempoControl
            takeBpm={bpm}
            projectBpm={projectGlobalBpm}
            scope={cabineScope}
            onChangeScope={setCabineScope}
            onChangeTakeBpm={handleChangeTakeBpm}
            isSequenciadorLocked={isSeqDriven}
            isContinuousMode={takeMode !== 'pattern'}
            isBackingSuspended={isBackingSuspended}
            backingReferenceBpm={activeBackingTrack?.referenceBpm}
            disabled={isRecordingAny}
          />
          <CabineTransportRow
            isCycleActive={takeMode === 'pattern' ? isCycleActive : isContinuousActive} measuresCount={measuresCount}
            hasExistingAudio={hasExistingAudio} isReplaying={isReplaying} isMicProbeActive={isMicProbeActive}
            micLevelRef={micLevelRef}
            onToggleMicProbe={() => { if (isMicProbeActive) stopIdleProbe(); else startIdleProbe(); }}
            onStartRecord={onStartOrStopRecord} onToggleReplay={toggleReplay}
          />
          <CabineTakeActionsRow
            activePatternId={activePattern.id} activeVariantKey={activeVariant.variantKey}
            hasExistingAudio={hasExistingAudio} hasAnyProjectTake={hasAnyProjectTake} disabled={isRecordingAny}
            onOpenCalage={() => setActiveLivret('calage')} onOpenMelodia={() => setActiveLivret('melodia')}
            updateVariant={updateVariant} updatePattern={updatePattern} onResetAllTakes={handleResetAllTakes}
          />
        </CabineTimelineRibbon>
      </AFitaFrame>

      <CordelAccordion title={t('drawerCabineAdvancedTitle')} summaryBadge={`${recordedCount} var.`} defaultOpen={false}>
        <div className="flex flex-col gap-3 pt-2">
          <CabineMonitoringAndPunchBar
            listeningMode={listeningMode} comfortPreset={comfortPreset} comfortMix={comfortMix}
            onChangeComfortPreset={setComfortPreset} onChangeComfortMix={setComfortMix}
            hasBackingTrack={hasBackingTrack} backingInHeadphones={backingInHeadphones} onToggleBackingInHeadphones={() => setBackingInHeadphones((v) => !v)}
            measuresCount={measuresCount} hasRecording={hasRecording} punchMeasureIndex={punchMeasureIndex} onChangePunchMeasureIndex={setPunchMeasureIndex}
            peakDb={peakDb} registerPeakListener={registerPeakListener} hasClipped={hasClipped} onResetClipIndicator={resetClipIndicator} disabled={isRecordingAny}
          />
          <CuePatternSelector disabled={isRecordingAny} />
          <PatternVariantSelector baseBpm={bpm} referencePitch={referencePitch} disabled={isRecordingAny} onPlayPitchPreview={(p) => engine.playReferencePitchPreview(p, 1.5, selectedOutputDeviceId, project.referencePitchHz)} />
        </div>
      </CordelAccordion>
    </div>
  );
};
