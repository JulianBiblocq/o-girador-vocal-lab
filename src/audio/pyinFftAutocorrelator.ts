/**
 * pyinFftAutocorrelator.ts
 * Étage 2.2 : Corrélation YIN exacte par FFT Radix-2 (Wiener-Khinchin, 0 approximation),
 * distribution multi-seuils pYIN Beta(2, 12) et classification 3-États (< 128 lignes).
 */
import type { FrameVocalState } from '../types/vocalPack.types';

interface FftPlan { size: number; bitRev: Int32Array; cos: Float64Array; sin: Float64Array; }

const planCache = new Map<number, FftPlan>();
const PYIN_THRESHOLDS = [0.05, 0.10, 0.15, 0.20, 0.25, 0.30, 0.35, 0.40, 0.45, 0.50, 0.55, 0.60];
const PYIN_WEIGHTS = (() => {
  const raw = PYIN_THRESHOLDS.map((s) => s * Math.pow(1 - s, 11));
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map((w) => w / sum);
})();

function getFftPlan(size: number): FftPlan {
  const hit = planCache.get(size);
  if (hit) return hit;
  const bits = Math.round(Math.log2(size)), bitRev = new Int32Array(size);
  for (let i = 0; i < size; i++) {
    let x = i, r = 0;
    for (let b = 0; b < bits; b++) { r = (r << 1) | (x & 1); x >>= 1; }
    bitRev[i] = r;
  }
  const half = size >> 1, cos = new Float64Array(half), sin = new Float64Array(half);
  for (let k = 0; k < half; k++) { const a = (-2 * Math.PI * k) / size; cos[k] = Math.cos(a); sin[k] = Math.sin(a); }
  const plan = { size, bitRev, cos, sin };
  planCache.set(size, plan);
  return plan;
}

export function fftRadix2InPlace(re: Float64Array, im: Float64Array, plan: FftPlan): void {
  const n = plan.size, rev = plan.bitRev;
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (i < j) { const tr = re[i]; re[i] = re[j]; re[j] = tr; const ti = im[i]; im[i] = im[j]; im[j] = ti; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1, step = n / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const tw = k * step, wr = plan.cos[tw], wi = plan.sin[tw], uRe = re[i + k], uIm = im[i + k], v = i + k + half;
        const tRe = wr * re[v] - wi * im[v], tIm = wr * im[v] + wi * re[v];
        re[v] = uRe - tRe; im[v] = uIm - tIm; re[i + k] = uRe + tRe; im[i + k] = uIm + tIm;
      }
    }
  }
}

export interface PyinFrameBuffers {
  fftSize: number; plan: FftPlan; reA: Float64Array; imA: Float64Array; reB: Float64Array; imB: Float64Array;
  prefixSq: Float64Array; cmndf: Float64Array;
}

export function createPyinFrameBuffers(maxSpanSamples: number): PyinFrameBuffers {
  let fftSize = 2048;
  while (fftSize < maxSpanSamples) fftSize <<= 1;
  const plan = getFftPlan(fftSize);
  return {
    fftSize, plan, reA: new Float64Array(fftSize), imA: new Float64Array(fftSize),
    reB: new Float64Array(fftSize), imB: new Float64Array(fftSize),
    prefixSq: new Float64Array(maxSpanSamples + 2), cmndf: new Float64Array(maxSpanSamples + 2),
  };
}

export function computeExactCmndfFft(
  analysisPcm: Float32Array, startIdx: number, winSize: number, maxPeriod: number, bufs: PyinFrameBuffers
): Float64Array {
  const { fftSize, plan, reA, imA, reB, imB, prefixSq, cmndf } = bufs;
  const span = Math.min(analysisPcm.length - startIdx, winSize + maxPeriod);
  reA.fill(0); imA.fill(0); reB.fill(0); imB.fill(0); prefixSq[0] = 0;
  for (let i = 0; i < span; i++) {
    const v = analysisPcm[startIdx + i];
    if (i < winSize) reA[i] = v;
    reB[i] = v; prefixSq[i + 1] = prefixSq[i] + v * v;
  }
  fftRadix2InPlace(reA, imA, plan); fftRadix2InPlace(reB, imB, plan);
  for (let k = 0; k < fftSize; k++) {
    const pr = reB[k] * reA[k] + imB[k] * imA[k], pi = reB[k] * imA[k] - imB[k] * reA[k];
    reA[k] = pr; imA[k] = pi;
  }
  fftRadix2InPlace(reA, imA, plan);
  const e0 = prefixSq[winSize], invN = 1 / fftSize;
  cmndf[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxPeriod; tau++) {
    const eTau = prefixSq[Math.min(span, winSize + tau)] - prefixSq[Math.min(span, tau)];
    const d = Math.max(0, e0 + eTau - 2 * reA[tau] * invN);
    runningSum += d;
    cmndf[tau] = runningSum > 1e-12 ? (d * tau) / runningSum : 1;
  }
  return cmndf;
}

export function extractPyinPeriodCandidates(
  cmndf: Float64Array, minPeriod: number, maxPeriod: number, maxThreshold = 0.60
): { troughs: Array<{ refinedTau: number; cmndfVal: number; pyinProb: number }>; voicedProb: number } {
  const raw: Array<{ refinedTau: number; val: number; prob: number }> = [];
  for (let tau = minPeriod + 1; tau < maxPeriod; tau++) {
    const v = cmndf[tau];
    if (v < cmndf[tau - 1] && v <= cmndf[tau + 1] && v < maxThreshold) {
      const s0 = cmndf[tau - 1], s2 = cmndf[tau + 1], denom = 2 * (s0 - 2 * v + s2);
      const refinedTau = Math.abs(denom) > 1e-7 ? tau + Math.max(-0.5, Math.min(0.5, (s0 - s2) / denom)) : tau;
      raw.push({ refinedTau, val: v, prob: 0 });
    }
  }
  if (!raw.length) return { troughs: [], voicedProb: 0 };
  let gMin = 0;
  for (let i = 1; i < raw.length; i++) if (raw[i].val < raw[gMin].val) gMin = i;
  let voicedProb = 0;
  for (let m = 0; m < PYIN_THRESHOLDS.length; m++) {
    const th = PYIN_THRESHOLDS[m], w = PYIN_WEIGHTS[m], hit = raw.findIndex((t) => t.val < th);
    if (hit !== -1) { raw[hit].prob += w * 0.96; raw[gMin].prob += w * 0.04; voicedProb += w; }
    else if (raw[gMin].val < maxThreshold) { raw[gMin].prob += w * 0.18; voicedProb += w * 0.18; }
  }
  return { troughs: raw.map((t) => ({ refinedTau: t.refinedTau, cmndfVal: t.val, pyinProb: t.prob })), voicedProb: Math.min(0.99, voicedProb) };
}

export function classifyVocalFrame3State(params: {
  rms: number; noiseFloor: number; zcr: number; eLow900: number; eHigh3000: number; hasPeriodicCandidate: boolean;
}): { state: FrameVocalState; hfDominant: boolean } {
  const hfDominant = params.eHigh3000 > params.eLow900 * 1.10;
  if (params.rms < params.noiseFloor) return { state: 'silence', hfDominant };
  if (params.zcr > 0.28 && hfDominant) return { state: 'unvoiced_consonant', hfDominant: true };
  return { state: params.hasPeriodicCandidate ? 'voiced_vowel' : 'unvoiced_consonant', hfDominant };
}
