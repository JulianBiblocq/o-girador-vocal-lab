/**
 * slicerMasterT1Refiner.ts
 * Affinement global de `T1 Maître` par corrélation des impulsions P-Center (`pCenterImpulse`)
 * sur l'ensemble des ancres de temps forts de toutes les phrases du rôle dans le fichier maître.
 */
import type { ToadaArrangementSlot, VocalPatternItem, VocalRole } from '../types/toadaProject.types';
import { computePhoneticPCenterProfile } from '../audio/pCenterPhoneticDetector';
import { computeMeasuresCountFromAnchors, resolveFreshTimeAnchors } from './timeAnchorParser';

export function resolvePatternMeasuresCount(pat: VocalPatternItem | undefined, beatsPerMeasure = 4): number {
  if (!pat) return 0;
  const anchors = resolveFreshTimeAnchors(
    pat.rawLineCode,
    pat.timeAnchors,
    beatsPerMeasure,
    pat.hasAnacrusis === false,
    pat.assignedLyricsText,
    undefined,
    pat.grammarVersion ?? 2
  );
  const isThetic = Boolean(anchors?.length && anchors[0].beat === 1 && anchors[0].measureOffset === 0);
  return computeMeasuresCountFromAnchors(anchors, isThetic ? false : pat.hasAnacrusis !== false, pat.measuresCount ?? 1);
}

export function computeGapMeasuresInSlots(
  slots: ToadaArrangementSlot[] | undefined,
  allPatterns: VocalPatternItem[],
  prevPatId: string | null,
  curPatId: string,
  beatsPerMeasure = 4
): number {
  if (!slots || slots.length === 0) return 0;
  const i1 = prevPatId
    ? slots.findIndex((s) => s.puxadorPatternId === prevPatId || s.coroPatternId === prevPatId)
    : -1;
  const i2 = slots.findIndex(
    (s, idx) => idx > i1 && (s.puxadorPatternId === curPatId || s.coroPatternId === curPatId)
  );
  if (i2 < 0) return 0;
  let gapM = 0;
  for (let k = i1 + 1; k < i2; k++) {
    const pux = slots[k].puxadorPatternId
      ? allPatterns.find((p) => p.id === slots[k].puxadorPatternId)
      : undefined;
    const cor = slots[k].coroPatternId
      ? allPatterns.find((p) => p.id === slots[k].coroPatternId)
      : undefined;
    const fallbackM = Math.max(1, Math.min(8, slots[k].advanceMeasures ?? 1));
    gapM += Math.max(
      resolvePatternMeasuresCount(pux, beatsPerMeasure),
      resolvePatternMeasuresCount(cor, beatsPerMeasure),
      pux || cor ? 1 : fallbackM
    );
  }
  return gapM;
}

export function refineMasterT1ByMultiPhrasePCenter(params: {
  pcm?: Float32Array | null;
  sampleRate: number;
  initialOffsetSec: number;
  patterns: VocalPatternItem[];
  defaultRole: VocalRole;
  bpm: number;
  slots?: ToadaArrangementSlot[];
  beatsPerMeasure?: number;
  minDeltaSec?: number;
  maxDeltaSec?: number;
}): number {
  const {
    pcm,
    sampleRate,
    initialOffsetSec,
    patterns,
    defaultRole,
    bpm,
    slots,
    beatsPerMeasure = 4,
    minDeltaSec = -0.35,
    maxDeltaSec = 0.45,
  } = params;
  if (!pcm || pcm.length === 0 || sampleRate <= 0 || patterns.length === 0) {
    return initialOffsetSec;
  }

  const profile = computePhoneticPCenterProfile(pcm, sampleRate, { hopSec: 0.005 });
  if (profile.count < 8 || profile.peakVowel <= 1e-5) {
    return initialOffsetSec;
  }

  const targetRole = defaultRole === 'coro' ? 'coro' : 'puxador';
  const rolePats = patterns.filter((p) => p.role === targetRole);
  const targetList = rolePats.length > 0 ? rolePats : patterns;
  const beatDur = 60 / (bpm || 88);

  const pulses: Array<{ relSec: number; weight: number }> = [];
  let prevEndMeasures = 0;
  let prevPatId: string | null = null;

  for (const pat of targetList) {
    const gapMeasures = computeGapMeasuresInSlots(slots, patterns, prevPatId, pat.id, beatsPerMeasure);
    const patStartMeasures = prevEndMeasures + gapMeasures;
    const anchors =
      resolveFreshTimeAnchors(
        pat.rawLineCode,
        pat.timeAnchors,
        beatsPerMeasure,
        pat.hasAnacrusis === false,
        pat.assignedLyricsText,
        undefined,
        pat.grammarVersion ?? 2
      ) ?? [];
    const isThetic = Boolean(anchors.length && anchors[0].beat === 1 && anchors[0].measureOffset === 0);
    const hasAna = isThetic ? false : pat.hasAnacrusis !== false;
    const mCount = computeMeasuresCountFromAnchors(anchors, hasAna, pat.measuresCount ?? 1);

    for (const a of anchors) {
      if (a.isRest || a.isInitialRest || a.isSustainedHold || !(a.syllables?.length)) continue;
      const relBeat = (hasAna ? a.measureOffset - 1 : a.measureOffset) * beatsPerMeasure + (a.beat - 1);
      const subdivs = a.syllableSubdivs?.length ? a.syllableSubdivs : [a.hasLeadingRest ? 2 : 0];
      const firstSub = subdivs[0] ?? 0;
      const relSec = (patStartMeasures * beatsPerMeasure + relBeat + firstSub / 4) * beatDur;
      const weight = firstSub === 0 ? (a.beat === 1 ? 2.0 : 1.35) : 0.55;
      pulses.push({ relSec, weight });
    }

    prevEndMeasures = patStartMeasures + mCount;
    prevPatId = pat.id;
  }

  if (pulses.length < 2) {
    return initialOffsetSec;
  }

  const sigma = 0.032;
  const invTwoSigmaSq = 0.5 / (sigma * sigma);
  const winRadiusSec = 0.08;
  let bestT1 = initialOffsetSec;
  let bestScore = -Infinity;

  for (let dt = minDeltaSec; dt <= maxDeltaSec + 1e-6; dt += 0.005) {
    const candT1 = initialOffsetSec + dt;
    if (candT1 < 0) continue;
    let corr = 0;
    for (const pulse of pulses) {
      const targetSec = candT1 + pulse.relSec;
      const f0 = Math.max(0, Math.floor((targetSec - winRadiusSec - profile.originSec) / profile.hopSec));
      const f1 = Math.min(profile.count - 1, Math.ceil((targetSec + winRadiusSec - profile.originSec) / profile.hopSec));
      let localBest = 0;
      for (let f = f0; f <= f1; f++) {
        const tf = profile.originSec + f * profile.hopSec;
        const diff = tf - targetSec;
        const val = profile.pCenterImpulse[f] * Math.exp(-(diff * diff) * invTwoSigmaSq);
        if (val > localBest) localBest = val;
      }
      corr += pulse.weight * localBest;
    }
    const prior = 1 - 0.04 * ((dt / Math.max(0.05, maxDeltaSec)) ** 2);
    const total = corr * prior;
    if (total > bestScore) {
      bestScore = total;
      bestT1 = candT1;
    }
  }

  if (bestScore <= 1e-5) {
    return initialOffsetSec;
  }
  return Math.round(Math.max(0, bestT1) * 100) / 100;
}
