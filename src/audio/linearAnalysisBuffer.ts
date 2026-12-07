/**
 * linearAnalysisBuffer.ts
 * Canal audio d'analyse linéaire non-destructif (Lot 1 — Démontage R1 & R2) :
 * - Suppression de la composante continue (DC offset)
 * - Filtre passe-haut Butterworth 2e ordre à phase nulle (`filtfilt` aller-retour en place, fc = 50 Hz)
 * - Normalisation scalaire purement linéaire (zéro EQ -3 dB @ 320 Hz, zéro De-Esser, zéro saturation `tanh`)
 * - Alignement temporel à l'échantillon exact sur `cleanT1OffsetSec`.
 */

/**
 * Supprime la composante continue (DC) et applique un filtre passe-haut Butterworth 2e ordre
 * à phase nulle (aller-retour filtfilt en place, fc = 50 Hz) sans jamais modifier le tampon source.
 * Préserve intégralement les voix graves (E2 = 82.4 Hz, F2 = 87.3 Hz) et rejette les chocs sub-soniques.
 */
export function applyZeroPhaseHighPass50Hz(pcm: Float32Array, sampleRate: number): Float32Array {
  const n = pcm?.length ?? 0;
  if (n === 0 || sampleRate <= 0) {
    return new Float32Array(0);
  }

  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += pcm[i];
  }
  const meanDc = sum / n;
  const out = new Float32Array(n);
  if (n < 8) {
    for (let i = 0; i < n; i++) {
      out[i] = pcm[i] - meanDc;
    }
    return out;
  }

  const fc = Math.min(50, sampleRate * 0.40);
  const w0 = (2 * Math.PI * fc) / sampleRate;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / Math.SQRT2;
  const a0 = 1 + alpha;
  const b0 = (1 + cosW) / (2 * a0);
  const b1 = -(1 + cosW) / a0;
  const b2 = b0;
  const a1 = (-2 * cosW) / a0;
  const a2 = (1 - alpha) / a0;

  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < n; i++) {
    const x0 = pcm[i] - meanDc;
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }

  x1 = 0;
  x2 = 0;
  y1 = 0;
  y2 = 0;
  for (let i = n - 1; i >= 0; i--) {
    const x0 = out[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

/**
 * Conditionne linéairement un signal vocal pour l'analyse de hauteur F0 :
 * DC offset + filtfilt passe-haut 50 Hz + gain scalaire constant (zéro tanh, zéro EQ, zéro De-Esser).
 */
export function conditionLinearAnalysisPcm(rawPCM: Float32Array, sampleRate: number): Float32Array {
  const clean = applyZeroPhaseHighPass50Hz(rawPCM, sampleRate);
  const n = clean.length;
  if (n === 0 || sampleRate <= 0) {
    return clean;
  }

  const winLen = Math.max(1, Math.floor(sampleRate * 0.020));
  let sumActiveSq = 0;
  let activeWins = 0;
  let maxAbs = 0;

  for (let i = 0; i < n; i += winLen) {
    const end = Math.min(n, i + winLen);
    let sq = 0;
    for (let j = i; j < end; j++) {
      const v = clean[j];
      const a = v < 0 ? -v : v;
      if (a > maxAbs) {
        maxAbs = a;
      }
      sq += v * v;
    }
    const r = Math.sqrt(sq / (end - i));
    if (r > 0.0025) {
      sumActiveSq += r * r;
      activeWins++;
    }
  }
  if (activeWins === 0 || maxAbs <= 1e-6) {
    return clean;
  }

  const activeRms = Math.sqrt(sumActiveSq / activeWins);
  const linearGain = Math.min(8.0, 0.1585 / Math.max(1e-5, activeRms), 0.94 / maxAbs);
  for (let i = 0; i < n; i++) {
    clean[i] *= linearGain;
  }
  return clean;
}

/**
 * Construit le tampon d'analyse linéaire F0 aligné à l'échantillon près sur cleanT1OffsetSec
 * comme createPaddedPreviewBuffer, mais exempt de toute distorsion non-linéaire (tanh) ou EQ.
 */
export function createLinearAnalysisBuffer(
  rawPCM: Float32Array,
  sampleRate: number,
  totalDurationSec: number,
  trimStartSec: number,
  trimEndSec: number,
  latencyOffsetMs = 0,
  rawT1OffsetSec?: number,
  cleanT1OffsetSec?: number
): Float32Array {
  const totalSamples = Math.floor(totalDurationSec * sampleRate);
  const fullBuffer = new Float32Array(totalSamples);
  const durationSec = Math.max(0.01, trimEndSec - trimStartSec);
  const targetSamples = Math.floor(durationSec * sampleRate);
  const slice = new Float32Array(targetSamples);

  const rawStartSample = Math.floor((trimStartSec - latencyOffsetMs / 1000) * sampleRate);
  const sourceStart = Math.max(0, rawStartSample);
  const sourceEnd = Math.min(rawPCM.length, rawStartSample + targetSamples);
  const destStart = rawStartSample < 0 ? -rawStartSample : 0;
  const copyLength = Math.max(0, Math.min(sourceEnd - sourceStart, targetSamples - destStart));
  if (copyLength > 0 && sourceStart < rawPCM.length && destStart < targetSamples) {
    slice.set(rawPCM.subarray(sourceStart, sourceStart + copyLength), destStart);
  }

  const linearSlice = conditionLinearAnalysisPcm(slice, sampleRate);
  const fadeSamples = Math.min(targetSamples >> 2, Math.floor(0.005 * sampleRate));
  for (let i = 0; i < fadeSamples; i++) {
    const w = 0.5 * (1 - Math.cos((Math.PI * i) / fadeSamples));
    linearSlice[i] *= w;
    linearSlice[targetSamples - 1 - i] *= w;
  }

  let destStartSec = trimStartSec;
  if (rawT1OffsetSec !== undefined && cleanT1OffsetSec !== undefined) {
    destStartSec = cleanT1OffsetSec + (trimStartSec - rawT1OffsetSec);
  }
  const srcSkipSamples = destStartSec < 0 ? Math.min(linearSlice.length, Math.round(-destStartSec * sampleRate)) : 0;
  const startSample = destStartSec < 0 ? 0 : Math.round(destStartSec * sampleRate);
  const outCopyLen = Math.min(linearSlice.length - srcSkipSamples, Math.max(0, totalSamples - startSample));
  if (outCopyLen > 0) {
    fullBuffer.set(linearSlice.subarray(srcSkipSamples, srcSkipSamples + outCopyLen), startSample);
  }
  return fullBuffer;
}

export interface BandBlockTables {
  blockSize: number;
  numBlocks: number;
  prefSq: Float64Array;
  prefZc: Int32Array;
  prefLow: Float64Array;
  prefHigh: Float64Array;
  noiseFloor: number;
}

/**
 * Précalcule en une seule passe linéaire les énergies par bandes (< 900 Hz, > 3000 Hz),
 * le taux de passages par zéro (ZCR) et le plancher de bruit adaptatif sur blocs de 2.5 ms.
 */
export function buildBandBlockTables(pcm: Float32Array, sampleRate: number, userGate?: number): BandBlockTables {
  const n = pcm.length;
  const blockSize = Math.max(16, Math.round(sampleRate * 0.0025));
  const numBlocks = Math.ceil(n / blockSize);
  const prefSq = new Float64Array(numBlocks + 1);
  const prefZc = new Int32Array(numBlocks + 1);
  const prefLow = new Float64Array(numBlocks + 1);
  const prefHigh = new Float64Array(numBlocks + 1);
  if (n === 0) {
    return { blockSize, numBlocks: 0, prefSq, prefZc, prefLow, prefHigh, noiseFloor: Math.min(userGate ?? 0.004, 0.004) };
  }

  const a900 = 1 - Math.exp((-2 * Math.PI * 900) / sampleRate);
  const a3000 = Math.exp((-2 * Math.PI * Math.min(3000, sampleRate * 0.45)) / sampleRate);
  let lp1 = pcm[0];
  let lp2 = pcm[0];
  let hp1 = 0;
  let hp2 = 0;
  let prevX = pcm[0];
  let prevHp = 0;

  for (let b = 0; b < numBlocks; b++) {
    const start = b * blockSize;
    const end = Math.min(n, start + blockSize);
    let bSq = 0;
    let bZc = 0;
    let bLow = 0;
    let bHigh = 0;
    for (let i = start; i < end; i++) {
      const x = pcm[i];
      if (i > 0 && ((x >= 0 && prevX < 0) || (x < 0 && prevX >= 0))) bZc++;
      lp1 += a900 * (x - lp1);
      lp2 += a900 * (lp1 - lp2);
      hp1 = a3000 * (hp1 + x - prevX);
      hp2 = a3000 * (hp2 + hp1 - prevHp);
      prevX = x;
      prevHp = hp1;
      bSq += x * x;
      bLow += lp2 * lp2;
      bHigh += hp2 * hp2;
    }
    prefSq[b + 1] = prefSq[b] + bSq;
    prefZc[b + 1] = prefZc[b] + bZc;
    prefLow[b + 1] = prefLow[b] + bLow;
    prefHigh[b + 1] = prefHigh[b] + bHigh;
  }

  const blocks20ms = Math.max(1, Math.round(0.020 / (blockSize / sampleRate)));
  const rmsVals: number[] = [];
  for (let b = 0; b + blocks20ms <= numBlocks; b += blocks20ms) {
    const samples = Math.min(n, (b + blocks20ms) * blockSize) - b * blockSize;
    if (samples > 0) {
      const r = Math.sqrt(Math.max(0, prefSq[b + blocks20ms] - prefSq[b]) / samples);
      if (r > 1e-5) rmsVals.push(r);
    }
  }
  let noiseFloor = Math.min(userGate ?? 0.004, 0.004);
  if (rmsVals.length >= 4) {
    rmsVals.sort((a, b) => a - b);
    const p12 = rmsVals[Math.floor(rmsVals.length * 0.12)] ?? 0.002;
    const peak = rmsVals[Math.floor(rmsVals.length * 0.92)] ?? 0.1;
    noiseFloor = Math.max(0.0018, Math.min(userGate ?? 0.0065, Math.max(p12 * 1.65, peak * 0.018)));
  }
  return { blockSize, numBlocks, prefSq, prefZc, prefLow, prefHigh, noiseFloor };
}

export function queryBandEnergies(
  tables: BandBlockTables,
  pcmLen: number,
  s0: number,
  len: number
): { rms: number; zcr: number; eLow900: number; eHigh3000: number } {
  if (len <= 2 || tables.numBlocks === 0) return { rms: 0, zcr: 0, eLow900: 0, eHigh3000: 0 };
  const b0 = Math.max(0, Math.min(tables.numBlocks - 1, Math.round(s0 / tables.blockSize)));
  const b1 = Math.max(b0 + 1, Math.min(tables.numBlocks, Math.round((s0 + len) / tables.blockSize)));
  const actualSamples = Math.max(2, Math.min(pcmLen, b1 * tables.blockSize) - b0 * tables.blockSize);
  const invLen = 1 / actualSamples;
  return {
    rms: Math.sqrt(Math.max(0, tables.prefSq[b1] - tables.prefSq[b0]) * invLen),
    zcr: (tables.prefZc[b1] - tables.prefZc[b0]) / (actualSamples - 1),
    eLow900: Math.max(0, tables.prefLow[b1] - tables.prefLow[b0]) * invLen,
    eHigh3000: Math.max(0, tables.prefHigh[b1] - tables.prefHigh[b0]) * invLen,
  };
}
