/**
 * syllableVocalDtwAligner.ts
 * Étage 3 : Alignement Forcé Dynamique (DTW Semi-Markov Monotone) guidé par l'impulsion P-Center (`pCenterNorm`)
 * et recalage final `audioStartSec = pCenterSec` excluant 100 % des consonnes (sourdes et voisées `v/d/b/m/n/l/r`).
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import type { PuxadorVocalProfile } from '../types/puxadorVocalProfile.types';
import { getStepTimeWindowSec, findLastTiedStepIndex } from '../utils/tripletBeatHelper';
import { buildAcousticStream5ms, DTW_HOP_SEC } from './vocalAcousticStreamBuilder';
import {
  classifySyllablePhoneticOnset,
  locatePhoneticPCenterWindow,
} from './pCenterPhoneticDetector';
import { isPtBrWeakFinalAtoneSyllable } from '../utils/ptBrSynalephaHelper';
import {
  buildDtwRefTargets,
  isStealingPreviousNucleusTail,
  scoreDtwSegment,
} from './syllableVocalDtwScorer';
import { alignBricksToVocalEventsMonotone } from './syllableEventAttachHelper';

export const MAX_SYLLABLE_DTW_ELASTICITY_SEC = 0.160;

export interface AlignedSyllableWindow {
  rootIndex: number;
  endIndex: number;
  nomStartSec: number;
  nomEndSec: number;
  audioStartSec: number;
  audioEndSec: number;
  hasVoicedIsland: boolean;
  physicalOnsetSec?: number;
  pCenterSec?: number;
}

interface DtwCandidate {
  s: number;
  e: number;
  segCost: number;
  total: number;
  prevIdx: number;
  isApocope?: boolean;
}

export function alignSyllablesWithVocalDtw(params: {
  steps: VocalStepData[];
  pitchCurve: PitchCurvePoint[];
  gridStartSec: number;
  beatDurationSec: number;
  pcm?: Float32Array | null;
  sampleRate?: number;
  referenceMidiNotes?: number[] | null;
  maxElasticitySec?: number;
  t1Sec?: number;
  deltaT0Sec?: number;
  grooveOffsetSec?: number;
  alphaRubato?: number;
  puxadorProfile?: PuxadorVocalProfile | null;
}): AlignedSyllableWindow[] {
  const {
    steps,
    pitchCurve,
    gridStartSec,
    beatDurationSec,
    pcm,
    sampleRate,
    referenceMidiNotes,
    maxElasticitySec = MAX_SYLLABLE_DTW_ELASTICITY_SEC,
    t1Sec,
    deltaT0Sec = 0,
    grooveOffsetSec,
    alphaRubato = 1,
    puxadorProfile,
  } = params;
  const effGroove = grooveOffsetSec ?? deltaT0Sec ?? 0;
  const anchorT1 = t1Sec ?? gridStartSec;
  const mapToAudio = (tg: number) => Math.max(0, anchorT1 + effGroove + alphaRubato * (tg - anchorT1));

  const bricks: Array<{ rootIndex: number; endIndex: number; nomStart: number; nomEnd: number; expStart: number; expEnd: number; isWeakFinal: boolean }> = [];
  let prevSylText = '';
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s.tripletSlot === 'unused' || !s.active || s.isTie || s.note === '───') continue;
    const endIdx = findLastTiedStepIndex(steps, i);
    const win = getStepTimeWindowSec(steps, i, gridStartSec, beatDurationSec);
    const expStart = mapToAudio(win.startSec);
    const expEnd = Math.max(expStart + 0.04, mapToAudio(win.endSec));
    const curSyl = s.syllable || '';
    const prevWasWordEnd = prevSylText === '' || (/\s$/.test(prevSylText) && !prevSylText.trim().endsWith('-'));
    const isWeakFinal = bricks.length > 0 && isPtBrWeakFinalAtoneSyllable(curSyl, prevWasWordEnd);
    bricks.push({ rootIndex: i, endIndex: endIdx, nomStart: win.startSec, nomEnd: win.endSec, expStart, expEnd, isWeakFinal });
    prevSylText = curSyl;
    i = endIdx;
  }
  if (!bricks.length) return [];

  const lastCurveT = pitchCurve.length ? (pitchCurve[pitchCurve.length - 1].audioTimeSec ?? pitchCurve[pitchCurve.length - 1].timeSec) : 0;
  const maxT = Math.max(bricks[bricks.length - 1].expEnd + maxElasticitySec + 0.15, lastCurveT + 0.05);
  const st = buildAcousticStream5ms({ pitchCurve, maxTimeSec: maxT, pcm, sampleRate });

  const eventAttached = alignBricksToVocalEventsMonotone({
    bricks,
    steps,
    pitchCurve,
    pcm,
    sampleRate,
    beatDurationSec,
    pCenterProfile: st.pCenterProfile,
  });
  if (eventAttached && eventAttached.every((w) => w !== null)) {
    return eventAttached as AlignedSyllableWindow[];
  }

  const U = Math.max(3, Math.floor((st.count - 1) / 2));
  const E = Math.max(4, Math.round(maxElasticitySec / 0.010));
  const refs = buildDtwRefTargets(bricks.length, referenceMidiNotes, st);
  const N = bricks.length;

  const candsPerBrick: Array<DtwCandidate[]> = [];
  for (let k = 0; k < N; k++) {
    const b = bricks[k];
    const gs = Math.round(b.expStart / 0.010);
    const ge = Math.max(gs + 2, Math.round(b.expEnd / 0.010));
    const sMin = Math.max(0, gs - E);
    const sMax = Math.min(U - 2, gs + E);
    const maxSpanU = Math.max(ge - gs + E, 18);
    const list: DtwCandidate[] = [];
    for (let s = sMin; s <= sMax; s++) {
      const eMin = s + 2;
      const eMax = Math.min(U, Math.max(eMin + 1, Math.min(s + maxSpanU, ge + E)));
      for (let e = eMin; e <= eMax; e++) {
        let segCost = scoreDtwSegment(st, s * 2, e * 2, b.expStart, b.expEnd, maxElasticitySec, refs[k]);
        if (b.isWeakFinal && isStealingPreviousNucleusTail(st, s * 2)) {
          segCost += 9.5;
        }
        list.push({ s, e, segCost, total: Infinity, prevIdx: -1 });
      }
    }
    if (b.isWeakFinal) {
      for (let s = sMin; s <= Math.min(U, gs + E); s++) {
        list.push({ s, e: s, segCost: 5.6, total: Infinity, prevIdx: -1, isApocope: true });
      }
    }
    if (k === 0) {
      for (const c of list) c.total = c.segCost + 0.24 * st.prefW[c.s * 2];
    } else {
      const prev = candsPerBrick[k - 1];
      const bestByEnd = new Map<number, { idx: number; val: number }>();
      for (let pi = 0; pi < prev.length; pi++) {
        const pe = prev[pi].e;
        const v = prev[pi].total - 0.28 * st.prefW[pe * 2];
        const cur = bestByEnd.get(pe);
        if (!cur || v < cur.val) bestByEnd.set(pe, { idx: pi, val: v });
      }
      const endEntries = Array.from(bestByEnd.entries()).sort((a, b) => a[0] - b[0]);
      for (const c of list) {
        let bestVal = Infinity;
        let bestPi = -1;
        for (let ei = 0; ei < endEntries.length && endEntries[ei][0] <= c.s; ei++) {
          if (endEntries[ei][1].val < bestVal) { bestVal = endEntries[ei][1].val; bestPi = endEntries[ei][1].idx; }
        }
        if (bestPi !== -1) { c.total = bestVal + 0.28 * st.prefW[c.s * 2] + c.segCost; c.prevIdx = bestPi; }
      }
    }
    candsPerBrick.push(list);
  }

  let bestLast = 0;
  let minFinal = Infinity;
  const lastList = candsPerBrick[N - 1];
  for (let i = 0; i < lastList.length; i++) {
    const orphanAfter = 0.30 * (st.prefW[Math.min(st.count, lastList[i].e * 2 + E * 2)] - st.prefW[lastList[i].e * 2]);
    if (lastList[i].total + orphanAfter < minFinal) { minFinal = lastList[i].total + orphanAfter; bestLast = i; }
  }
  const chosen = new Array<{ s: number; e: number; isApocope?: boolean }>(N);
  let curIdx = bestLast;
  for (let k = N - 1; k >= 0; k--) {
    const item = candsPerBrick[k][Math.max(0, curIdx)];
    chosen[k] = { s: item.s, e: item.e, isApocope: item.isApocope };
    curIdx = item.prevIdx;
  }

  let prevEndSec = 0;
  const dtwWindows: AlignedSyllableWindow[] = bricks.map((b, k) => {
    if (chosen[k].isApocope) {
      return {
        rootIndex: b.rootIndex,
        endIndex: b.endIndex,
        nomStartSec: b.nomStart,
        nomEndSec: b.nomEnd,
        audioStartSec: b.expStart,
        audioEndSec: b.expEnd,
        hasVoicedIsland: false,
      };
    }
    let f0 = chosen[k].s * 2;
    let f1 = Math.min(st.count - 1, chosen[k].e * 2);
    const vCount = st.prefVoiced[f1] - st.prefVoiced[f0];
    if (vCount >= 2) {
      while (f0 < f1 && !st.voiced[f0]) f0++;
      while (f1 > f0 + 1 && !st.voiced[f1 - 1]) f1--;
    }

    const rawStart = Math.max(prevEndSec, vCount >= 2 ? f0 * DTW_HOP_SEC : b.expStart);
    const rawEnd = Math.max(rawStart + 0.020, vCount >= 2 ? f1 * DTW_HOP_SEC : b.expEnd);

    let aStart = Math.round(rawStart * 1000) / 1000;
    const aEnd = Math.round(rawEnd * 1000) / 1000;
    let physicalOnsetSec: number | undefined;
    let pCenterSec: number | undefined;

    if (st.pCenterProfile && vCount >= 2) {
      const sylText = steps[b.rootIndex]?.syllable;
      const phonetic = classifySyllablePhoneticOnset(sylText);
      const searchStart = Math.max(prevEndSec, rawStart - 0.025);
      const searchEnd = Math.min(rawEnd - 0.015, rawStart + phonetic.maxConsonantWindowSec + 0.030);

      if (searchEnd > searchStart + 0.010) {
        const loc = locatePhoneticPCenterWindow({
          profile: st.pCenterProfile,
          searchStartSec: searchStart,
          searchEndSec: searchEnd,
          expectedSec: rawStart,
          syllableText: sylText,
          previousVowelEndSec: prevEndSec,
          mode: 'strongest',
          puxadorProfile,
        });
        if (loc.found && rawEnd - loc.pCenterSec >= 0.025) {
          const snappedPCenter = Math.round(Math.max(prevEndSec, loc.pCenterSec) * 1000) / 1000;
          const snappedPhys = Math.round(Math.max(prevEndSec, Math.min(snappedPCenter, loc.physicalOnsetSec)) * 1000) / 1000;
          aStart = snappedPCenter;
          pCenterSec = snappedPCenter;
          physicalOnsetSec = snappedPhys;
        }
      }
    }

    prevEndSec = aEnd + 0.002;
    return {
      rootIndex: b.rootIndex,
      endIndex: b.endIndex,
      nomStartSec: b.nomStart,
      nomEndSec: b.nomEnd,
      audioStartSec: aStart,
      audioEndSec: aEnd,
      hasVoicedIsland: vCount >= 2,
      ...(Number.isFinite(physicalOnsetSec) ? { physicalOnsetSec } : {}),
      ...(Number.isFinite(pCenterSec) ? { pCenterSec } : {}),
    };
  });
  if (!eventAttached) return dtwWindows;
  return dtwWindows.map((dtwWin, k) => {
    const evWin = eventAttached[k];
    if (evWin) return evWin;
    let lo = 0;
    for (let p = k - 1; p >= 0; p--) {
      if (eventAttached[p]?.hasVoicedIsland) { lo = eventAttached[p]!.audioEndSec; break; }
    }
    let hi = Infinity;
    for (let q = k + 1; q < eventAttached.length; q++) {
      if (eventAttached[q]?.hasVoicedIsland) { hi = eventAttached[q]!.audioStartSec; break; }
    }
    const audioStartSec = Math.max(lo, dtwWin.audioStartSec);
    const audioEndSec = Math.min(hi, dtwWin.audioEndSec);
    if (audioEndSec - audioStartSec < 0.025) {
      return { ...dtwWin, audioStartSec: dtwWin.nomStartSec, audioEndSec: dtwWin.nomEndSec, hasVoicedIsland: false };
    }
    return { ...dtwWin, audioStartSec, audioEndSec };
  });
}
