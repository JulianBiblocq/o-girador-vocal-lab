/**
 * syllableElasticWindow.ts
 * Fenêtre d'écoute élastique [-35 ms, +65 ms] centrée sur l'îlot vocal énergétique réel
 * de chaque syllabe dans le strict respect chronologique sans croisement (< 120 lignes).
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import { getStepTimeWindowSec, findLastTiedStepIndex } from '../utils/tripletBeatHelper';
import { isVoicedPitchPoint } from './pitchCurveCleaner';

export const ELASTIC_PRE_SEC = 0.035;
export const ELASTIC_POST_SEC = 0.065;

export interface SyllableAudioWindow {
  rootIndex: number;
  endIndex: number;
  nomStartSec: number;
  nomEndSec: number;
  audioStartSec: number;
  audioEndSec: number;
  hasVoicedIsland: boolean;
}

interface SubIsland {
  startSec: number;
  endSec: number;
  energy: number;
  indices: number[];
}

function splitIntoVocalSubIslands(
  cleanCurve: PitchCurvePoint[],
  weights: number[],
  winMin: number,
  winMax: number,
  nomStart: number,
  nomEnd: number
): SubIsland[] {
  const islands: SubIsland[] = [];
  let cur: number[] = [];

  const flush = () => {
    if (!cur.length) return;
    const s = cleanCurve[cur[0]].timeSec, e = cleanCurve[cur[cur.length - 1]].timeSec;
    const energy = cur.reduce((acc, idx) => acc + Math.max(1e-6, weights[idx] ?? 0.01), 0);
    islands.push({ startSec: s, endSec: Math.max(s + 0.01, e), energy, indices: cur });
    cur = [];
  };

  for (let i = 0; i < cleanCurve.length; i++) {
    const pt = cleanCurve[i];
    if (pt.timeSec < winMin - 1e-4 || pt.timeSec > winMax + 1e-4) continue;
    if (!isVoicedPitchPoint(pt)) { flush(); continue; }
    if (cur.length > 0) {
      const prevIdx = cur[cur.length - 1], prev = cleanCurve[prevIdx];
      const dt = pt.timeSec - prev.timeSec;
      const dp = Math.abs(pt.midiFloat - prev.midiFloat);
      const nearBoundary = Math.abs(pt.timeSec - nomStart) <= 0.025 || Math.abs(pt.timeSec - nomEnd) <= 0.025;
      const rmsDrop = (prev.rms ?? 0.15) > 0.05 && (pt.rms ?? 0.15) < (prev.rms ?? 0.15) * 0.38;
      if (i > prevIdx + 1 || dt > 0.12 || (dp >= 0.85 && nearBoundary) || dp >= 2.2 || rmsDrop) flush();
    }
    cur.push(i);
  }
  flush();
  return islands;
}

export function resolveChronologicalSyllableAudioWindows(
  steps: VocalStepData[],
  cleanCurve: PitchCurvePoint[],
  weights: number[],
  gridStartSec: number,
  beatDurationSec: number
): SyllableAudioWindow[] {
  const rawBricks: Array<{ rootIndex: number; endIndex: number; nomStart: number; nomEnd: number }> = [];
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    if (st.tripletSlot === 'unused' || !st.active || st.isTie || st.note === '───') continue;
    const endIdx = findLastTiedStepIndex(steps, i);
    const { startSec, endSec } = getStepTimeWindowSec(steps, i, gridStartSec, beatDurationSec);
    rawBricks.push({ rootIndex: i, endIndex: endIdx, nomStart: startSec, nomEnd: endSec });
    i = endIdx;
  }

  const results: SyllableAudioWindow[] = [];
  let prevAudioEnd = 0;

  for (let b = 0; b < rawBricks.length; b++) {
    const brk = rawBricks[b], nextBrk = b + 1 < rawBricks.length ? rawBricks[b + 1] : null;
    const winMin = Math.max(0, prevAudioEnd, brk.nomStart - ELASTIC_PRE_SEC);
    const maxNextCap = nextBrk ? Math.max(brk.nomEnd + 0.015, nextBrk.nomEnd - 0.035) : Infinity;
    const winMax = Math.max(winMin + 0.02, Math.min(brk.nomEnd + ELASTIC_POST_SEC, maxNextCap));

    const islands = splitIntoVocalSubIslands(cleanCurve, weights, winMin, winMax, brk.nomStart, brk.nomEnd);
    if (islands.length === 0) {
      const aStart = Math.round(Math.max(prevAudioEnd, brk.nomStart) * 1000) / 1000;
      const aEnd = Math.round(Math.max(aStart + 0.02, brk.nomEnd) * 1000) / 1000;
      results.push({ rootIndex: brk.rootIndex, endIndex: brk.endIndex, nomStartSec: brk.nomStart, nomEndSec: brk.nomEnd, audioStartSec: aStart, audioEndSec: aEnd, hasVoicedIsland: false });
      continue;
    }

    const maxE = Math.max(...islands.map((isl) => isl.energy), 1e-6);
    const hasHealthyNominal = islands.some((isl) => isl.startSec < brk.nomEnd - 0.015 && isl.endSec > brk.nomStart + 0.015 && isl.energy >= 0.35 * maxE);

    let bestIsl = islands[0], bestScore = -1;
    for (const isl of islands) {
      let factor = 1.0;
      if (isl.endSec <= brk.nomStart + 0.008 && islands.length > 1) factor *= 0.08;
      if (isl.startSec >= brk.nomEnd + 0.012 && hasHealthyNominal) factor *= 0.05;
      const overlap = Math.max(0, Math.min(isl.endSec, brk.nomEnd + 0.025) - Math.max(isl.startSec, brk.nomStart - 0.015));
      const score = isl.energy * factor * (1 + Math.min(1, overlap / Math.max(0.04, brk.nomEnd - brk.nomStart)));
      if (score > bestScore) { bestScore = score; bestIsl = isl; }
    }

    const clampedEnd = nextBrk && hasHealthyNominal && bestIsl.startSec < brk.nomEnd - 0.02
      ? Math.min(bestIsl.endSec, nextBrk.nomStart + 0.01)
      : bestIsl.endSec;
    const aStart = Math.round(Math.max(prevAudioEnd, bestIsl.startSec) * 1000) / 1000;
    const aEnd = Math.round(Math.max(aStart + 0.02, clampedEnd) * 1000) / 1000;
    prevAudioEnd = aEnd + 0.002;
    results.push({ rootIndex: brk.rootIndex, endIndex: brk.endIndex, nomStartSec: brk.nomStart, nomEndSec: brk.nomEnd, audioStartSec: aStart, audioEndSec: aEnd, hasVoicedIsland: true });
  }

  return results;
}
