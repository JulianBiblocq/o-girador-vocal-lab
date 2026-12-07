/**
 * realRadix2Fft.ts
 * Moteur FFT Radix-2 complexe et FFT réelle demi-taille (Cooley-Tukey M = N/2)
 * sans aucune allocation par trame, partagé entre SWIPE' ERB et pYIN-FFT zéro-phase.
 */

export interface FftPlan {
  size: number;
  bitRev: Int32Array;
  cos: Float64Array;
  sin: Float64Array;
}

export interface RealFftPlan {
  realSize: number;
  halfSize: number;
  halfPlan: FftPlan;
  twCos: Float64Array;
  twSin: Float64Array;
}

const planCache = new Map<number, FftPlan>();
const realPlanCache = new Map<number, RealFftPlan>();

export function getFftPlan(size: number): FftPlan {
  const hit = planCache.get(size);
  if (hit) {
    return hit;
  }

  const bits = Math.round(Math.log2(size));
  const bitRev = new Int32Array(size);
  for (let i = 0; i < size; i++) {
    let x = i;
    let r = 0;
    for (let b = 0; b < bits; b++) {
      r = (r << 1) | (x & 1);
      x >>= 1;
    }
    bitRev[i] = r;
  }

  const half = size >> 1;
  const cos = new Float64Array(half);
  const sin = new Float64Array(half);
  for (let k = 0; k < half; k++) {
    const angle = (-2 * Math.PI * k) / size;
    cos[k] = Math.cos(angle);
    sin[k] = Math.sin(angle);
  }

  const plan: FftPlan = { size, bitRev, cos, sin };
  planCache.set(size, plan);
  return plan;
}

export function getRealFftPlan(realSize: number): RealFftPlan {
  const hit = realPlanCache.get(realSize);
  if (hit) {
    return hit;
  }

  const halfSize = realSize >> 1;
  const halfPlan = getFftPlan(halfSize);
  const quarter = halfSize >> 1;
  const twCos = new Float64Array(quarter + 1);
  const twSin = new Float64Array(quarter + 1);
  for (let k = 0; k <= quarter; k++) {
    const angle = (-2 * Math.PI * k) / realSize;
    twCos[k] = Math.cos(angle);
    twSin[k] = Math.sin(angle);
  }
  const rPlan: RealFftPlan = { realSize, halfSize, halfPlan, twCos, twSin };
  realPlanCache.set(realSize, rPlan);
  return rPlan;
}

/**
 * Transformée de Fourier rapide Radix-2 complexe en place (normalisée en 1/N si inverse = true).
 */
export function fftRadix2InPlace(
  re: Float64Array,
  im: Float64Array,
  plan: FftPlan,
  inverse = false
): void {
  const n = plan.size;
  const rev = plan.bitRev;
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  for (let i = 0; i < n; i += 2) {
    const uRe = re[i];
    const uIm = im[i];
    const vRe = re[i + 1];
    const vIm = im[i + 1];
    re[i + 1] = uRe - vRe;
    im[i + 1] = uIm - vIm;
    re[i] = uRe + vRe;
    im[i] = uIm + vIm;
  }

  const cosTbl = plan.cos;
  const sinTbl = plan.sin;
  const sign = inverse ? -1 : 1;
  for (let len = 4; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = n / len;
    for (let i = 0; i < n; i += len) {
      let tw = 0;
      for (let k = 0; k < half; k++, tw += step) {
        const wr = cosTbl[tw];
        const wi = sign * sinTbl[tw];
        const uIdx = i + k;
        const vIdx = uIdx + half;
        const uRe = re[uIdx];
        const uIm = im[uIdx];
        const vRe = re[vIdx];
        const vIm = im[vIdx];
        const tRe = wr * vRe - wi * vIm;
        const tIm = wr * vIm + wi * vRe;
        re[vIdx] = uRe - tRe;
        im[vIdx] = uIm - tIm;
        re[uIdx] = uRe + tRe;
        im[uIdx] = uIm + tIm;
      }
    }
  }

  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

/**
 * Calcule le demi-spectre exact X[0..N/2] d'un signal réel de taille N empaqueté dans
 * `zRe[k] = x[2k]`, `zIm[k] = x[2k+1]` (k = 0..M-1, M = N/2).
 */
export function fftRealHalfSpectrum(
  zRe: Float64Array,
  zIm: Float64Array,
  outRe: Float64Array,
  outIm: Float64Array,
  rPlan: RealFftPlan
): void {
  const m = rPlan.halfSize;
  const quarter = m >> 1;
  fftRadix2InPlace(zRe, zIm, rPlan.halfPlan, false);

  const z0r = zRe[0];
  const z0i = zIm[0];
  outRe[0] = z0r + z0i;
  outIm[0] = 0;
  outRe[m] = z0r - z0i;
  outIm[m] = 0;

  const twCos = rPlan.twCos;
  const twSin = rPlan.twSin;
  for (let k = 1; k <= quarter; k++) {
    const j = m - k;
    const zkr = zRe[k];
    const zki = zIm[k];
    const zjr = zRe[j];
    const zji = zIm[j];

    const er = 0.5 * (zkr + zjr);
    const ei = 0.5 * (zki - zji);
    const or = 0.5 * (zki + zji);
    const oi = -0.5 * (zkr - zjr);

    const ck = twCos[k];
    const sk = twSin[k];
    const tr = or * ck - oi * sk;
    const ti = or * sk + oi * ck;

    outRe[k] = er + tr;
    outIm[k] = ei + ti;
    outRe[j] = er - tr;
    outIm[j] = ti - ei;
  }
}
