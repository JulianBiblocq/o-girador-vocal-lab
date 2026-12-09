/**
 * useNoteSeekerArbiter.ts
 * Contrôleur du tiroir inline « Cherche-Notes Arbitre » :
 * - Lecture ralentie WSOLA (0.50x..1.00x) avec curseur temps réel renvoyé au Piano Roll (`tOrigSec`)
 * - Doublage micro synchronisé et arbitrage SWIPE' + Prosogram sans jamais muter l'audio original (< 155 L utiles).
 */
import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import type { VocalPatternItem } from '../../types/toadaProject.types';
import type { PitchCurvePoint, VocalStepData } from '../../types/vocalPack.types';
import { useAudioHardware } from '../../context/AudioHardwareContext';
import { useLanguage } from '../../i18n/LanguageContext';
import { getSharedAudioContext } from '../../audio/sharedAudioContext';
import { VocalRecorderEngine } from '../../audio/VocalRecorderEngine';
import { buildDeviceSignature } from '../../utils/deviceSignature';
import { getSavedLatencyOffsetMs } from '../../utils/latencyStorage';
import {
  METRONOME_CLICK_REACTION_OFFSET_SEC,
  SlowReferenceStretchPlayer,
  VOCAL_FOLLOW_REACTION_OFFSET_SEC,
  type SlowReferenceSpeed,
} from '../../audio/slowReferenceStretchPlayer';
import {
  arbitrateStepsFromSlowDubbing,
  computeUncertainRangeSec,
  type ArbitratedBrickOutcome,
  type ArbiterBrickFilterMode,
} from '../../audio/noteSeekerPitchArbiter';
import { countUncertainVocalSteps } from '../../utils/vocalStepInvariants';

export interface UseNoteSeekerArbiterParams {
  isOpen: boolean; pattern: VocalPatternItem; projectBpm: number; beatsPerMeasure: number;
  allSteps: VocalStepData[]; rawPitchCurve: PitchCurvePoint[];
  tGridStart: number; beatDurationSec: number; totalDurationSec: number;
  tonic: string; referencePitchHz: number;
  onStopMainPlayback: () => void; onUpdateSteps: (nextSteps: VocalStepData[], commit?: boolean) => void;
}

const emitToast = (type: 'success' | 'warning', message: string) =>
  window.dispatchEvent(new CustomEvent('app-toast', { detail: { type, message } }));

export function useNoteSeekerArbiter(params: UseNoteSeekerArbiterParams) {
  const {
    isOpen, pattern, projectBpm, beatsPerMeasure, allSteps, rawPitchCurve,
    tGridStart, beatDurationSec, totalDurationSec, tonic, referencePitchHz, onStopMainPlayback, onUpdateSteps,
  } = params;
  const { t } = useLanguage();
  const { selectedDeviceId, selectedOutputDeviceId } = useAudioHardware();

  const [speedRatio, setSpeedRatio] = useState<SlowReferenceSpeed>(0.5);
  const [scopeMode, setScopeMode] = useState<'uncertain' | 'whole'>('uncertain');
  const [filterMode, setFilterMode] = useState<ArbiterBrickFilterMode>('uncertain_only');
  const [guideMode, setGuideMode] = useState<'voice_headphones' | 'click_drone_only'>('voice_headphones');
  const [clickEnabled, setClickEnabled] = useState(true);
  const [droneEnabled, setDroneEnabled] = useState(false);
  const [alignOctaveToOriginal, setAlignOctaveToOriginal] = useState(true);
  const [isSlowListening, setIsSlowListening] = useState(false);
  const [isDubRecording, setIsDubRecording] = useState(false);
  const [lastOutcomes, setLastOutcomes] = useState<ArbitratedBrickOutcome[]>([]);

  const playerRef = useRef<SlowReferenceStretchPlayer | null>(null);
  const recorderRef = useRef<VocalRecorderEngine | null>(null);
  const dubSessionRef = useRef<{ windowStartSec: number; windowEndSec: number; speedRatio: SlowReferenceSpeed; reactionOffsetSec: number } | null>(null);

  const uncertainCount = useMemo(() => countUncertainVocalSteps(allSteps), [allSteps]);
  const uncertainRange = useMemo(
    () => computeUncertainRangeSec(allSteps, tGridStart, beatDurationSec, totalDurationSec, 1),
    [allSteps, tGridStart, beatDurationSec, totalDurationSec]
  );

  useEffect(() => {
    if (uncertainCount === 0 && scopeMode === 'uncertain') {
      setScopeMode('whole');
      setFilterMode('all_in_range');
    }
  }, [uncertainCount, scopeMode]);

  const stopAll = useCallback(() => {
    playerRef.current?.stop();
    if (recorderRef.current) { recorderRef.current.cleanup(); recorderRef.current = null; }
    dubSessionRef.current = null;
    setIsSlowListening(false);
    setIsDubRecording(false);
  }, []);

  useEffect(() => {
    if (!isOpen) stopAll();
    return () => stopAll();
  }, [isOpen, pattern.id, stopAll]);

  const launchSlowPlayer = useCallback(async (opts: { muteVoice: boolean; forceClickDrone: boolean; onEnded: () => void }) => {
    onStopMainPlayback();
    if (!playerRef.current) playerRef.current = new SlowReferenceStretchPlayer();
    const useRange = scopeMode === 'uncertain' && uncertainRange;
    const started = await playerRef.current.play({
      pattern, projectBpm, speedRatio, beatsPerMeasure,
      rangeStartSec: useRange ? uncertainRange.startSec : undefined,
      rangeEndSec: useRange ? uncertainRange.endSec : undefined,
      clickEnabled: opts.forceClickDrone ? true : clickEnabled,
      droneEnabled: opts.forceClickDrone ? true : droneEnabled,
      tonicRoot: tonic, referencePitchHz, muteVoice: opts.muteVoice,
      outputDeviceId: selectedOutputDeviceId, onEnded: opts.onEnded,
    });
    if (!started) emitToast('warning', t('arbiterNoAudioError'));
    return started;
  }, [onStopMainPlayback, scopeMode, uncertainRange, pattern, projectBpm, speedRatio, beatsPerMeasure, clickEnabled, droneEnabled, tonic, referencePitchHz, selectedOutputDeviceId, t]);

  const toggleSlowListen = useCallback(async () => {
    if (isSlowListening || isDubRecording) { stopAll(); return; }
    const started = await launchSlowPlayer({ muteVoice: false, forceClickDrone: false, onEnded: () => setIsSlowListening(false) });
    if (started) setIsSlowListening(true);
  }, [isSlowListening, isDubRecording, stopAll, launchSlowPlayer]);

  const finishDubAndArbitrate = useCallback(() => {
    const rec = recorderRef.current, sess = dubSessionRef.current;
    playerRef.current?.stop(); recorderRef.current = null; dubSessionRef.current = null;
    setIsDubRecording(false);
    if (!rec || !sess) return;
    const res = arbitrateStepsFromSlowDubbing({
      steps: allSteps, slowPcm: rec.stop(), sampleRate: rec.getSampleRate(),
      windowStartSec: sess.windowStartSec, windowEndSec: sess.windowEndSec,
      speedRatio: sess.speedRatio, reactionOffsetSec: sess.reactionOffsetSec,
      tGridStart, beatDurationSec, filterMode, alignOctaveToOriginal,
      referencePitchHz, rawOriginalPitchCurve: rawPitchCurve,
    });
    setLastOutcomes(res.arbitratedBricks);
    if (res.arbitratedBricks.length > 0) {
      onUpdateSteps(res.updatedSteps, true);
      emitToast('success', t('arbiterResultToast', { count: res.arbitratedBricks.length }));
    } else {
      emitToast('warning', t('arbiterResultEmptyToast'));
    }
  }, [allSteps, tGridStart, beatDurationSec, filterMode, alignOctaveToOriginal, referencePitchHz, rawPitchCurve, onUpdateSteps, t]);

  const toggleSlowDubbing = useCallback(async () => {
    if (isDubRecording) { finishDubAndArbitrate(); return; }
    stopAll();
    const ctx = await getSharedAudioContext();
    const rec = new VocalRecorderEngine();
    recorderRef.current = rec;
    const sr = await rec.prepare(ctx, selectedDeviceId);
    const useClickOnly = guideMode === 'click_drone_only';
    const started = await launchSlowPlayer({ muteVoice: useClickOnly, forceClickDrone: useClickOnly, onEnded: finishDubAndArbitrate });
    if (!started) { rec.cleanup(); recorderRef.current = null; return; }
    const latencySec = getSavedLatencyOffsetMs(buildDeviceSignature(selectedDeviceId, selectedOutputDeviceId, sr)) / 1000;
    const reactionOffsetSec = useClickOnly ? METRONOME_CLICK_REACTION_OFFSET_SEC : VOCAL_FOLLOW_REACTION_OFFSET_SEC;
    dubSessionRef.current = { windowStartSec: started.segment.windowStartSec, windowEndSec: started.segment.windowEndSec, speedRatio, reactionOffsetSec };
    rec.start(started.startCtxTime - latencySec, started.segment.stretchedDurationSec + 0.35);
    setIsDubRecording(true);
  }, [isDubRecording, finishDubAndArbitrate, stopAll, selectedDeviceId, guideMode, launchSlowPlayer, selectedOutputDeviceId, speedRatio]);

  return {
    speedRatio, setSpeedRatio, scopeMode, setScopeMode, filterMode, setFilterMode,
    guideMode, setGuideMode, clickEnabled, setClickEnabled, droneEnabled, setDroneEnabled,
    alignOctaveToOriginal, setAlignOctaveToOriginal, isSlowListening, isDubRecording,
    isSlowActive: isSlowListening || isDubRecording, uncertainCount, lastOutcomes,
    toggleSlowListen, toggleSlowDubbing, stopAll,
    getSlowPlayheadSec: useCallback(() => playerRef.current?.getCurrentOriginalPlayheadSec() ?? 0, []),
    activateUncertainPreset: useCallback(() => { setSpeedRatio(0.5); setScopeMode('uncertain'); setFilterMode('uncertain_only'); }, []),
  };
}
