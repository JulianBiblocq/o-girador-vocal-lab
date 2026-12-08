/**
 * syllableEventAttachHelper.ts
 * Attachement monotone par programmation dynamique entre briques syllabiques manuelles/ancrées
 * et événements acoustiques continus `VocalAcousticEvent[]` (Lot 7) :
 * - Décale les attentes selon `(t1Sec, grooveOffsetSec, alphaRubato)`
 * - Capture fidèlement les levées *laid-back* (ex. 4e double-croche de T4 débordant sur T1)
 *   sans jamais retomber sur la queue de la syllabe précédente.
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import type { PhoneticPCenterProfile } from './pCenterPhoneticDetector';
import { segmentVocalAcousticEvents } from './vocalEventSegmenter';
import type { VocalAcousticEvent } from './vocalEventTypes';
import type { AlignedSyllableWindow } from './syllableVocalDtwAligner';

export interface DtwBrickDescriptor {
  rootIndex: number;
  endIndex: number;
  nomStart: number;
  nomEnd: number;
  expStart: number;
  expEnd: number;
  isWeakFinal: boolean;
}

type AttachAction = '1:1' | '1:0' | '0:1';

function scoreBrickToEvent(
  brick: DtwBrickDescriptor,
  ev: VocalAcousticEvent,
  beatDurationSec: number,
  syllableText?: string
): number {
  const nomDur = Math.max(0.03, brick.nomEnd - brick.nomStart);
  const isShortPickup = nomDur <= beatDurationSec * 0.45;
  const dt = ev.pCenterSec - brick.expStart;
  const minDt = isShortPickup ? -0.165 : -0.175;
  const maxDt = isShortPickup ? 0.215 : 0.195;
  if (dt < minDt || dt > maxDt) return Infinity;

  let timeCost: number;
  if (isShortPickup) {
    // Tolérance généreuse en retard laid-back (+215 ms), frein si on remonte dans la syllabe précédente
    timeCost = dt >= -0.045
      ? 0.55 * Math.pow(dt / 0.14, 2)
      : 1.65 * Math.pow((dt + 0.045) / 0.08, 2) + 0.25;
  } else {
    timeCost = 0.72 * Math.pow(dt / 0.14, 2);
  }

  const isExplicitMel = (syllableText || '').trim() === '_';
  let kindCost = 0;
  if (ev.onsetKind === 'legato_melisma' && !isExplicitMel) kindCost = 1.45;
  else if (ev.onsetKind === 'legato_melisma' && isExplicitMel) kindCost = -0.35;
  else if (ev.onsetKind !== 'legato_melisma' && !isExplicitMel) kindCost = -0.30;

  const salienceReward = -0.32 * Math.min(1.1, ev.meanConfidence + 0.25) - 0.18 * Math.min(1.0, ev.peakVowelEnergy * 4);
  return timeCost + kindCost + salienceReward;
}

/**
 * Tente un alignement monotone exclusif `1:1` entre les briques de la grille et `VocalAcousticEvent[]`.
 * Retourne `null` si aucun événement acoustique n'est exploitable (repli DTW trame-à-trame).
 */
export function alignBricksToVocalEventsMonotone(params: {
  bricks: DtwBrickDescriptor[];
  steps: VocalStepData[];
  pitchCurve: PitchCurvePoint[];
  pcm?: Float32Array | null;
  sampleRate?: number;
  beatDurationSec: number;
  pCenterProfile?: PhoneticPCenterProfile;
}): Array<AlignedSyllableWindow | null> | null {
  const { bricks, steps, pitchCurve, pcm, sampleRate, beatDurationSec, pCenterProfile } = params;
  if (!pcm?.length || !sampleRate || sampleRate <= 0 || bricks.length === 0) return null;

  const events = segmentVocalAcousticEvents(pcm, sampleRate, pitchCurve, { pCenterProfile });
  if (events.length === 0) return null;

  const N = bricks.length;
  const M = events.length;
  const dp: number[][] = Array.from({ length: N + 1 }, () => new Array<number>(M + 1).fill(Infinity));
  const act: AttachAction[][] = Array.from({ length: N + 1 }, () => new Array<AttachAction>(M + 1).fill('1:0'));
  dp[0][0] = 0;

  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= M; j++) {
      const cur = dp[i][j];
      if (!Number.isFinite(cur)) continue;

      if (i < N && j < M) {
        const matchCost = scoreBrickToEvent(bricks[i], events[j], beatDurationSec, steps[bricks[i].rootIndex]?.syllable);
        if (Number.isFinite(matchCost) && cur + matchCost < dp[i + 1][j + 1]) {
          dp[i + 1][j + 1] = cur + matchCost;
          act[i + 1][j + 1] = '1:1';
        }
      }
      if (i < N) {
        const dropCost = bricks[i].isWeakFinal ? 2.15 : 4.20;
        if (cur + dropCost < dp[i + 1][j]) {
          dp[i + 1][j] = cur + dropCost;
          act[i + 1][j] = '1:0';
        }
      }
      if (j < M) {
        const skipCost = events[j].onsetKind === 'legato_melisma' ? 0.40 : 1.15;
        if (cur + skipCost < dp[i][j + 1]) {
          dp[i][j + 1] = cur + skipCost;
          act[i][j + 1] = '0:1';
        }
      }
    }
  }

  const matchedIdx = new Array<number>(N).fill(-1);
  let ci = N;
  let cj = M;
  while (ci > 0 || cj > 0) {
    const a = act[ci][cj];
    if (a === '1:1') {
      matchedIdx[ci - 1] = cj - 1;
      ci -= 1;
      cj -= 1;
    } else if (a === '1:0') {
      ci -= 1;
    } else {
      cj -= 1;
    }
  }

  if (matchedIdx.every((idx) => idx === -1)) return null;
  const claimedEvent = new Uint8Array(M);
  for (const idx of matchedIdx) {
    if (idx >= 0) claimedEvent[idx] = 1;
  }

  return bricks.map((b, k) => {
    const evIdx = matchedIdx[k];
    if (evIdx < 0) {
      return b.isWeakFinal
        ? {
            rootIndex: b.rootIndex,
            endIndex: b.endIndex,
            nomStartSec: b.nomStart,
            nomEndSec: b.nomEnd,
            audioStartSec: b.expStart,
            audioEndSec: b.expEnd,
            hasVoicedIsland: false,
          }
        : null;
    }
    const ev = events[evIdx];
    let endSec = ev.vowelEndSec;
    // Rattache les continuations `legato_melisma` contiguës non consommées (ex. scoop d'attaque)
    for (let m = evIdx + 1; m < M; m++) {
      if (claimedEvent[m] || events[m].onsetKind !== 'legato_melisma') break;
      if (events[m].pCenterSec - endSec > 0.025) break;
      endSec = Math.max(endSec, events[m].vowelEndSec);
    }
    return {
      rootIndex: b.rootIndex,
      endIndex: b.endIndex,
      nomStartSec: b.nomStart,
      nomEndSec: b.nomEnd,
      audioStartSec: Math.round(ev.pCenterSec * 1000) / 1000,
      audioEndSec: Math.round(endSec * 1000) / 1000,
      hasVoicedIsland: true,
      physicalOnsetSec: Math.round(ev.physicalOnsetSec * 1000) / 1000,
      pCenterSec: Math.round(ev.pCenterSec * 1000) / 1000,
    };
  });
}
