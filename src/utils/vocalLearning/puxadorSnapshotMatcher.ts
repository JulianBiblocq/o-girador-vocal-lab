/**
 * puxadorSnapshotMatcher.ts
 * Appariement entre le cliché automatique initial (`InitialAutoSnapshot`) et les briques validées,
 * plus opérateur d'observation directionnelle amorti par seuil de cohérence (>= 3).
 */
import type { VocalStepData } from '../../types/vocalPack.types';
import {
  PUXADOR_COHERENCE_MIN_OCCURRENCES,
  PUXADOR_EMA_ALPHA,
  type AutoSnapshotStepSummary,
  type DirectionalAxisTracker,
} from '../../types/puxadorVocalProfile.types';

export interface CurrentBrickSummary {
  stepIndex: number;
  subdivisionIndex: number;
  midiNumber: number | null;
  syllable: string;
  sustainStepsCount: number;
}

export interface SnapshotBrickPair {
  snap: AutoSnapshotStepSummary;
  cur: CurrentBrickSummary;
  shift: number;
}

export const clampProfileVal = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const normSyl = (s?: string): string => (s || '').trim().toLowerCase().replace(/[^a-zçáéíóúâêôãõü]/g, '');

export function observeDirectionalAxis(
  tracker: DirectionalAxisTracker,
  currentValue: number,
  rawDelta: number,
  minVal: number,
  maxVal: number
): { nextValue: number; nextTracker: DirectionalAxisTracker; moved: boolean } {
  const dir: -1 | 0 | 1 = rawDelta > 1e-6 ? 1 : rawDelta < -1e-6 ? -1 : 0;
  if (dir === 0) return { nextValue: currentValue, nextTracker: tracker, moved: false };
  const concordantCount = tracker.lastDirection === dir ? tracker.concordantCount + 1 : 1;
  const pendingDeltaSum = tracker.lastDirection === dir ? tracker.pendingDeltaSum + rawDelta : rawDelta;
  const nextTracker: DirectionalAxisTracker = {
    lastDirection: dir,
    concordantCount,
    pendingDeltaSum,
    totalCount: tracker.totalCount + 1,
  };
  if (concordantCount < PUXADOR_COHERENCE_MIN_OCCURRENCES) {
    return { nextValue: currentValue, nextTracker, moved: false };
  }
  const meanDelta = pendingDeltaSum / concordantCount;
  const nextValue = clampProfileVal(currentValue + PUXADOR_EMA_ALPHA * meanDelta, minVal, maxVal);
  return { nextValue, nextTracker, moved: Math.abs(nextValue - currentValue) > 1e-6 };
}

export function collectCurrentBricks(allSteps: VocalStepData[], subdivPerBeat: number): CurrentBrickSummary[] {
  const out: CurrentBrickSummary[] = [];
  for (let i = 0; i < allSteps.length; i++) {
    const st = allSteps[i];
    if (!st || !st.active || st.tripletSlot === 'unused' || st.isTie || st.note === '───') continue;
    let sustain = 0;
    for (let k = i + 1; k < allSteps.length; k++) {
      const nxt = allSteps[k];
      if (nxt?.tripletSlot === 'unused') continue;
      if (nxt?.active && (nxt.isTie || nxt.note === '───')) sustain++;
      else break;
    }
    out.push({
      stepIndex: i,
      subdivisionIndex: i % Math.max(1, subdivPerBeat),
      midiNumber: st.midiNumber,
      syllable: st.syllable || '',
      sustainStepsCount: sustain,
    });
  }
  return out;
}

export function matchSnapshotToCurrent(
  snapSteps: AutoSnapshotStepSummary[],
  curBricks: CurrentBrickSummary[]
): { pairs: SnapshotBrickPair[]; elisionDelta: number } {
  const usedSnap = new Set<number>();
  const usedCur = new Set<number>();
  const pairs: SnapshotBrickPair[] = [];
  let elisionDelta = 0;

  // Passe 1 : détection de fusion d'élision 2 -> 1
  for (let si = 0; si + 1 < snapSteps.length; si++) {
    if (usedSnap.has(si) || usedSnap.has(si + 1)) continue;
    const sA = snapSteps[si];
    const sB = snapSteps[si + 1];
    if (sB.stepIndex - sA.stepIndex > 2) continue;
    const mergedKey = normSyl(sA.syllable) + normSyl(sB.syllable);
    const mergeIdx = curBricks.findIndex((c, ci) => {
      if (usedCur.has(ci)) return false;
      if (c.stepIndex < sA.stepIndex - 1 || c.stepIndex > sB.stepIndex + 1) return false;
      const curKey = normSyl(c.syllable);
      const hasNewApos = c.syllable.includes("'") && !sA.syllable.includes("'") && !sB.syllable.includes("'");
      return hasNewApos || (Boolean(mergedKey) && curKey === mergedKey);
    });
    if (mergeIdx >= 0) {
      usedSnap.add(si);
      usedSnap.add(si + 1);
      usedCur.add(mergeIdx);
      elisionDelta += 1;
    }
  }

  // Passe 2 : appariement 1 : 1 des briques restantes
  for (let si = 0; si < snapSteps.length; si++) {
    if (usedSnap.has(si)) continue;
    const snap = snapSteps[si];
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let ci = 0; ci < curBricks.length; ci++) {
      if (usedCur.has(ci)) continue;
      const cur = curBricks[ci];
      const d = cur.stepIndex - snap.stepIndex;
      const sameSyl = normSyl(cur.syllable) && normSyl(cur.syllable) === normSyl(snap.syllable);
      if (d === 0 || (sameSyl && Math.abs(d) <= 2) || (!sameSyl && Math.abs(d) <= 1)) {
        const score = Math.abs(d) - (sameSyl ? 0.5 : 0);
        if (score < bestDist) {
          bestDist = score;
          bestIdx = ci;
        }
      }
    }
    if (bestIdx >= 0) {
      usedSnap.add(si);
      usedCur.add(bestIdx);
      pairs.push({ snap, cur: curBricks[bestIdx], shift: curBricks[bestIdx].stepIndex - snap.stepIndex });
    }
  }

  // Passe 3 : scission d'élision 1 -> 2
  if (curBricks.length > snapSteps.length && curBricks.some((c, idx) => idx > 0 && normSyl(c.syllable).length <= 2)) {
    const hadElision = snapSteps.some((s) => s.syllable.includes("'"));
    if (hadElision && !curBricks.some((c) => c.syllable.includes("'"))) elisionDelta -= 1;
  }
  return { pairs, elisionDelta };
}
