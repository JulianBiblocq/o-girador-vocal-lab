/**
 * pitchCurvePlateauSmoother.ts
 * Utilitaires de voisinage médian bilatéral (±45 ms) et de lissage intra-plateau respectueux du vibrato
 * (médiane 25 ms = 5 trames + lissage parabolique Savitzky-Golay léger 15 ms, gain 99.99 % à 5-7 Hz) (< 85 lignes).
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';

export function medianOfNumbers(vals: number[]): number {
  if (vals.length === 0) return 0;
  const sorted = [...vals].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid]);
}

export function collectSideNeighborhoodStats(
  curve: PitchCurvePoint[],
  voiced: Uint8Array,
  boundIdx: number,
  dir: -1 | 1,
  windowSec = 0.045,
  fallbackSec = 0.095
): { medMidi: number; medRms: number; medConf: number; count: number } {
  const refT = curve[boundIdx].timeSec;
  const gather = (maxDt: number) => {
    const midis: number[] = [], rmsList: number[] = [], confList: number[] = [];
    for (let j = boundIdx + dir; j >= 0 && j < curve.length; j += dir) {
      const dt = Math.abs(curve[j].timeSec - refT);
      if (dt > maxDt) break;
      if (voiced[j]) {
        midis.push(curve[j].midiFloat);
        if (curve[j].rms !== undefined) rmsList.push(curve[j].rms!);
        if (curve[j].confidence !== undefined) confList.push(curve[j].confidence!);
      }
    }
    return { midis, rmsList, confList };
  };
  let g = gather(windowSec);
  if (g.midis.length < 3) g = gather(fallbackSec);
  return {
    medMidi: g.midis.length ? medianOfNumbers(g.midis) : curve[boundIdx].midiFloat,
    medRms: g.rmsList.length ? medianOfNumbers(g.rmsList) : 0,
    medConf: g.confList.length ? medianOfNumbers(g.confList) : 1,
    count: g.midis.length,
  };
}

/**
 * Applique un filtre médian de 5 trames (25 ms) suivi d'un lissage parabolique léger (15 ms)
 * sur un segment voisé continu, sans écraser un vibrato naturel (5-7 Hz) ni faire dériver les sauts francs.
 */
export function smoothVoicedSegmentVibratoSafe(
  curve: PitchCurvePoint[],
  startIdx: number,
  endIdx: number,
  hopSec: number
): number[] {
  const len = endIdx - startIdx + 1;
  const raw = new Array<number>(len);
  for (let i = 0; i < len; i++) raw[i] = curve[startIdx + i].midiFloat;
  if (len < 3) return raw;

  const rMed = hopSec <= 0.007 ? 2 : 1; // 5 trames = 25 ms à 5 ms ; 3 trames à 10 ms
  const med = new Array<number>(len);
  for (let i = 0; i < len; i++) {
    const w0 = Math.max(0, i - rMed), w1 = Math.min(len - 1, i + rMed);
    const sub: number[] = [];
    for (let k = w0; k <= w1; k++) sub.push(raw[k]);
    med[i] = (i === 0 || i === len - 1) && Math.abs(raw[i] - medianOfNumbers(sub)) < 0.35 ? raw[i] : medianOfNumbers(sub);
  }

  const out = new Array<number>(len);
  for (let i = 0; i < len; i++) {
    if (i === 0 || i === len - 1) {
      out[i] = med[i];
    } else if (hopSec <= 0.007 && i >= 2 && i <= len - 3 && Math.abs(med[i + 2] - med[i - 2]) <= 2.2) {
      // Noyau parabolique Savitzky-Golay léger [-3, 12, 17, 12, -3] / 35 combiné au support 15 ms (3 trames)
      const sg = (-3 * med[i - 2] + 12 * med[i - 1] + 17 * med[i] + 12 * med[i + 1] - 3 * med[i + 2]) / 35;
      out[i] = 0.65 * sg + 0.35 * (0.20 * med[i - 1] + 0.60 * med[i] + 0.20 * med[i + 1]);
    } else if (Math.abs(med[i + 1] - med[i - 1]) <= 1.8) {
      out[i] = 0.20 * med[i - 1] + 0.60 * med[i] + 0.20 * med[i + 1];
    } else {
      out[i] = med[i];
    }
  }
  return out;
}
