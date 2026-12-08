/**
 * useMelodyneAudioProcessor.ts
 * Hook gérant l'état des MelodyneRegion, la courbe d'aperçu 60 FPS sur le Piano Roll
 * et la synthèse TD-PSOLA déportée dans le Web Worker DSP avec Latest-Wins (< 128 lignes).
 */
import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import type { PitchCurvePoint, VocalStepData, MelodyneRegion } from '../types/vocalPack.types';
import { computeCorrectedPitchCurve, ensureRegionForMovedBrick } from '../audio/melodynePitchCorrector';
import { sanitizeVocalTuningCents } from '../utils/projectExtractionOptions';
import { createNewMelodyneRegion, updateRegionBounds, deleteMelodyneRegion } from '../components/livret-melodia/melodyneRegionInteractions';
import { renderVoiceDspInWorker, isVocalDspCancelled } from '../workers/vocalDspWorkerClient';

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
  referencePitchHz?: number;
  hasExistingCorrectedAudio?: boolean;
  onRegionsChanged?: (regions: MelodyneRegion[]) => void;
  onAudioUpdated: (pcm: Float32Array | null, regions: MelodyneRegion[]) => void;
}

export function useMelodyneAudioProcessor(options: UseMelodyneOptions) {
  const {
    patternId = 'default', initialRegions = [], rawAudio, sampleRate, totalDurationSec,
    rawPitchCurve, allSteps, tGridStart, gridDur, vocalTuningCents = 0, referencePitchHz,
    hasExistingCorrectedAudio = false, onRegionsChanged, onAudioUpdated,
  } = options;
  const effTuningCents = sanitizeVocalTuningCents(vocalTuningCents);
  const [regions, setRegions] = useState<MelodyneRegion[]>(initialRegions);
  const [selectedRegionId, setSelectedRegionId] = useState<string | null>(initialRegions[0]?.id ?? null);
  const [isProcessing, setIsProcessing] = useState(false);
  const debounceTimerRef = useRef<number | null>(null);
  const jobTokenRef = useRef(0);
  const lastEmittedRegionsRef = useRef<MelodyneRegion[]>(initialRegions);

  useEffect(() => {
    if (initialRegions !== lastEmittedRegionsRef.current) {
      lastEmittedRegionsRef.current = initialRegions;
      setRegions(initialRegions);
      setSelectedRegionId((prev) => (initialRegions.some((r) => r.id === prev) ? prev : initialRegions[0]?.id ?? null));
    }
  }, [initialRegions]);

  const selectedRegion = useMemo(() => regions.find((r) => r.id === selectedRegionId) ?? null, [regions, selectedRegionId]);
  const displayedCurve = useMemo(
    () => computeCorrectedPitchCurve(rawPitchCurve, allSteps, totalDurationSec, regions, tGridStart, gridDur, { vocalTuningCents: effTuningCents }),
    [rawPitchCurve, allSteps, totalDurationSec, regions, tGridStart, gridDur, effTuningCents]
  );

  const triggerAudioProcessing = useCallback((updatedRegions: MelodyneRegion[], stepsOverride?: VocalStepData[]) => {
    if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
    const targetSteps = stepsOverride ?? allSteps;
    const hasRegionActive = updatedRegions.length > 0 && updatedRegions.some((r) => (r.pitchCenterPct ?? 0) > 0 || (r.driftCorrectionPct ?? 0) > 0 || (r.flattenPct ?? 0) > 0);
    const hasBrickPull = targetSteps.some((s) => s.active && s.note !== '───' && (s.melodynePullPct ?? 0) > 0);
    const hasGlobalTuning = Math.abs(effTuningCents) >= 3;
    if ((!hasRegionActive && !hasBrickPull && !hasGlobalTuning) || !rawAudio || rawAudio.length === 0) {
      jobTokenRef.current += 1;
      setIsProcessing(false);
      onAudioUpdated(null, updatedRegions);
      return;
    }
    const token = ++jobTokenRef.current;
    setIsProcessing(true);
    debounceTimerRef.current = window.setTimeout(() => {
      renderVoiceDspInWorker({
        mode: 'melodyne', pcm: rawAudio, sampleRate, totalDurationSec,
        rawPitchCurve, allSteps: targetSteps, regions: updatedRegions, tGridStart, gridDur,
        vocalTuningCents: effTuningCents, referencePitchHz,
      }, { dedupeKey: `melodyne_preview_${patternId}` }).then((res) => {
        if (jobTokenRef.current !== token) return;
        onAudioUpdated(res.processedPCM, updatedRegions);
        setIsProcessing(false);
      }).catch((err) => {
        if (!isVocalDspCancelled(err) && jobTokenRef.current === token) setIsProcessing(false);
      });
    }, 60);
  }, [patternId, rawAudio, sampleRate, totalDurationSec, rawPitchCurve, allSteps, tGridStart, gridDur, effTuningCents, referencePitchHz, onAudioUpdated]);

  const commitUserRegions = useCallback((next: MelodyneRegion[], stepsOverride?: VocalStepData[]) => {
    lastEmittedRegionsRef.current = next;
    setRegions(next);
    onRegionsChanged?.(next);
    triggerAudioProcessing(next, stepsOverride);
  }, [onRegionsChanged, triggerAudioProcessing]);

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
    commitUserRegions(ensureRegionForMovedBrick(regions, updatedSteps, rootIdx, totalDurationSec), updatedSteps);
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
    if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
    jobTokenRef.current += 1;
    lastEmittedRegionsRef.current = [];
    setRegions([]);
    setSelectedRegionId(null);
    onRegionsChanged?.([]);
    onAudioUpdated(null, []);
    setIsProcessing(false);
  }, [onRegionsChanged, onAudioUpdated]);

  const prevStepsRef = useRef<VocalStepData[]>(allSteps);
  const prevTuningRef = useRef<number>(effTuningCents);
  useEffect(() => {
    const stepsChanged = prevStepsRef.current !== allSteps;
    const tuningChanged = prevTuningRef.current !== effTuningCents;
    const needsInitialTuningRender = Math.abs(effTuningCents) >= 3 && !hasExistingCorrectedAudio && rawAudio.length > 0;
    if (stepsChanged || tuningChanged || needsInitialTuningRender) {
      prevStepsRef.current = allSteps;
      prevTuningRef.current = effTuningCents;
      triggerAudioProcessing(regions, allSteps);
    }
  }, [allSteps, effTuningCents, hasExistingCorrectedAudio, rawAudio.length, regions, triggerAudioProcessing]);
  useEffect(() => () => { if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current); jobTokenRef.current += 1; }, []);

  return {
    regions, selectedRegionId, selectedRegion, displayedCurve, isProcessing, setSelectedRegionId,
    addRegion, addWholePhraseRegion, applyAutoSweetSpot, syncMovedBrickRegion,
    updateSelectedRegion, updateBounds, deleteSelected, clearAllRegions,
  };
}
