/**
 * pitchCurveCleaner.ts
 * Étage 2.2 : Nettoyage 3-États de `pitchCurve` spécialisé voix seule monophonique (< 135 lignes) :
 * 1) Filtre anti-aiguilles bilatéral (<= 6 trames = 30 ms, > 2.0 st de la médiane ±45 ms, ou |dp/dt| > 55 st/s en creux),
 * 2) Ébarbage symétrique des 4 premières et 4 dernières trames (20 ms) si |pente| > 40 st/s & RMS < 50 % du pic local,
 * 3) Lissage intra-plateau respectueux du vibrato (médiane 25 ms + parabolique léger 15 ms).
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import { collectSideNeighborhoodStats, medianOfNumbers, smoothVoicedSegmentVibratoSafe } from './pitchCurvePlateauSmoother';

export const MIN_VOICED_ISLAND_SEC = 0.025;
export const MAX_CURVE_DRAW_JUMP_ST = 3.5;

export interface CleanPitchCurveOptions {
  noiseFloor?: number; minIslandDurationSec?: number; maxFrameGapSec?: number;
}

export function isVoicedPitchPoint(pt?: PitchCurvePoint | null): boolean {
  if (!pt || pt.voiced === false || pt.midi === null) return false;
  return Number.isFinite(pt.midiFloat) && pt.midiFloat >= 30 && pt.midiFloat <= 108;
}

export function invalidatePitchPoint(pt: PitchCurvePoint): PitchCurvePoint {
  return {
    timeSec: pt.timeSec, midiFloat: 0, midi: null, voiced: false, confidence: 0,
    rms: pt.rms, zcr: pt.zcr, hfDominant: pt.hfDominant,
    vocalState: pt.vocalState === 'voiced_vowel' ? 'unvoiced_consonant' : pt.vocalState,
    spectralFlux: pt.spectralFlux,
  };
}

export function shouldConnectPitchPoints(p1: PitchCurvePoint, p2: PitchCurvePoint, maxTimeGapSec = 0.035): boolean {
  if (!isVoicedPitchPoint(p1) || !isVoicedPitchPoint(p2)) return false;
  const dt = p2.timeSec - p1.timeSec;
  return dt > 0 && dt <= maxTimeGapSec && Math.abs(p2.midiFloat - p1.midiFloat) <= MAX_CURVE_DRAW_JUMP_ST;
}

function estimateFrameHopSec(points: PitchCurvePoint[]): number {
  const diffs: number[] = [];
  for (let i = 1; i < Math.min(points.length, 160); i++) {
    const dt = points[i].timeSec - points[i - 1].timeSec;
    if (dt > 0.001 && dt < 0.20) diffs.push(dt);
  }
  return diffs.length ? medianOfNumbers(diffs) : 0.005;
}

export function cleanPitchCurve(rawCurve: PitchCurvePoint[], options: CleanPitchCurveOptions = {}): PitchCurvePoint[] {
  if (!rawCurve || rawCurve.length === 0) return [];
  if (rawCurve.some((p) => p.isBridge === true)) return rawCurve;
  const noiseFloor = options.noiseFloor ?? 0.0022, minIslandSec = options.minIslandDurationSec ?? MIN_VOICED_ISLAND_SEC;
  const hopSec = estimateFrameHopSec(rawCurve), maxGapSec = options.maxFrameGapSec ?? Math.max(0.035, hopSec * 3.2);
  const n = rawCurve.length, voiced = new Uint8Array(n);

  for (let i = 0; i < n; i++) {
    const pt = rawCurve[i];
    const silent = pt.vocalState === 'silence' || (pt.rms !== undefined && pt.rms < noiseFloor);
    const sibilant = pt.vocalState === 'unvoiced_consonant' || ((pt.zcr ?? 0) > 0.28 && pt.hfDominant === true);
    voiced[i] = !silent && !sibilant && isVoicedPitchPoint(pt) ? 1 : 0;
  }

  // 1a) Filtre anti-aiguilles bilatéral (<= 6 trames = 30 ms, > 2.0 st de la médiane ±45 ms)
  const maxSpikeFrames = Math.max(3, Math.round(0.030 / hopSec));
  for (let s = 0; s < n; s++) {
    if (!voiced[s]) continue;
    for (let e = Math.min(n - 1, s + maxSpikeFrames - 1); e >= s; e--) {
      if ((rawCurve[e].timeSec - rawCurve[s].timeSec) + hopSec > 0.033) continue;
      let allV = true;
      for (let k = s; k <= e; k++) if (!voiced[k]) { allV = false; break; }
      if (!allV) continue;
      const left = collectSideNeighborhoodStats(rawCurve, voiced, s, -1), right = collectSideNeighborhoodStats(rawCurve, voiced, e, 1);
      if (!left.count || !right.count) continue;
      const hiRef = Math.max(left.medMidi, right.medMidi), loRef = Math.min(left.medMidi, right.medMidi);
      let over = true, under = true, minRms = Infinity, minConf = Infinity;
      for (let k = s; k <= e; k++) {
        const m = rawCurve[k].midiFloat;
        if (m <= hiRef + 2.0) over = false;
        if (m >= loRef - 2.0) under = false;
        if (rawCurve[k].rms !== undefined && rawCurve[k].rms! < minRms) minRms = rawCurve[k].rms!;
        if (rawCurve[k].confidence !== undefined && rawCurve[k].confidence! < minConf) minConf = rawCurve[k].confidence!;
      }
      if (!over && !under) continue;
      const refRms = Math.max(left.medRms, right.medRms), refConf = Math.max(left.medConf, right.medConf);
      const dtIn = s > 0 && voiced[s - 1] ? Math.max(0.002, rawCurve[s].timeSec - rawCurve[s - 1].timeSec) : hopSec;
      const dtOut = e + 1 < n && voiced[e + 1] ? Math.max(0.002, rawCurve[e + 1].timeSec - rawCurve[e].timeSec) : hopSec;
      const fast = (s > 0 && voiced[s - 1] && Math.abs(rawCurve[s].midiFloat - rawCurve[s - 1].midiFloat) / dtIn > 55)
        || (e + 1 < n && voiced[e + 1] && Math.abs(rawCurve[e + 1].midiFloat - rawCurve[e].midiFloat) / dtOut > 55);
      if (refRms === 0 || minRms < refRms * 0.90 || minConf < refConf - 0.04 || minConf < 0.85 || fast) {
        for (let k = s; k <= e; k++) voiced[k] = 0;
        s = e; break;
      }
    }
  }

  // 1b) Coupure |dp/dt| > 55 st/s aux creux d'énergie inter-syllabiques (occlusives internes k, t, d, g, b, v)
  const cutVel = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!voiced[i]) continue;
    const pt = rawCurve[i], left = collectSideNeighborhoodStats(rawCurve, voiced, i, -1), right = collectSideNeighborhoodStats(rawCurve, voiced, i, 1);
    let peakRms = pt.rms ?? 0;
    for (let j = Math.max(0, i - 18); j <= Math.min(n - 1, i + 18); j++) if (voiced[j] && (rawCurve[j].rms ?? 0) > peakRms) peakRms = rawCurve[j].rms!;
    const sPrev = i > 0 && voiced[i - 1] && pt.timeSec - rawCurve[i - 1].timeSec <= maxGapSec ? Math.abs(pt.midiFloat - rawCurve[i - 1].midiFloat) / Math.max(0.002, pt.timeSec - rawCurve[i - 1].timeSec) : 0;
    const sNext = i + 1 < n && voiced[i + 1] && rawCurve[i + 1].timeSec - pt.timeSec <= maxGapSec ? Math.abs(rawCurve[i + 1].midiFloat - pt.midiFloat) / Math.max(0.002, rawCurve[i + 1].timeSec - pt.timeSec) : 0;
    const devL = left.count ? Math.abs(pt.midiFloat - left.medMidi) : 9, devR = right.count ? Math.abs(pt.midiFloat - right.medMidi) : 9;
    const inValley = peakRms > 0 && pt.rms !== undefined ? (pt.rms < peakRms * 0.58 || (pt.confidence ?? 1) < 0.72) : Math.min(devL, devR) > 1.2;
    if (inValley && Math.max(sPrev, sNext) > 55 && devL > 0.75 && devR > 0.75) cutVel[i] = 1;
  }
  for (let i = 0; i < n; i++) if (cutVel[i]) voiced[i] = 0;

  // 2) Ébarbage symétrique des 4 premières / 4 dernières trames (20 ms) + 3) Lissage vibrato-safe
  const smoothedMidi = new Float64Array(n), edgeMax = Math.max(2, Math.round(0.020 / hopSec));
  for (let i = 0; i < n; i++) smoothedMidi[i] = rawCurve[i].midiFloat;
  for (let idx = 0; idx < n; ) {
    if (!voiced[idx]) { idx++; continue; }
    let end = idx;
    while (end + 1 < n && voiced[end + 1] && rawCurve[end + 1].timeSec - rawCurve[end].timeSec <= maxGapSec) end++;
    let segPeak = 0;
    const coreM: number[] = [], margin = Math.min(2, end - idx);
    for (let k = idx; k <= end; k++) {
      if ((rawCurve[k].rms ?? 0) > segPeak) segPeak = rawCurve[k].rms ?? 0;
      if (k >= idx + margin && k <= end - margin) coreM.push(rawCurve[k].midiFloat);
    }
    const coreMed = coreM.length ? medianOfNumbers(coreM) : rawCurve[idx].midiFloat;
    let s = idx, e = end;
    for (let h = 0; h < edgeMax && s < e; h++) {
      const pt = rawCurve[s], sl = Math.abs(rawCurve[s + 1].midiFloat - pt.midiFloat) / Math.max(0.002, rawCurve[s + 1].timeSec - pt.timeSec);
      const low = segPeak > 0 && pt.rms !== undefined ? pt.rms < segPeak * 0.50 : Math.abs(pt.midiFloat - coreMed) > 3.5;
      if ((sl > 40 && low) || (Math.abs(pt.midiFloat - coreMed) > 3.5 && segPeak > 0 && (pt.rms ?? segPeak) <= segPeak * 0.35)) voiced[s++] = 0; else break;
    }
    for (let t = 0; t < edgeMax && e > s; t++) {
      const pt = rawCurve[e], sl = Math.abs(pt.midiFloat - rawCurve[e - 1].midiFloat) / Math.max(0.002, pt.timeSec - rawCurve[e - 1].timeSec);
      const low = segPeak > 0 && pt.rms !== undefined ? pt.rms < segPeak * 0.50 : Math.abs(coreMed - pt.midiFloat) > 3.5;
      if ((sl > 40 && low) || (Math.abs(coreMed - pt.midiFloat) > 3.5 && (segPeak > 0 ? (pt.rms ?? segPeak) <= segPeak * 0.35 : Math.abs(coreMed - pt.midiFloat) > 4.5))) voiced[e--] = 0; else break;
    }
    if (e < s || (n >= 4 && (rawCurve[e].timeSec - rawCurve[s].timeSec) + hopSec < minIslandSec - 1e-6)) {
      for (let k = s; k <= e; k++) voiced[k] = 0;
    } else {
      const sm = smoothVoicedSegmentVibratoSafe(rawCurve, s, e, hopSec);
      for (let k = 0; k < sm.length; k++) smoothedMidi[s + k] = Math.round(sm[k] * 100) / 100;
    }
    idx = end + 1;
  }
  return rawCurve.map((pt, i) => (voiced[i] ? { ...pt, midiFloat: smoothedMidi[i], midi: smoothedMidi[i], voiced: true } : invalidatePitchPoint(pt)));
}
