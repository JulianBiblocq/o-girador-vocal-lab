/**
 * swipeErbKernelTable.ts
 * Décimation anti-repliement FIR symétrique à phase nulle (fc = 5200 Hz, fs' ~ 16 kHz)
 * et construction mise en cache de la table creuse CSR du noyau aux harmoniques premières SWIPE'
 * (k in {1, 2, 3, 5, 7, 11, 13, 17, 19}, échelle ERB, intégrale strictement nulle sur bruit blanc).
 */
import { getRealFftPlan, type RealFftPlan } from './pyinFftAutocorrelator';

export const SWIPE_MIN_MIDI = 36;
export const SWIPE_MAX_MIDI = 84;
export const SWIPE_STEP_ST = 0.125;
export const SWIPE_GRID_COUNT = Math.round((SWIPE_MAX_MIDI - SWIPE_MIN_MIDI) / SWIPE_STEP_ST) + 1;

const SWIPE_PRIMES = [1, 2, 3, 5, 7, 11, 13, 17, 19] as const;
const MAX_HARMONIC_HZ = 5000;
const MIN_SPECTRUM_HZ = 42;

export interface DecimatedAnalysisSignal {
  samples: Float32Array;
  sampleRate: number;
  decimFactor: number;
}

export interface SparseSwipeTable {
  effSr: number;
  fftSize: number;
  winSize: number;
  rPlan: RealFftPlan;
  hann: Float32Array;
  minBin: number;
  maxBin: number;
  sqrtDeltaErb: Float32Array;
  rowOffsets: Int32Array;
  rowMaxBin: Int32Array;
  colIndices: Int32Array;
  weights: Float32Array;
  candFreqHz: Float32Array;
}

const firCache = new Map<string, Float32Array>();
const tableCache = new Map<string, { longTable: SparseSwipeTable; medTable: SparseSwipeTable }>();

export function hzToErb(freqHz: number): number {
  return 6.44 * Math.log2(1 + Math.max(0, freqHz) / 229);
}

function erbDensityPerHz(freqHz: number): number {
  return 6.44 / (Math.LN2 * (229 + Math.max(0, freqHz)));
}

function getZeroPhaseLowpass5200Fir(sampleRate: number, decimFactor: number): Float32Array {
  const effNyquist = (sampleRate / decimFactor) * 0.5;
  const cutoffHz = Math.min(5200, effNyquist * 0.86);
  const key = `${sampleRate}_${decimFactor}_${Math.round(cutoffHz)}`;
  const cached = firCache.get(key);
  if (cached) return cached;

  const halfTaps = 15;
  const fullLen = halfTaps * 2 + 1;
  const halfCoeffs = new Float32Array(halfTaps + 1);
  const normCut = (2 * cutoffHz) / sampleRate;

  let dcSum = 0;
  for (let m = 0; m <= halfTaps; m++) {
    const sinc = m === 0 ? normCut : Math.sin(Math.PI * normCut * m) / (Math.PI * m);
    const winPos = halfTaps + m;
    const blackman =
      0.42 -
      0.5 * Math.cos((2 * Math.PI * winPos) / (fullLen - 1)) +
      0.08 * Math.cos((4 * Math.PI * winPos) / (fullLen - 1));
    const coeff = sinc * blackman;
    halfCoeffs[m] = coeff;
    dcSum += m === 0 ? coeff : 2 * coeff;
  }
  for (let m = 0; m <= halfTaps; m++) halfCoeffs[m] /= dcSum;
  firCache.set(key, halfCoeffs);
  return halfCoeffs;
}

/**
 * Filtre anti-repliement FIR symétrique à phase nulle (fc = 5200 Hz) et décimation entière vers ~16 kHz.
 * Retard de groupe strictement égal à 0.0 échantillon.
 */
export function decimateZeroPhase5200Hz(pcm: Float32Array, sampleRate: number): DecimatedAnalysisSignal {
  const n = pcm.length;
  if (n === 0 || sampleRate <= 0) return { samples: new Float32Array(0), sampleRate: 16000, decimFactor: 1 };

  const decimFactor = sampleRate >= 42000 ? 3 : sampleRate >= 22000 ? 2 : 1;
  const halfCoeffs = getZeroPhaseLowpass5200Fir(sampleRate, decimFactor);
  const halfTaps = halfCoeffs.length - 1;
  const outLen = Math.floor((n + decimFactor - 1) / decimFactor);
  const out = new Float32Array(outLen);
  const h0 = halfCoeffs[0];

  for (let k = 0; k < outLen; k++) {
    const c = Math.min(n - 1, k * decimFactor);
    let acc = h0 * pcm[c];
    for (let m = 1; m <= halfTaps; m++) {
      const left = c - m >= 0 ? pcm[c - m] : pcm[0];
      const right = c + m < n ? pcm[c + m] : pcm[n - 1];
      acc += halfCoeffs[m] * (left + right);
    }
    out[k] = acc;
  }
  return { samples: out, sampleRate: sampleRate / decimFactor, decimFactor };
}

function buildSparseSwipeTable(effSr: number, winDurationSec: number, minFftSize: number, refPitchHz: number): SparseSwipeTable {
  const rawWin = Math.max(65, Math.round(effSr * winDurationSec));
  const winSize = rawWin % 2 === 1 ? rawWin : rawWin - 1;
  let fftSize = minFftSize;
  while (fftSize < winSize) fftSize <<= 1;
  const rPlan = getRealFftPlan(fftSize);
  const df = effSr / fftSize;
  const minBin = Math.max(1, Math.floor(MIN_SPECTRUM_HZ / df));
  const maxBin = Math.min((fftSize >> 1) - 2, Math.ceil((MAX_HARMONIC_HZ + 120) / df));

  const hann = new Float32Array(winSize);
  for (let i = 0; i < winSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / Math.max(1, winSize - 1)));
  }

  const sqrtDeltaErb = new Float32Array(maxBin + 2);
  for (let b = minBin; b <= maxBin + 1; b++) {
    const fLow = Math.max(0, (b - 0.5) * df);
    const fHigh = (b + 0.5) * df;
    sqrtDeltaErb[b] = Math.sqrt(Math.max(1e-8, hzToErb(fHigh) - hzToErb(fLow)));
  }

  const rowOffsets = new Int32Array(SWIPE_GRID_COUNT + 1);
  const rowMaxBin = new Int32Array(SWIPE_GRID_COUNT);
  const candFreqHz = new Float32Array(SWIPE_GRID_COUNT);
  const colsList: number[] = [];
  const weightsList: number[] = [];
  const dense = new Float64Array(maxBin + 2);
  const dr = 0.025;

  for (let cIdx = 0; cIdx < SWIPE_GRID_COUNT; cIdx++) {
    const midi = SWIPE_MIN_MIDI + cIdx * SWIPE_STEP_ST;
    const fc = refPitchHz * Math.pow(2, (midi - 69) / 12);
    candFreqHz[cIdx] = fc;
    if ((minFftSize >= 1024 && fc > 265) || (minFftSize < 1024 && fc < 155)) {
      rowOffsets[cIdx] = colsList.length;
      rowMaxBin[cIdx] = minBin;
      continue;
    }
    dense.fill(0);

    let hiBin = minBin + 4;
    for (let p = 0; p < SWIPE_PRIMES.length; p++) {
      const k = SWIPE_PRIMES[p];
      if ((k - 0.75) * fc > MAX_HARMONIC_HZ) break;
      const invSqrtK = 1 / Math.sqrt(k);

      for (let r = k - 0.7375; r <= k + 0.7375 + 1e-6; r += dr) {
        const freq = r * fc;
        if (freq < MIN_SPECTRUM_HZ || freq > MAX_HARMONIC_HZ) continue;
        const d = Math.abs(r - k);
        const lobe = d <= 0.25 ? Math.cos(2 * Math.PI * (r - k)) : 0.5 * Math.cos(2 * Math.PI * (r - k));
        const w = lobe * invSqrtK * Math.sqrt(erbDensityPerHz(freq)) * fc * dr;
        const uBin = freq / df;
        const b0 = Math.floor(uBin);
        const frac = uBin - b0;
        if (b0 >= minBin && b0 <= maxBin) {
          dense[b0] += (1 - frac) * w;
          dense[b0 + 1] += frac * w;
          if (b0 + 1 > hiBin) hiBin = Math.min(maxBin, b0 + 1);
        }
      }
    }

    let dotWhite = 0;
    let whiteNormSq = 0;
    for (let b = minBin; b <= hiBin; b++) {
      if (Math.abs(dense[b]) > 1e-9) {
        const u = sqrtDeltaErb[b];
        dotWhite += dense[b] * u;
        whiteNormSq += u * u;
      }
    }
    const meanProj = whiteNormSq > 1e-12 ? dotWhite / whiteNormSq : 0;
    let l2Sq = 0;
    for (let b = minBin; b <= hiBin; b++) {
      if (Math.abs(dense[b]) > 1e-9) {
        dense[b] -= meanProj * sqrtDeltaErb[b];
        l2Sq += dense[b] * dense[b];
      }
    }

    const invNorm = l2Sq > 1e-14 ? 1 / Math.sqrt(l2Sq) : 0;
    rowOffsets[cIdx] = colsList.length;
    rowMaxBin[cIdx] = hiBin;
    if (invNorm > 0) {
      for (let b = minBin; b <= hiBin; b++) {
        const val = dense[b] * invNorm;
        if (Math.abs(val) > 1e-5) {
          colsList.push(b);
          weightsList.push(val);
        }
      }
    }
  }
  rowOffsets[SWIPE_GRID_COUNT] = colsList.length;

  return {
    effSr,
    fftSize,
    winSize,
    rPlan,
    hann,
    minBin,
    maxBin,
    sqrtDeltaErb,
    rowOffsets,
    rowMaxBin,
    colIndices: Int32Array.from(colsList),
    weights: Float32Array.from(weightsList),
    candFreqHz,
  };
}

export function getSwipeTables(effSr: number, refPitchHz: number): { longTable: SparseSwipeTable; medTable: SparseSwipeTable } {
  const key = `${Math.round(effSr)}_${Math.round(refPitchHz * 10)}`;
  const hit = tableCache.get(key);
  if (hit) return hit;
  const built = {
    longTable: buildSparseSwipeTable(effSr, 0.064, 1024, refPitchHz),
    medTable: buildSparseSwipeTable(effSr, 0.028, 512, refPitchHz),
  };
  tableCache.set(key, built);
  return built;
}
