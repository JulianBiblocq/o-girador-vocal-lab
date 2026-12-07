/**
 * vowelCorePitchEstimator.ts
 * Étage 4 : Interface de hauteurs vocaliques Prosogram (Lot 4 — Démontage R7 & R8).
 * Délègue le calcul de hauteur perçue, l'auto-diapason robuste (`±0.42 ST`) et les vraisemblances
 * par demi-ton à `prosogramPitchIntegrator.ts` (`sigma = 0.18 st`) sans rognage fixe `32/25 ms`.
 */
import type { PitchCurvePoint, DoubtReason } from '../types/vocalPack.types';
import { maskSibilantsInPitchCurve } from './sibilantBreathMasker';
import { cleanPitchCurve } from './pitchCurveCleaner';
import {
  integrateProsogramNucleus,
  prepareProsogramCurve,
  PROSOGRAM_INTONATION_TWO_SIGMA_SQ,
  PROSOGRAM_KDE_SIGMA_ST,
  PROSOGRAM_KDE_STEP_ST,
  PROSOGRAM_MAX_TUNING_OFFSET_ST,
  PROSOGRAM_UNCERTAIN_RATIO_THRESHOLD,
  type ProsogramNucleusEstimate,
  type ProsogramPreparedCurve,
} from './prosogramPitchIntegrator';
import { estimateProsogramTuningOffset, type ProsogramTuningOptions } from './prosogramAutoTuning';

export const KDE_SIGMA_ST = PROSOGRAM_KDE_SIGMA_ST;
export const KDE_STEP_ST = PROSOGRAM_KDE_STEP_ST;
export const MAX_GLOBAL_TUNING_OFFSET_ST = PROSOGRAM_MAX_TUNING_OFFSET_ST;
export const UNCERTAIN_PROB_RATIO_THRESHOLD = PROSOGRAM_UNCERTAIN_RATIO_THRESHOLD;
const INTONATION_TWO_SIGMA_SQ = PROSOGRAM_INTONATION_TWO_SIGMA_SQ;

export interface VowelCoreBrickOptions {
  tuningOffset?: number;
  pcm?: Float32Array | null;
  sampleRate?: number;
  prepared?: ProsogramPreparedCurve;
}

export function cleanConsonantDipsInPitchCurve(
  pitchCurve: PitchCurvePoint[],
  _maxDipSec = 0.075,
  _minDipSt = 1.8,
  pcm?: Float32Array | null,
  sampleRate = 48000
): PitchCurvePoint[] {
  if (!pitchCurve?.length) return [];
  return pcm?.length ? maskSibilantsInPitchCurve(pitchCurve, pcm, sampleRate) : cleanPitchCurve(pitchCurve);
}

/**
 * Estime le décalage global de diapason de la phrase via l'auto-calibration Prosogram (`[-0.42, +0.42] ST`).
 */
export function estimateVocalTuningOffsetSemitones(
  pitchCurve: PitchCurvePoint[],
  options: ProsogramTuningOptions = {}
): number {
  return estimateProsogramTuningOffset(pitchCurve, options);
}

/**
 * Intègre la hauteur perçue Prosogram sur le noyau vocalique d'une brique `[startSec, endSec]`.
 */
export function computeVowelCoreBrickMidi(
  pitchCurve: PitchCurvePoint[],
  startSec: number,
  endSec: number,
  options: VowelCoreBrickOptions = {}
): ProsogramNucleusEstimate | null {
  if (!pitchCurve.length || endSec < startSec) return null;
  const prepared = options.prepared ?? prepareProsogramCurve(pitchCurve, options.pcm, options.sampleRate);
  return integrateProsogramNucleus(prepared, startSec, endSec, options.tuningOffset ?? 0);
}

/**
 * Estime le mode KDE unimodal Prosogram (`sigma = 0.18 ST`) sur une fenêtre vocalique `[startSec, endSec]`.
 */
export function estimateVowelPlateauKdeMode(
  pitchCurve: PitchCurvePoint[],
  startSec: number,
  endSec: number,
  preparedOrOptions?: ProsogramPreparedCurve | VowelCoreBrickOptions
): {
  modeMidiFloat: number;
  avgConfidence: number;
  voicedCount: number;
  indices: number[];
  estimate: ProsogramNucleusEstimate;
} | null {
  const isPrepared = Boolean(
    preparedOrOptions && 'voicedMask' in preparedOrOptions && 'demodMidi' in preparedOrOptions
  );
  const prepared = isPrepared
    ? (preparedOrOptions as ProsogramPreparedCurve)
    : (preparedOrOptions as VowelCoreBrickOptions | undefined)?.prepared
      ?? prepareProsogramCurve(
        pitchCurve,
        (preparedOrOptions as VowelCoreBrickOptions | undefined)?.pcm,
        (preparedOrOptions as VowelCoreBrickOptions | undefined)?.sampleRate
      );
  const tuningOffset = isPrepared
    ? 0
    : ((preparedOrOptions as VowelCoreBrickOptions | undefined)?.tuningOffset ?? 0);

  const estimate = integrateProsogramNucleus(prepared, startSec, endSec, tuningOffset);
  if (!estimate) return null;
  return {
    modeMidiFloat: Math.round(estimate.perceivedMidiFloat * 100) / 100,
    avgConfidence: estimate.avgConfidence,
    voicedCount: estimate.voicedCount,
    indices: estimate.indices,
    estimate,
  };
}

/**
 * Calcule la vraisemblance acoustique d'un demi-ton cible à partir d'une estimation Prosogram
 * (ou d'un repli pondéré direct si des poids manuels sont fournis).
 */
export function computeSemitoneAcousticLikelihood(
  pitchCurveOrEstimate: PitchCurvePoint[] | ProsogramNucleusEstimate,
  indicesOrTargetMidi: number[] | number,
  weightsOrTuningOffset?: number[] | number,
  targetMidi?: number,
  tuningOffset = 0
): number {
  if (!Array.isArray(pitchCurveOrEstimate)) {
    const est = pitchCurveOrEstimate;
    const tgt = typeof indicesOrTargetMidi === 'number' ? indicesOrTargetMidi : 60;
    const off = typeof weightsOrTuningOffset === 'number' ? weightsOrTuningOffset : 0;
    return est.semitoneLikelihood(tgt, off);
  }
  const indices = Array.isArray(indicesOrTargetMidi) ? indicesOrTargetMidi : [];
  const weights = Array.isArray(weightsOrTuningOffset) ? weightsOrTuningOffset : [];
  const tgt = targetMidi ?? 60;
  let sum = 0;
  for (const idx of indices) {
    const d = (pitchCurveOrEstimate[idx].midiFloat - tuningOffset) - tgt;
    sum += Math.max(1e-7, weights[idx] ?? 0.01) * Math.exp(-(d * d) / INTONATION_TWO_SIGMA_SQ);
  }
  return sum;
}

export function resolveStrictNoteDoubtAndAlt(
  mStarCalibrated: number,
  scaleSet: Set<number> | null,
  minMidi = 36,
  maxMidi = 96
): { chosenMidi: number; altMidi: number; isUncertain: boolean; doubtReason?: DoubtReason } {
  const rounded = Math.max(minMidi, Math.min(maxMidi, Math.round(mStarCalibrated)));
  const dir: 1 | -1 = mStarCalibrated >= rounded ? 1 : -1;
  const hasScale = Boolean(scaleSet && scaleSet.size > 0 && scaleSet.size < 12);
  const inSc = (m: number) => !hasScale || scaleSet!.has(((m % 12) + 12) % 12);
  const isFrank = Math.abs(mStarCalibrated - rounded) < 0.20;
  let chosenMidi = rounded;
  if (hasScale && !inSc(rounded) && !isFrank) {
    chosenMidi = [rounded + dir, rounded - dir, rounded + 2 * dir, rounded - 2 * dir].find(
      (c) => c >= minMidi && c <= maxMidi && inSc(c)
    ) ?? rounded;
  }
  const stepDir: 1 | -1 = mStarCalibrated >= chosenMidi ? 1 : -1;
  let altMidi = Math.max(minMidi, Math.min(maxMidi, chosenMidi + stepDir));
  if (hasScale && !inSc(altMidi) && !isFrank) {
    altMidi = [chosenMidi + stepDir, chosenMidi + 2 * stepDir, chosenMidi - stepDir, chosenMidi - 2 * stepDir].find(
      (c) => c !== chosenMidi && c >= minMidi && c <= maxMidi && inSc(c)
    ) ?? altMidi;
  }
  const l1 = Math.exp(-Math.pow(mStarCalibrated - chosenMidi, 2) / INTONATION_TWO_SIGMA_SQ);
  const l2 = Math.exp(-Math.pow(mStarCalibrated - altMidi, 2) / INTONATION_TWO_SIGMA_SQ);
  const isUncertain = l1 / Math.max(1e-9, l1 + l2) < UNCERTAIN_PROB_RATIO_THRESHOLD;
  return { chosenMidi, altMidi, isUncertain, doubtReason: isUncertain ? 'between_notes' : undefined };
}
