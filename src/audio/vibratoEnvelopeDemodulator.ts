/**
 * vibratoEnvelopeDemodulator.ts
 * Démodulation d'enveloppe vibratoire par extrema alternés (crêtes / creux) pour le Lot 4 :
 * neutralise le biais arcsinus en U et les cycles fractionnaires d'un vibrato vocal humain
 * (`4.0..8.5 Hz`, `0.22..3.20 ST`) sans altérer les glissandos ou scoops monotones.
 */

export const VIBRATO_MIN_HALF_PERIOD_SEC = 0.052;
export const VIBRATO_MAX_HALF_PERIOD_SEC = 0.135;
export const VIBRATO_MIN_EXCURSION_ST = 0.22;
export const VIBRATO_MAX_EXCURSION_ST = 3.20;

export interface VibratoDemodulationResult {
  demodulated: number[];
  hasVibrato: boolean;
  vibratoAmplitudeSt: number;
  halfPeriodSec: number;
}

interface ExtremumPoint {
  idx: number;
  t: number;
  val: number;
  kind: 'crest' | 'trough';
}

function medianHopSec(timesSec: number[]): number {
  const diffs: number[] = [];
  for (let i = 1; i < timesSec.length; i++) {
    const dt = timesSec[i] - timesSec[i - 1];
    if (dt > 0.0005 && dt < 0.1) diffs.push(dt);
  }
  if (!diffs.length) return 0.01;
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)];
}

function smoothZeroPhaseForExtrema(midiRaw: number[], hopSec: number): number[] {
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

function detectCollapsedTailMask(timesSec: number[], energies?: number[]): Uint8Array {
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

function extractRawInteriorExtrema(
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

function pruneNoiseAlternations(points: ExtremumPoint[]): ExtremumPoint[] {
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

function evalLinearEnvelope(points: ExtremumPoint[], tSec: number): number {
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

/** Étend la zone vibrée vers une extrémité (dir = -1 gauche, +1 droite) sans absorber un scoop externe. */
function resolveVibratoBoundarySec(params: {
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
  const distToEdge = Math.abs(edgeT - anchorExt.t);
  let fullEdgeOk = distToEdge <= 1.15 * avgHalfPeriod;

  if (fullEdgeOk) {
    for (let i = anchorExt.idx; i >= 0 && i < n; i += dir) {
      if (!tailCollapsed[i] && (midiRaw[i] < lowBound - 0.20 || midiRaw[i] > highBound + 0.20)) {
        fullEdgeOk = false;
        break;
      }
    }
  }
  if (fullEdgeOk) return edgeT;

  let limitT = dir === -1
    ? Math.max(edgeT, anchorExt.t - 0.50 * avgHalfPeriod)
    : Math.min(edgeT, anchorExt.t + 0.50 * avgHalfPeriod);
  for (let i = anchorExt.idx; i >= 0 && i < n; i += dir) {
    if (Math.abs(timesSec[i] - anchorExt.t) > 1.15 * avgHalfPeriod) break;
    if (!tailCollapsed[i] && (midiRaw[i] < lowBound - 0.20 || midiRaw[i] > highBound + 0.20)) {
      const safeIdx = Math.max(0, Math.min(n - 1, i - dir));
      limitT = timesSec[safeIdx];
      break;
    }
    limitT = dir === -1 ? Math.min(limitT, timesSec[i]) : Math.max(limitT, timesSec[i]);
  }
  return limitT;
}

/**
 * Démodule la composante vibratoire d'un contour MIDI continu en calculant le squelette tonal
 * `m_bar(t) = 0.5 * (U(t) + L(t))` entre enveloppe des crêtes `U(t)` et enveloppe des creux `L(t)`.
 */
export function demodulateVibratoContour(
  timesSec: number[],
  midiRaw: number[],
  energies?: number[]
): VibratoDemodulationResult {
  const n = timesSec.length;
  if (n < 5 || midiRaw.length !== n) {
    return { demodulated: midiRaw.slice(), hasVibrato: false, vibratoAmplitudeSt: 0, halfPeriodSec: 0 };
  }
  const hopSec = medianHopSec(timesSec);
  const smoothed = smoothZeroPhaseForExtrema(midiRaw, hopSec);
  const tailCollapsed = detectCollapsedTailMask(timesSec, energies);
  const cleaned = pruneNoiseAlternations(extractRawInteriorExtrema(timesSec, midiRaw, smoothed, tailCollapsed));
  if (cleaned.length < 2) {
    return { demodulated: midiRaw.slice(), hasVibrato: false, vibratoAmplitudeSt: 0, halfPeriodSec: 0 };
  }

  const validIndices = new Set<number>();
  const halfPeriods: number[] = [];
  const excursions: number[] = [];
  for (let k = 1; k < cleaned.length; k++) {
    const a = cleaned[k - 1];
    const b = cleaned[k];
    if (a.kind === b.kind) continue;
    const dt = b.t - a.t;
    const dv = Math.abs(b.val - a.val);
    if (
      dt >= VIBRATO_MIN_HALF_PERIOD_SEC &&
      dt <= VIBRATO_MAX_HALF_PERIOD_SEC &&
      dv >= VIBRATO_MIN_EXCURSION_ST &&
      dv <= VIBRATO_MAX_EXCURSION_ST
    ) {
      validIndices.add(k - 1);
      validIndices.add(k);
      halfPeriods.push(dt);
      excursions.push(dv);
    }
  }
  if (halfPeriods.length === 0) {
    return { demodulated: midiRaw.slice(), hasVibrato: false, vibratoAmplitudeSt: 0, halfPeriodSec: 0 };
  }

  const validExtrema = cleaned.filter((_, k) => validIndices.has(k));
  const crests = validExtrema.filter((pt) => pt.kind === 'crest');
  const troughs = validExtrema.filter((pt) => pt.kind === 'trough');
  if (crests.length === 0 || troughs.length === 0) {
    return { demodulated: midiRaw.slice(), hasVibrato: false, vibratoAmplitudeSt: 0, halfPeriodSec: 0 };
  }

  const avgHalfPeriod = halfPeriods.reduce((acc, v) => acc + v, 0) / halfPeriods.length;
  const avgAmp = 0.5 * (excursions.reduce((acc, v) => acc + v, 0) / excursions.length);
  const firstExt = validExtrema[0];
  const lastExt = validExtrema[validExtrema.length - 1];

  const vibStartSec = resolveVibratoBoundarySec({
    timesSec,
    midiRaw,
    tailCollapsed,
    anchorExt: firstExt,
    dir: -1,
    avgHalfPeriod,
    lowBound: evalLinearEnvelope(troughs, firstExt.t),
    highBound: evalLinearEnvelope(crests, firstExt.t),
  });
  const vibEndSec = resolveVibratoBoundarySec({
    timesSec,
    midiRaw,
    tailCollapsed,
    anchorExt: lastExt,
    dir: 1,
    avgHalfPeriod,
    lowBound: evalLinearEnvelope(troughs, lastExt.t),
    highBound: evalLinearEnvelope(crests, lastExt.t),
  });

  const blendWidthSec = 0.020;
  const demodulated = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const t = timesSec[i];
    if (t >= vibStartSec && t <= vibEndSec) {
      const skeleton = 0.5 * (evalLinearEnvelope(crests, t) + evalLinearEnvelope(troughs, t));
      let alpha = 1;
      if (vibStartSec > timesSec[0] && t < vibStartSec + blendWidthSec) {
        alpha = 0.5 * (1 - Math.cos((Math.PI * (t - vibStartSec)) / blendWidthSec));
      } else if (vibEndSec < timesSec[n - 1] && t > vibEndSec - blendWidthSec) {
        alpha = 0.5 * (1 - Math.cos((Math.PI * (vibEndSec - t)) / blendWidthSec));
      }
      demodulated[i] = alpha * skeleton + (1 - alpha) * midiRaw[i];
    } else {
      demodulated[i] = midiRaw[i];
    }
  }

  return {
    demodulated,
    hasVibrato: true,
    vibratoAmplitudeSt: Math.round(avgAmp * 1000) / 1000,
    halfPeriodSec: Math.round(avgHalfPeriod * 10000) / 10000,
  };
}
