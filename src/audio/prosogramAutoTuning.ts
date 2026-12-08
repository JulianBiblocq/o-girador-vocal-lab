/**
 * prosogramAutoTuning.ts
 * Auto-calibration circulaire globale du diapason (`[-0.42, +0.42] ST`) sur les noyaux Prosogram
 * démodulés du vibrato, avec retrait doux par cohérence circulaire `R` et garde-fou de gamme.
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import type { PhoneticPCenterProfile } from './pCenterPhoneticDetector';
import {
  clampProsogramValue,
  PROSOGRAM_MAX_TUNING_OFFSET_ST,
  type ProsogramPreparedCurve,
} from './prosogramKernelCore';
import { integrateProsogramNucleus, prepareProsogramCurve } from './prosogramPitchIntegrator';
export { estimatePhraseScaleAnchoredTuningCents } from './aCappellaKeyScoringCore';

export const PROSOGRAM_RESIDUAL_TUNING_MAX_ST = 0.12;

export interface ProsogramTuningOptions {
  windows?: Array<{ startSec: number; endSec: number }>;
  pcm?: Float32Array | null;
  sampleRate?: number;
  pCenterProfile?: PhoneticPCenterProfile;
  allowedPitchClasses?: Set<number> | number[] | null;
  prepared?: ProsogramPreparedCurve;
  maxOffsetSt?: number;
}

function buildAutoTuningWindows(prepared: ProsogramPreparedCurve): Array<{ startSec: number; endSec: number }> {
  const { audioTimes, voicedMask, demodMidi } = prepared;
  const n = audioTimes.length;
  const windows: Array<{ startSec: number; endSec: number }> = [];
  let startIdx = -1;

  const pushSpan = (s: number, e: number) => {
    if (s < 0 || e < s) return;
    const dur = Math.max(0.01, audioTimes[e] - audioTimes[s]);
    if (dur >= 0.050) windows.push({ startSec: audioTimes[s], endSec: audioTimes[e] });
  };

  for (let i = 0; i < n; i++) {
    if (!voicedMask[i]) {
      if (startIdx !== -1) pushSpan(startIdx, i - 1);
      startIdx = -1;
      continue;
    }
    if (startIdx === -1) {
      startIdx = i;
      continue;
    }
    const dt = audioTimes[i] - audioTimes[i - 1];
    const jump = Math.abs(demodMidi[i] - demodMidi[i - 1]);
    const prevFlat = i >= startIdx + 2 ? Math.abs(demodMidi[i - 1] - demodMidi[i - 2]) < 0.15 : false;
    const nextFlat = i + 1 < n && voicedMask[i + 1] ? Math.abs(demodMidi[i + 1] - demodMidi[i]) < 0.15 : false;
    const plateauStep = jump >= 0.75 || (jump >= 0.38 && prevFlat && nextFlat);
    if (dt > 0.045 || plateauStep) {
      pushSpan(startIdx, i - 1);
      startIdx = i;
    }
  }
  if (startIdx !== -1) pushSpan(startIdx, n - 1);
  return windows;
}

function scaleDistance(midiFloat: number, scaleSet: Set<number>): number {
  let best = 6;
  const base = Math.round(midiFloat);
  for (let d = -6; d <= 6; d++) {
    const pc = (((base + d) % 12) + 12) % 12;
    if (scaleSet.has(pc)) best = Math.min(best, Math.abs((base + d) - midiFloat));
  }
  return best;
}

/**
 * Estime le décalage global de diapason de la prise (`[-0.42, +0.42] ST`) par moyenne circulaire
 * pondérée sur les hauteurs Prosogram démodulées des noyaux vocaliques fiables (`>= 50 ms`, `conf >= 0.58`).
 */
export function estimateProsogramTuningOffset(
  pitchCurve: PitchCurvePoint[],
  options: ProsogramTuningOptions = {}
): number {
  if (!pitchCurve || pitchCurve.length < 4) return 0;
  const prepared = options.prepared ?? prepareProsogramCurve(pitchCurve, options.pcm, options.sampleRate, options.pCenterProfile);
  const autoWindows = buildAutoTuningWindows(prepared);
  const explicitOk = options.windows && options.windows.length >= 2
    && options.windows.reduce((acc, w) => acc + Math.max(0, w.endSec - w.startSec), 0) >= 0.25;
  const windows = explicitOk ? options.windows! : autoWindows;

  let sumSin = 0;
  let sumCos = 0;
  let totalWeight = 0;
  let totalDur = 0;
  const nuclei: Array<{ midiHat: number; weight: number }> = [];

  for (const w of windows) {
    const est = integrateProsogramNucleus(prepared, w.startSec, w.endSec, 0);
    if (!est || est.durationSec < 0.050 || est.avgConfidence < 0.20) continue;
    const weight = est.durationSec * est.avgConfidence * est.avgConfidence * Math.sqrt(Math.max(1e-4, est.meanVowelEnergy));
    const angle = 2 * Math.PI * est.perceivedMidiFloat;
    sumSin += weight * Math.sin(angle);
    sumCos += weight * Math.cos(angle);
    totalWeight += weight;
    totalDur += est.durationSec;
    nuclei.push({ midiHat: est.perceivedMidiFloat, weight });
  }
  if (totalWeight <= 1e-9 || nuclei.length === 0) return 0;

  const rCoh = Math.hypot(sumSin, sumCos) / totalWeight;
  const deltaRaw = Math.atan2(sumSin, sumCos) / (2 * Math.PI);
  const cohFactor = rCoh >= 0.55 ? 1 : (rCoh <= 0.28 ? 0 : (rCoh - 0.28) / (0.55 - 0.28));
  const durFactor = totalDur >= 0.140 ? 1 : (totalDur <= 0.050 ? 0 : (totalDur - 0.050) / (0.140 - 0.050));
  const effMax = Math.max(0, Math.min(PROSOGRAM_MAX_TUNING_OFFSET_ST, options.maxOffsetSt ?? PROSOGRAM_MAX_TUNING_OFFSET_ST));
  let offset = clampProsogramValue(
    deltaRaw * cohFactor * durFactor,
    -effMax,
    effMax
  );

  const scaleSet = options.allowedPitchClasses instanceof Set
    ? options.allowedPitchClasses
    : (Array.isArray(options.allowedPitchClasses) ? new Set(options.allowedPitchClasses) : null);
  if (scaleSet && scaleSet.size > 0 && scaleSet.size < 12 && Math.abs(offset) > 0.02) {
    let errZero = 0;
    let errOffset = 0;
    for (const nuc of nuclei) {
      errZero += nuc.weight * scaleDistance(nuc.midiHat, scaleSet);
      errOffset += nuc.weight * scaleDistance(nuc.midiHat - offset, scaleSet);
    }
    if (errOffset > errZero + 0.05 * totalWeight) {
      const flipped = clampProsogramValue(
        offset > 0 ? offset - 1 : offset + 1,
        -effMax,
        effMax
      );
      let errFlip = 0;
      for (const nuc of nuclei) errFlip += nuc.weight * scaleDistance(nuc.midiHat - flipped, scaleSet);
      offset = errFlip < errZero ? flipped : 0;
    }
  }

  return Math.round(offset * 1000) / 1000;
}
