/**
 * vibratoEnvelopeDemodulator.ts
 * Démodulation d'enveloppe vibratoire par cycles complets d'extrema alternés (Lot 4 & Lot 8a) :
 * exige au moins 2 demi-périodes cohérentes consécutives (crête-creux-crête ou creux-crête-creux,
 * excursion `0.22..2.10 ST`, ratio d'amplitude `[0.35..2.85]`) et coupe l'interpolation sur toute
 * marche mélodique non-oscillante (`> 1.35 ST` sans retour) pour préserver les transitions legato.
 */
import {
  VIBRATO_MIN_HALF_PERIOD_SEC,
  VIBRATO_MAX_HALF_PERIOD_SEC,
  VIBRATO_MIN_EXCURSION_ST,
  VIBRATO_MAX_EXCURSION_ST,
  VIBRATO_MAX_MELODIC_STEP_ST,
  detectCollapsedTailMask,
  evalLinearEnvelope,
  extractRawInteriorExtrema,
  medianHopSec,
  pruneNoiseAlternations,
  resolveVibratoBoundarySec,
  smoothZeroPhaseForExtrema,
  type ExtremumPoint,
} from './vibratoExtremaHelper';

export {
  VIBRATO_MIN_HALF_PERIOD_SEC,
  VIBRATO_MAX_HALF_PERIOD_SEC,
  VIBRATO_MIN_EXCURSION_ST,
  VIBRATO_MAX_EXCURSION_ST,
};

export interface VibratoDemodulationResult {
  demodulated: number[];
  hasVibrato: boolean;
  vibratoAmplitudeSt: number;
  halfPeriodSec: number;
}

interface HalfPeriodEdge {
  startIdx: number;
  endIdx: number;
  dt: number;
  dv: number;
}

interface OscillationChain {
  extrema: ExtremumPoint[];
  halfPeriods: number[];
  excursions: number[];
}

function areCoherentConsecutiveHalfPeriods(
  prevEdge: HalfPeriodEdge,
  currEdge: HalfPeriodEdge,
  cleaned: ExtremumPoint[]
): boolean {
  if (currEdge.startIdx !== prevEdge.endIdx) return false;
  const ratio = prevEdge.dv / Math.max(1e-6, currEdge.dv);
  if (ratio < 0.35 || ratio > 2.85) return false;

  const pStart = cleaned[prevEdge.startIdx];
  const pEnd = cleaned[currEdge.endIdx];
  const sameKindDrift = Math.abs(pEnd.val - pStart.val);
  const maxAllowedReturnDrift = Math.min(VIBRATO_MAX_MELODIC_STEP_ST, 0.85 * Math.min(prevEdge.dv, currEdge.dv));
  return sameKindDrift <= maxAllowedReturnDrift;
}

/**
 * Vérifie si une demi-période intérieure isolée (note courte de 200-245 ms ou queue de souffle)
 * est réellement confirmée par un retour oscillatoire franc (>= 58 % d'excursion en >= 48 ms)
 * vers la même bande tonale avant ou après l'arc — ce qu'une marche mélodique legato n'a jamais.
 */
function hasConfirmedBoundaryReversal(
  edge: HalfPeriodEdge,
  cleaned: ExtremumPoint[],
  timesSec: number[],
  midiRaw: number[],
  tailCollapsed: Uint8Array
): boolean {
  const a = cleaned[edge.startIdx];
  const b = cleaned[edge.endIdx];
  const minReturnDv = 0.58 * edge.dv;
  const dirAfter = b.kind === 'trough' ? 1 : -1;

  for (let i = b.idx + 1; i < timesSec.length; i++) {
    if (tailCollapsed[i]) break;
    const dt = timesSec[i] - b.t;
    if (dt > VIBRATO_MAX_HALF_PERIOD_SEC + 0.015) break;
    const rev = (midiRaw[i] - b.val) * dirAfter;
    if (dt >= 0.048 && rev >= minReturnDv && rev <= VIBRATO_MAX_EXCURSION_ST) {
      if (Math.abs(midiRaw[i] - a.val) <= Math.min(VIBRATO_MAX_MELODIC_STEP_ST, 0.85 * edge.dv)) {
        return true;
      }
    }
  }

  const dirBefore = a.kind === 'trough' ? 1 : -1;
  for (let i = a.idx - 1; i >= 0; i--) {
    if (tailCollapsed[i]) break;
    const dt = a.t - timesSec[i];
    if (dt > VIBRATO_MAX_HALF_PERIOD_SEC + 0.015) break;
    const rev = (midiRaw[i] - a.val) * dirBefore;
    if (dt >= 0.048 && rev >= minReturnDv && rev <= VIBRATO_MAX_EXCURSION_ST) {
      if (Math.abs(midiRaw[i] - b.val) <= Math.min(VIBRATO_MAX_MELODIC_STEP_ST, 0.85 * edge.dv)) {
        return true;
      }
    }
  }
  return false;
}

function extractValidOscillationChains(
  cleaned: ExtremumPoint[],
  timesSec: number[],
  midiRaw: number[],
  tailCollapsed: Uint8Array
): OscillationChain[] {
  const edges: HalfPeriodEdge[] = [];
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
      edges.push({ startIdx: k - 1, endIdx: k, dt, dv });
    }
  }
  if (edges.length === 0) return [];

  const chains: OscillationChain[] = [];
  let curEdges: HalfPeriodEdge[] = [edges[0]];

  const flushChain = () => {
    const confirmedFractional =
      curEdges.length === 1 &&
      hasConfirmedBoundaryReversal(curEdges[0], cleaned, timesSec, midiRaw, tailCollapsed);
    if (curEdges.length >= 2 || confirmedFractional) {
      const extrema: ExtremumPoint[] = [cleaned[curEdges[0].startIdx]];
      const halfPeriods: number[] = [];
      const excursions: number[] = [];
      for (const edge of curEdges) {
        extrema.push(cleaned[edge.endIdx]);
        halfPeriods.push(edge.dt);
        excursions.push(edge.dv);
      }
      chains.push({ extrema, halfPeriods, excursions });
    }
  };

  for (let i = 1; i < edges.length; i++) {
    const prev = curEdges[curEdges.length - 1];
    const curr = edges[i];
    if (areCoherentConsecutiveHalfPeriods(prev, curr, cleaned)) {
      curEdges.push(curr);
    } else {
      flushChain();
      curEdges = [curr];
    }
  }
  flushChain();
  return chains;
}

/**
 * Démodule la composante vibratoire d'un contour MIDI continu en calculant le squelette tonal
 * `m_bar(t) = 0.5 * (U(t) + L(t))` uniquement sur les chaînes vibratoires d'au moins 1 cycle complet.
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

  const chains = extractValidOscillationChains(cleaned, timesSec, midiRaw, tailCollapsed);
  if (chains.length === 0) {
    return { demodulated: midiRaw.slice(), hasVibrato: false, vibratoAmplitudeSt: 0, halfPeriodSec: 0 };
  }

  const demodulated = midiRaw.slice();
  const blendWidthSec = 0.020;
  const allHalfPeriods: number[] = [];
  const allExcursions: number[] = [];
  let appliedAny = false;

  const chainWindows = chains.map((chain) => {
    const crests = chain.extrema.filter((pt) => pt.kind === 'crest');
    const troughs = chain.extrema.filter((pt) => pt.kind === 'trough');
    const avgHp = chain.halfPeriods.reduce((acc, v) => acc + v, 0) / chain.halfPeriods.length;
    const firstExt = chain.extrema[0];
    const lastExt = chain.extrema[chain.extrema.length - 1];
    const startSec = resolveVibratoBoundarySec({
      timesSec,
      midiRaw,
      tailCollapsed,
      anchorExt: firstExt,
      dir: -1,
      avgHalfPeriod: avgHp,
      lowBound: evalLinearEnvelope(troughs, firstExt.t),
      highBound: evalLinearEnvelope(crests, firstExt.t),
    });
    const endSec = resolveVibratoBoundarySec({
      timesSec,
      midiRaw,
      tailCollapsed,
      anchorExt: lastExt,
      dir: 1,
      avgHalfPeriod: avgHp,
      lowBound: evalLinearEnvelope(troughs, lastExt.t),
      highBound: evalLinearEnvelope(crests, lastExt.t),
    });
    return { chain, crests, troughs, startSec, endSec };
  });

  for (let c = 0; c < chainWindows.length; c++) {
    const win = chainWindows[c];
    if (win.crests.length === 0 || win.troughs.length === 0) continue;

    const minAllowedStart = c > 0 ? Math.max(win.startSec, 0.5 * (chainWindows[c - 1].endSec + win.startSec)) : win.startSec;
    const maxAllowedEnd = c + 1 < chainWindows.length
      ? Math.min(win.endSec, 0.5 * (win.endSec + chainWindows[c + 1].startSec))
      : win.endSec;
    if (maxAllowedEnd <= minAllowedStart) continue;

    appliedAny = true;
    allHalfPeriods.push(...win.chain.halfPeriods);
    allExcursions.push(...win.chain.excursions);

    for (let i = 0; i < n; i++) {
      const t = timesSec[i];
      if (t < minAllowedStart || t > maxAllowedEnd) continue;
      const skeleton = 0.5 * (evalLinearEnvelope(win.crests, t) + evalLinearEnvelope(win.troughs, t));
      let alpha = 1;
      if (minAllowedStart > timesSec[0] && t < minAllowedStart + blendWidthSec) {
        alpha = 0.5 * (1 - Math.cos((Math.PI * (t - minAllowedStart)) / blendWidthSec));
      } else if (maxAllowedEnd < timesSec[n - 1] && t > maxAllowedEnd - blendWidthSec) {
        alpha = 0.5 * (1 - Math.cos((Math.PI * (maxAllowedEnd - t)) / blendWidthSec));
      }
      demodulated[i] = alpha * skeleton + (1 - alpha) * midiRaw[i];
    }
  }

  if (!appliedAny || allHalfPeriods.length === 0) {
    return { demodulated: midiRaw.slice(), hasVibrato: false, vibratoAmplitudeSt: 0, halfPeriodSec: 0 };
  }

  const avgHalfPeriod = allHalfPeriods.reduce((acc, v) => acc + v, 0) / allHalfPeriods.length;
  const avgAmp = 0.5 * (allExcursions.reduce((acc, v) => acc + v, 0) / allExcursions.length);
  return {
    demodulated,
    hasVibrato: true,
    vibratoAmplitudeSt: Math.round(avgAmp * 1000) / 1000,
    halfPeriodSec: Math.round(avgHalfPeriod * 10000) / 10000,
  };
}
