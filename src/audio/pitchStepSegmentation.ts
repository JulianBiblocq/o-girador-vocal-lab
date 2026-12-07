/**
 * pitchStepSegmentation.ts
 * Estimateur du « Cœur de Voyelle » par intégrateur Prosogram (sigma = 0.18 st)
 * et nettoyage physiologique des consonnes (< 60 lignes).
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import {
  snapMidiWithBayesianScalePrior,
  estimateGlobalTuningOffset,
  inferBestDiatonicScale,
} from './scaleQuantizer';
import { cleanPitchCurve } from './pitchCurveCleaner';
import { estimateVowelPlateauKdeMode } from './vowelCorePitchEstimator';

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
