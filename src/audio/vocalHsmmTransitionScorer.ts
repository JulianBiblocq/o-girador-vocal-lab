/**
 * vocalHsmmTransitionScorer.ts
 * Programmation dynamique Semi-Markov (`HSMM`) associant de façon globalement optimale
 * Syllabes <-> `VocalAcousticEvent[]` <-> Grille Maracatu (`1:1`, synalèphe PT-BR `2:1`,
 * scission de plateau legato `2:1_split`, mélisme `0:1_melisma`, apocope sourde `1:0`).
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import { mergeTwoSyllables } from '../utils/syllableImpulseMerger';
import { formatPtBrSynalepha } from '../utils/ptBrSynalephaHelper';
import type { PhoneticPCenterProfile } from './pCenterPhoneticDetector';
import type { VocalAcousticEvent } from './vocalEventTypes';
import type { HsmmAlignedBrick, HsmmSyllableToken } from './vocalHsmmTokenBuilder';
import { computeVocalEventSalience } from './syllableEventAttachHelper';
import { getSyllablePCenterOffsetSec, type ActivePuxadorDspOverrides } from './puxadorProfileDspAdapter';
import {
  canApplyPtBrApocope,
  computeEventMatchCost,
  computeLegatoSplit2To1Cost,
  computeSynalepha2To1Cost,
} from './vocalHsmmCostHelpers';
import { buildRefTargetsForTokens, splitLongLegatoEventIntoTwo } from './vocalHsmmPlateauSplitter';

type HsmmAction = '1:1' | '2:1' | '2:1_split' | '1:0' | '0:1_melisma' | '0:1_skip';

function buildBrickFromToken(
  tok: HsmmSyllableToken,
  ev: VocalAcousticEvent,
  overrideSyllable?: string,
  tokenIndices?: number[],
  hasTrailingPickup?: boolean
): HsmmAlignedBrick {
  return {
    tokenIndices: tokenIndices ?? [tok.index],
    syllable: overrideSyllable ?? tok.text,
    primaryEvent: ev,
    melismaEvents: [],
    anchorIndex: tok.anchorIndex,
    beatKey: tok.beatKey,
    beatStartStep: tok.beatStartStep,
    beatEndStep: tok.beatEndStep,
    expectedSubdiv: tok.expectedSubdiv,
    expectedGridSec: tok.expectedGridSec,
    isExplicitMelisma: overrideSyllable ? false : tok.isExplicitMelisma,
    hasExplicitSubdivs: tok.hasExplicitSubdivs,
    isDownbeatLocked: tok.isDownbeatLocked,
    hasLeadingRest: tok.hasLeadingRest,
    hasTrailingPickup: hasTrailingPickup ?? tok.hasTrailingPickup,
  };
}

/**
 * Exécute la programmation dynamique Semi-Markov monotone Syllabes <-> `VocalAcousticEvent[]`
 * en arbitrant `1:1`, synalèphe PT-BR `2:1`, scission de long plateau `2:1_split`,
 * mélisme `0:1_melisma` et apocope sourde stricte `1:0`.
 */
export function runVocalHsmmDp(params: {
  tokens: HsmmSyllableToken[];
  events: VocalAcousticEvent[];
  audioToGrid: (audioSec: number) => number;
  beatDurationSec: number;
  referenceMidiNotes?: number[] | null;
  pCenterProfile?: PhoneticPCenterProfile;
  analyticalCurve?: PitchCurvePoint[];
  dspOverrides?: ActivePuxadorDspOverrides | null;
}): HsmmAlignedBrick[] {
  const { tokens, events, audioToGrid, beatDurationSec, referenceMidiNotes, pCenterProfile, analyticalCurve, dspOverrides } = params;
  const S = tokens.length;
  const E = events.length;
  if (S === 0 || E === 0) return [];

  const maxPeakE = Math.max(1e-4, ...events.map((e) => e.peakVowelEnergy));
  const refs = buildRefTargetsForTokens(S, events, referenceMidiNotes);
  const tokenExpEndSec = tokens.map((tok, idx) => {
    if (tok.expectedGridSec === undefined) return undefined;
    const nextExp = idx + 1 < S ? tokens[idx + 1]?.expectedGridSec : undefined;
    return nextExp !== undefined && nextExp > tok.expectedGridSec
      ? nextExp
      : tok.expectedGridSec + beatDurationSec * 0.5;
  });
  const tokenHasOverlap = tokens.map((tok, idx) => {
    if (tok.expectedGridSec === undefined || tokenExpEndSec[idx] === undefined) return false;
    const expEnd = tokenExpEndSec[idx]!;
    return events.some((ev) => {
      const gP = audioToGrid(ev.pCenterSec);
      const gEnd = audioToGrid(ev.vowelEndSec);
      return Math.min(expEnd, gEnd) - Math.max(tok.expectedGridSec!, gP) > 0.015;
    });
  });

  const dp: number[][] = Array.from({ length: S + 1 }, () => new Array<number>(E + 1).fill(Infinity));
  const act: HsmmAction[][] = Array.from({ length: S + 1 }, () => new Array<HsmmAction>(E + 1).fill('1:0'));
  dp[0][0] = 0;

  for (let i = 0; i <= S; i++) {
    for (let j = 0; j <= E; j++) {
      const cur = dp[i][j];
      if (!Number.isFinite(cur)) continue;

      if (i < S && j < E) {
        const c11 =
          cur +
          computeEventMatchCost({
            tok: tokens[i],
            ev: events[j],
            audioToGrid,
            beatDurationSec,
            maxPeakE,
            refMidi: refs[i],
            expEndSec: tokenExpEndSec[i],
            hasOverlap: tokenHasOverlap[i],
            pCenterOffsetSec: dspOverrides ? getSyllablePCenterOffsetSec(dspOverrides, tokens[i].text) : 0,
          });
        if (c11 < dp[i + 1][j + 1]) {
          dp[i + 1][j + 1] = c11;
          act[i + 1][j + 1] = '1:1';
        }
      }

      if (i + 1 < S && j < E) {
        const synCost = computeSynalepha2To1Cost({
          tokA: tokens[i],
          tokB: tokens[i + 1],
          nextTok: i + 2 < S ? tokens[i + 2] : undefined,
          ev: events[j],
          audioToGrid,
          maxPeakE,
          tokBExpEndSec: tokenExpEndSec[i + 1],
          elisionMergeSensitivity: dspOverrides?.elisionMergeSensitivity,
        });
        if (synCost !== null && cur + synCost < dp[i + 2][j + 1]) {
          dp[i + 2][j + 1] = cur + synCost;
          act[i + 2][j + 1] = '2:1';
        }

        const splitCost = computeLegatoSplit2To1Cost({
          tokA: tokens[i],
          tokB: tokens[i + 1],
          ev: events[j],
          audioToGrid,
          maxPeakE,
          tokBExpEndSec: tokenExpEndSec[i + 1],
        });
        if (splitCost !== null && cur + splitCost < dp[i + 2][j + 1]) {
          dp[i + 2][j + 1] = cur + splitCost;
          act[i + 2][j + 1] = '2:1_split';
        }
      }

      if (i >= 1 && j < E && events[j].onsetKind === 'legato_melisma') {
        const cMel = cur + 0.35;
        if (cMel < dp[i][j + 1]) {
          dp[i][j + 1] = cMel;
          act[i][j + 1] = '0:1_melisma';
        }
      }

      if (i < S) {
        const tok = tokens[i];
        const prevEv = j > 0 ? events[j - 1] : undefined;
        const apocopeOk = canApplyPtBrApocope(tok, prevEv, audioToGrid);
        const dropCost = tok.isExplicitMelisma ? 1.40 : apocopeOk ? (tok.isPhraseFinal ? 2.75 : 3.05) : 7.20;
        if (cur + dropCost < dp[i + 1][j]) {
          dp[i + 1][j] = cur + dropCost;
          act[i + 1][j] = '1:0';
        }
      }

      if (j < E) {
        const c01 = cur + 2.10 + 1.90 * computeVocalEventSalience(events[j], maxPeakE);
        if (c01 < dp[i][j + 1]) {
          dp[i][j + 1] = c01;
          act[i][j + 1] = '0:1_skip';
        }
      }
    }
  }

  const trace: Array<{ action: HsmmAction; i: number; j: number }> = [];
  let ci = S;
  let cj = E;
  while (ci > 0 || cj > 0) {
    const a = act[ci][cj];
    trace.push({ action: a, i: ci, j: cj });
    if (a === '1:1') {
      ci -= 1;
      cj -= 1;
    } else if (a === '2:1' || a === '2:1_split') {
      ci -= 2;
      cj -= 1;
    } else if (a === '1:0') {
      ci -= 1;
    } else {
      cj -= 1;
    }
  }
  trace.reverse();

  const out: HsmmAlignedBrick[] = [];
  for (const step of trace) {
    if (step.action === '1:1') {
      out.push(buildBrickFromToken(tokens[step.i - 1], events[step.j - 1]));
    } else if (step.action === '2:1') {
      const tokA = tokens[step.i - 2];
      const tokB = tokens[step.i - 1];
      const ev = events[step.j - 1];
      const gP = audioToGrid(ev.pCenterSec);
      const distA = tokA.expectedGridSec !== undefined ? Math.abs(gP - tokA.expectedGridSec) : 0;
      const distB = tokB.expectedGridSec !== undefined ? Math.abs(gP - tokB.expectedGridSec) : 1;
      const host = distB < distA * 0.72 && tokA.beatKey !== tokB.beatKey ? tokB : tokA;
      out.push(
        buildBrickFromToken(
          host,
          ev,
          formatPtBrSynalepha(tokA.text, tokB.text),
          [tokA.index, tokB.index],
          tokB.hasTrailingPickup
        )
      );
    } else if (step.action === '2:1_split') {
      const tokA = tokens[step.i - 2];
      const tokB = tokens[step.i - 1];
      const [evA, evB] = splitLongLegatoEventIntoTwo(events[step.j - 1], pCenterProfile, analyticalCurve);
      out.push(buildBrickFromToken(tokA, evA));
      out.push(buildBrickFromToken(tokB, evB));
    } else if (step.action === '0:1_melisma' && out.length > 0) {
      out[out.length - 1].melismaEvents.push(events[step.j - 1]);
    } else if (step.action === '1:0' && out.length > 0) {
      const dropped = tokens[step.i - 1];
      const prevBrick = out[out.length - 1];
      if (canApplyPtBrApocope(dropped, prevBrick.primaryEvent, audioToGrid)) {
        prevBrick.syllable = mergeTwoSyllables(prevBrick.syllable, dropped.text);
        prevBrick.tokenIndices.push(dropped.index);
      }
    }
  }

  return out;
}
