/**
 * vocalPerceptualCurveSmoother.ts
 * Passe dédiée « Flux Vocal Continu & Perceptif » (< 135 lignes) :
 * 1) Suppression des creux consonantiques & aiguilles d'occlusives (<= 65 ms, écart > 1.5 st, préservant les plateaux >= 60 ms),
 * 2) Pontage continu Hermite/Cubique (`isBridge = true`) sur les micro-interruptions consonantiques (<= 85 ms, coupant > 90 ms),
 * 3) Lissage perceptif gaussien à phase nulle (~8.5 Hz, sigma = 22 ms, fenêtre ±55 ms) pondéré par `clarity * rms`.
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import { cleanPitchCurve, invalidatePitchPoint, isVoicedPitchPoint } from './pitchCurveCleaner';
import { collectSideNeighborhoodStats, medianOfNumbers } from './pitchCurvePlateauSmoother';

export interface PerceptualSmoothOptions {
  noiseFloor?: number;
  maxAccidentSec?: number;
  maxBridgeGapSec?: number;
  gaussianSigmaSec?: number;
}

function estimateHopSec(pts: PitchCurvePoint[]): number {
  const diffs: number[] = [];
  for (let i = 1; i < Math.min(pts.length, 120); i++) {
    const dt = pts[i].timeSec - pts[i - 1].timeSec;
    if (dt > 0.001 && dt < 0.15) diffs.push(dt);
  }
  return diffs.length ? medianOfNumbers(diffs) : 0.005;
}

export function smoothPerceptualPitchCurve(rawCurve: PitchCurvePoint[], options: PerceptualSmoothOptions = {}): PitchCurvePoint[] {
  if (!rawCurve || rawCurve.length < 2) return rawCurve || [];
  const noiseFloor = options.noiseFloor ?? 0.0022, maxAccSec = options.maxAccidentSec ?? 0.065;
  const maxBridgeSec = options.maxBridgeGapSec ?? 0.085, sigma = options.gaussianSigmaSec ?? 0.022;
  const base = cleanPitchCurve(rawCurve, { noiseFloor });
  const hopSec = estimateHopSec(base), n = base.length;
  const voiced = new Uint8Array(n);
  for (let i = 0; i < n; i++) voiced[i] = isVoicedPitchPoint(base[i]) ? 1 : 0;

  // 1. Suppression des creux consonantiques & aiguilles d'occlusives (<= 65 ms, > 1.5 st hors trajectoire)
  const maxAccFrames = Math.max(3, Math.ceil(maxAccSec / hopSec) + 1);
  for (let s = 0; s < n; s++) {
    if (!voiced[s] || base[s].isBridge) continue;
    for (let e = Math.min(n - 1, s + maxAccFrames); e >= s; e--) {
      const durSec = (base[e].timeSec - base[s].timeSec) + hopSec;
      if (durSec > maxAccSec + 0.004) continue;
      let allV = true;
      for (let k = s; k <= e; k++) if (!voiced[k]) { allV = false; break; }
      if (!allV) continue;
      const left = collectSideNeighborhoodStats(base, voiced, s, -1, 0.060, 0.110);
      const right = collectSideNeighborhoodStats(base, voiced, e, 1, 0.060, 0.110);
      if (left.count < 2 || right.count < 2) continue;
      const hi = Math.max(left.medMidi, right.medMidi), lo = Math.min(left.medMidi, right.medMidi);
      let peakM = -Infinity, minM = Infinity, minRms = Infinity, minConf = Infinity, overAll = true, underAll = true;
      for (let k = s; k <= e; k++) {
        const m = base[k].midiFloat;
        if (m > peakM) peakM = m; if (m < minM) minM = m;
        if (m <= hi + 1.5) overAll = false; if (m >= lo - 1.5) underAll = false;
        if (base[k].rms !== undefined && base[k].rms! < minRms) minRms = base[k].rms!;
        if (base[k].confidence !== undefined && base[k].confidence! < minConf) minConf = base[k].confidence!;
      }
      if (!overAll && !underAll) continue;
      const refMinRms = Math.min(left.medRms, right.medRms);
      const isTrueSteadyPlateau = durSec >= 0.060 && peakM - minM <= 0.45 && (refMinRms === 0 || minRms >= refMinRms * 0.80) && minConf >= 0.82;
      if (!isTrueSteadyPlateau) {
        for (let k = s; k <= e; k++) voiced[k] = 0;
        if (s > 0 && voiced[s - 1] && (base[s - 1].midiFloat > hi + 0.8 || base[s - 1].midiFloat < lo - 0.8)) voiced[s - 1] = 0;
        if (e + 1 < n && voiced[e + 1] && (base[e + 1].midiFloat > hi + 0.8 || base[e + 1].midiFloat < lo - 0.8)) voiced[e + 1] = 0;
        s = e; break;
      }
    }
  }

  // 2. Pontage continu Hermite/Cubique sur micro-interruptions consonantiques (<= 85 ms, coupure sur > 90 ms de silence réel)
  const bridged: PitchCurvePoint[] = [];
  let idx = 0;
  while (idx < n) {
    if (!voiced[idx]) {
      let gEnd = idx;
      while (gEnd + 1 < n && !voiced[gEnd + 1]) gEnd++;
      const prevPt = bridged.length > 0 && isVoicedPitchPoint(bridged[bridged.length - 1]) ? bridged[bridged.length - 1] : null;
      const nextPt = gEnd + 1 < n && voiced[gEnd + 1] ? base[gEnd + 1] : null;
      const gapSec = prevPt && nextPt ? nextPt.timeSec - prevPt.timeSec : Infinity;
      let maxGapRms = 0, hasRmsMeta = false;
      for (let k = idx; k <= gEnd; k++) if (base[k].rms !== undefined) { hasRmsMeta = true; if (base[k].rms! > maxGapRms) maxGapRms = base[k].rms!; }
      const isConsonantGap = prevPt && nextPt && gapSec > 0 && gapSec <= maxBridgeSec + 0.003 && (gapSec <= 0.055 || !hasRmsMeta || maxGapRms >= noiseFloor * 0.45);
      if (isConsonantGap && prevPt && nextPt) {
        const tailM: number[] = [], headM: number[] = [];
        for (let k = Math.max(0, bridged.length - 4); k < bridged.length; k++) if (isVoicedPitchPoint(bridged[k])) tailM.push(bridged[k].midiFloat);
        for (let k = gEnd + 1; k <= Math.min(n - 1, gEnd + 4) && voiced[k]; k++) headM.push(base[k].midiFloat);
        const m0 = tailM.length ? medianOfNumbers(tailM) : prevPt.midiFloat, m1 = headM.length ? medianOfNumbers(headM) : nextPt.midiFloat;
        const a0 = prevPt.audioTimeSec ?? prevPt.timeSec, a1 = nextPt.audioTimeSec ?? nextPt.timeSec;
        const steps = Math.max(1, Math.round(gapSec / hopSec) - 1);
        for (let b = 1; b <= steps; b++) {
          const u = b / (steps + 1), h = u * u * (3 - 2 * u), m = Math.round((m0 + (m1 - m0) * h) * 100) / 100;
          const t = Math.round((prevPt.timeSec + u * gapSec) * 10000) / 10000, aT = Math.round((a0 + u * (a1 - a0)) * 10000) / 10000;
          bridged.push({ timeSec: t, audioTimeSec: aT, midiFloat: m, midi: m, voiced: true, isBridge: true, confidence: 0.55, rms: Math.max(noiseFloor, maxGapRms) });
        }
      } else {
        for (let k = idx; k <= gEnd; k++) bridged.push(invalidatePitchPoint(base[k]));
      }
      idx = gEnd + 1;
    } else {
      bridged.push({ ...base[idx], audioTimeSec: base[idx].audioTimeSec ?? base[idx].timeSec, voiced: true, midi: base[idx].midiFloat });
      idx++;
    }
  }

  // 3. Lissage perceptif gaussien à phase nulle (~8.5 Hz, sigma = 22 ms, fenêtre ±55 ms, pondéré par clarity * rms)
  const out = [...bridged], halfWinSec = 0.055, twoSigmaSq = 2 * sigma * sigma;
  let c0 = 0;
  while (c0 < out.length) {
    if (!isVoicedPitchPoint(out[c0])) { c0++; continue; }
    let c1 = c0;
    while (c1 + 1 < out.length && isVoicedPitchPoint(out[c1 + 1]) && out[c1 + 1].timeSec - out[c1].timeSec <= 0.090) c1++;
    for (let i = c0; i <= c1; i++) {
      const tI = out[i].timeSec, mI = out[i].midiFloat;
      let sumW = 0, sumWM = 0;
      for (let j = c0; j <= c1; j++) {
        const dt = out[j].timeSec - tI;
        if (dt < -halfWinSec) continue;
        if (dt > halfWinSec) break;
        const pj = out[j], q = pj.isBridge ? 0.04 : Math.max(0.03, (pj.confidence ?? 0.88) * Math.max(0.02, pj.rms ?? 0.18));
        const dm = Math.abs(pj.midiFloat - mI), edgeW = dm > 3.2 ? Math.exp(-Math.pow(dm / 5.2, 2)) : 1.0;
        const w = q * Math.exp(-(dt * dt) / twoSigmaSq) * edgeW;
        sumW += w; sumWM += w * pj.midiFloat;
      }
      if (sumW > 1e-9) {
        const sm = Math.round((sumWM / sumW) * 100) / 100;
        out[i] = { ...out[i], midiFloat: sm, midi: sm };
      }
    }
    c0 = c1 + 1;
  }
  return out;
}
