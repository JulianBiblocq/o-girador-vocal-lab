/**
 * vowelCorePitchEstimator.ts
 * Étage 4 : Distribution de probabilité des hauteurs MIDI par noyau gaussien (sigma = 0.14 st)
 * sur `audioTimeSec ?? timeSec` (excluant les ponts visuels `isBridge` du mode KDE) (< 132 lignes).
 */
import type { PitchCurvePoint, DoubtReason } from '../types/vocalPack.types';
import { maskSibilantsInPitchCurve } from './sibilantBreathMasker';
import { cleanPitchCurve, isVoicedPitchPoint } from './pitchCurveCleaner';

export const KDE_SIGMA_ST = 0.14;
export const KDE_STEP_ST = 0.02;
export const MAX_GLOBAL_TUNING_OFFSET_ST = 0.15;
export const UNCERTAIN_PROB_RATIO_THRESHOLD = 0.68;
const INTONATION_TWO_SIGMA_SQ = 0.4245;
const ptAudioSec = (pt: PitchCurvePoint): number => pt.audioTimeSec ?? pt.timeSec;

export function computeFrameSlopeStPerSec(pitchCurve: PitchCurvePoint[], i: number): number {
  const cur = pitchCurve[i];
  if (!isVoicedPitchPoint(cur)) return 0;
  const tC = ptAudioSec(cur), prev = i > 0 ? pitchCurve[i - 1] : null, next = i + 1 < pitchCurve.length ? pitchCurve[i + 1] : null;
  const pOk = Boolean(prev && isVoicedPitchPoint(prev) && tC - ptAudioSec(prev) > 0 && tC - ptAudioSec(prev) <= 0.06);
  const nOk = Boolean(next && isVoicedPitchPoint(next) && ptAudioSec(next) - tC > 0 && ptAudioSec(next) - tC <= 0.06);
  if (pOk && nOk && prev && next) return (next.midiFloat - prev.midiFloat) / Math.max(0.004, ptAudioSec(next) - ptAudioSec(prev));
  if (nOk && next) return (next.midiFloat - cur.midiFloat) / Math.max(0.004, ptAudioSec(next) - tC);
  if (pOk && prev) return (cur.midiFloat - prev.midiFloat) / Math.max(0.004, tC - ptAudioSec(prev));
  return 0;
}

export function computeStationaryVowelWeights(pitchCurve: PitchCurvePoint[]): number[] {
  return pitchCurve.map((cur, i) => {
    if (!isVoicedPitchPoint(cur) || cur.isBridge) return 0;
    const slope = computeFrameSlopeStPerSec(pitchCurve, i);
    const rms = Math.max(0.008, cur.rms ?? 0.18), cl = Math.max(0.05, Math.min(1.0, cur.confidence ?? 0.9));
    return cl * cl * rms * Math.exp(-(slope * slope) / 22);
  });
}

export function cleanConsonantDipsInPitchCurve(
  pitchCurve: PitchCurvePoint[], _maxDipSec = 0.075, _minDipSt = 1.8, pcm?: Float32Array | null, sampleRate = 48000
): PitchCurvePoint[] {
  if (!pitchCurve?.length) return [];
  return pcm?.length ? maskSibilantsInPitchCurve(pitchCurve, pcm, sampleRate) : cleanPitchCurve(pitchCurve);
}

export function estimateVocalTuningOffsetSemitones(pitchCurve: PitchCurvePoint[]): number {
  if (!pitchCurve || pitchCurve.length < 4) return 0;
  let sumSin = 0, sumCos = 0, totalW = 0, i = 0;
  while (i < pitchCurve.length) {
    const cur = pitchCurve[i];
    if (!isVoicedPitchPoint(cur) || cur.isBridge || (cur.confidence ?? 0.9) < 0.72 || Math.abs(computeFrameSlopeStPerSec(pitchCurve, i)) >= 4.0) { i++; continue; }
    let j = i;
    while (j + 1 < pitchCurve.length) {
      const nxt = pitchCurve[j + 1], dt = ptAudioSec(nxt) - ptAudioSec(pitchCurve[j]);
      if (!isVoicedPitchPoint(nxt) || nxt.isBridge || dt <= 0 || dt > 0.045 || (nxt.confidence ?? 0.9) < 0.72 || Math.abs(computeFrameSlopeStPerSec(pitchCurve, j + 1)) >= 4.0) break;
      j++;
    }
    if (ptAudioSec(pitchCurve[j]) - ptAudioSec(pitchCurve[i]) > 0.18) {
      for (let k = i; k <= j; k++) {
        const pt = pitchCurve[k], cl = Math.max(0.1, pt.confidence ?? 0.9), w = cl * cl * Math.max(0.01, pt.rms ?? 0.15);
        const angle = 2 * Math.PI * pt.midiFloat;
        sumSin += w * Math.sin(angle); sumCos += w * Math.cos(angle); totalW += w;
      }
    }
    i = j + 1;
  }
  if (totalW <= 1e-6 || (Math.abs(sumSin) < 1e-7 && Math.abs(sumCos) < 1e-7)) return 0;
  return Math.max(-MAX_GLOBAL_TUNING_OFFSET_ST, Math.min(MAX_GLOBAL_TUNING_OFFSET_ST, Math.round((Math.atan2(sumSin, sumCos) / (2 * Math.PI)) * 1000) / 1000));
}

export function selectVowelCoreIndices(pitchCurve: PitchCurvePoint[], startSec: number, endSec: number): number[] {
  const dur = Math.max(0, endSec - startSec);
  const attTrim = dur >= 0.11 ? 0.032 : dur >= 0.07 ? dur * 0.22 : 0, relTrim = dur >= 0.11 ? 0.025 : dur >= 0.07 ? dur * 0.18 : 0;
  const core: number[] = [];
  for (let i = 0; i < pitchCurve.length; i++) {
    const pt = pitchCurve[i], t = ptAudioSec(pt);
    if (isVoicedPitchPoint(pt) && !pt.isBridge && t >= startSec + attTrim && t <= endSec - relTrim) core.push(i);
  }
  if (core.length >= 2) return core;
  const all: number[] = [];
  for (let i = 0; i < pitchCurve.length; i++) {
    const pt = pitchCurve[i], t = ptAudioSec(pt);
    if (isVoicedPitchPoint(pt) && !pt.isBridge && t >= startSec - 0.006 && t <= endSec + 0.006) all.push(i);
  }
  return all;
}

export function estimateVowelPlateauKdeMode(
  pitchCurve: PitchCurvePoint[], startSec: number, endSec: number, precomputedWeights?: number[]
): { modeMidiFloat: number; avgConfidence: number; voicedCount: number; indices: number[] } | null {
  if (!pitchCurve.length || endSec < startSec) return null;
  const weights = precomputedWeights ?? computeStationaryVowelWeights(pitchCurve), indices = selectVowelCoreIndices(pitchCurve, startSec, endSec);
  if (!indices.length) return null;
  let minP = Infinity, maxP = -Infinity, sumConf = 0;
  for (const idx of indices) { const m = pitchCurve[idx].midiFloat; if (m < minP) minP = m; if (m > maxP) maxP = m; sumConf += pitchCurve[idx].confidence ?? 0.9; }
  const invTwoSigmaSq = 1 / (2 * KDE_SIGMA_ST * KDE_SIGMA_ST);
  const gStart = Math.floor((minP - 0.28) / KDE_STEP_ST) * KDE_STEP_ST, gEnd = Math.ceil((maxP + 0.28) / KDE_STEP_ST) * KDE_STEP_ST;
  let bestG = (minP + maxP) * 0.5, bestDensity = -1;
  for (let g = gStart; g <= gEnd + 1e-6; g += KDE_STEP_ST) {
    let density = 0;
    for (const idx of indices) { const d = pitchCurve[idx].midiFloat - g; density += Math.max(1e-7, weights[idx] ?? 0.01) * Math.exp(-(d * d) * invTwoSigmaSq); }
    if (density > bestDensity) { bestDensity = density; bestG = g; }
  }
  return { modeMidiFloat: Math.round(bestG * 100) / 100, avgConfidence: sumConf / indices.length, voicedCount: indices.length, indices };
}

export function computeSemitoneAcousticLikelihood(
  pitchCurve: PitchCurvePoint[], indices: number[], weights: number[], targetMidi: number, tuningOffset = 0
): number {
  let sum = 0;
  for (const idx of indices) {
    const d = (pitchCurve[idx].midiFloat - tuningOffset) - targetMidi;
    sum += Math.max(1e-7, weights[idx] ?? 0.01) * Math.exp(-(d * d) / INTONATION_TWO_SIGMA_SQ);
  }
  return sum;
}

export function resolveStrictNoteDoubtAndAlt(
  mStarCalibrated: number, scaleSet: Set<number> | null, minMidi = 36, maxMidi = 96
): { chosenMidi: number; altMidi: number; isUncertain: boolean; doubtReason?: DoubtReason } {
  const rounded = Math.max(minMidi, Math.min(maxMidi, Math.round(mStarCalibrated))), dir: 1 | -1 = mStarCalibrated >= Math.round(mStarCalibrated) ? 1 : -1;
  const hasScale = Boolean(scaleSet && scaleSet.size > 0 && scaleSet.size < 12), inSc = (m: number) => !hasScale || scaleSet!.has(((m % 12) + 12) % 12);
  const isFrank = Math.abs(mStarCalibrated - rounded) < 0.20;
  let chosenMidi = rounded;
  if (hasScale && !inSc(rounded) && !isFrank) chosenMidi = [rounded + dir, rounded - dir, rounded + 2 * dir, rounded - 2 * dir].find((c) => c >= minMidi && c <= maxMidi && inSc(c)) ?? rounded;
  const stepDir: 1 | -1 = mStarCalibrated >= chosenMidi ? 1 : -1;
  let altMidi = Math.max(minMidi, Math.min(maxMidi, chosenMidi + stepDir));
  if (hasScale && !inSc(altMidi) && !isFrank) altMidi = [chosenMidi + stepDir, chosenMidi + 2 * stepDir, chosenMidi - stepDir, chosenMidi - 2 * stepDir].find((c) => c !== chosenMidi && c >= minMidi && c <= maxMidi && inSc(c)) ?? altMidi;
  const l1 = Math.exp(-Math.pow(mStarCalibrated - chosenMidi, 2) / INTONATION_TWO_SIGMA_SQ), l2 = Math.exp(-Math.pow(mStarCalibrated - altMidi, 2) / INTONATION_TWO_SIGMA_SQ);
  const isUncertain = l1 / Math.max(1e-9, l1 + l2) < UNCERTAIN_PROB_RATIO_THRESHOLD;
  return { chosenMidi, altMidi, isUncertain, doubtReason: isUncertain ? 'between_notes' : undefined };
}
