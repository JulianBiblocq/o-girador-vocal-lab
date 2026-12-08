/**
 * vibratoExtremaHelper.ts
 * Utilitaires d'extraction d'extrema alternés (crêtes / creux), d'évaluation d'enveloppes
 * et de délimitation anti-débordement pour le démodulateur de vibrato (Lot 4 & Lot 8a).
 */

export const VIBRATO_MIN_HALF_PERIOD_SEC = 0.052;
export const VIBRATO_MAX_HALF_PERIOD_SEC = 0.135;
export const VIBRATO_MIN_EXCURSION_ST = 0.22;
export const VIBRATO_MAX_EXCURSION_ST = 2.10;
export const VIBRATO_MAX_MELODIC_STEP_ST = 1.35;

export interface ExtremumPoint {
  idx: number;
  t: number;
  val: number;
  kind: 'crest' | 'trough';
}

export function medianHopSec(timesSec: number[]): number {
  const diffs: number[] = [];
  for (let i = 1; i < timesSec.length; i++) {
    const dt = timesSec[i] - timesSec[i - 1];
    if (dt > 0.0005 && dt < 0.1) diffs.push(dt);
  }
  if (!diffs.length) return 0.01;
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)];
}

export function smoothZeroPhaseForExtrema(midiRaw: number[], hopSec: number): number[] {
  const n = midiRaw.length;
  const out = new Array<number>(n);
  if (hopSec <= 0.006 && n >= 5) {
    const w = [0.10, 0.22, 0.36, 0.22, 0.10];
    for (let i = 0; i < n; i++) {
      let acc = 0;
      for (let k = -2; k <= 2; k++) {
        acc += w[k + 2] * midiRaw[Math.max(0, Math.min(n - 1, i + k))];
      }
      out[i] = acc;
    }
    return out;
  }
  for (let i = 0; i < n; i++) {
    out[i] = 0.25 * midiRaw[Math.max(0, i - 1)] + 0.50 * midiRaw[i] + 0.25 * midiRaw[Math.min(n - 1, i + 1)];
  }
  return out;
}

export function detectCollapsedTailMask(timesSec: number[], energies?: number[]): Uint8Array {
  const n = timesSec.length;
  const mask = new Uint8Array(n);
  if (!energies || energies.length !== n || n < 5) return mask;
  const runDur = timesSec[n - 1] - timesSec[0];
  if (runDur < 0.220) return mask;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    if (energies[i] > peak) peak = energies[i];
  }
  if (peak <= 0) return mask;
  const tailCutoffSec = timesSec[0] + 0.75 * runDur;
  const energyFloor = 0.25 * peak;
  for (let i = 0; i < n; i++) {
    if (timesSec[i] > tailCutoffSec && energies[i] < energyFloor) mask[i] = 1;
  }
  return mask;
}

export function extractRawInteriorExtrema(
  timesSec: number[],
  midiRaw: number[],
  smoothed: number[],
  tailCollapsed: Uint8Array
): ExtremumPoint[] {
  const n = smoothed.length;
  const extrema: ExtremumPoint[] = [];
  let i = 1;
  while (i < n - 1) {
    let j = i;
    while (j + 1 < n - 1 && Math.abs(smoothed[j + 1] - smoothed[i]) <= 1e-6) j++;
    const left = smoothed[i - 1];
    const cur = smoothed[i];
    const right = smoothed[j + 1];
    const mid = Math.floor((i + j) * 0.5);
    if (!tailCollapsed[mid]) {
      if (cur > left && cur > right) {
        const val = Math.max(midiRaw[Math.max(0, mid - 1)], midiRaw[mid], midiRaw[Math.min(n - 1, mid + 1)]);
        extrema.push({ idx: mid, t: timesSec[mid], val, kind: 'crest' });
      } else if (cur < left && cur < right) {
        const val = Math.min(midiRaw[Math.max(0, mid - 1)], midiRaw[mid], midiRaw[Math.min(n - 1, mid + 1)]);
        extrema.push({ idx: mid, t: timesSec[mid], val, kind: 'trough' });
      }
    }
    i = j + 1;
  }
  return extrema;
}

function mergeSameKindExtrema(points: ExtremumPoint[]): ExtremumPoint[] {
  const out: ExtremumPoint[] = [];
  for (const pt of points) {
    const prev = out[out.length - 1];
    if (!prev || prev.kind !== pt.kind) {
      out.push(pt);
    } else if ((pt.kind === 'crest' && pt.val > prev.val) || (pt.kind === 'trough' && pt.val < prev.val)) {
      out[out.length - 1] = pt;
    }
  }
  return out;
}

export function pruneNoiseAlternations(points: ExtremumPoint[]): ExtremumPoint[] {
  let cur = mergeSameKindExtrema(points);
  let changed = true;
  while (changed && cur.length >= 3) {
    changed = false;
    const filtered: ExtremumPoint[] = [cur[0]];
    for (let i = 1; i < cur.length; i++) {
      const prev = filtered[filtered.length - 1];
      const pt = cur[i];
      if (Math.abs(pt.val - prev.val) < VIBRATO_MIN_EXCURSION_ST || pt.t - prev.t < 0.042) {
        changed = true;
        continue;
      }
      filtered.push(pt);
    }
    cur = mergeSameKindExtrema(filtered);
  }
  return cur;
}

export function evalLinearEnvelope(points: ExtremumPoint[], tSec: number): number {
  if (tSec <= points[0].t) return points[0].val;
  const last = points[points.length - 1];
  if (tSec >= last.t) return last.val;
  for (let i = 1; i < points.length; i++) {
    if (tSec <= points[i].t) {
      const p0 = points[i - 1];
      const p1 = points[i];
      const span = p1.t - p0.t;
      if (span <= 1e-6) return 0.5 * (p0.val + p1.val);
      return p0.val + ((tSec - p0.t) / span) * (p1.val - p0.val);
    }
  }
  return last.val;
}

/**
 * Étend la zone vibrée vers une extrémité (`dir = -1` gauche, `+1` droite) en s'arrêtant
 * immédiatement devant toute marche mélodique non-oscillante ou sortie hors bande vibratoire.
 */
export function resolveVibratoBoundarySec(params: {
  timesSec: number[];
  midiRaw: number[];
  tailCollapsed: Uint8Array;
  anchorExt: ExtremumPoint;
  dir: -1 | 1;
  avgHalfPeriod: number;
  lowBound: number;
  highBound: number;
}): number {
  const { timesSec, midiRaw, tailCollapsed, anchorExt, dir, avgHalfPeriod, lowBound, highBound } = params;
  const n = timesSec.length;
  const edgeIdx = dir === -1 ? 0 : n - 1;
  const edgeT = timesSec[edgeIdx];
  const centerBand = 0.5 * (lowBound + highBound);
  const distToEdge = Math.abs(edgeT - anchorExt.t);
  let fullEdgeOk = distToEdge <= 1.15 * avgHalfPeriod;

  const isOutOfBand = (idx: number): boolean => {
    if (tailCollapsed[idx]) return false;
    const v = midiRaw[idx];
    return v < lowBound - 0.20 || v > highBound + 0.20 || Math.abs(v - centerBand) > VIBRATO_MAX_MELODIC_STEP_ST;
  };

  if (fullEdgeOk) {
    for (let i = anchorExt.idx; i >= 0 && i < n; i += dir) {
      if (isOutOfBand(i)) {
        fullEdgeOk = false;
        break;
      }
    }
  }
  if (fullEdgeOk) return edgeT;

  let limitT = anchorExt.t;
  for (let i = anchorExt.idx; i >= 0 && i < n; i += dir) {
    if (Math.abs(timesSec[i] - anchorExt.t) > 1.15 * avgHalfPeriod) break;
    if (isOutOfBand(i)) {
      const safeIdx = Math.max(0, Math.min(n - 1, i - dir));
      limitT = timesSec[safeIdx];
      break;
    }
    limitT = dir === -1 ? Math.min(limitT, timesSec[i]) : Math.max(limitT, timesSec[i]);
  }
  return limitT;
}
