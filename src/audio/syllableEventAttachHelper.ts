/**
 * syllableEventAttachHelper.ts
 * Attachement monotone par programmation dynamique entre briques syllabiques manuelles/ancrées
 * et événements acoustiques continus `VocalAcousticEvent[]` (Lot 7c) :
 * - Capture infaillible des arches vocales et battues `/ɾ/`, liquides, nasales, hiatus (`legato_melisma`)
 * - Score de recouvrement temporel (`overlapRatio`) et coût d'abandon proportionnel à la saillance vocale.
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import { classifySyllablePhoneticOnset, type PhoneticPCenterProfile } from './pCenterPhoneticDetector';
import { segmentVocalAcousticEvents } from './vocalEventSegmenter';
import type { VocalAcousticEvent } from './vocalEventTypes';
import type { AlignedSyllableWindow } from './syllableVocalDtwAligner';
import { MIN_LEGATO_SPLIT_EVENT_DUR_SEC } from './vocalHsmmCostHelpers';
import { splitLongLegatoEventIntoTwo } from './vocalHsmmPlateauSplitter';

export interface DtwBrickDescriptor {
  rootIndex: number;
  endIndex: number;
  nomStart: number;
  nomEnd: number;
  expStart: number;
  expEnd: number;
  isWeakFinal: boolean;
}

type AttachAction = '1:1' | '2:1_split' | '1:0' | '0:1';

/**
 * Indique si l'attaque syllabique commence par une voyelle, battue `/ɾ/`, liquide ou sonante douce
 * pouvant légitimement s'enchaîner en `legato_melisma` sans rupture consonantique sourde.
 */
export function isSoftLegatoSyllableOnset(syllableText?: string | null): boolean {
  const cls = classifySyllablePhoneticOnset(syllableText).onsetClass;
  return cls === 'vowel' || cls === 'voiced_stop_flap' || cls === 'voiced_sonorant_fricative';
}

/**
 * Calcule la saillance vocale normalisée `[0, 1]` d'un événement acoustique (énergie, durée, confiance).
 */
export function computeVocalEventSalience(ev: VocalAcousticEvent, maxPeakE: number): number {
  const durSec = Math.max(0, ev.vowelEndSec - ev.pCenterSec);
  const durNorm = Math.min(1, durSec / 0.16);
  const energyNorm = Math.min(1, ev.peakVowelEnergy / Math.max(1e-4, maxPeakE));
  const confNorm = Math.min(1, Math.max(0, ev.meanConfidence));
  return Math.min(1, 0.45 * energyNorm + 0.40 * durNorm + 0.15 * confNorm);
}

function scoreBrickToEvent(
  brick: DtwBrickDescriptor,
  ev: VocalAcousticEvent,
  beatDurationSec: number,
  maxPeakE: number,
  hasOverlappingEvent: boolean,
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
    timeCost = dt >= -0.045
      ? 0.55 * Math.pow(dt / 0.14, 2)
      : 1.65 * Math.pow((dt + 0.045) / 0.08, 2) + 0.25;
  } else {
    timeCost = 0.72 * Math.pow(dt / 0.14, 2);
  }

  const isExplicitMel = (syllableText || '').trim() === '_';
  let kindCost = 0;
  if (ev.onsetKind === 'legato_melisma' && !isExplicitMel) {
    kindCost = isSoftLegatoSyllableOnset(syllableText) || Math.abs(dt) <= 0.11 ? 0.08 : 0.35;
  } else if (ev.onsetKind === 'legato_melisma' && isExplicitMel) {
    kindCost = -0.35;
  } else if (ev.onsetKind !== 'legato_melisma' && !isExplicitMel) {
    kindCost = -0.30;
  }

  const expDur = Math.max(0.03, brick.expEnd - brick.expStart);
  const overlapSec = Math.max(
    0,
    Math.min(brick.expEnd, ev.vowelEndSec) - Math.max(brick.expStart, ev.pCenterSec)
  );
  const overlapRatio = Math.min(1, overlapSec / expDur);
  const overlapReward = -0.55 * overlapRatio;
  const endedBeforeStartPenalty =
    hasOverlappingEvent && ev.vowelEndSec <= brick.expStart + 0.015 ? 2.40 : 0;

  const salience = computeVocalEventSalience(ev, maxPeakE);
  const salienceReward = -0.65 * salience - 0.20 * Math.min(1, ev.meanConfidence);
  return timeCost + kindCost + overlapReward + endedBeforeStartPenalty + salienceReward;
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
  const maxPeakE = Math.max(1e-4, ...events.map((e) => e.peakVowelEnergy));
  const hasOverlappingEvent = bricks.map((b) =>
    events.some((e) => Math.min(b.expEnd, e.vowelEndSec) - Math.max(b.expStart, e.pCenterSec) > 0.015)
  );

  const dp: number[][] = Array.from({ length: N + 1 }, () => new Array<number>(M + 1).fill(Infinity));
  const act: AttachAction[][] = Array.from({ length: N + 1 }, () => new Array<AttachAction>(M + 1).fill('1:0'));
  dp[0][0] = 0;

  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= M; j++) {
      const cur = dp[i][j];
      if (!Number.isFinite(cur)) continue;

      if (i < N && j < M) {
        const matchCost = scoreBrickToEvent(
          bricks[i],
          events[j],
          beatDurationSec,
          maxPeakE,
          hasOverlappingEvent[i],
          steps[bricks[i].rootIndex]?.syllable
        );
        if (Number.isFinite(matchCost) && cur + matchCost < dp[i + 1][j + 1]) {
          dp[i + 1][j + 1] = cur + matchCost;
          act[i + 1][j + 1] = '1:1';
        }
        if (i + 1 < N && !bricks[i + 1].isWeakFinal && events[j].onsetKind !== 'legato_melisma') {
          const evDur = events[j].vowelEndSec - events[j].pCenterSec;
          const coversBoth =
            evDur >= MIN_LEGATO_SPLIT_EVENT_DUR_SEC &&
            events[j].pCenterSec <= bricks[i + 1].expStart + 0.035 &&
            events[j].vowelEndSec >= bricks[i + 1].expStart - 0.055;
          if (coversBoth && Number.isFinite(matchCost) && cur + matchCost + 1.85 < dp[i + 2][j + 1]) {
            dp[i + 2][j + 1] = cur + matchCost + 1.85;
            act[i + 2][j + 1] = '2:1_split';
          }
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
        const salience = computeVocalEventSalience(events[j], maxPeakE);
        const skipCost = 0.55 + 1.85 * salience;
        if (cur + skipCost < dp[i][j + 1]) {
          dp[i][j + 1] = cur + skipCost;
          act[i][j + 1] = '0:1';
        }
      }
    }
  }

  const matchedEv = new Array<VocalAcousticEvent | null>(N).fill(null);
  const matchedIdx = new Array<number>(N).fill(-1);
  let ci = N;
  let cj = M;
  while (ci > 0 || cj > 0) {
    const a = act[ci][cj];
    if (a === '1:1') {
      matchedIdx[ci - 1] = cj - 1;
      matchedEv[ci - 1] = events[cj - 1];
      ci -= 1;
      cj -= 1;
    } else if (a === '2:1_split') {
      const [evA, evB] = splitLongLegatoEventIntoTwo(events[cj - 1], pCenterProfile, pitchCurve);
      matchedIdx[ci - 2] = cj - 1;
      matchedIdx[ci - 1] = cj - 1;
      matchedEv[ci - 2] = evA;
      matchedEv[ci - 1] = evB;
      ci -= 2;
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
    const ev = matchedEv[k];
    if (evIdx < 0 || !ev) {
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
    const isFirstOfSplit = k + 1 < N && matchedIdx[k + 1] === evIdx;
    let endSec = ev.vowelEndSec;
    if (!isFirstOfSplit) {
      for (let m = evIdx + 1; m < M; m++) {
        if (claimedEvent[m] || events[m].onsetKind !== 'legato_melisma') break;
        if (events[m].pCenterSec - endSec > 0.025) break;
        if (Math.abs(events[m].preliminaryMidiFloat - ev.preliminaryMidiFloat) >= 0.80) break;
        endSec = Math.max(endSec, events[m].vowelEndSec);
      }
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
