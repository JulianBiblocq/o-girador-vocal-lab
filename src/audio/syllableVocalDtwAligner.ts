/**
 * syllableVocalDtwAligner.ts
 * Étage 3 : Alignement Forcé Dynamique (DTW Semi-Markov Monotone) guidé par l'impulsion P-Center (`pCenterNorm`)
 * et recalage final `audioStartSec = pCenterSec` excluant 100 % des consonnes (sourdes et voisées `v/d/b/m/n/l/r`).
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import { getStepTimeWindowSec, findLastTiedStepIndex } from '../utils/tripletBeatHelper';
import { buildAcousticStream5ms, DTW_HOP_SEC, type AcousticStream5ms } from './vocalAcousticStreamBuilder';
import {
  classifySyllablePhoneticOnset,
  locatePhoneticPCenterWindow,
} from './pCenterPhoneticDetector';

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

function mod12Dist(a: number, b: number): number {
  const d = Math.abs(a - b) % 12;
  return Math.min(d, 12 - d);
}

function buildRefTargets(brickCount: number, refs: number[] | null | undefined, st: AcousticStream5ms): Array<number | null> {
  const valid = (refs || []).filter((m) => Number.isFinite(m) && m >= 24 && m <= 108);
  if (!valid.length || brickCount === 0) return new Array(brickCount).fill(null);
  const voicedMidis: number[] = [];
  for (let i = 0; i < st.count; i++) if (st.voiced[i]) voicedMidis.push(st.midiFloat[i]);
  voicedMidis.sort((a, b) => a - b);
  const medVoice = voicedMidis.length ? voicedMidis[Math.floor(voicedMidis.length / 2)] : valid[0];
  const sortedRefs = [...valid].sort((a, b) => a - b);
  const medRef = sortedRefs[Math.floor(sortedRefs.length / 2)];
  const octShift = Math.abs(medVoice - medRef) >= 9.5 ? Math.round((medVoice - medRef) / 12) * 12 : 0;
  return Array.from({ length: brickCount }, (_, k) => {
    const idx = valid.length === brickCount ? k : Math.min(valid.length - 1, Math.round((k * (valid.length - 1)) / Math.max(1, brickCount - 1)));
    return valid[idx] + octShift;
  });
}

function scoreSegment(
  st: AcousticStream5ms,
  f0: number,
  f1: number,
  gStart: number,
  gEnd: number,
  maxElSec: number,
  refMidi: number | null
): number {
  const frames = Math.max(1, f1 - f0);
  const vFrames = st.prefVoiced[f1] - st.prefVoiced[f0];
  const wSum = st.prefW[f1] - st.prefW[f0];
  const sSec = f0 * DTW_HOP_SEC;
  const eSec = f1 * DTW_HOP_SEC;
  const dtS = sSec - gStart;
  const dtE = eSec - gEnd;
  const nomDur = Math.max(0.06, gEnd - gStart);
  const dur = eSec - sSec;
  const elasticCost = 0.72 * Math.pow(dtS / maxElSec, 2) + 0.28 * Math.pow(dtE / maxElSec, 2) + 0.25 * Math.pow((dur - nomDur) / Math.max(0.09, nomDur), 2);
  if (vFrames < 3 || wSum < 1e-4) return 6.8 + elasticCost;

  const mu = (st.prefWMidi[f1] - st.prefWMidi[f0]) / wSum;
  const variance = Math.max(0, (st.prefWMidiSq[f1] - st.prefWMidiSq[f0]) / wSum - mu * mu);
  const inner0 = Math.min(f1, f0 + 3);
  const inner1 = Math.max(inner0, f1 - 3);
  const innerValleys = inner1 > inner0 ? st.prefValley[inner1] - st.prefValley[inner0] : 0;
  const hasSplitValley = innerValleys >= 2 && st.prefVoiced[inner0] > st.prefVoiced[f0] && st.prefVoiced[f1] > st.prefVoiced[inner1];
  const valleyPen = hasSplitValley ? 1.8 + innerValleys * 0.22 : 0;
  const unvoicedRatio = (frames - vFrames) / frames;
  const captureReward = -1.95 * Math.min(1.4, wSum / Math.max(3.5, frames * 0.36)) - 0.16 * Math.min(28, wSum);
  const pCenterBonus = -0.58 * (st.pCenterNorm[f0] + (f0 > 0 && st.valley[f0 - 1] ? 0.5 : 0) + Math.min(1.6, st.pitchStep[f0] * 0.55));
  const relBonus = f1 < st.count && st.valley[f1] ? -0.22 : 0;
  const refCost = refMidi != null ? mod12Dist(mu, refMidi) * 0.85 + Math.min(2.4, Math.abs(mu - refMidi) * 0.12) : 0;
  return captureReward + 1.35 * Math.min(8.5, variance) + 1.15 * unvoicedRatio + valleyPen + pCenterBonus + relBonus + refCost + elasticCost;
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
  alphaRubato?: number;
}): AlignedSyllableWindow[] {
  const { steps, pitchCurve, gridStartSec, beatDurationSec, pcm, sampleRate, referenceMidiNotes, maxElasticitySec = MAX_SYLLABLE_DTW_ELASTICITY_SEC, t1Sec, deltaT0Sec = 0, alphaRubato = 1 } = params;
  const mapToAudio = (tg: number) => (t1Sec !== undefined ? Math.max(0, t1Sec + deltaT0Sec + alphaRubato * (tg - t1Sec)) : tg);

  const bricks: Array<{ rootIndex: number; endIndex: number; nomStart: number; nomEnd: number; expStart: number; expEnd: number }> = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s.tripletSlot === 'unused' || !s.active || s.isTie || s.note === '───') continue;
    const endIdx = findLastTiedStepIndex(steps, i);
    const win = getStepTimeWindowSec(steps, i, gridStartSec, beatDurationSec);
    const expStart = mapToAudio(win.startSec);
    const expEnd = Math.max(expStart + 0.04, mapToAudio(win.endSec));
    bricks.push({ rootIndex: i, endIndex: endIdx, nomStart: win.startSec, nomEnd: win.endSec, expStart, expEnd });
    i = endIdx;
  }
  if (!bricks.length) return [];

  const lastCurveT = pitchCurve.length ? (pitchCurve[pitchCurve.length - 1].audioTimeSec ?? pitchCurve[pitchCurve.length - 1].timeSec) : 0;
  const maxT = Math.max(bricks[bricks.length - 1].expEnd + maxElasticitySec + 0.15, lastCurveT + 0.05);
  const st = buildAcousticStream5ms({ pitchCurve, maxTimeSec: maxT, pcm, sampleRate });
  const U = Math.max(3, Math.floor((st.count - 1) / 2));
  const E = Math.max(4, Math.round(maxElasticitySec / 0.010));
  const refs = buildRefTargets(bricks.length, referenceMidiNotes, st);
  const N = bricks.length;

  const candsPerBrick: Array<Array<{ s: number; e: number; segCost: number; total: number; prevIdx: number }>> = [];
  for (let k = 0; k < N; k++) {
    const b = bricks[k];
    const gs = Math.round(b.expStart / 0.010);
    const ge = Math.max(gs + 2, Math.round(b.expEnd / 0.010));
    const sMin = Math.max(0, gs - E);
    const sMax = Math.min(U - 2, gs + E);
    const maxSpanU = Math.max(ge - gs + E, 18);
    const list: Array<{ s: number; e: number; segCost: number; total: number; prevIdx: number }> = [];
    for (let s = sMin; s <= sMax; s++) {
      const eMin = s + 2;
      const eMax = Math.min(U, Math.max(eMin + 1, Math.min(s + maxSpanU, ge + E)));
      for (let e = eMin; e <= eMax; e++) {
        list.push({ s, e, segCost: scoreSegment(st, s * 2, e * 2, b.expStart, b.expEnd, maxElasticitySec, refs[k]), total: Infinity, prevIdx: -1 });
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
  const chosen = new Array<{ s: number; e: number }>(N);
  let curIdx = bestLast;
  for (let k = N - 1; k >= 0; k--) {
    const item = candsPerBrick[k][Math.max(0, curIdx)];
    chosen[k] = { s: item.s, e: item.e };
    curIdx = item.prevIdx;
  }

  let prevEndSec = 0;
  return bricks.map((b, k) => {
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
}
