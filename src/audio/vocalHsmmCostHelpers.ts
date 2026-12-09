/**
 * vocalHsmmCostHelpers.ts
 * Fonctions de coût phonologiques et acoustiques du décodeur HSMM :
 * - Appariement `1:1` (écart temporel Huber, saillance, recouvrement, mélisme, référence)
 * - Synalèphe PT-BR `2:1` exploitant `priorityScore`, lookahead anti-`ca'e` (`+0.55`)
 *   et fenêtre temporelle binaire `[tokA.expectedGridSec, tokB.expectedGridSec]`
 * - Garde d'apocope sourde `1:0` (`< 245 ms`) et coût de scission `2:1_split` (`>= 245 ms`).
 */
import { evaluatePtBrSynalephaPair, isPtBrWeakFinalAtoneSyllable } from '../utils/ptBrSynalephaHelper';
import type { VocalAcousticEvent } from './vocalEventTypes';
import type { HsmmSyllableToken } from './vocalHsmmTokenBuilder';
import { computeVocalEventSalience, isSoftLegatoSyllableOnset } from './syllableEventAttachHelper';

export const MAX_APOCOPE_PREV_EVENT_DUR_SEC = 0.245;
export const MIN_LEGATO_SPLIT_EVENT_DUR_SEC = 0.245;

export function mod12Dist(a: number, b: number): number {
  const d = Math.abs(a - b) % 12;
  return Math.min(d, 12 - d);
}

export function huberTimeCost(dtAbsSec: number, thresholdSec = 0.32): number {
  if (dtAbsSec <= thresholdSec) {
    return 0.72 * (dtAbsSec / 0.20) * (dtAbsSec / 0.20);
  }
  const base = 0.72 * (thresholdSec / 0.20) * (thresholdSec / 0.20);
  return base + 1.8 * (dtAbsSec - thresholdSec);
}

export function distanceToTimeSegment(t: number, startSec: number, endSec: number): number {
  const lo = Math.min(startSec, endSec);
  const hi = Math.max(startSec, endSec);
  if (t < lo) return lo - t;
  if (t > hi) return t - hi;
  return 0;
}

function computeUnionOverlapCost(
  expStart: number | undefined,
  expEnd: number | undefined,
  gP: number,
  gEnd: number
): number {
  if (expStart === undefined || expEnd === undefined) {
    return 0;
  }
  const overlapSec = Math.max(0, Math.min(expEnd, gEnd) - Math.max(expStart, gP));
  const overlapRatio = Math.min(1, overlapSec / Math.max(0.03, expEnd - expStart));
  return -0.55 * overlapRatio;
}

/**
 * Calcule le coût d'appariement monotone `1:1` entre un jeton syllabique et un événement acoustique.
 */
export function computeEventMatchCost(params: {
  tok: HsmmSyllableToken;
  ev: VocalAcousticEvent;
  audioToGrid: (audioSec: number) => number;
  beatDurationSec: number;
  maxPeakE: number;
  refMidi: number | null;
  expEndSec?: number;
  hasOverlap: boolean;
  pCenterOffsetSec?: number;
}): number {
  const { tok, ev, audioToGrid, beatDurationSec, maxPeakE, refMidi, expEndSec, hasOverlap, pCenterOffsetSec = 0 } = params;
  const gP = audioToGrid(pCenterOffsetSec !== 0 ? ev.pCenterSec + pCenterOffsetSec : ev.pCenterSec);
  const gEnd = audioToGrid(ev.vowelEndSec);
  const timeCost = tok.expectedGridSec !== undefined ? huberTimeCost(Math.abs(gP - tok.expectedGridSec)) : 0;
  const beatStartSec =
    tok.expectedGridSec !== undefined ? tok.expectedGridSec - (tok.expectedSubdiv * beatDurationSec) / 4 : gP;
  const beatBonus =
    tok.expectedGridSec !== undefined && gP >= beatStartSec - 0.06 && gP <= beatStartSec + beatDurationSec + 0.06
      ? -0.25
      : 0;
  const salience = -0.65 * computeVocalEventSalience(ev, maxPeakE) - 0.25 * ev.meanConfidence;
  const refCost = refMidi !== null ? mod12Dist(ev.preliminaryMidiFloat, refMidi) * 0.45 : 0;

  let overlapCost = computeUnionOverlapCost(tok.expectedGridSec, expEndSec, gP, gEnd);
  if (tok.expectedGridSec !== undefined && hasOverlap && gEnd <= tok.expectedGridSec + 0.015) {
    overlapCost += 0.90;
  }

  let melCost = 0;
  if (ev.onsetKind === 'legato_melisma' && !tok.isExplicitMelisma) {
    melCost =
      isSoftLegatoSyllableOnset(tok.text) ||
      (tok.expectedGridSec !== undefined && Math.abs(gP - tok.expectedGridSec) <= 0.11)
        ? 0.08
        : 0.45;
  } else if (ev.onsetKind === 'legato_melisma' && tok.isExplicitMelisma) {
    melCost = -0.55;
  } else if (ev.onsetKind !== 'legato_melisma' && tok.isExplicitMelisma) {
    melCost = 0.65;
  }
  return timeCost + beatBonus + salience + refCost + overlapCost + melCost;
}

/**
 * Calcule le coût de la synalèphe PT-BR `2:1` (`tokA + tokB -> ev`) en exploitant `priorityScore`,
 * la pénalité anti-`ca'e` (`+0.55`) lorsque `tokB + nextTok` forme un `vv_pure` (`e'o`),
 * l'écart au segment `[tokA.expectedGridSec, tokB.expectedGridSec]` et le recouvrement d'union.
 */
export function computeSynalepha2To1Cost(params: {
  tokA: HsmmSyllableToken;
  tokB: HsmmSyllableToken;
  nextTok?: HsmmSyllableToken;
  ev: VocalAcousticEvent;
  audioToGrid: (audioSec: number) => number;
  maxPeakE: number;
  tokBExpEndSec?: number;
  elisionMergeSensitivity?: number;
}): number | null {
  const { tokA, tokB, nextTok, ev, audioToGrid, maxPeakE, tokBExpEndSec, elisionMergeSensitivity = 1 } = params;
  if (ev.onsetKind === 'legato_melisma' || tokA.isExplicitMelisma || tokB.isExplicitMelisma) {
    return null;
  }
  const synEval = evaluatePtBrSynalephaPair(tokA.text, tokB.text, tokA.isWordEnd);
  if (!synEval.eligible) {
    return null;
  }

  const gP = audioToGrid(ev.pCenterSec);
  const gEnd = audioToGrid(ev.vowelEndSec);
  const tCost =
    tokA.expectedGridSec !== undefined && tokB.expectedGridSec !== undefined
      ? huberTimeCost(distanceToTimeSegment(gP, tokA.expectedGridSec, tokB.expectedGridSec))
      : 0;
  const salience = -0.65 * computeVocalEventSalience(ev, maxPeakE) - 0.25 * ev.meanConfidence;
  const overlapCost = computeUnionOverlapCost(tokA.expectedGridSec, tokBExpEndSec, gP, gEnd);

  const baseSynCost =
    synEval.priorityScore >= 2.0
      ? Math.max(0.08, 0.12 - 0.04 * (synEval.priorityScore - 2.0))
      : synEval.priorityScore >= 1.8
        ? 0.22
        : 0.42;

  let preemptionPenalty = 0;
  if (synEval.kind === 'cv_v_atone' && synEval.priorityScore < 2.0 && nextTok) {
    const nextSyn = evaluatePtBrSynalephaPair(tokB.text, nextTok.text, tokB.isWordEnd);
    if (nextSyn.eligible && nextSyn.kind === 'vv_pure') {
      preemptionPenalty = 0.55;
    }
  }
  const synAdjust = elisionMergeSensitivity !== 1 ? (1 - elisionMergeSensitivity) * 0.65 : 0;
  return baseSynCost + synAdjust + preemptionPenalty + tCost + salience + overlapCost;
}

/**
 * Vérifie si une syllabe finale post-tonique à attaque obstruante sourde peut subir l'apocope `1:0`
 * (ex. `ba-que` `/bak/` avec événement précédent `< 245 ms` ou éteint avant la finale en fin de phrase).
 */
export function canApplyPtBrApocope(
  tok: HsmmSyllableToken,
  prevEv: VocalAcousticEvent | undefined,
  audioToGrid: (audioSec: number) => number
): boolean {
  if (tok.isExplicitMelisma || tok.prevWasWordEnd || !prevEv) {
    return false;
  }
  if (!isPtBrWeakFinalAtoneSyllable(tok.text, tok.prevWasWordEnd)) {
    return false;
  }
  const prevDurSec = Math.max(0, prevEv.vowelEndSec - prevEv.pCenterSec);
  if (prevDurSec < MAX_APOCOPE_PREV_EVENT_DUR_SEC) {
    return true;
  }
  if (tok.isPhraseFinal && tok.expectedGridSec !== undefined) {
    return audioToGrid(prevEv.vowelEndSec) <= tok.expectedGridSec + 0.015;
  }
  return false;
}

/**
 * Calcule le coût d'une scission `2:1_split` d'un long plateau legato continu (`>= 245 ms`)
 * partagé par deux syllabes consécutives sans jamais concurrencer une vraie apocope sourde.
 */
export function computeLegatoSplit2To1Cost(params: {
  tokA: HsmmSyllableToken;
  tokB: HsmmSyllableToken;
  ev: VocalAcousticEvent;
  audioToGrid: (audioSec: number) => number;
  maxPeakE: number;
  tokBExpEndSec?: number;
}): number | null {
  const { tokA, tokB, ev, audioToGrid, maxPeakE, tokBExpEndSec } = params;
  if (ev.onsetKind === 'legato_melisma' || tokA.isExplicitMelisma || tokB.isExplicitMelisma) {
    return null;
  }
  const evDurSec = Math.max(0, ev.vowelEndSec - ev.pCenterSec);
  if (evDurSec < MIN_LEGATO_SPLIT_EVENT_DUR_SEC || canApplyPtBrApocope(tokB, ev, audioToGrid)) {
    return null;
  }
  if (tokB.beatKey !== tokA.beatKey && tokB.isDownbeatLocked) {
    return null;
  }

  const gP = audioToGrid(ev.pCenterSec);
  const gEnd = audioToGrid(ev.vowelEndSec);
  if (tokB.expectedGridSec !== undefined) {
    const reachTol = tokA.isWordEnd ? 0.020 : 0.050;
    if (gP > tokB.expectedGridSec + 0.035 || gEnd < tokB.expectedGridSec - reachTol) {
      return null;
    }
  }

  const tCost =
    tokA.expectedGridSec !== undefined && tokB.expectedGridSec !== undefined
      ? huberTimeCost(distanceToTimeSegment(gP, tokA.expectedGridSec, tokB.expectedGridSec))
      : 0;
  const salience = -0.65 * computeVocalEventSalience(ev, maxPeakE) - 0.25 * ev.meanConfidence;
  const overlapCost = computeUnionOverlapCost(tokA.expectedGridSec, tokBExpEndSec, gP, gEnd);
  return (tokA.isWordEnd ? 5.10 : 4.65) + tCost + salience + overlapCost;
}
