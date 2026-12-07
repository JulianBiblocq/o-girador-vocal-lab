/**
 * pitchCurvePlateauSmoother.ts
 * Utilitaires de voisinage médian bilatéral et de filtre médian analytique court (3 points = 15 ms)
 * strictement confiné à l'intérieur de chaque îlot voisé périodique.
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';

export function medianOfNumbers(vals: number[]): number {
  if (vals.length === 0) {
    return 0;
  }
  const sorted = [...vals].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return 0.5 * (sorted[mid - 1] + sorted[mid]);
}

export function medianOfThree(a: number, b: number, c: number): number {
  if (a > b) {
    if (b > c) return b;
    return a > c ? c : a;
  }
  if (a > c) return a;
  return b > c ? c : b;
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
    const midis: number[] = [];
    const rmsList: number[] = [];
    const confList: number[] = [];
    for (let j = boundIdx + dir; j >= 0 && j < curve.length; j += dir) {
      const dt = Math.abs(curve[j].timeSec - refT);
      if (dt > maxDt) {
        break;
      }
      if (voiced[j]) {
        const pt = curve[j];
        midis.push(pt.midiFloat);
        if (pt.rms !== undefined) {
          rmsList.push(pt.rms);
        }
        if (pt.confidence !== undefined) {
          confList.push(pt.confidence);
        }
      }
    }
    return { midis, rmsList, confList };
  };

  let g = gather(windowSec);
  if (g.midis.length < 3) {
    g = gather(fallbackSec);
  }
  return {
    medMidi: g.midis.length ? medianOfNumbers(g.midis) : curve[boundIdx].midiFloat,
    medRms: g.rmsList.length ? medianOfNumbers(g.rmsList) : 0,
    medConf: g.confList.length ? medianOfNumbers(g.confList) : 1,
    count: g.midis.length,
  };
}

/**
 * Applique uniquement un filtre médian analytique à 3 points (15 ms au pas de 5 ms)
 * à l'intérieur d'un îlot voisé, sans aucun flou gaussien ni érosion des transitoires vocaux.
 */
export function applyIntraIslandMedian3(
  curve: PitchCurvePoint[],
  startIdx: number,
  endIdx: number
): number[] {
  const len = endIdx - startIdx + 1;
  const raw = new Array<number>(len);
  for (let i = 0; i < len; i++) {
    raw[i] = curve[startIdx + i].midiFloat;
  }
  if (len < 3) {
    return raw;
  }
  const out = new Array<number>(len);
  out[0] = raw[0];
  out[len - 1] = raw[len - 1];
  for (let i = 1; i < len - 1; i++) {
    out[i] = medianOfThree(raw[i - 1], raw[i], raw[i + 1]);
  }
  return out;
}
