/**
 * lpcPreWhitener.ts
 * Étage 2.1 : Blanchiment Spectral LPC (Levinson-Durbin d'ordre 12, expansion de bande gamma = 0.96,
 * fenêtrage de Hann 24 ms avec recouvrement 50 % Overlap-Add exact hop = 12 ms) (< 130 lignes).
 */

export interface LpcPreWhitenerOptions {
  minHz?: number; maxHz?: number; hpCutoffHz?: number; lpCutoffHz?: number;
  lpcOrder?: number; preEmphasis?: number; poleBandwidthGamma?: number;
}

interface BiquadCoeffs { b0: number; b1: number; b2: number; a1: number; a2: number; }

function makeButterworthCoeffs(sampleRate: number, cutoffHz: number, mode: 'hp' | 'lp', q = 0.7071): BiquadCoeffs {
  const fc = Math.max(25, Math.min(cutoffHz, sampleRate * 0.46));
  const w0 = (2 * Math.PI * fc) / sampleRate, cosW = Math.cos(w0), alpha = Math.sin(w0) / (2 * q), a0 = 1 + alpha;
  return mode === 'hp'
    ? { b0: (1 + cosW) / (2 * a0), b1: -(1 + cosW) / a0, b2: (1 + cosW) / (2 * a0), a1: (-2 * cosW) / a0, a2: (1 - alpha) / a0 }
    : { b0: (1 - cosW) / (2 * a0), b1: (1 - cosW) / a0, b2: (1 - cosW) / (2 * a0), a1: (-2 * cosW) / a0, a2: (1 - alpha) / a0 };
}

function filtfiltBiquad(input: Float32Array, c: BiquadCoeffs): Float32Array {
  const n = input.length, fwd = new Float32Array(n), out = new Float32Array(n);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < n; i++) {
    const x0 = input[i], y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    fwd[i] = y0; x2 = x1; x1 = x0; y2 = y1; y1 = y0;
  }
  x1 = 0; x2 = 0; y1 = 0; y2 = 0;
  for (let i = n - 1; i >= 0; i--) {
    const x0 = fwd[i], y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    out[i] = y0; x2 = x1; x1 = x0; y2 = y1; y1 = y0;
  }
  return out;
}

function solveLevinsonDurbinExpanded(frame: Float32Array, order: number, lagWindow: Float32Array, gamma: number): Float32Array {
  const n = frame.length, r = new Float32Array(order + 1), a = new Float32Array(order + 1), prev = new Float32Array(order + 1);
  for (let k = 0; k <= order; k++) {
    let sum = 0;
    for (let i = 0; i < n - k; i++) sum += frame[i] * frame[i + k];
    r[k] = sum * lagWindow[k];
  }
  a[0] = 1;
  if (r[0] <= 1e-11) return a;
  r[0] *= 1.002;
  let err = r[0];
  for (let i = 1; i <= order; i++) {
    let acc = r[i];
    for (let j = 1; j < i; j++) acc += a[j] * r[i - j];
    const kRefl = Math.max(-0.96, Math.min(0.96, -acc / Math.max(1e-11, err)));
    prev.set(a); a[i] = kRefl;
    for (let j = 1; j < i; j++) a[j] = prev[j] + kRefl * prev[i - j];
    err *= 1 - kRefl * kRefl;
    if (err <= 1e-11) break;
  }
  for (let k = 1, gPow = gamma; k <= order; k++, gPow *= gamma) a[k] *= gPow;
  return a;
}

export function createLpcWhitenedAnalysisPcm(rawPcm: Float32Array, sampleRate: number, options: LpcPreWhitenerOptions = {}): Float32Array {
  const n = rawPcm?.length ?? 0;
  if (n === 0 || sampleRate <= 0) return new Float32Array(0);

  const minHz = options.minHz ?? 85, maxHz = options.maxHz ?? 523;
  const order = Math.max(10, Math.min(12, options.lpcOrder ?? 12));
  const preEmph = options.preEmphasis ?? 0.95, gamma = options.poleBandwidthGamma ?? 0.96;

  const hpHz = options.hpCutoffHz ?? Math.max(80, minHz * 0.85);
  const lpFundHz = options.lpCutoffHz ?? Math.min(1150, Math.max(900, maxHz * 1.55));
  const hpCoeffs = makeButterworthCoeffs(sampleRate, hpHz, 'hp', 0.78);
  const lp1800Coeffs = makeButterworthCoeffs(sampleRate, 1800, 'lp', 0.7071);
  const lpFundCoeffs = makeButterworthCoeffs(sampleRate, lpFundHz, 'lp', 0.7071);
  const bandPassed = filtfiltBiquad(filtfiltBiquad(rawPcm, hpCoeffs), lp1800Coeffs);
  const lpFundamental = filtfiltBiquad(bandPassed, lpFundCoeffs);

  const preBuf = new Float32Array(n);
  preBuf[0] = bandPassed[0];
  for (let i = 1; i < n; i++) preBuf[i] = bandPassed[i] - preEmph * bandPassed[i - 1];

  // Trames Hann 24 ms et hop 12 ms (recouvrement 50 % Overlap-Add COLA exact)
  const hop = Math.max(64, Math.round(0.012 * sampleRate)), winLen = hop * 2;
  const hann = new Float32Array(winLen), lagWin = new Float32Array(order + 1);
  for (let i = 0; i < winLen; i++) hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / winLen));
  for (let k = 0; k <= order; k++) {
    const bw = (2 * Math.PI * 115 * k) / sampleRate;
    lagWin[k] = Math.exp(-0.5 * bw * bw);
  }

  const residualAcc = new Float32Array(n), winNorm = new Float32Array(n);
  const windowed = new Float32Array(winLen), rawRes = new Float32Array(winLen);
  let smoothedGain = 1, hasGain = false;

  for (let start = -hop; start < n; start += hop) {
    const i0 = Math.max(0, -start), i1 = Math.min(winLen, n - start);
    if (i1 - i0 <= order * 2) continue;
    windowed.fill(0);
    let bpSq = 0;
    for (let i = i0; i < i1; i++) {
      const idx = start + i, b = bandPassed[idx] * hann[i];
      windowed[i] = preBuf[idx] * hann[i]; bpSq += b * b;
    }
    if (bpSq <= 1e-11) continue;
    const a = solveLevinsonDurbinExpanded(windowed, order, lagWin, gamma);
    let resSq = 0;
    for (let i = i0; i < i1; i++) {
      const idx = start + i;
      let s = preBuf[idx];
      for (let k = 1; k <= order && idx - k >= 0; k++) s += a[k] * preBuf[idx - k];
      rawRes[i] = s;
      const wRes = s * hann[i];
      resSq += wRes * wRes;
    }
    const rawGain = resSq > 1e-11 ? Math.sqrt(bpSq / resSq) : 1;
    smoothedGain = hasGain ? 0.60 * smoothedGain + 0.40 * rawGain : rawGain;
    hasGain = true;
    for (let i = i0; i < i1; i++) {
      const idx = start + i, w = hann[i];
      residualAcc[idx] += rawRes[i] * smoothedGain * w; winNorm[idx] += w;
    }
  }

  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = 0.70 * (winNorm[i] > 1e-4 ? residualAcc[i] / winNorm[i] : bandPassed[i]) + 0.30 * lpFundamental[i];
  return out;
}
