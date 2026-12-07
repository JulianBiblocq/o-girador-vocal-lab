/**
 * vocalGridPhaseLocker.ts
 * Étage 1 : Estimation paramétrique 100 % non-destructive `(grooveOffsetSec ∈ [-55 ms, +85 ms],
 * alphaRubato ∈ [0.95, 1.05])` entre les `pCenterSec` détectés et la grille métrique,
 * sans jamais décaler les échantillons de `cleanPCM` ni d'`analysisPCM` (Démontage R11).
 */
import type { TimeAnchor } from '../types/toadaDocument.types';
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import { NO_ANACRUSIS_PRE_MARGIN_SEC, getPatternT1OffsetSec, getPatternTotalDurationSec } from '../utils/anacrusisTimingHelper';
import { buildPhaseLockTargetBricks } from './melodiaPhaseSnapHelper';
import { computePhoneticPCenterProfile, filterBandZeroPhase } from './pCenterPhoneticDetector';
import type { VocalAcousticEvent } from './vocalEventTypes';
import {
  ALPHA_RUBATO_MAX,
  ALPHA_RUBATO_MIN,
  GROOVE_OFFSET_MAX_SEC,
  GROOVE_OFFSET_MIN_SEC,
  PHASE_LOCK_MAX_SHIFT_SEC,
  buildPhaseLockResult,
  estimateGrooveFromAnchoredEvents,
  estimateGrooveFromBandEnvelope,
  estimateGrooveFromFreeEvents,
  type PhaseAndRubatoLockResult,
} from './vocalPhaseEstimatorCore';

export {
  ALPHA_RUBATO_MAX,
  ALPHA_RUBATO_MIN,
  GROOVE_OFFSET_MAX_SEC,
  GROOVE_OFFSET_MIN_SEC,
  PHASE_LOCK_MAX_SHIFT_SEC,
  type PhaseAndRubatoLockResult,
};

export interface CanonicalGridOrigin {
  beatDurationSec: number;
  measureDurationSec: number;
  canonicalT1Sec: number;
  effectiveT1Sec: number;
  gridStartSec: number;
  gridDurationSec: number;
  totalDurationSec: number;
}

export function resolveCanonicalGridOrigin(params: {
  bpm: number;
  beatsPerMeasure: number;
  measuresCount: number;
  hasAnacrusis: boolean;
  explicitT1OffsetSec?: number | null;
  totalSteps?: number;
  subdivPerBeat?: number;
}): CanonicalGridOrigin {
  const beatDurationSec = 60 / Math.max(30, params.bpm || 88);
  const beatsPerM = Math.max(1, params.beatsPerMeasure || 4);
  const measureDurationSec = beatsPerM * beatDurationSec;
  const hasAnac = params.hasAnacrusis !== false;
  const canonicalT1Sec = hasAnac ? measureDurationSec : NO_ANACRUSIS_PRE_MARGIN_SEC;
  const effectiveT1Sec = getPatternT1OffsetSec(hasAnac, measureDurationSec, params.explicitT1OffsetSec);
  const gridStartSec = hasAnac ? effectiveT1Sec - measureDurationSec : effectiveT1Sec;
  const subdiv = Math.max(1, params.subdivPerBeat || 4);
  const defSteps = ((hasAnac ? beatsPerM : 0) + Math.max(1, params.measuresCount) * beatsPerM + 1) * subdiv;
  const stepsCount = params.totalSteps && params.totalSteps > 0 ? params.totalSteps : defSteps;
  const gridDurationSec = (stepsCount / subdiv) * beatDurationSec;
  const totalDurationSec = getPatternTotalDurationSec(
    hasAnac,
    params.measuresCount,
    measureDurationSec,
    0.25,
    beatDurationSec,
    effectiveT1Sec
  );
  return {
    beatDurationSec,
    measureDurationSec,
    canonicalT1Sec,
    effectiveT1Sec,
    gridStartSec,
    gridDurationSec,
    totalDurationSec,
  };
}

export function filterVocalBandZeroPhase(pcm: Float32Array, sampleRate: number, lowHz = 180, highHz = 3200): Float32Array {
  return filterBandZeroPhase(pcm, sampleRate, lowHz, highHz);
}

export function computeVocalBandEnvelope5ms(
  pcm: Float32Array,
  sampleRate: number,
  hopSec = 0.005
): { env: Float32Array; onsetFlux: Float32Array; hopSec: number } {
  if (!pcm?.length || sampleRate <= 0) {
    return { env: new Float32Array(0), onsetFlux: new Float32Array(0), hopSec };
  }
  const profile = computePhoneticPCenterProfile(pcm, sampleRate, { hopSec });
  return {
    env: profile.eVowel,
    onsetFlux: profile.pCenterImpulse,
    hopSec: profile.hopSec,
  };
}

/**
 * Estime de façon 100 % non-destructive `(grooveOffsetSec, alphaRubato)` en priorisant
 * les événements continus `VocalAcousticEvent[]` (ancrés ou libres) avec repli enveloppe 5 ms.
 */
export function lockVocalGridPhase(params: {
  pcm: Float32Array;
  sampleRate: number;
  nominalT1Sec: number;
  bpm: number;
  beatsPerMeasure: number;
  hasAnacrusis: boolean;
  timeAnchors?: TimeAnchor[];
  anacrusisSteps?: VocalStepData[];
  mainSteps?: VocalStepData[];
  referenceMidiNotes?: number[] | null;
  subdivPerBeat?: number;
  maxShiftSec?: number;
  allowRubato?: boolean;
  vocalEvents?: VocalAcousticEvent[];
}): PhaseAndRubatoLockResult {
  const {
    pcm,
    sampleRate,
    nominalT1Sec,
    bpm,
    beatsPerMeasure,
    hasAnacrusis,
    maxShiftSec,
    allowRubato = true,
    vocalEvents,
  } = params;
  if (!pcm?.length || sampleRate <= 0) {
    return buildPhaseLockResult(nominalT1Sec, 0, 1, 0);
  }

  const dtMin = maxShiftSec !== undefined ? Math.max(-maxShiftSec, GROOVE_OFFSET_MIN_SEC) : GROOVE_OFFSET_MIN_SEC;
  const dtMax = maxShiftSec !== undefined ? Math.min(maxShiftSec, GROOVE_OFFSET_MAX_SEC) : GROOVE_OFFSET_MAX_SEC;
  const beatDur = 60 / Math.max(30, bpm || 88);
  const B = Math.max(1, beatsPerMeasure || 4);
  const subdiv = Math.max(1, params.subdivPerBeat || 4);
  const bricks = buildPhaseLockTargetBricks({
    beatDur,
    B,
    hasAnacrusis,
    subdiv,
    anacrusisSteps: params.anacrusisSteps,
    mainSteps: params.mainSteps,
    timeAnchors: params.timeAnchors,
    referenceMidiNotes: params.referenceMidiNotes,
  });

  const attackEvents = (vocalEvents || []).filter((e) => e.onsetKind !== 'legato_melisma');
  if (bricks.length >= 2 && attackEvents.length >= 2) {
    return estimateGrooveFromAnchoredEvents({
      bricks,
      attackEvents,
      nominalT1Sec,
      beatDur,
      dtMin,
      dtMax,
      allowRubato,
    });
  }
  if (bricks.length < 2 && attackEvents.length >= 2) {
    return estimateGrooveFromFreeEvents({
      attackEvents,
      nominalT1Sec,
      stepDur: beatDur / subdiv,
      dtMin,
      dtMax,
    });
  }
  if (bricks.length < 2) {
    return buildPhaseLockResult(nominalT1Sec, 0, 1, 0);
  }

  const { env, onsetFlux, hopSec } = computeVocalBandEnvelope5ms(pcm, sampleRate, 0.005);
  return estimateGrooveFromBandEnvelope({
    bricks,
    env,
    onsetFlux,
    hopSec,
    nominalT1Sec,
    beatDur,
    dtMin,
    dtMax,
    allowRubato,
  });
}

/**
 * Projette la courbe F0 analytique sur la grille métrique selon la loi inverse non-destructive :
 * `t_grille = t1 + (t_audio - t1 - grooveOffsetSec) / alphaRubato` en conservant `audioTimeSec = t_audio`.
 */
export function projectPitchCurveToMetricGrid(
  curve: PitchCurvePoint[],
  t1Sec: number,
  grooveOffsetSec = 0,
  alphaRubato = 1
): PitchCurvePoint[] {
  const effAlpha = Math.max(0.75, Math.min(1.35, alphaRubato || 1));
  const id = Math.abs(effAlpha - 1) < 0.004 && Math.abs(grooveOffsetSec) < 0.002;
  return curve.map((pt) => {
    const audioT = pt.audioTimeSec ?? pt.timeSec;
    const gridT = id ? audioT : t1Sec + (audioT - t1Sec - grooveOffsetSec) / effAlpha;
    return {
      ...pt,
      timeSec: Math.round(gridT * 10000) / 10000,
      audioTimeSec: Math.round(audioT * 10000) / 10000,
    };
  });
}
