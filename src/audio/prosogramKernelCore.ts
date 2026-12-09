/**
 * prosogramKernelCore.ts
 * Noyau mathématique psychoacoustique Prosogram (Rossi / Mertens) :
 * - Protection fin de souffle symétrique (> 75 % durée si énergie < 25 % pic et |dérive| > 0.25 ST)
 * - Seuil perceptif de glissando G_seuil(T) = clamp(0.16 / T^2, 1.6, 24.0) ST/s
 * - Loi des 2/3 de Rossi centrée sur J_0 = 0.67 en glissando / scoop
 * - Distribution KDE unimodale (sigma = 0.18 ST) avec raffinement parabolique.
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import type { ProsogramAdaptiveParams } from './puxadorProfileDspAdapter';

export const PROSOGRAM_KDE_SIGMA_ST = 0.18;
export const PROSOGRAM_KDE_STEP_ST = 0.02;
export const PROSOGRAM_MAX_TUNING_OFFSET_ST = 0.42;
export const PROSOGRAM_INTONATION_TWO_SIGMA_SQ = 0.4245;
export const PROSOGRAM_UNCERTAIN_RATIO_THRESHOLD = 0.68;

export interface ProsogramPreparedCurve {
  pitchCurve: PitchCurvePoint[];
  audioTimes: Float64Array;
  voicedMask: Uint8Array;
  rawEnergy: Float64Array;
  baseSalience: Float64Array;
  demodMidi: Float64Array;
  hasVibrato: Uint8Array;
}

export interface ProsogramNucleusEstimate {
  perceivedMidiFloat: number;
  calibratedMidiFloat: number;
  avgConfidence: number;
  meanVowelEnergy: number;
  durationSec: number;
  voicedCount: number;
  regime: 'stationary' | 'glissando_rossi';
  isUncertain: boolean;
  certaintyRatio: number;
  indices: number[];
  frameDemodMidis: number[];
  frameWeights: number[];
  semitoneLikelihood: (targetMidi: number, tuningOffsetOverride?: number) => number;
}

export const clampProsogramValue = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, v));

function weightedMean(values: number[], weights: number[]): number {
  let num = 0;
  let den = 0;
  for (let i = 0; i < values.length; i++) {
    num += values[i] * weights[i];
    den += weights[i];
  }
  return den > 0 ? num / den : values[Math.floor(values.length / 2)];
}

function attenuateCollapsedBreathTail(
  times: number[],
  demodMidis: number[],
  rawEnergies: number[],
  saliences: number[],
  startSec: number,
  actualSpan: number,
  peakE: number
): void {
  if (actualSpan < 0.220 || peakE <= 0) return;
  const count = times.length;
  const cutoffSec = startSec + 0.75 * actualSpan;
  const bodyVals: number[] = [];
  const bodyW: number[] = [];
  for (let i = 0; i < count; i++) {
    if (times[i] <= cutoffSec) {
      bodyVals.push(demodMidis[i]);
      bodyW.push(saliences[i]);
    }
  }
  const bodyRef = bodyVals.length > 0 ? weightedMean(bodyVals, bodyW) : demodMidis[Math.floor(count / 2)];
  const lowThresh = 0.25 * peakE;
  for (let i = 0; i < count; i++) {
    if (times[i] > cutoffSec && rawEnergies[i] < lowThresh && Math.abs(demodMidis[i] - bodyRef) > 0.25) {
      const ratio = clampProsogramValue(rawEnergies[i] / lowThresh, 0.02, 1);
      saliences[i] *= ratio * ratio * 0.12;
    }
  }
}

function computeRossiFrameWeights(
  demodMidis: number[],
  saliences: number[],
  actualSpan: number,
  targetRatio = 0.67
): { frameWeights: number[]; regime: 'stationary' | 'glissando_rossi' } {
  const count = demodMidis.length;
  let totalSal = 0;
  for (let i = 0; i < count; i++) totalSal += saliences[i];

  const jCum = new Array<number>(count);
  let acc = 0;
  for (let i = 0; i < count; i++) {
    acc += saliences[i];
    jCum[i] = acc / Math.max(1e-12, totalSal);
  }

  const earlyM: number[] = [];
  const earlyW: number[] = [];
  const lateM: number[] = [];
  const lateW: number[] = [];
  for (let i = 0; i < count; i++) {
    if (jCum[i] >= 0.08 && jCum[i] <= 0.35) {
      earlyM.push(demodMidis[i]);
      earlyW.push(saliences[i]);
    } else if (jCum[i] >= 0.60 && jCum[i] <= 0.90) {
      lateM.push(demodMidis[i]);
      lateW.push(saliences[i]);
    }
  }

  const third = Math.max(1, Math.floor(count / 3));
  const mEarly = earlyM.length > 0
    ? weightedMean(earlyM, earlyW)
    : weightedMean(demodMidis.slice(0, third), saliences.slice(0, third));
  const mLate = lateM.length > 0
    ? weightedMean(lateM, lateW)
    : weightedMean(demodMidis.slice(Math.max(0, count - third)), saliences.slice(Math.max(0, count - third)));

  const deltaDir = mLate - mEarly;
  const gEff = Math.abs(deltaDir) / (0.55 * actualSpan);
  const gThresh = clampProsogramValue(0.16 / (actualSpan * actualSpan), 1.6, 24.0);
  const isGlissando = gEff > gThresh || Math.abs(deltaDir) >= 0.40;
  const regime: 'stationary' | 'glissando_rossi' = isGlissando ? 'glissando_rossi' : 'stationary';

  const frameWeights = new Array<number>(count);
  let sumWeights = 0;
  for (let i = 0; i < count; i++) {
    const j = jCum[i];
    const focus = isGlissando
      ? Math.exp(-((j - targetRatio) * (j - targetRatio)) / (2 * 0.17 * 0.17))
      : (j < 0.08 ? 0.15 + 0.85 * (j / 0.08) : 1.0);
    frameWeights[i] = Math.max(1e-9, saliences[i] * focus);
    sumWeights += frameWeights[i];
  }
  for (let i = 0; i < count; i++) {
    frameWeights[i] /= Math.max(1e-12, sumWeights);
  }
  return { frameWeights, regime };
}

function estimateKdeModeFloat(demodMidis: number[], frameWeights: number[]): number {
  let minM = Infinity;
  let maxM = -Infinity;
  for (let i = 0; i < demodMidis.length; i++) {
    if (demodMidis[i] < minM) minM = demodMidis[i];
    if (demodMidis[i] > maxM) maxM = demodMidis[i];
  }
  const invTwoSigmaSq = 1 / (2 * PROSOGRAM_KDE_SIGMA_ST * PROSOGRAM_KDE_SIGMA_ST);
  const gStart = Math.floor((minM - 0.36) / PROSOGRAM_KDE_STEP_ST) * PROSOGRAM_KDE_STEP_ST;
  const gEnd = Math.ceil((maxM + 0.36) / PROSOGRAM_KDE_STEP_ST) * PROSOGRAM_KDE_STEP_ST;
  const densities: number[] = [];
  const grid: number[] = [];
  let bestIdx = 0;
  let bestDensity = -1;

  for (let g = gStart; g <= gEnd + 1e-6; g += PROSOGRAM_KDE_STEP_ST) {
    let density = 0;
    for (let i = 0; i < demodMidis.length; i++) {
      const d = demodMidis[i] - g;
      density += frameWeights[i] * Math.exp(-(d * d) * invTwoSigmaSq);
    }
    if (density > bestDensity) {
      bestDensity = density;
      bestIdx = grid.length;
    }
    grid.push(g);
    densities.push(density);
  }

  let modeMidi = grid[bestIdx] ?? weightedMean(demodMidis, frameWeights);
  if (bestIdx > 0 && bestIdx + 1 < densities.length) {
    const y0 = densities[bestIdx - 1];
    const y1 = densities[bestIdx];
    const y2 = densities[bestIdx + 1];
    const denom = y0 - 2 * y1 + y2;
    if (Math.abs(denom) > 1e-12) {
      modeMidi += clampProsogramValue((0.5 * (y0 - y2)) / denom, -0.5, 0.5) * PROSOGRAM_KDE_STEP_ST;
    }
  }
  return modeMidi;
}

/**
 * Exécute l'intégration Prosogram complète sur un vecteur d'échantillons vocaliques déjà démodulés.
 */
export function integrateProsogramSamples(params: {
  times: number[];
  demodMidis: number[];
  rawEnergies: number[];
  confs: number[];
  indices: number[];
  startSec: number;
  endSec: number;
  tuningOffset: number;
  adaptive?: ProsogramAdaptiveParams;
}): ProsogramNucleusEstimate | null {
  const { times, demodMidis, rawEnergies, confs, indices, startSec, endSec, tuningOffset, adaptive } = params;
  const count = times.length;
  if (count === 0) return null;

  const spanSec = Math.max(0.030, endSec - startSec);
  const actualSpan = count >= 2 ? Math.max(spanSec, times[count - 1] - times[0]) : spanSec;

  let peakE = 0;
  let sumConf = 0;
  let sumE = 0;
  const saliences = new Array<number>(count);
  for (let i = 0; i < count; i++) {
    const eRaw = Math.max(1e-6, rawEnergies[i]);
    if (eRaw > peakE) peakE = eRaw;
    sumE += eRaw;
    sumConf += confs[i];
    saliences[i] = eRaw * confs[i] * confs[i];
  }

  attenuateCollapsedBreathTail(times, demodMidis, rawEnergies, saliences, startSec, actualSpan, peakE);
  if (adaptive?.attackScoopIgnoreSec && actualSpan > adaptive.attackScoopIgnoreSec + 0.025) {
    const tailRef = demodMidis[count - 1];
    for (let i = 0; i < count; i++) {
      if (times[i] - startSec < adaptive.attackScoopIgnoreSec && Math.abs(demodMidis[i] - tailRef) > 0.35) {
        saliences[i] *= 0.10;
      }
    }
  }
  let totalSal = 0;
  for (let i = 0; i < count; i++) totalSal += saliences[i];
  if (totalSal <= 1e-12) return null;

  const { frameWeights, regime } = computeRossiFrameWeights(demodMidis, saliences, actualSpan, adaptive?.prosogramTargetRatio ?? 0.67);
  const modeMidi = estimateKdeModeFloat(demodMidis, frameWeights);
  const perceivedMidiFloat = Math.round(modeMidi * 1000) / 1000;
  const calibratedMidiFloat = Math.round((perceivedMidiFloat - tuningOffset) * 1000) / 1000;

  const semitoneLikelihood = (targetMidi: number, offsetOverride = tuningOffset): number => {
    let accL = 0;
    for (let i = 0; i < count; i++) {
      const d = (demodMidis[i] - offsetOverride) - targetMidi;
      accL += frameWeights[i] * Math.exp(-(d * d) / PROSOGRAM_INTONATION_TWO_SIGMA_SQ);
    }
    return accL;
  };

  const chosenMidi = Math.round(calibratedMidiFloat);
  const altMidi = chosenMidi + (calibratedMidiFloat >= chosenMidi ? 1 : -1);
  const l1 = semitoneLikelihood(chosenMidi, tuningOffset);
  const l2 = semitoneLikelihood(altMidi, tuningOffset);
  const certaintyRatio = l1 / Math.max(1e-9, l1 + l2);

  return {
    perceivedMidiFloat,
    calibratedMidiFloat,
    avgConfidence: sumConf / count,
    meanVowelEnergy: sumE / count,
    durationSec: actualSpan,
    voicedCount: count,
    regime,
    isUncertain: certaintyRatio < PROSOGRAM_UNCERTAIN_RATIO_THRESHOLD,
    certaintyRatio,
    indices,
    frameDemodMidis: demodMidis,
    frameWeights,
    semitoneLikelihood,
  };
}
