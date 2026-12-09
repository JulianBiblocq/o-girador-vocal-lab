/**
 * vocalHsmmTieExtender.ts
 * Prolongation acoustique des liaisons `───` sur plusieurs temps/mesures (avec traversée
 * transparente des pas `tripletSlot === 'unused'`) et report physique sur le temps de sortie `+T1`.
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import { getStepTimeWindowSec } from '../utils/tripletBeatHelper';
import { isVoicedPitchPoint } from './pitchCurveCleaner';
import type { HsmmAlignedBrick, HsmmBeatSlotInfo } from './vocalHsmmTokenBuilder';

const EXIT_BEAT_SPILLOVER_MIN_FRAC = 0.92;
const EXIT_BEAT_PREV_MAX_FRAC = 0.85;

/**
 * Déporte la dernière syllabe d'un temps final ancré vers le temps suivant vide non ancré
 * (ex. `+T1` pour `Cangarus[1]su`, `maraca[1]tu`, `de norte a [1]sul`) lorsque son P-Center
 * tombe physiquement sur la tête du temps suivant (`>= 0.92 T`).
 */
export function redistributeExitBeatSpillover(
  byBeat: Map<string, HsmmAlignedBrick[]>,
  beatSlots: HsmmBeatSlotInfo[],
  audioToGrid: (audioSec: number) => number,
  beatDurationSec: number
): void {
  if (beatDurationSec <= 0) {
    return;
  }
  for (let bIdx = 0; bIdx + 1 < beatSlots.length; bIdx++) {
    const slot = beatSlots[bIdx];
    const nextSlot = beatSlots[bIdx + 1];
    if (nextSlot.anchor || nextSlot.isRest || nextSlot.isInitialRest || nextSlot.isSustainedHold) {
      continue;
    }
    if ((byBeat.get(nextSlot.beatKey)?.length ?? 0) > 0) {
      continue;
    }
    const bricks = byBeat.get(slot.beatKey);
    if (!bricks || bricks.length < 2 || bricks.every((b) => b.hasExplicitSubdivs)) {
      continue;
    }
    const lastBrick = bricks[bricks.length - 1];
    const prevBrick = bricks[bricks.length - 2];
    const lastFrac = (audioToGrid(lastBrick.primaryEvent.pCenterSec) - slot.beatStartSec) / beatDurationSec;
    const prevFrac = (audioToGrid(prevBrick.primaryEvent.pCenterSec) - slot.beatStartSec) / beatDurationSec;
    if (lastFrac >= EXIT_BEAT_SPILLOVER_MIN_FRAC && prevFrac <= EXIT_BEAT_PREV_MAX_FRAC) {
      byBeat.set(slot.beatKey, bricks.slice(0, -1));
      byBeat.set(nextSlot.beatKey, [
        {
          ...lastBrick,
          beatKey: nextSlot.beatKey,
          beatStartStep: nextSlot.beatStartStep,
          beatEndStep: nextSlot.beatEndStep,
          expectedSubdiv: 0,
          isDownbeatLocked: true,
          hasLeadingRest: false,
          hasExplicitSubdivs: false,
        },
      ]);
    }
  }
}

function hasCoherentVoicedCurveInStep(
  analyticalCurve: PitchCurvePoint[],
  audioToGrid: (t: number) => number,
  winStartSec: number,
  winEndSec: number,
  refMidi: number
): boolean {
  if (!analyticalCurve?.length) {
    return false;
  }
  let voicedHits = 0;
  let totalPoints = 0;
  for (const pt of analyticalCurve) {
    const gT = audioToGrid(pt.audioTimeSec ?? pt.timeSec);
    if (gT < winStartSec || gT > winEndSec) continue;
    totalPoints++;
    if (!pt.isBridge && isVoicedPitchPoint(pt) && Math.abs(pt.midiFloat - refMidi) <= 1.75) {
      voicedHits++;
    }
  }
  return voicedHits >= 2 && voicedHits >= totalPoints * 0.35;
}

/**
 * Prolonge les tenues `───` sur les pas couverts par la durée vocalique réelle ou par un slot
 * `isSustainedHold` voisé, sans jamais activer un pas `tripletSlot === 'unused'` ni rompre
 * une tenue franchissant le 4e pas fantôme d'un triolet vers le temps suivant.
 */
export function extendTiesAcrossSustainedSpans(params: {
  steps: VocalStepData[];
  beatSlots: HsmmBeatSlotInfo[];
  analyticalCurve: PitchCurvePoint[];
  audioToGrid: (t: number) => number;
  gridStartSec: number;
  beatDurationSec: number;
  trimEndSec: number;
  sustainReleaseFloorDbDelta?: number;
}): void {
  const {
    steps, beatSlots, analyticalCurve, audioToGrid, gridStartSec, beatDurationSec, trimEndSec,
    sustainReleaseFloorDbDelta = 0,
  } = params;
  const blockedStep = new Uint8Array(steps.length);
  const holdSlotStep = new Uint8Array(steps.length);

  for (const slot of beatSlots) {
    if (slot.isInitialRest || (slot.isRest && !slot.isSustainedHold)) {
      for (let i = slot.beatStartStep; i < slot.beatEndStep && i < steps.length; i++) {
        blockedStep[i] = 1;
      }
    } else if (slot.isExplicitLeadingSilence && slot.beatStartStep < steps.length) {
      blockedStep[slot.beatStartStep] = 1;
    }
    if (slot.isSustainedHold) {
      for (let i = slot.beatStartStep; i < slot.beatEndStep && i < steps.length; i++) {
        holdSlotStep[i] = 1;
      }
    }
  }

  for (let i = 0; i < steps.length; i++) {
    const root = steps[i];
    if (root.tripletSlot === 'unused' || !root.active || root.isTie || root.note === '───') {
      continue;
    }
    const endGridSec =
      root.audioEndSec !== undefined
        ? audioToGrid(root.audioEndSec)
        : getStepTimeWindowSec(steps, i, gridStartSec, beatDurationSec, false).endSec;
    const refMidi = root.originalVoiceMidi ?? root.midiNumber ?? 60;

    for (let j = i + 1; j < steps.length; j++) {
      if (steps[j].tripletSlot === 'unused') {
        continue;
      }
      if (blockedStep[j] || (steps[j].active && !steps[j].isTie && steps[j].note !== '───')) {
        break;
      }
      const win = getStepTimeWindowSec(steps, j, gridStartSec, beatDurationSec, false);
      if (win.startSec >= trimEndSec) {
        break;
      }
      const minCover = sustainReleaseFloorDbDelta !== 0
        ? Math.max(0.012, Math.min(0.055, Math.min(0.028, win.durationSec * 0.28) + sustainReleaseFloorDbDelta * 0.0025))
        : Math.min(0.028, win.durationSec * 0.28);
      const coveredByEvent = endGridSec - win.startSec >= minCover;
      const coveredByHoldVoicing =
        !coveredByEvent &&
        holdSlotStep[j] === 1 &&
        hasCoherentVoicedCurveInStep(analyticalCurve, audioToGrid, win.startSec, win.endSec, refMidi);

      if (!coveredByEvent && !coveredByHoldVoicing) {
        break;
      }
      steps[j] = {
        ...steps[j],
        active: true,
        note: '───',
        midiNumber: root.midiNumber,
        syllable: '',
        syllableAttack: false,
        isMelisma: false,
        isAutoMelisma: false,
        isTie: true,
        velocity: 90,
        isUncertain: false,
        alternativeNote: undefined,
        doubtReason: undefined,
      };
    }
  }
}
