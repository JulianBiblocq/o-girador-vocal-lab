/**
 * pyinFftAutocorrelator.ts
 * Autocorrélation CMNDF exacte à phase nulle par FFT réelle demi-taille Wiener-Khinchin
 * (biais temporel 0.0 ms entre graves et aigus, fenêtre d'intégration >= 36 ms)
 * et distribution multi-seuils pYIN assouplie Beta(2, 6) compatible fusion SWIPE'.
 */
import type { FrameVocalState } from '../types/vocalPack.types';
import {
  fftRadix2InPlace,
  fftRealHalfSpectrum,
  getFftPlan,
  getRealFftPlan,
  type FftPlan,
  type RealFftPlan,
} from './realRadix2Fft';

export {
  fftRadix2InPlace,
  fftRealHalfSpectrum,
  getFftPlan,
  getRealFftPlan,
  type FftPlan,
  type RealFftPlan,
};

const PYIN_THRESHOLDS = [0.06, 0.10, 0.15, 0.20, 0.26, 0.32, 0.38, 0.45, 0.52, 0.60];
const PYIN_WEIGHTS = (() => {
  const raw = PYIN_THRESHOLDS.map((s) => s * Math.pow(1 - s, 5));
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map((w) => w / sum);
})();

export interface PyinFrameBuffers {
  rPlan: RealFftPlan;
  zRe: Float64Array;
  zIm: Float64Array;
  specRe: Float64Array;
  specIm: Float64Array;
  prefixSq: Float64Array;
  cmndf: Float64Array;
}

export function createPyinFrameBuffers(winSize: number, maxPeriod: number): PyinFrameBuffers {
  const spanLen = winSize + maxPeriod;
  const minLinearFft = spanLen + maxPeriod + 4;
  let fftSize = 1024;
  while (fftSize < minLinearFft) {
    fftSize <<= 1;
  }
  const rPlan = getRealFftPlan(fftSize);
  const half = rPlan.halfSize;
  return {
    rPlan,
    zRe: new Float64Array(half),
    zIm: new Float64Array(half),
    specRe: new Float64Array(half + 1),
    specIm: new Float64Array(half + 1),
    prefixSq: new Float64Array(spanLen + 2),
    cmndf: new Float64Array(maxPeriod + 2),
  };
}

/**
 * Calcule la CMNDF exacte centrée symétriquement sur centerIdx (biais temporel 0.0 ms quel que soit tau)
 * via une FFT réelle demi-taille aller et retour sur le spectre de puissance |X[k]|^2.
 */
export function computeZeroPhaseCmndfFft(
  analysisPcm: Float32Array,
  centerIdx: number,
  winSize: number,
  maxPeriod: number,
  bufs: PyinFrameBuffers
): Float64Array {
  const { rPlan, zRe, zIm, specRe, specIm, prefixSq, cmndf } = bufs;
  const m = rPlan.halfSize;
  const quarter = m >> 1;
  const spanLen = winSize + maxPeriod;
  const startIdx = centerIdx - (spanLen >> 1);
  const pcmLen = analysisPcm.length;

  zRe.fill(0);
  zIm.fill(0);
  prefixSq[0] = 0;

  for (let n = 0; n < spanLen; n++) {
    const srcIdx = startIdx + n;
    const v = srcIdx >= 0 && srcIdx < pcmLen ? analysisPcm[srcIdx] : 0;
    if ((n & 1) === 0) {
      zRe[n >> 1] = v;
    } else {
      zIm[n >> 1] = v;
    }
    prefixSq[n + 1] = prefixSq[n] + v * v;
  }

  fftRealHalfSpectrum(zRe, zIm, specRe, specIm, rPlan);

  for (let k = 0; k <= m; k++) {
    specRe[k] = specRe[k] * specRe[k] + specIm[k] * specIm[k];
  }

  zRe[0] = 0.5 * (specRe[0] + specRe[m]);
  zIm[0] = 0.5 * (specRe[0] - specRe[m]);
  const twCos = rPlan.twCos;
  const twSin = rPlan.twSin;
  for (let k = 1; k <= quarter; k++) {
    const j = m - k;
    const pk = specRe[k];
    const pj = specRe[j];
    const er = 0.5 * (pk + pj);
    const tr = 0.5 * (pk - pj);
    const tSin = tr * twSin[k];
    const tCos = tr * twCos[k];
    zRe[k] = er + tSin;
    zRe[j] = er - tSin;
    zIm[k] = tCos;
    zIm[j] = tCos;
  }
  fftRadix2InPlace(zRe, zIm, rPlan.halfPlan, true);

  const totalSq = prefixSq[spanLen];
  cmndf[0] = 1;
  let runningSum = 0;

  for (let tau = 1; tau <= maxPeriod; tau++) {
    const overlap = Math.max(1, spanLen - tau);
    const acf = (tau & 1) === 0 ? zRe[tau >> 1] : zIm[tau >> 1];
    const eLeft = prefixSq[spanLen - tau];
    const eRight = totalSq - prefixSq[tau];
    const diffMean = Math.max(0, eLeft + eRight - 2 * acf) / overlap;
    runningSum += diffMean;
    cmndf[tau] = runningSum > 1e-14 ? (diffMean * tau) / runningSum : 1;
  }
  return cmndf;
}

export const computeExactCmndfFft = computeZeroPhaseCmndfFft;

export function evaluateCmndfAtPeriod(cmndf: Float64Array, periodSamples: number, maxPeriod: number): number {
  if (!Number.isFinite(periodSamples) || periodSamples < 1 || periodSamples > maxPeriod) {
    return 1;
  }
  const tau = Math.round(periodSamples);
  if (tau <= 1 || tau >= maxPeriod) {
    return Math.max(0, Math.min(1, cmndf[Math.max(1, Math.min(maxPeriod, tau))]));
  }
  const frac = periodSamples - tau;
  const s0 = cmndf[tau - 1];
  const s1 = cmndf[tau];
  const s2 = cmndf[tau + 1];
  return Math.max(0, Math.min(1.5, s1 + 0.5 * frac * (s2 - s0) + 0.5 * frac * frac * (s0 - 2 * s1 + s2)));
}

export interface PyinPeriodTrough {
  refinedTau: number;
  cmndfVal: number;
  pyinProb: number;
}

export function extractPyinPeriodCandidates(
  cmndf: Float64Array,
  minPeriod: number,
  maxPeriod: number,
  maxThreshold = 0.62
): { troughs: PyinPeriodTrough[]; voicedProb: number } {
  const raw: Array<{ refinedTau: number; val: number; prob: number }> = [];
  for (let tau = Math.max(2, minPeriod); tau < maxPeriod; tau++) {
    const v = cmndf[tau];
    if (v < cmndf[tau - 1] && v <= cmndf[tau + 1] && v < maxThreshold) {
      const s0 = cmndf[tau - 1];
      const s2 = cmndf[tau + 1];
      const denom = 2 * (s0 - 2 * v + s2);
      const offset = Math.abs(denom) > 1e-8 ? Math.max(-0.5, Math.min(0.5, (s0 - s2) / denom)) : 0;
      raw.push({ refinedTau: tau + offset, val: Math.max(0, v - 0.25 * (s0 - s2) * offset), prob: 0 });
    }
  }
  if (!raw.length) {
    return { troughs: [], voicedProb: 0 };
  }

  let gMin = 0;
  for (let i = 1; i < raw.length; i++) {
    if (raw[i].val < raw[gMin].val) {
      gMin = i;
    }
  }

  let voicedProb = 0;
  for (let m = 0; m < PYIN_THRESHOLDS.length; m++) {
    const th = PYIN_THRESHOLDS[m];
    const w = PYIN_WEIGHTS[m];
    const hits: number[] = [];
    let depthSum = 0;
    for (let i = 0; i < raw.length; i++) {
      if (raw[i].val < th) {
        hits.push(i);
        const depth = 1 - raw[i].val / th;
        depthSum += depth * depth;
      }
    }
    if (hits.length > 0) {
      raw[hits[0]].prob += w * 0.64;
      const sharePool = w * 0.36;
      for (const idx of hits) {
        const depth = 1 - raw[idx].val / th;
        raw[idx].prob += depthSum > 1e-9 ? sharePool * ((depth * depth) / depthSum) : sharePool / hits.length;
      }
      voicedProb += w;
    } else if (raw[gMin].val < maxThreshold) {
      raw[gMin].prob += w * 0.20;
      voicedProb += w * 0.20;
    }
  }

  return {
    troughs: raw.map((t) => ({ refinedTau: t.refinedTau, cmndfVal: t.val, pyinProb: t.prob })),
    voicedProb: Math.min(0.99, voicedProb),
  };
}

export function classifyVocalFrame3State(params: {
  rms: number;
  noiseFloor: number;
  zcr: number;
  eLow900: number;
  eHigh3000: number;
  hasPeriodicCandidate: boolean;
}): { state: FrameVocalState; hfDominant: boolean } {
  const hfDominant = params.eHigh3000 > params.eLow900 * 1.10;
  if (params.rms < params.noiseFloor) {
    return { state: 'silence', hfDominant };
  }
  if (params.zcr > 0.28 && hfDominant) {
    return { state: 'unvoiced_consonant', hfDominant: true };
  }
  return { state: params.hasPeriodicCandidate ? 'voiced_vowel' : 'unvoiced_consonant', hfDominant };
}
