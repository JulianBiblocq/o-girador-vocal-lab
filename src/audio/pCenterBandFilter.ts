/**
 * pCenterBandFilter.ts
 * Filtrage multi-bandes à phase nulle (Butterworth 2e ordre filtfilt, biais 0.0 ms),
 * enveloppes 5 ms et primitives de localisation consonantique pour le moteur P-Center (Lot 2).
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';

export interface PhoneticPCenterProfile {
  hopSec: number;
  originSec: number;
  count: number;
  noiseFloor: number;
  peakVowel: number;
  eLow: Float32Array;
  eVowel: Float32Array;
  eHf: Float32Array;
  eTotal: Float32Array;
  openNorm: Float32Array;
  pCenterImpulse: Float32Array;
}

function applyZeroPhaseBiquadInPlace(
  buf: Float32Array,
  b0: number,
  b1: number,
  b2: number,
  a1: number,
  a2: number
): void {
  const n = buf.length;
  if (n < 4) {
    return;
  }

  let x1 = buf[0];
  let x2 = buf[0];
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < n; i++) {
    const x0 = buf[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    buf[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }

  x1 = buf[n - 1];
  x2 = buf[n - 1];
  y1 = 0;
  y2 = 0;
  for (let i = n - 1; i >= 0; i--) {
    const x0 = buf[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    buf[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
}

/**
 * Applique un filtre passe-bande Butterworth 2e ordre à phase nulle (aller-retour filtfilt).
 */
export function filterBandZeroPhase(
  pcm: Float32Array,
  sampleRate: number,
  lowHz: number,
  highHz: number
): Float32Array {
  const out = new Float32Array(pcm);
  if (out.length < 8 || sampleRate <= 0) {
    return out;
  }

  const effLow = Math.max(20, Math.min(lowHz, sampleRate * 0.40));
  const wLow = (2 * Math.PI * effLow) / sampleRate;
  const cosL = Math.cos(wLow);
  const alphaL = Math.sin(wLow) / Math.SQRT2;
  const a0L = 1 + alphaL;

  applyZeroPhaseBiquadInPlace(
    out,
    (1 + cosL) / (2 * a0L),
    -(1 + cosL) / a0L,
    (1 + cosL) / (2 * a0L),
    (-2 * cosL) / a0L,
    (1 - alphaL) / a0L
  );

  const effHigh = Math.min(highHz, sampleRate * 0.44);
  if (effHigh > effLow * 1.15) {
    const wHigh = (2 * Math.PI * effHigh) / sampleRate;
    const cosH = Math.cos(wHigh);
    const alphaH = Math.sin(wHigh) / Math.SQRT2;
    const a0H = 1 + alphaH;

    applyZeroPhaseBiquadInPlace(
      out,
      (1 - cosH) / (2 * a0H),
      (1 - cosH) / a0H,
      (1 - cosH) / (2 * a0H),
      (-2 * cosH) / a0H,
      (1 - alphaH) / a0H
    );
  }

  return out;
}

/**
 * Lissage symétrique 3 points à phase nulle `[0.25, 0.50, 0.25]`.
 */
export function smoothEnvelopeZeroPhase3(src: Float32Array): Float32Array {
  const n = src.length;
  if (n < 3) {
    return src;
  }
  const dst = new Float32Array(n);
  dst[0] = 0.75 * src[0] + 0.25 * src[1];
  for (let i = 1; i < n - 1; i++) {
    dst[i] = 0.25 * src[i - 1] + 0.50 * src[i] + 0.25 * src[i + 1];
  }
  dst[n - 1] = 0.25 * src[n - 2] + 0.75 * src[n - 1];
  return dst;
}

export interface RawThreeBandEnvelopes {
  eLow: Float32Array;
  eVowel: Float32Array;
  eHf: Float32Array;
  eTotal: Float32Array;
  count: number;
}

/**
 * Extrait les enveloppes RMS symétriques à 5 ms sur les trois bandes complémentaires :
 * `[80..330 Hz]`, `[340..3000 Hz]` et `[3400..8000 Hz]`.
 */
export function extractThreeBandEnvelopes(
  slice: Float32Array,
  sampleRate: number,
  hopSamples: number
): RawThreeBandEnvelopes {
  const isWideband = sampleRate >= 8000;
  const lowBand = isWideband ? filterBandZeroPhase(slice, sampleRate, 80, 330) : null;
  const vowelBand = isWideband ? filterBandZeroPhase(slice, sampleRate, 340, 3000) : null;
  const hfBand = isWideband ? filterBandZeroPhase(slice, sampleRate, 3400, 8000) : null;

  const count = Math.max(1, Math.ceil(slice.length / hopSamples));
  const halfWin = Math.max(4, Math.round(sampleRate * 0.0075));
  const rawLow = new Float32Array(count);
  const rawVowel = new Float32Array(count);
  const rawHf = new Float32Array(count);
  const rawTotal = new Float32Array(count);

  for (let f = 0; f < count; f++) {
    const center = Math.min(slice.length - 1, f * hopSamples);
    const s0 = Math.max(0, center - halfWin);
    const s1 = Math.min(slice.length, center + halfWin);
    const inv = 1 / Math.max(1, s1 - s0);
    let sqL = 0;
    let sqV = 0;
    let sqH = 0;
    let sqT = 0;

    for (let i = s0; i < s1; i++) {
      const vt = slice[i];
      sqT += vt * vt;
      if (lowBand && vowelBand && hfBand) {
        sqL += lowBand[i] * lowBand[i];
        sqV += vowelBand[i] * vowelBand[i];
        sqH += hfBand[i] * hfBand[i];
      }
    }

    rawTotal[f] = Math.sqrt(sqT * inv);
    if (isWideband) {
      rawLow[f] = Math.sqrt(sqL * inv);
      rawVowel[f] = Math.sqrt(sqV * inv);
      rawHf[f] = Math.sqrt(sqH * inv);
    } else {
      rawVowel[f] = rawTotal[f];
    }
  }

  return {
    eLow: smoothEnvelopeZeroPhase3(rawLow),
    eVowel: smoothEnvelopeZeroPhase3(rawVowel),
    eHf: smoothEnvelopeZeroPhase3(rawHf),
    eTotal: smoothEnvelopeZeroPhase3(rawTotal),
    count,
  };
}

/**
 * Construit un prédicteur de voisement O(1) amorti sur une courbe F0 triée temporellement.
 */
export function buildCurveVoicingLookup(pitchCurve: PitchCurvePoint[] | undefined): (tSec: number) => number {
  if (!pitchCurve || pitchCurve.length === 0) {
    return () => 1.0;
  }
  const pts = pitchCurve
    .map((p) => ({
      t: p.audioTimeSec ?? p.timeSec,
      voiced: p.voiced !== false && !p.isBridge && (p.midiFloat ?? 0) >= 30,
      conf: p.confidence ?? 0.85,
    }))
    .sort((a, b) => a.t - b.t);
  let cursor = 0;

  return (tSec: number): number => {
    while (cursor + 1 < pts.length && pts[cursor + 1].t < tSec - 0.005) {
      cursor++;
    }
    let bestConf = 0;
    for (let k = Math.max(0, cursor - 1); k < Math.min(pts.length, cursor + 5); k++) {
      if (pts[k].t >= tSec - 0.008 && pts[k].t <= tSec + 0.018 && pts[k].voiced) {
        if (pts[k].conf > bestConf) {
          bestConf = pts[k].conf;
        }
      }
    }
    return bestConf > 0 ? 0.65 + 0.35 * Math.min(1, bestConf) : 0.30;
  };
}

/**
 * Interpolation parabolique 3 points autour d'un maximum discret d'impulsion P-Center.
 */
export function interpolateImpulsePeakTime(
  impulse: Float32Array,
  peakIdx: number,
  originSec: number,
  hopSec: number
): number {
  if (peakIdx <= 0 || peakIdx >= impulse.length - 1) {
    return originSec + peakIdx * hopSec;
  }
  const y0 = impulse[peakIdx - 1];
  const y1 = impulse[peakIdx];
  const y2 = impulse[peakIdx + 1];
  const denom = y0 - 2 * y1 + y2;
  const delta = Math.abs(denom) > 1e-12 ? Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / denom)) : 0;
  return originSec + (peakIdx + delta) * hopSec;
}

/**
 * Remonte en amont du P-Center pour trouver le début acoustique réel de la consonne
 * sans jamais déborder dans le noyau vocalique de la syllabe précédente.
 */
export function tracePhysicalConsonantStartFrame(
  profile: PhoneticPCenterProfile,
  fPeak: number,
  fMinPhys: number
): number {
  let vowelCoreEnergy = profile.eVowel[fPeak];
  for (let f = fPeak; f <= Math.min(profile.count - 1, fPeak + 6); f++) {
    if (profile.eVowel[f] > vowelCoreEnergy) {
      vowelCoreEnergy = profile.eVowel[f];
    }
  }

  const consThresh = Math.max(profile.noiseFloor * 1.65, vowelCoreEnergy * 0.045);
  let fPhys = fPeak;
  let dippedBelowVowel = false;
  let silentStreak = 0;

  for (let f = fPeak - 1; f >= fMinPhys; f--) {
    const eV = profile.eVowel[f];
    const eMax = Math.max(profile.eTotal[f], profile.eLow[f], eV, profile.eHf[f]);

    if (eV < vowelCoreEnergy * 0.42) {
      dippedBelowVowel = true;
    } else if (dippedBelowVowel && eV > vowelCoreEnergy * 0.65) {
      // Garde anti-chevauchement : ne jamais remonter dans le noyau vocalique précédent
      break;
    }

    if (eMax >= consThresh) {
      fPhys = f;
      silentStreak = 0;
    } else {
      silentStreak++;
      if (silentStreak >= 2) {
        break;
      }
    }
  }
  return fPhys;
}
