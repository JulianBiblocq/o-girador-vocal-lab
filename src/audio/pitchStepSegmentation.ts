/**
 * pitchStepSegmentation.ts
 * Estimateur du « Cœur de Voyelle » par Mode KDE Gaussien (sigma = 0.12 st),
 * nettoyage physiologique des consonnes et segmentation mélodique (< 95 lignes).
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import { snapMidiWithBayesianScalePrior, estimateGlobalTuningOffset, inferBestDiatonicScale, type ScaleType } from './scaleQuantizer';
import { cleanPitchCurve, isVoicedPitchPoint } from './pitchCurveCleaner';
import { estimateVowelPlateauKdeMode } from './vowelCorePitchEstimator';
import { reanalyzeNotesOnAlignedSyllables } from './syllableGuidedPitchReanalyzer';

export { estimateGlobalTuningOffset, inferBestDiatonicScale };

export interface PitchSegment {
  id: number; startSec: number; endSec: number; points: PitchCurvePoint[];
  medianMidiFloat: number; medianMidi: number;
}

export interface SegmentationOptions {
  minDurationSec?: number; pitchJumpThreshold?: number; maxTimeGapSec?: number;
}

export function filterConsonantPitchDips(pitchCurve: PitchCurvePoint[]): PitchCurvePoint[] {
  if (!pitchCurve || pitchCurve.length === 0) return [];
  return cleanPitchCurve(pitchCurve);
}

export function computeVowelCoreMidi(
  pitchCurve: PitchCurvePoint[], startSec: number, endSec: number, tuningOffset = 0, allowedPitchClasses?: Set<number> | null
): { midi: number; midiFloat: number } | null {
  if (!pitchCurve || pitchCurve.length === 0 || endSec <= startSec) return null;
  let kde = estimateVowelPlateauKdeMode(pitchCurve, startSec, endSec);
  if (!kde) kde = estimateVowelPlateauKdeMode(pitchCurve, startSec - 0.025, endSec + 0.025);
  if (!kde) return null;
  const calibrated = Math.round((kde.modeMidiFloat - tuningOffset) * 100) / 100;
  const midi = allowedPitchClasses ? snapMidiWithBayesianScalePrior(calibrated, allowedPitchClasses, 0, 0.32) : Math.round(calibrated);
  return { midi, midiFloat: calibrated };
}

export function computeTrimmedMedianMidi(
  pitchCurve: PitchCurvePoint[], startSec: number, endSec: number, _trimRatio = 0.15, tuningOffset = 0, allowedPitchClasses?: Set<number> | null
): { midi: number; midiFloat: number } | null {
  return computeVowelCoreMidi(pitchCurve, startSec, endSec, tuningOffset, allowedPitchClasses);
}

export function recalibrateBricksToLocalPitchCurve(
  steps: VocalStepData[], pitchCurve: PitchCurvePoint[], gridStartSec: number, stepDurationSec: number,
  tonic = 'C', scaleType: ScaleType = 'chromatic', _smoothingLevel = 0, allowedPitchClasses?: Set<number> | number[] | null
): VocalStepData[] {
  return reanalyzeNotesOnAlignedSyllables({
    steps, pitchCurve, gridStartSec, stepDurationSec, tonic, scaleType, allowedPitchClasses,
  });
}

export function segmentPitchCurve(pitchCurve: PitchCurvePoint[], options?: SegmentationOptions): PitchSegment[] {
  if (!pitchCurve || pitchCurve.length < 2) return [];
  const minDurationSec = options?.minDurationSec ?? 0.04, pitchJumpThreshold = options?.pitchJumpThreshold ?? 0.7, maxTimeGapSec = options?.maxTimeGapSec ?? 0.065;
  const cleanCurve = cleanPitchCurve(pitchCurve), tuningOffset = estimateGlobalTuningOffset(cleanCurve);
  const validPoints = cleanCurve.filter(isVoicedPitchPoint).sort((a, b) => a.timeSec - b.timeSec);
  if (validPoints.length < 2) return [];
  const rawSegments: PitchCurvePoint[][] = [];
  let currentGroup: PitchCurvePoint[] = [validPoints[0]], groupSum = validPoints[0].midiFloat;
  for (let i = 1; i < validPoints.length; i++) {
    const prev = validPoints[i - 1], curr = validPoints[i];
    if (curr.timeSec - prev.timeSec > maxTimeGapSec || Math.abs(curr.midiFloat - prev.midiFloat) > pitchJumpThreshold || Math.abs(curr.midiFloat - groupSum / currentGroup.length) >= Math.max(0.68, pitchJumpThreshold)) {
      if (currentGroup.length > 0) rawSegments.push(currentGroup);
      currentGroup = [curr]; groupSum = curr.midiFloat;
    } else { currentGroup.push(curr); groupSum += curr.midiFloat; }
  }
  if (currentGroup.length > 0) rawSegments.push(currentGroup);
  const segments: PitchSegment[] = [];
  let segId = 0;
  for (const group of rawSegments) {
    const first = group[0], last = group[group.length - 1];
    if (last.timeSec - first.timeSec + 0.01 < minDurationSec && group.length < 2) continue;
    const core = computeVowelCoreMidi(group, first.timeSec, last.timeSec, tuningOffset), medFloat = core ? core.midiFloat : first.midiFloat - tuningOffset;
    segments.push({ id: ++segId, startSec: first.timeSec, endSec: last.timeSec + 0.015, points: group, medianMidiFloat: Math.round(medFloat * 100) / 100, medianMidi: Math.round(medFloat) });
  }
  return segments;
}
