/**
 * pitchStepSegmentation.ts
 * Estimateur du « Cœur de Voyelle » par intégrateur Prosogram (sigma = 0.18 st)
 * et nettoyage physiologique des consonnes (< 75 lignes).
 * Le découpage glouton trame-par-trame (`segmentPitchCurve`) a été démonté au Lot 3
 * au profit du segmenteur continu « Event-First » (`vocalEventSegmenter.ts`).
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import {
  snapMidiWithBayesianScalePrior,
  estimateGlobalTuningOffset,
  inferBestDiatonicScale,
  type ScaleType,
} from './scaleQuantizer';
import { cleanPitchCurve } from './pitchCurveCleaner';
import { estimateVowelPlateauKdeMode } from './vowelCorePitchEstimator';
import { reanalyzeNotesOnAlignedSyllables } from './syllableGuidedPitchReanalyzer';

export { estimateGlobalTuningOffset, inferBestDiatonicScale };

export function filterConsonantPitchDips(pitchCurve: PitchCurvePoint[]): PitchCurvePoint[] {
  if (!pitchCurve || pitchCurve.length === 0) {
    return [];
  }
  return cleanPitchCurve(pitchCurve);
}

export function computeVowelCoreMidi(
  pitchCurve: PitchCurvePoint[],
  startSec: number,
  endSec: number,
  tuningOffset = 0,
  allowedPitchClasses?: Set<number> | null
): { midi: number; midiFloat: number } | null {
  if (!pitchCurve || pitchCurve.length === 0 || endSec <= startSec) {
    return null;
  }
  let kde = estimateVowelPlateauKdeMode(pitchCurve, startSec, endSec);
  if (!kde) {
    kde = estimateVowelPlateauKdeMode(pitchCurve, startSec - 0.025, endSec + 0.025);
  }
  if (!kde) {
    return null;
  }
  const calibrated = Math.round((kde.modeMidiFloat - tuningOffset) * 100) / 100;
  const midi = allowedPitchClasses
    ? snapMidiWithBayesianScalePrior(calibrated, allowedPitchClasses, 0, 0.32)
    : Math.round(calibrated);
  return { midi, midiFloat: calibrated };
}

export function computeTrimmedMedianMidi(
  pitchCurve: PitchCurvePoint[],
  startSec: number,
  endSec: number,
  _trimRatio = 0.15,
  tuningOffset = 0,
  allowedPitchClasses?: Set<number> | null
): { midi: number; midiFloat: number } | null {
  return computeVowelCoreMidi(pitchCurve, startSec, endSec, tuningOffset, allowedPitchClasses);
}

export function recalibrateBricksToLocalPitchCurve(
  steps: VocalStepData[],
  pitchCurve: PitchCurvePoint[],
  gridStartSec: number,
  stepDurationSec: number,
  tonic = 'C',
  scaleType: ScaleType = 'chromatic',
  _smoothingLevel = 0,
  allowedPitchClasses?: Set<number> | number[] | null
): VocalStepData[] {
  return reanalyzeNotesOnAlignedSyllables({
    steps,
    pitchCurve,
    gridStartSec,
    stepDurationSec,
    tonic,
    scaleType,
    allowedPitchClasses,
  });
}
