/**
 * useMelodyneAudioProcessor.ts
 * Hook gérant l'état des MelodyneRegion, la courbe d'aperçu 60 FPS sur le Piano Roll
 * et la synthèse TD-PSOLA déportée dans le Web Worker DSP avec déduplication par valeur.
 */
import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import type { PitchCurvePoint, VocalStepData, MelodyneRegion } from '../types/vocalPack.types';
import type { VoiceTuningRenderMode } from '../types/toadaProject.types';
import { computeCorrectedPitchCurve, ensureRegionForMovedBrick } from '../audio/melodynePitchCorrector';
import { DEFAULT_VOICE_TUNING_RENDER_MODE, sanitizeVocalTuningCents } from '../utils/projectExtractionOptions';
import {
  EMPTY_MELODYNE_REGIONS,
  buildMelodyneRenderSignature,
  serializeMelodyneRegions,
} from '../utils/melodyneRenderSignature';
import { createNewMelodyneRegion, updateRegionBounds, deleteMelodyneRegion } from '../components/livret-melodia/melodyneRegionInteractions';
import { MelodynePreviewScheduler, type MelodyneRenderSnapshot } from './melodynePreviewScheduler';

interface UseMelodyneOptions {
  patternId?: string;
  initialRegions?: MelodyneRegion[];
  rawAudio: Float32Array;
  sampleRate: number;
  totalDurationSec: number;
  rawPitchCurve: PitchCurvePoint[];
  allSteps: VocalStepData[];
  tGridStart?: number;
  gridDur?: number;
  vocalTuningCents?: number;
  voiceTuningRenderMode?: VoiceTuningRenderMode;
  referencePitchHz?: number;
  hasExistingCorrectedAudio?: boolean;
  onRegionsChanged?: (regions: MelodyneRegion[], meta?: { silent?: boolean }) => void;
  onAudioUpdated: (pcm: Float32Array | null, regions: MelodyneRegion[]) => void;
}

export function useMelodyneAudioProcessor(options: UseMelodyneOptions) {
  const {
    patternId = 'default',
    initialRegions = EMPTY_MELODYNE_REGIONS,
    rawAudio,
    sampleRate,
    totalDurationSec,
    rawPitchCurve,
    allSteps,
    tGridStart,
    gridDur,
    vocalTuningCents = 0,
    voiceTuningRenderMode = DEFAULT_VOICE_TUNING_RENDER_MODE,
    referencePitchHz,
    hasExistingCorrectedAudio = false,
    onRegionsChanged,
    onAudioUpdated,
  } = options;

  const effTuningCents = sanitizeVocalTuningCents(vocalTuningCents);
  const [regions, setRegions] = useState<MelodyneRegion[]>(initialRegions);
  const [selectedRegionId, setSelectedRegionId] = useState<string | null>(initialRegions[0]?.id ?? null);
  const [isProcessing, setIsProcessing] = useState(false);

  const [scheduler] = useState(() => new MelodynePreviewScheduler());
  const lastEmittedRegionsSigRef = useRef<string>(serializeMelodyneRegions(initialRegions));

  const latestSnapRef = useRef<MelodyneRenderSnapshot>({
    patternId, rawAudio, sampleRate, totalDurationSec, rawPitchCurve, allSteps,
    regions, tGridStart, gridDur, effTuningCents, voiceTuningRenderMode, referencePitchHz,
    hasExistingCorrectedAudio, onAudioUpdated, onBusyChange: setIsProcessing,
  });
  useEffect(() => {
    latestSnapRef.current = {
      patternId, rawAudio, sampleRate, totalDurationSec, rawPitchCurve, allSteps,
      regions, tGridStart, gridDur, effTuningCents, voiceTuningRenderMode, referencePitchHz,
      hasExistingCorrectedAudio, onAudioUpdated, onBusyChange: setIsProcessing,
    };
  }, [
    patternId, rawAudio, sampleRate, totalDurationSec, rawPitchCurve, allSteps,
    regions, tGridStart, gridDur, effTuningCents, voiceTuningRenderMode, referencePitchHz,
    hasExistingCorrectedAudio, onAudioUpdated,
  ]);

  useEffect(() => {
    const incomingSig = serializeMelodyneRegions(initialRegions);
    if (incomingSig !== lastEmittedRegionsSigRef.current) {
      lastEmittedRegionsSigRef.current = incomingSig;
      setRegions(initialRegions);
      setSelectedRegionId((prev) =>
        initialRegions.some((r) => r.id === prev) ? prev : initialRegions[0]?.id ?? null
      );
    }
  }, [initialRegions]);

  const selectedRegion = useMemo(
    () => regions.find((r) => r.id === selectedRegionId) ?? null,
    [regions, selectedRegionId]
  );

  const displayedCurve = useMemo(
    () =>
      computeCorrectedPitchCurve(
        rawPitchCurve, allSteps, totalDurationSec, regions, tGridStart, gridDur,
        { vocalTuningCents: effTuningCents }
      ),
    [rawPitchCurve, allSteps, totalDurationSec, regions, tGridStart, gridDur, effTuningCents]
  );

  const renderSignature = useMemo(
    () =>
      buildMelodyneRenderSignature({
        patternId, rawPcmLength: rawAudio.length, sampleRate, vocalTuningCents: effTuningCents,
        voiceTuningRenderMode, referencePitchHz, tGridStart, gridDur, totalDurationSec, regions, allSteps,
      }),
    [patternId, rawAudio.length, sampleRate, effTuningCents, voiceTuningRenderMode, referencePitchHz, tGridStart, gridDur, totalDurationSec, regions, allSteps]
  );

  const commitUserRegions = useCallback(
    (next: MelodyneRegion[], stepsOverride?: VocalStepData[], meta?: { silent?: boolean }) => {
      lastEmittedRegionsSigRef.current = serializeMelodyneRegions(next);
      setRegions(next);
      onRegionsChanged?.(next, meta);
      scheduler.run({
        ...latestSnapRef.current,
        regions: next,
        allSteps: stepsOverride ?? latestSnapRef.current.allSteps,
      });
    },
    [onRegionsChanged, scheduler]
  );

  const addRegion = useCallback((startSec: number, endSec: number) => {
    const newReg = createNewMelodyneRegion(startSec, endSec, totalDurationSec);
    commitUserRegions([...regions, newReg]);
    setSelectedRegionId(newReg.id);
  }, [regions, totalDurationSec, commitUserRegions]);

  const addWholePhraseRegion = useCallback(() => {
    const newReg = createNewMelodyneRegion(0, totalDurationSec, totalDurationSec, 65, 0, 80);
    commitUserRegions([...regions, newReg]);
    setSelectedRegionId(newReg.id);
  }, [regions, totalDurationSec, commitUserRegions]);

  const applyAutoSweetSpot = useCallback(() => {
    const sweetReg = createNewMelodyneRegion(0, totalDurationSec, totalDurationSec, 75, 0, 80);
    setSelectedRegionId(sweetReg.id);
    commitUserRegions([sweetReg]);
  }, [totalDurationSec, commitUserRegions]);

  const syncMovedBrickRegion = useCallback((rootIdx: number, updatedSteps: VocalStepData[]) => {
    commitUserRegions(
      ensureRegionForMovedBrick(regions, updatedSteps, rootIdx, totalDurationSec),
      updatedSteps,
      { silent: true }
    );
  }, [regions, totalDurationSec, commitUserRegions]);

  const updateSelectedRegion = useCallback((partial: Partial<MelodyneRegion>) => {
    if (!selectedRegionId) return;
    commitUserRegions(regions.map((r) => (r.id === selectedRegionId ? { ...r, ...partial } : r)));
  }, [regions, selectedRegionId, commitUserRegions]);

  const updateBounds = useCallback((regionId: string, newStart: number, newEnd: number) => {
    commitUserRegions(updateRegionBounds(regions, regionId, newStart, newEnd, totalDurationSec));
  }, [regions, totalDurationSec, commitUserRegions]);

  const deleteSelected = useCallback(() => {
    if (!selectedRegionId) return;
    commitUserRegions(deleteMelodyneRegion(regions, selectedRegionId));
    setSelectedRegionId(null);
  }, [regions, selectedRegionId, commitUserRegions]);

  const clearAllRegions = useCallback(() => {
    scheduler.cancel(setIsProcessing);
    scheduler.resetDeliveredSig();
    lastEmittedRegionsSigRef.current = '';
    setRegions(EMPTY_MELODYNE_REGIONS);
    setSelectedRegionId(null);
    onRegionsChanged?.(EMPTY_MELODYNE_REGIONS);
    onAudioUpdated(null, EMPTY_MELODYNE_REGIONS);
  }, [onRegionsChanged, onAudioUpdated, scheduler]);

  useEffect(() => {
    scheduler.syncAndMaybeRun(latestSnapRef.current, renderSignature);
  }, [patternId, renderSignature, hasExistingCorrectedAudio, scheduler]);

  useEffect(() => () => { scheduler.cancel(setIsProcessing); }, [scheduler]);

  return {
    regions, selectedRegionId, selectedRegion, displayedCurve, isProcessing, setSelectedRegionId,
    addRegion, addWholePhraseRegion, applyAutoSweetSpot, syncMovedBrickRegion,
    updateSelectedRegion, updateBounds, deleteSelected, clearAllRegions,
  };
}
