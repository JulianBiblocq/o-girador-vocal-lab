/**
 * tripletGridScorer.ts
 * Scoreur acoustique bi-dimensionnel Binaire ({0, 0.25, 0.50, 0.75}) vs Triolet ³(...) ({0, 1/3, 2/3})
 * avec tolérance de phase locale régularisée (δ_local ∈ [-0.14 T, +0.10 T]), erreur sur les intervalles
 * inter-attaques relatifs Δ_k, prieur de parcimonie binaire et mini-Viterbi 1D inter-temps.
 */
import { buildRhythmCandidatesForBeat, type RhythmGridTemplate } from './tripletGridTemplates';

export interface BeatGridScoreInput {
  beatIndex: number;
  beatStartSec: number;
  beatDurationSec: number;
  /** Nombre de pas de la grille par temps (4 en métrique binaire 4/4). */
  resolution: number;
  /** Positions acoustiques projetées sur la grille (`audioToGrid(pCenterSec)`) des attaques du temps. */
  onsetGridSecs: number[];
  /** Position projetée de la 1re attaque du temps suivant lorsqu'elle tombe sur le temps fort suivant. */
  nextBeatFirstOnsetGridSec?: number;
  /** Première attaque collée au badge de temps (`subdiv = 0` imposé). */
  isDownbeatLocked: boolean;
  /** Silence initial (`0 / 𝄽`) ou tenue entrante (`_`) interdisant une attaque à `subdiv = 0`. */
  hasLeadingRest: boolean;
  /** Coupure intra-mot en fin de temps servant de bris d'égalité léger sans biais acoustique. */
  hasTrailingPickup?: boolean;
  /** Subdivisions internes réellement figées par la grammaire (court-circuit autorisé). */
  explicitSubdivs?: number[];
}

export interface BeatGridScoreDecision {
  beatIndex: number;
  isTriplet: boolean;
  /** Indices de pas dans le temps (`0..3` en binaire, `0..2` en triolet pour `tripletSlot 1..3`). */
  subdivs: number[];
  binaryCost: number;
  tripletCost: number;
  patternLabel: string;
}

interface ScoredChoice {
  subdivs: number[];
  cost: number;
  label: string;
}

interface BeatPairEvaluation {
  beatIndex: number;
  bestBinary: ScoredChoice | null;
  bestTriplet: ScoredChoice | null;
}

const DELTA_LOCAL_MIN = -0.14;
const DELTA_LOCAL_MAX = 0.10;
const DELTA_LOCAL_REG = 0.12;
const POSITION_WEIGHT = 0.65;
const INTERVAL_WEIGHT = 0.60;
const LAST_INTERVAL_WEIGHT = 0.65;
const DELTA_REG_WEIGHT = 0.22;
const TRIPLET_CONTINUITY_BONUS = -0.020;

function evaluateCandidateCost(
  onsetFracs: number[],
  nextBeatFirstFrac: number | undefined,
  cand: RhythmGridTemplate
): number {
  const n = onsetFracs.length;
  let meanDiff = 0;
  for (let k = 0; k < n; k++) {
    meanDiff += onsetFracs[k] - cand.fracs[k];
  }
  meanDiff /= n;
  const rawDelta = n === 1 ? 0 : meanDiff / (1 + DELTA_LOCAL_REG);
  const delta = Math.max(DELTA_LOCAL_MIN, Math.min(DELTA_LOCAL_MAX, rawDelta));

  let posSqSum = 0;
  for (let k = 0; k < n; k++) {
    const err = onsetFracs[k] - delta - cand.fracs[k];
    posSqSum += err * err;
  }
  const posCost = Math.sqrt(posSqSum / n);

  let intSqSum = 0;
  let intWeightSum = 0;
  for (let k = 0; k + 1 < n; k++) {
    const err = (onsetFracs[k + 1] - onsetFracs[k]) - (cand.fracs[k + 1] - cand.fracs[k]);
    intSqSum += err * err;
    intWeightSum += 1;
  }
  if (nextBeatFirstFrac !== undefined && nextBeatFirstFrac >= 0.78 && nextBeatFirstFrac <= 1.25) {
    const errLast = (nextBeatFirstFrac - onsetFracs[n - 1]) - (1 - cand.fracs[n - 1]);
    intSqSum += LAST_INTERVAL_WEIGHT * errLast * errLast;
    intWeightSum += LAST_INTERVAL_WEIGHT;
  }
  const intCost = intWeightSum > 0 ? Math.sqrt(intSqSum / intWeightSum) : 0;
  const regCost = DELTA_REG_WEIGHT * delta * delta;
  return POSITION_WEIGHT * posCost + INTERVAL_WEIGHT * intCost + regCost + cand.priorCost;
}

function evaluateBeatBinaryAndTriplet(input: BeatGridScoreInput): BeatPairEvaluation {
  const { beatIndex, beatStartSec, beatDurationSec, resolution, onsetGridSecs, explicitSubdivs } = input;
  if (explicitSubdivs && explicitSubdivs.length === onsetGridSecs.length) {
    const clamped = explicitSubdivs.map((s) => Math.max(0, Math.min(resolution - 1, s)));
    return {
      beatIndex,
      bestBinary: { subdivs: clamped, cost: 0, label: clamped.map((s) => s + 1).join('-') },
      bestTriplet: null,
    };
  }
  if (onsetGridSecs.length === 0 || beatDurationSec <= 0) {
    return { beatIndex, bestBinary: { subdivs: [], cost: 0, label: '' }, bestTriplet: null };
  }

  const usedCount = Math.min(resolution, onsetGridSecs.length);
  const onsetFracs = onsetGridSecs.slice(0, usedCount).map((t) => (t - beatStartSec) / beatDurationSec);
  const nextFrac =
    input.nextBeatFirstOnsetGridSec !== undefined
      ? (input.nextBeatFirstOnsetGridSec - beatStartSec) / beatDurationSec
      : undefined;
  const cands = buildRhythmCandidatesForBeat({
    attackCount: usedCount,
    isDownbeatLocked: input.isDownbeatLocked,
    hasLeadingRest: input.hasLeadingRest,
    hasTrailingPickup: Boolean(input.hasTrailingPickup),
    resolution,
  });

  let bestBinary: ScoredChoice | null = null;
  let bestTriplet: ScoredChoice | null = null;
  for (const cand of cands) {
    const cost = evaluateCandidateCost(onsetFracs, nextFrac, cand);
    if (!cand.isTriplet) {
      if (!bestBinary || cost < bestBinary.cost) {
        bestBinary = { subdivs: cand.subdivs, cost, label: cand.label };
      }
    } else if (!bestTriplet || cost < bestTriplet.cost) {
      bestTriplet = { subdivs: cand.subdivs, cost, label: cand.label };
    }
  }
  return { beatIndex, bestBinary, bestTriplet };
}

function toDecision(ev: BeatPairEvaluation, useTriplet: boolean): BeatGridScoreDecision {
  const activeTriplet = useTriplet && ev.bestTriplet !== null;
  const chosen = activeTriplet ? ev.bestTriplet! : ev.bestBinary;
  return {
    beatIndex: ev.beatIndex,
    isTriplet: activeTriplet,
    subdivs: chosen ? chosen.subdivs : [],
    binaryCost: ev.bestBinary?.cost ?? Infinity,
    tripletCost: ev.bestTriplet?.cost ?? Infinity,
    patternLabel: chosen ? chosen.label : '',
  };
}

/**
 * Évalue un temps isolé en comparant le meilleur gabarit binaire au meilleur gabarit ternaire `³(...)`.
 */
export function scoreSingleBeatBinaryVsTriplet(input: BeatGridScoreInput): BeatGridScoreDecision {
  const ev = evaluateBeatBinaryAndTriplet(input);
  const binCost = ev.bestBinary?.cost ?? Infinity;
  const tripCost = ev.bestTriplet?.cost ?? Infinity;
  return toDecision(ev, Boolean(ev.bestTriplet && tripCost < binCost));
}

/**
 * Résout globalement le choix `{binaire, triolet}` sur la séquence des temps d'une phrase
 * par mini-Viterbi 1D récompensant la continuité ternaire entre deux temps adjacents.
 */
export function scorePhraseBeatsBinaryVsTriplet(inputs: BeatGridScoreInput[]): BeatGridScoreDecision[] {
  if (inputs.length === 0) {
    return [];
  }
  const evals = inputs.map(evaluateBeatBinaryAndTriplet);
  const count = evals.length;
  const dp: Array<[number, number]> = Array.from({ length: count }, () => [Infinity, Infinity]);
  const prev: Array<[number, number]> = Array.from({ length: count }, () => [0, 0]);
  dp[0][0] = evals[0].bestBinary?.cost ?? Infinity;
  dp[0][1] = evals[0].bestTriplet?.cost ?? Infinity;

  for (let i = 1; i < count; i++) {
    const adjacent = evals[i].beatIndex === evals[i - 1].beatIndex + 1;
    const emit: [number, number] = [
      evals[i].bestBinary?.cost ?? Infinity,
      evals[i].bestTriplet?.cost ?? Infinity,
    ];
    for (let s = 0; s < 2; s++) {
      if (!Number.isFinite(emit[s])) continue;
      for (let p = 0; p < 2; p++) {
        if (!Number.isFinite(dp[i - 1][p])) continue;
        const trans = adjacent && p === 1 && s === 1 ? TRIPLET_CONTINUITY_BONUS : 0;
        const total = dp[i - 1][p] + trans + emit[s];
        if (total < dp[i][s]) {
          dp[i][s] = total;
          prev[i][s] = p;
        }
      }
    }
  }

  const states = new Uint8Array(count);
  states[count - 1] = dp[count - 1][1] < dp[count - 1][0] ? 1 : 0;
  for (let i = count - 2; i >= 0; i--) {
    states[i] = prev[i + 1][states[i + 1]];
  }
  return evals.map((ev, i) => toDecision(ev, states[i] === 1));
}
