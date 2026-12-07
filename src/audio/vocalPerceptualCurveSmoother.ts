/**
 * vocalPerceptualCurveSmoother.ts
 * Lissage visuel léger réservé EXCLUSIVEMENT au tracé Canvas du Piano Roll (`pianoRollCurveDrawer.ts`).
 * Démontage R6 (Lot 1) :
 * - Aucun pontage `isBridge` sur les trous > 15 ms (interdiction absolue des falaises synthétiques de 85 ms sur consonnes).
 * - Pontage visuel <= 15 ms autorisé uniquement sur micro-lacune de même hauteur (|Δm| <= 1.5 ST).
 * - Lissage gaussien visuel léger (sigma <= 8 ms) strictement borné à l'intérieur de chaque îlot voisé continu.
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
    if (dt > 0.001 && dt < 0.15) {
      diffs.push(dt);
    }
  }
  return diffs.length ? medianOfNumbers(diffs) : 0.005;
}

export function smoothPerceptualPitchCurve(
  rawCurve: PitchCurvePoint[],
  options: PerceptualSmoothOptions = {}
): PitchCurvePoint[] {
  if (!rawCurve || rawCurve.length < 2) {
    return rawCurve || [];
  }
  const noiseFloor = options.noiseFloor ?? 0.0018;
  const maxAccSec = Math.min(0.055, options.maxAccidentSec ?? 0.050);
  const maxBridgeSec = Math.min(0.015, options.maxBridgeGapSec ?? 0.015);
  const sigma = Math.min(0.008, Math.max(0.002, options.gaussianSigmaSec ?? 0.008));

  const base = cleanPitchCurve(rawCurve, { noiseFloor });
  const hopSec = estimateHopSec(base);
  const n = base.length;
  const voiced = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    voiced[i] = isVoicedPitchPoint(base[i]) ? 1 : 0;
  }

  // 1. Coupure des creux consonantiques résiduels (ex. courbes synthétiques brutes non issues de Viterbi)
  const maxAccFrames = Math.max(3, Math.ceil(maxAccSec / hopSec) + 1);
  for (let s = 0; s < n; s++) {
    if (!voiced[s]) {
      continue;
    }
    for (let e = Math.min(n - 1, s + maxAccFrames); e >= s; e--) {
      const durSec = (base[e].timeSec - base[s].timeSec) + hopSec;
      if (durSec > maxAccSec + 0.003) {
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
      const left = collectSideNeighborhoodStats(base, voiced, s, -1, 0.055, 0.100);
      const right = collectSideNeighborhoodStats(base, voiced, e, 1, 0.055, 0.100);
      if (left.count < 2 || right.count < 2) {
        continue;
      }
      const hi = Math.max(left.medMidi, right.medMidi);
      const lo = Math.min(left.medMidi, right.medMidi);
      let overAll = true;
      let underAll = true;
      let minRms = Infinity;
      let minConf = Infinity;
      for (let k = s; k <= e; k++) {
        const m = base[k].midiFloat;
        if (m <= hi + 1.5) overAll = false;
        if (m >= lo - 1.5) underAll = false;
        if (base[k].rms !== undefined && base[k].rms! < minRms) minRms = base[k].rms!;
        if (base[k].confidence !== undefined && base[k].confidence! < minConf) minConf = base[k].confidence!;
      }
      if (!overAll && !underAll) {
        continue;
      }
      const refMinRms = Math.min(left.medRms, right.medRms);
      const lowEnergyOrConf = refMinRms === 0 || minRms < refMinRms * 0.75 || minConf < 0.80;
      if (lowEnergyOrConf) {
        for (let k = s; k <= e; k++) {
          voiced[k] = 0;
        }
        s = e;
        break;
      }
    }
  }

  // 2. Pontage visuel strictement limité aux micro-trous <= 15 ms sur un même palier (|Δm| <= 1.5 ST)
  const bridged: PitchCurvePoint[] = [];
  let idx = 0;
  while (idx < n) {
    if (!voiced[idx]) {
      let gEnd = idx;
      while (gEnd + 1 < n && !voiced[gEnd + 1]) {
        gEnd++;
      }
      const prevPt = bridged.length > 0 && isVoicedPitchPoint(bridged[bridged.length - 1])
        ? bridged[bridged.length - 1]
        : null;
      const nextPt = gEnd + 1 < n && voiced[gEnd + 1] ? base[gEnd + 1] : null;
      const gapSec = prevPt && nextPt ? nextPt.timeSec - prevPt.timeSec : Infinity;
      const pitchDiff = prevPt && nextPt ? Math.abs(nextPt.midiFloat - prevPt.midiFloat) : Infinity;

      if (prevPt && nextPt && gapSec > 0 && gapSec <= maxBridgeSec + 1e-6 && pitchDiff <= 1.5) {
        const m0 = prevPt.midiFloat;
        const m1 = nextPt.midiFloat;
        const a0 = prevPt.audioTimeSec ?? prevPt.timeSec;
        const a1 = nextPt.audioTimeSec ?? nextPt.timeSec;
        const countMissing = gEnd - idx + 1;
        for (let b = 0; b < countMissing; b++) {
          const srcPt = base[idx + b];
          const u = (b + 1) / (countMissing + 1);
          const m = Math.round((m0 + (m1 - m0) * u) * 100) / 100;
          const aT = Math.round((a0 + u * (a1 - a0)) * 10000) / 10000;
          bridged.push({
            timeSec: srcPt.timeSec,
            audioTimeSec: aT,
            midiFloat: m,
            midi: m,
            voiced: true,
            isBridge: true,
            confidence: 0.65,
            rms: srcPt.rms ?? prevPt.rms,
          });
        }
      } else {
        for (let k = idx; k <= gEnd; k++) {
          bridged.push(invalidatePitchPoint(base[k]));
        }
      }
      idx = gEnd + 1;
    } else {
      bridged.push({
        ...base[idx],
        audioTimeSec: base[idx].audioTimeSec ?? base[idx].timeSec,
        voiced: true,
        isBridge: false,
        midi: base[idx].midiFloat,
      });
      idx++;
    }
  }

  // 3. Lissage gaussien visuel léger (sigma <= 8 ms) strictement borné à chaque îlot voisé continu
  const out = [...bridged];
  const halfWinSec = sigma * 3.0;
  const twoSigmaSq = 2 * sigma * sigma;
  const maxIslandStepSec = Math.max(0.016, hopSec * 2.2);
  let c0 = 0;

  while (c0 < out.length) {
    if (!isVoicedPitchPoint(out[c0])) {
      c0++;
      continue;
    }
    let c1 = c0;
    while (
      c1 + 1 < out.length
      && isVoicedPitchPoint(out[c1 + 1])
      && out[c1 + 1].timeSec - out[c1].timeSec <= maxIslandStepSec
    ) {
      c1++;
    }

    for (let i = c0; i <= c1; i++) {
      const tI = out[i].timeSec;
      const mI = out[i].midiFloat;
      let sumW = 0;
      let sumWM = 0;
      for (let j = c0; j <= c1; j++) {
        const dt = out[j].timeSec - tI;
        if (dt < -halfWinSec) continue;
        if (dt > halfWinSec) break;
        const pj = out[j];
        const q = pj.isBridge
          ? 0.25
          : Math.max(0.04, (pj.confidence ?? 0.90) * Math.max(0.02, pj.rms ?? 0.18));
        const dm = Math.abs(pj.midiFloat - mI);
        const edgeW = dm > 2.5 ? Math.exp(-Math.pow(dm / 3.5, 2)) : 1.0;
        const w = q * Math.exp(-(dt * dt) / twoSigmaSq) * edgeW;
        sumW += w;
        sumWM += w * pj.midiFloat;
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
