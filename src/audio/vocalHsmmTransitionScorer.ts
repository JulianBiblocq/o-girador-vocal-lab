/**
 * vocalHsmmTransitionScorer.ts
 * Programmation dynamique Semi-Markov (`HSMM`) associant de façon globalement optimale
 * Syllabes <-> `VocalAcousticEvent[]` <-> Grille Maracatu (`1:1`, synalèphe PT-BR `2:1`,
 * mélisme legato `0:1_melisma`, apocope finale atone `1:0` sans vol de trames).
 */
import { mergeTwoSyllables } from '../utils/syllableImpulseMerger';
import {
  evaluatePtBrSynalephaPair,
  formatPtBrSynalepha,
  isPtBrWeakFinalAtoneSyllable,
} from '../utils/ptBrSynalephaHelper';
import type { VocalAcousticEvent } from './vocalEventTypes';
import type { HsmmAlignedBrick, HsmmSyllableToken } from './vocalHsmmTokenBuilder';

type HsmmAction = '1:1' | '2:1' | '1:0' | '0:1_melisma' | '0:1_skip';

function mod12Dist(a: number, b: number): number {
  const d = Math.abs(a - b) % 12;
  return Math.min(d, 12 - d);
}

function huberTimeCost(dtAbsSec: number, thresholdSec = 0.32): number {
  if (dtAbsSec <= thresholdSec) {
    return 0.72 * (dtAbsSec / 0.20) * (dtAbsSec / 0.20);
  }
  const base = 0.72 * (thresholdSec / 0.20) * (thresholdSec / 0.20);
  return base + 1.8 * (dtAbsSec - thresholdSec);
}

function buildRefTargetsForTokens(
  tokenCount: number,
  events: VocalAcousticEvent[],
  refs: number[] | null | undefined
): Array<number | null> {
  const valid = (refs || []).filter((m) => Number.isFinite(m) && m >= 24 && m <= 108);
  if (!valid.length || tokenCount === 0) {
    return new Array(tokenCount).fill(null);
  }
  const voicedMidis = events.map((e) => e.preliminaryMidiFloat).filter((m) => m >= 24 && m <= 108).sort((a, b) => a - b);
  const medVoice = voicedMidis.length ? voicedMidis[Math.floor(voicedMidis.length / 2)] : valid[0];
  const sortedRefs = [...valid].sort((a, b) => a - b);
  const medRef = sortedRefs[Math.floor(sortedRefs.length / 2)];
  const octShift = Math.abs(medVoice - medRef) >= 9.5 ? Math.round((medVoice - medRef) / 12) * 12 : 0;
  return Array.from({ length: tokenCount }, (_, k) => {
    const idx =
      valid.length === tokenCount
        ? k
        : Math.min(valid.length - 1, Math.round((k * (valid.length - 1)) / Math.max(1, tokenCount - 1)));
    return valid[idx] + octShift;
  });
}

/**
 * Exécute la programmation dynamique Semi-Markov monotone Syllabes <-> `VocalAcousticEvent[]`
 * en arbitrant `1:1`, synalèphe `2:1` (`CV+V` / `V+V`), mélisme `0:1_melisma` et apocope `1:0`.
 */
export function runVocalHsmmDp(params: {
  tokens: HsmmSyllableToken[];
  events: VocalAcousticEvent[];
  audioToGrid: (audioSec: number) => number;
  beatDurationSec: number;
  referenceMidiNotes?: number[] | null;
}): HsmmAlignedBrick[] {
  const { tokens, events, audioToGrid, beatDurationSec, referenceMidiNotes } = params;
  const S = tokens.length;
  const E = events.length;
  if (S === 0 || E === 0) return [];

  const maxPeakE = Math.max(1e-4, ...events.map((e) => e.peakVowelEnergy));
  const refs = buildRefTargetsForTokens(S, events, referenceMidiNotes);

  const dp: number[][] = Array.from({ length: S + 1 }, () => new Array<number>(E + 1).fill(Infinity));
  const act: HsmmAction[][] = Array.from({ length: S + 1 }, () => new Array<HsmmAction>(E + 1).fill('1:0'));
  dp[0][0] = 0;

  const eventMatchCost = (tok: HsmmSyllableToken, ev: VocalAcousticEvent, tokIdx: number): number => {
    const gP = audioToGrid(ev.pCenterSec);
    const timeCost = tok.expectedGridSec !== undefined ? huberTimeCost(Math.abs(gP - tok.expectedGridSec)) : 0;
    const beatStartSec =
      tok.expectedGridSec !== undefined ? tok.expectedGridSec - (tok.expectedSubdiv * beatDurationSec) / 4 : gP;
    const beatBonus =
      tok.expectedGridSec !== undefined && gP >= beatStartSec - 0.06 && gP <= beatStartSec + beatDurationSec + 0.06
        ? -0.25
        : 0;
    const salience = -0.35 * Math.min(1.2, ev.peakVowelEnergy / maxPeakE + 0.25) - 0.25 * ev.meanConfidence;
    const refM = refs[tokIdx];
    const refCost = refM !== null ? mod12Dist(ev.preliminaryMidiFloat, refM) * 0.45 : 0;
    let melCost = 0;
    if (ev.onsetKind === 'legato_melisma' && !tok.isExplicitMelisma) melCost = 1.7;
    else if (ev.onsetKind === 'legato_melisma' && tok.isExplicitMelisma) melCost = -0.55;
    else if (ev.onsetKind !== 'legato_melisma' && tok.isExplicitMelisma) melCost = 0.65;
    return timeCost + beatBonus + salience + refCost + melCost;
  };

  for (let i = 0; i <= S; i++) {
    for (let j = 0; j <= E; j++) {
      const cur = dp[i][j];
      if (!Number.isFinite(cur)) continue;

      if (i < S && j < E) {
        const c11 = cur + eventMatchCost(tokens[i], events[j], i);
        if (c11 < dp[i + 1][j + 1]) {
          dp[i + 1][j + 1] = c11;
          act[i + 1][j + 1] = '1:1';
        }
      }

      if (i + 1 < S && j < E) {
        const tokA = tokens[i];
        const tokB = tokens[i + 1];
        const ev = events[j];
        if (ev.onsetKind !== 'legato_melisma' && !tokA.isExplicitMelisma && !tokB.isExplicitMelisma) {
          const synEval = evaluatePtBrSynalephaPair(tokA.text, tokB.text, tokA.isWordEnd);
          if (synEval.eligible) {
            const gP = audioToGrid(ev.pCenterSec);
            const tCost =
              tokA.expectedGridSec !== undefined && tokB.expectedGridSec !== undefined
                ? Math.min(
                    huberTimeCost(Math.abs(gP - tokA.expectedGridSec)),
                    huberTimeCost(Math.abs(gP - 0.5 * (tokA.expectedGridSec + tokB.expectedGridSec)))
                  )
                : 0;
            const salience = -0.35 * Math.min(1.2, ev.peakVowelEnergy / maxPeakE + 0.25) - 0.25 * ev.meanConfidence;
            const baseSynCost = synEval.kind === 'vv_pure' ? 0.25 : 0.45;
            const c21 = cur + baseSynCost + tCost + salience;
            if (c21 < dp[i + 2][j + 1]) {
              dp[i + 2][j + 1] = c21;
              act[i + 2][j + 1] = '2:1';
            }
          }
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
        const isWeakFinal = isPtBrWeakFinalAtoneSyllable(tok.text, tok.prevWasWordEnd);
        const dropCost = tok.isExplicitMelisma ? 1.40 : isWeakFinal ? (tok.isPhraseFinal ? 2.75 : 3.05) : 5.20;
        const c10 = cur + dropCost;
        if (c10 < dp[i + 1][j]) {
          dp[i + 1][j] = c10;
          act[i + 1][j] = '1:0';
        }
      }

      if (j < E) {
        const c01 = cur + 3.20;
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
    } else if (a === '2:1') {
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
      const tok = tokens[step.i - 1];
      const ev = events[step.j - 1];
      out.push({
        tokenIndices: [tok.index],
        syllable: tok.text,
        primaryEvent: ev,
        melismaEvents: [],
        anchorIndex: tok.anchorIndex,
        beatKey: tok.beatKey,
        beatStartStep: tok.beatStartStep,
        beatEndStep: tok.beatEndStep,
        expectedSubdiv: tok.expectedSubdiv,
        expectedGridSec: tok.expectedGridSec,
        isExplicitMelisma: tok.isExplicitMelisma,
        hasExplicitSubdivs: tok.hasExplicitSubdivs,
        isDownbeatLocked: tok.isDownbeatLocked,
        hasLeadingRest: tok.hasLeadingRest,
        hasTrailingPickup: tok.hasTrailingPickup,
      });
    } else if (step.action === '2:1') {
      const tokA = tokens[step.i - 2];
      const tokB = tokens[step.i - 1];
      const ev = events[step.j - 1];
      const gP = audioToGrid(ev.pCenterSec);
      const distA = tokA.expectedGridSec !== undefined ? Math.abs(gP - tokA.expectedGridSec) : 0;
      const distB = tokB.expectedGridSec !== undefined ? Math.abs(gP - tokB.expectedGridSec) : 1;
      const host = distB < distA * 0.72 && tokA.beatKey !== tokB.beatKey ? tokB : tokA;
      out.push({
        tokenIndices: [tokA.index, tokB.index],
        syllable: formatPtBrSynalepha(tokA.text, tokB.text),
        primaryEvent: ev,
        melismaEvents: [],
        anchorIndex: host.anchorIndex,
        beatKey: host.beatKey,
        beatStartStep: host.beatStartStep,
        beatEndStep: host.beatEndStep,
        expectedSubdiv: host.expectedSubdiv,
        expectedGridSec: host.expectedGridSec,
        isExplicitMelisma: false,
        hasExplicitSubdivs: host.hasExplicitSubdivs,
        isDownbeatLocked: host.isDownbeatLocked,
        hasLeadingRest: host.hasLeadingRest,
        hasTrailingPickup: tokB.hasTrailingPickup,
      });
    } else if (step.action === '0:1_melisma' && out.length > 0) {
      out[out.length - 1].melismaEvents.push(events[step.j - 1]);
    } else if (step.action === '1:0' && out.length > 0) {
      const dropped = tokens[step.i - 1];
      if (!dropped.isExplicitMelisma && !dropped.prevWasWordEnd && isPtBrWeakFinalAtoneSyllable(dropped.text, dropped.prevWasWordEnd)) {
        out[out.length - 1].syllable = mergeTwoSyllables(out[out.length - 1].syllable, dropped.text);
        out[out.length - 1].tokenIndices.push(dropped.index);
      }
    }
  }

  return out;
}
