/**
 * pitchCurveCleaner.ts
 * Nettoyage analytique sans rustine de la courbe F0 monophonique (Lot 1 — Démontage R5) :
 * - Conservation intégrale des îlots périodiques courts >= 20 ms (finales atones portugaises : -do, -de, -o, -as).
 * - Suppression du rognage aveugle de 20 ms aux bords : seules 1 à 2 trames extrêmes d'extinction glottique
 *   (plongeon > 4 ST en <= 10 ms couplé à un effondrement RMS brutal) sont écartées.
 * - Coupure des plongeons consonantiques bilatéraux en V (occlusives voisées) et médiane stricte 3 points (15 ms).
 * - Zéro `isBridge`, zéro flou inter-îlots.
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import {
  applyIntraIslandMedian3,
  collectSideNeighborhoodStats,
  medianOfNumbers,
} from './pitchCurvePlateauSmoother';

export const MIN_VOICED_ISLAND_SEC = 0.020;
export const MAX_CURVE_DRAW_JUMP_ST = 3.5;

export interface CleanPitchCurveOptions {
  noiseFloor?: number;
  minIslandDurationSec?: number;
  maxFrameGapSec?: number;
}

export function isVoicedPitchPoint(pt?: PitchCurvePoint | null): boolean {
  if (!pt || pt.voiced === false || pt.midi === null) {
    return false;
  }
  return Number.isFinite(pt.midiFloat) && pt.midiFloat >= 30 && pt.midiFloat <= 108;
}

export function invalidatePitchPoint(pt: PitchCurvePoint): PitchCurvePoint {
  return {
    timeSec: pt.timeSec,
    audioTimeSec: pt.audioTimeSec,
    midiFloat: 0,
    midi: null,
    voiced: false,
    isBridge: false,
    confidence: 0,
    rms: pt.rms,
    zcr: pt.zcr,
    hfDominant: pt.hfDominant,
    vocalState: pt.vocalState === 'voiced_vowel' ? 'unvoiced_consonant' : pt.vocalState,
    spectralFlux: pt.spectralFlux,
  };
}

export function shouldConnectPitchPoints(
  p1: PitchCurvePoint,
  p2: PitchCurvePoint,
  maxTimeGapSec = 0.035
): boolean {
  if (!isVoicedPitchPoint(p1) || !isVoicedPitchPoint(p2)) {
    return false;
  }
  const dt = p2.timeSec - p1.timeSec;
  return dt > 0 && dt <= maxTimeGapSec && Math.abs(p2.midiFloat - p1.midiFloat) <= MAX_CURVE_DRAW_JUMP_ST;
}

function estimateFrameHopSec(points: PitchCurvePoint[]): number {
  const diffs: number[] = [];
  for (let i = 1; i < Math.min(points.length, 160); i++) {
    const dt = points[i].timeSec - points[i - 1].timeSec;
    if (dt > 0.001 && dt < 0.20) {
      diffs.push(dt);
    }
  }
  return diffs.length ? medianOfNumbers(diffs) : 0.005;
}

function cutBilateralConsonantPlunges(
  rawCurve: PitchCurvePoint[],
  voiced: Uint8Array,
  hopSec: number
): void {
  const n = rawCurve.length;
  const maxPlungeFrames = Math.max(4, Math.round(0.045 / hopSec));

  for (let s = 1; s < n - 1; s++) {
    if (!voiced[s] || !voiced[s - 1]) {
      continue;
    }
    if (Math.abs(rawCurve[s].midiFloat - rawCurve[s - 1].midiFloat) < 1.1) {
      continue;
    }
    const left = collectSideNeighborhoodStats(rawCurve, voiced, s, -1);
    if (!left.count) {
      continue;
    }
    for (let e = Math.min(n - 2, s + maxPlungeFrames - 1); e >= s; e--) {
      if (!voiced[e + 1] || Math.abs(rawCurve[e + 1].midiFloat - rawCurve[e].midiFloat) < 1.1) {
        continue;
      }
      const spanSec = (rawCurve[e].timeSec - rawCurve[s].timeSec) + hopSec;
      if (spanSec > 0.048) {
        continue;
      }
      let allVoiced = true;
      for (let k = s; k <= e; k++) {
        if (!voiced[k]) {
          allVoiced = false;
          break;
        }
      }
      if (!allVoiced) {
        continue;
      }
      const right = collectSideNeighborhoodStats(rawCurve, voiced, e, 1);
      if (!right.count) {
        continue;
      }
      const hiRef = Math.max(left.medMidi, right.medMidi);
      const loRef = Math.min(left.medMidi, right.medMidi);
      let overAll = true;
      let underAll = true;
      let maxExcursion = 0;
      let minRms = Infinity;
      let minConf = Infinity;

      for (let k = s; k <= e; k++) {
        const m = rawCurve[k].midiFloat;
        if (m <= hiRef + 1.75) {
          overAll = false;
        } else {
          maxExcursion = Math.max(maxExcursion, m - hiRef);
        }
        if (m >= loRef - 1.75) {
          underAll = false;
        } else {
          maxExcursion = Math.max(maxExcursion, loRef - m);
        }
        if (rawCurve[k].rms !== undefined && rawCurve[k].rms! < minRms) {
          minRms = rawCurve[k].rms!;
        }
        if (rawCurve[k].confidence !== undefined && rawCurve[k].confidence! < minConf) {
          minConf = rawCurve[k].confidence!;
        }
      }
      if ((!overAll && !underAll) || maxExcursion < 2.2) {
        continue;
      }

      const dtIn = s > 0 && voiced[s - 1] ? Math.max(0.002, rawCurve[s].timeSec - rawCurve[s - 1].timeSec) : hopSec;
      const dtOut = e + 1 < n && voiced[e + 1] ? Math.max(0.002, rawCurve[e + 1].timeSec - rawCurve[e].timeSec) : hopSec;
      const steepEntry = s > 0 && voiced[s - 1] && Math.abs(rawCurve[s].midiFloat - rawCurve[s - 1].midiFloat) / dtIn > 120;
      const steepExit = e + 1 < n && voiced[e + 1] && Math.abs(rawCurve[e + 1].midiFloat - rawCurve[e].midiFloat) / dtOut > 120;
      const refRms = Math.max(left.medRms, right.medRms);
      const weakValley = refRms === 0 || minRms < refRms * 0.72 || minConf < 0.78;

      if (steepEntry || steepExit || weakValley || maxExcursion >= 4.0) {
        for (let k = s; k <= e; k++) {
          voiced[k] = 0;
        }
        s = e;
        break;
      }
    }
  }
}

function isGlottalExtinctionEdge(
  pt: PitchCurvePoint,
  adjPt: PitchCurvePoint,
  coreMed: number,
  segPeakRms: number
): boolean {
  const dt = Math.abs(adjPt.timeSec - pt.timeSec);
  const jumpAdj = Math.abs(adjPt.midiFloat - pt.midiFloat);
  const jumpCore = Math.abs(coreMed - pt.midiFloat);
  const extremeJump = (dt <= 0.012 && jumpAdj > 4.0) || jumpCore > 5.0;
  if (!extremeJump) {
    return false;
  }
  if (segPeakRms > 0 && pt.rms !== undefined) {
    return pt.rms < segPeakRms * 0.22;
  }
  return jumpAdj > 4.0 || jumpCore > 5.5;
}

export function cleanPitchCurve(
  rawCurve: PitchCurvePoint[],
  options: CleanPitchCurveOptions = {}
): PitchCurvePoint[] {
  if (!rawCurve || rawCurve.length === 0) {
    return [];
  }
  const noiseFloor = options.noiseFloor ?? 0.0018;
  const minIslandSec = options.minIslandDurationSec ?? MIN_VOICED_ISLAND_SEC;
  const hopSec = estimateFrameHopSec(rawCurve);
  const maxGapSec = options.maxFrameGapSec ?? Math.max(0.018, hopSec * 2.4);
  const n = rawCurve.length;
  const voiced = new Uint8Array(n);

  for (let i = 0; i < n; i++) {
    const pt = rawCurve[i];
    const silent = pt.vocalState === 'silence' || (pt.rms !== undefined && pt.rms < noiseFloor);
    const sibilant = pt.vocalState === 'unvoiced_consonant' || ((pt.zcr ?? 0) > 0.30 && pt.hfDominant === true);
    voiced[i] = !silent && !sibilant && isVoicedPitchPoint(pt) ? 1 : 0;
  }

  cutBilateralConsonantPlunges(rawCurve, voiced, hopSec);

  const smoothedMidi = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    smoothedMidi[i] = rawCurve[i].midiFloat;
  }

  for (let idx = 0; idx < n; ) {
    if (!voiced[idx]) {
      idx++;
      continue;
    }
    let end = idx;
    while (end + 1 < n && voiced[end + 1] && rawCurve[end + 1].timeSec - rawCurve[end].timeSec <= maxGapSec) {
      end++;
    }

    let segPeak = 0;
    const coreSamples: number[] = [];
    const margin = end - idx >= 4 ? 1 : 0;
    for (let k = idx; k <= end; k++) {
      if ((rawCurve[k].rms ?? 0) > segPeak) {
        segPeak = rawCurve[k].rms ?? 0;
      }
      if (k >= idx + margin && k <= end - margin) {
        coreSamples.push(rawCurve[k].midiFloat);
      }
    }
    const coreMed = coreSamples.length ? medianOfNumbers(coreSamples) : rawCurve[idx].midiFloat;

    // Ébarbage chirurgical limité à 1-2 trames extrêmes d'extinction glottique (> 4 ST / 10 ms + chute RMS)
    let s = idx;
    let e = end;
    for (let h = 0; h < 2 && s < e; h++) {
      if (isGlottalExtinctionEdge(rawCurve[s], rawCurve[s + 1], coreMed, segPeak)) {
        voiced[s] = 0;
        s++;
      } else {
        break;
      }
    }
    for (let t = 0; t < 2 && e > s; t++) {
      if (isGlottalExtinctionEdge(rawCurve[e], rawCurve[e - 1], coreMed, segPeak)) {
        voiced[e] = 0;
        e--;
      } else {
        break;
      }
    }

    const frameCount = e - s + 1;
    const durationSec = e >= s ? (rawCurve[e].timeSec - rawCurve[s].timeSec) + hopSec : 0;
    const minFramesRequired = n >= 4 ? 3 : 1;
    if (e < s || frameCount < minFramesRequired || (n >= 4 && durationSec < minIslandSec - 1e-6)) {
      for (let k = s; k <= e; k++) {
        voiced[k] = 0;
      }
    } else {
      const med3 = applyIntraIslandMedian3(rawCurve, s, e);
      for (let k = 0; k < med3.length; k++) {
        smoothedMidi[s + k] = Math.round(med3[k] * 100) / 100;
      }
    }
    idx = end + 1;
  }

  return rawCurve.map((pt, i) => (
    voiced[i]
      ? { ...pt, midiFloat: smoothedMidi[i], midi: smoothedMidi[i], voiced: true, isBridge: false }
      : invalidatePitchPoint(pt)
  ));
}
