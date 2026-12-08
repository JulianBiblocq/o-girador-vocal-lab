/**
 * pitchCurveEdgeTrimmer.ts
 * Ébarbage progressif symétrique des queues d'extinction glottique (dérive descendante `-`)
 * et des relâchements de souffle nasal (dérive montante `+`, ex. fin de « ção ») aux bords
 * de chaque îlot voisé (Lot 8a), sans jamais dépasser 110 ms ni 35 % de l'îlot
 * et en garantissant toujours >= 35 ms de cœur vocalique stable.
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import { medianOfNumbers } from './pitchCurvePlateauSmoother';

const MAX_EDGE_TRIM_SEC = 0.125;
const MAX_EDGE_TRIM_FRAMES = 25;
const MAX_ISLAND_TRIM_RATIO = 0.35;
const MIN_PRESERVED_CORE_SEC = 0.035;
const EDGE_LOW_RMS_RATIO = 0.48;
const EDGE_LOW_CONF_THRESH = 0.48;
const EDGE_DRIFT_FROM_CORE_ST = 1.25;
const EDGE_OUTWARD_SLOPE_ST_PER_SEC = 22.0;

function computeStableCoreMedian(
  rawCurve: PitchCurvePoint[],
  idx: number,
  end: number,
  segPeakRms: number
): number {
  const margin = end - idx >= 4 ? 1 : 0;
  const strongSamples: number[] = [];
  const allSamples: number[] = [];

  for (let k = idx + margin; k <= end - margin; k++) {
    const pt = rawCurve[k];
    allSamples.push(pt.midiFloat);
    if (segPeakRms <= 0 || pt.rms === undefined || pt.rms >= segPeakRms * 0.45) {
      strongSamples.push(pt.midiFloat);
    }
  }
  if (strongSamples.length >= 3) {
    return medianOfNumbers(strongSamples);
  }
  return allSamples.length > 0 ? medianOfNumbers(allSamples) : rawCurve[idx].midiFloat;
}

function isExtremeGlottalSpike(
  pt: PitchCurvePoint,
  adjPt: PitchCurvePoint,
  coreMed: number,
  segPeakRms: number
): boolean {
  const dt = Math.abs(adjPt.timeSec - pt.timeSec);
  const jumpAdj = Math.abs(adjPt.midiFloat - pt.midiFloat);
  const jumpCore = Math.abs(coreMed - pt.midiFloat);
  const extremeJump = (dt <= 0.012 && jumpAdj > 4.0) || jumpCore > 5.0;
  if (!extremeJump) return false;
  if (segPeakRms > 0 && pt.rms !== undefined) {
    return pt.rms < segPeakRms * 0.22;
  }
  return jumpAdj > 4.0 || jumpCore > 5.5;
}

function isSymmetricExtinctionEdgeFrame(params: {
  pt: PitchCurvePoint;
  adjPt: PitchCurvePoint;
  adj2Pt: PitchCurvePoint | null;
  coreMed: number;
  segPeakRms: number;
  driftSign: 1 | -1;
}): boolean {
  const { pt, adjPt, adj2Pt, coreMed, segPeakRms, driftSign } = params;
  const hasLowRms =
    segPeakRms > 0 &&
    pt.rms !== undefined &&
    pt.rms < segPeakRms * EDGE_LOW_RMS_RATIO &&
    (adjPt.rms === undefined || pt.rms <= Math.max(adjPt.rms * 1.15, segPeakRms * EDGE_LOW_RMS_RATIO));
  const hasLowConf = pt.confidence !== undefined && pt.confidence < EDGE_LOW_CONF_THRESH;
  if (!hasLowRms && !hasLowConf) return false;

  const devFromCore = (pt.midiFloat - coreMed) * driftSign;
  if (devFromCore < 0.08) return false;

  const dt1 = Math.max(0.002, Math.abs(pt.timeSec - adjPt.timeSec));
  const slope1 = ((pt.midiFloat - adjPt.midiFloat) * driftSign) / dt1;
  let outwardSlope = slope1;
  if (adj2Pt) {
    const dt2 = Math.max(0.004, Math.abs(pt.timeSec - adj2Pt.timeSec));
    const slope2 = ((pt.midiFloat - adj2Pt.midiFloat) * driftSign) / dt2;
    if (slope2 > outwardSlope) outwardSlope = slope2;
  }

  // Protège les plateaux vocaliques stationnaires à forte confiance (ex. finale atone -do après -d-)
  if (pt.confidence !== undefined && pt.confidence >= 0.65 && Math.abs(outwardSlope) < 12.0) {
    return false;
  }

  if (Math.abs(pt.midiFloat - coreMed) > EDGE_DRIFT_FROM_CORE_ST) {
    const veryWeakRms = segPeakRms > 0 && pt.rms !== undefined && pt.rms < segPeakRms * 0.22;
    return hasLowConf || veryWeakRms || outwardSlope >= 4.0;
  }
  return outwardSlope > EDGE_OUTWARD_SLOPE_ST_PER_SEC;
}

/**
 * Détecte une arche de relâchement nasal/souffle en fin d'îlot (ex. « ção » qui monte de +4 ST
 * à RMS < 48 % du pic puis retombe avant de s'éteindre) sans jamais toucher une vraie finale atone
 * stationnaire à forte confiance (ex. « -do » après consonne voisée « -d- »).
 */
function findCollapsedArchTailCutIndex(params: {
  rawCurve: PitchCurvePoint[];
  start: number;
  end: number;
  coreMed: number;
  segPeakRms: number;
  maxSideFrames: number;
  maxTotalTrim: number;
  minCoreFrames: number;
}): number | null {
  const { rawCurve, start, end, coreMed, segPeakRms, maxSideFrames, maxTotalTrim, minCoreFrames } = params;
  const maxAllowedCut = Math.min(maxSideFrames, maxTotalTrim, Math.max(0, end - start - minCoreFrames));
  if (maxAllowedCut < 3) return null;

  const scanFloor = end - maxAllowedCut;
  let weakSpanStart = end + 1;
  let flatHighConfStreak = 0;
  let maxFlatHighConfStreak = 0;
  let maxRmsSeenOuter = 0;
  let hasEnergyRebound = false;

  for (let k = end; k > scanFloor; k--) {
    const pt = rawCurve[k];
    const prev = rawCurve[k - 1];
    const lowRms = segPeakRms > 0 && pt.rms !== undefined && pt.rms < segPeakRms * EDGE_LOW_RMS_RATIO;
    const lowConf = pt.confidence !== undefined && pt.confidence < EDGE_LOW_CONF_THRESH;
    if (!lowRms && !lowConf) break;

    if (pt.rms !== undefined) {
      if (pt.rms > maxRmsSeenOuter) {
        maxRmsSeenOuter = pt.rms;
      } else if (maxRmsSeenOuter > 0 && pt.rms < maxRmsSeenOuter * 0.62) {
        // Un creux d'énergie suivi d'un rebond > 1.6x vers la fin signe une nouvelle syllabe (ex. -d- -> -do)
        hasEnergyRebound = true;
      }
    }

    const dt = Math.max(0.002, Math.abs(pt.timeSec - prev.timeSec));
    const localSlope = Math.abs(pt.midiFloat - prev.midiFloat) / dt;
    if (pt.confidence !== undefined && pt.confidence >= 0.65 && localSlope < 10.0) {
      flatHighConfStreak++;
      if (flatHighConfStreak > maxFlatHighConfStreak) {
        maxFlatHighConfStreak = flatHighConfStreak;
      }
    } else {
      flatHighConfStreak = 0;
    }
    weakSpanStart = k;
  }

  // Protège toute syllabe atone réarticulée (rebond d'énergie ou palier >= 15 ms à forte confiance)
  if (weakSpanStart > end - 2 || hasEnergyRebound || maxFlatHighConfStreak >= 3) return null;

  let maxDev = 0;
  let maxSlope = 0;
  let peakIdx = -1;
  for (let k = weakSpanStart; k <= end; k++) {
    const dev = Math.abs(rawCurve[k].midiFloat - coreMed);
    if (dev > maxDev) {
      maxDev = dev;
      peakIdx = k;
    }
    if (k > weakSpanStart) {
      const dt = Math.max(0.002, rawCurve[k].timeSec - rawCurve[k - 1].timeSec);
      const sl = Math.abs(rawCurve[k].midiFloat - rawCurve[k - 1].midiFloat) / dt;
      if (sl > maxSlope) maxSlope = sl;
    }
  }

  if (maxDev <= EDGE_DRIFT_FROM_CORE_ST || maxSlope <= EDGE_OUTWARD_SLOPE_ST_PER_SEC || peakIdx < weakSpanStart) {
    return null;
  }

  // Remonte depuis le sommet de l'arche jusqu'à la base où la hauteur quitte le cœur vocalique
  const archSign: 1 | -1 = rawCurve[peakIdx].midiFloat >= coreMed ? 1 : -1;
  let cutIdx = peakIdx;
  for (let k = peakIdx; k >= weakSpanStart; k--) {
    const devSigned = (rawCurve[k].midiFloat - coreMed) * archSign;
    const prev = k > start ? rawCurve[k - 1] : null;
    const dt = prev ? Math.max(0.002, rawCurve[k].timeSec - prev.timeSec) : 0.005;
    const slopeIn = prev ? ((rawCurve[k].midiFloat - prev.midiFloat) * archSign) / dt : 0;
    if (devSigned > 0.35 || slopeIn > EDGE_OUTWARD_SLOPE_ST_PER_SEC) {
      cutIdx = k;
    } else {
      break;
    }
  }
  return cutIdx;
}

/**
 * Ébarbe progressivement la tête et la queue d'un îlot voisé `[idx .. end]` sur les trames
 * d'extinction glottique ou de relâchement nasal, et renvoie les bornes nettoyées `[start, end]`.
 */
export function trimSymmetricExtinctionEdges(
  rawCurve: PitchCurvePoint[],
  voiced: Uint8Array,
  idx: number,
  end: number,
  hopSec: number
): { start: number; end: number } {
  let segPeakRms = 0;
  for (let k = idx; k <= end; k++) {
    const r = rawCurve[k].rms ?? 0;
    if (r > segPeakRms) segPeakRms = r;
  }
  const coreMed = computeStableCoreMedian(rawCurve, idx, end, segPeakRms);
  const totalFrames = end - idx + 1;
  const maxSideFrames = Math.min(
    MAX_EDGE_TRIM_FRAMES,
    Math.max(2, Math.round(MAX_EDGE_TRIM_SEC / Math.max(0.002, hopSec)))
  );
  const maxTotalTrim = Math.floor(totalFrames * MAX_ISLAND_TRIM_RATIO);
  const minCoreFrames = Math.max(3, Math.ceil(MIN_PRESERVED_CORE_SEC / Math.max(0.002, hopSec)));

  let s = idx;
  let e = end;
  let totalTrimmed = 0;

  // 0. Ébarbage d'une éventuelle arche de relâchement nasal/souffle retombant en fin d'îlot
  const archCutIdx = findCollapsedArchTailCutIndex({
    rawCurve,
    start: s,
    end: e,
    coreMed,
    segPeakRms,
    maxSideFrames,
    maxTotalTrim,
    minCoreFrames,
  });
  if (archCutIdx !== null && archCutIdx > s) {
    for (let k = archCutIdx; k <= e; k++) {
      voiced[k] = 0;
    }
    totalTrimmed += e - archCutIdx + 1;
    e = archCutIdx - 1;
  }

  // 1. Ébarbage de la queue de fin d'îlot (prioritaire : relâchement nasal `+` ou extinction glottique `-`)
  const tailDriftSign: 1 | -1 = rawCurve[e].midiFloat >= coreMed ? 1 : -1;
  for (let t = 0; t < maxSideFrames && e > s; t++) {
    const extreme = t < 2 && isExtremeGlottalSpike(rawCurve[e], rawCurve[e - 1], coreMed, segPeakRms);
    const canProgressive = totalTrimmed < maxTotalTrim && (e - s) >= minCoreFrames;
    const progressive = canProgressive && isSymmetricExtinctionEdgeFrame({
      pt: rawCurve[e],
      adjPt: rawCurve[e - 1],
      adj2Pt: e - 2 >= s ? rawCurve[e - 2] : null,
      coreMed,
      segPeakRms,
      driftSign: tailDriftSign,
    });
    if (extreme || progressive) {
      voiced[e] = 0;
      e--;
      totalTrimmed++;
    } else {
      break;
    }
  }

  // 2. Ébarbage de la tête de début d'îlot (mêmes garde-fous symétriques)
  const headDriftSign: 1 | -1 = rawCurve[s].midiFloat >= coreMed ? 1 : -1;
  for (let h = 0; h < maxSideFrames && s < e; h++) {
    const extreme = h < 2 && isExtremeGlottalSpike(rawCurve[s], rawCurve[s + 1], coreMed, segPeakRms);
    const canProgressive = totalTrimmed < maxTotalTrim && (e - s) >= minCoreFrames;
    const progressive = canProgressive && isSymmetricExtinctionEdgeFrame({
      pt: rawCurve[s],
      adjPt: rawCurve[s + 1],
      adj2Pt: s + 2 <= e ? rawCurve[s + 2] : null,
      coreMed,
      segPeakRms,
      driftSign: headDriftSign,
    });
    if (extreme || progressive) {
      voiced[s] = 0;
      s++;
      totalTrimmed++;
    } else {
      break;
    }
  }

  return { start: s, end: e };
}
