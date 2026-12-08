/**
 * vocalHsmmGridPlacer.ts
 * Placement sur la grille métrique Maracatu des briques alignées par le HSMM
 * (`placeAlignedBricksOnGrid`) avec respect strict de `grammarVersion: 2` (`0 / 𝄽`, `_`, `───`)
 * et prolongation acoustique exacte des tenues multi-temps / multi-mesures sans inventer de silence.
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import { midiToNoteName } from '../utils/noteUtils';
import { getStepTimeWindowSec } from '../utils/tripletBeatHelper';
import { isVoicedPitchPoint } from './pitchCurveCleaner';
import type { VocalAcousticEvent } from './vocalEventTypes';
import { computeVowelOnsetStrength, scoreMaracatuSubBeatPattern } from './maracatuSubBeatAligner';
import type { HsmmAlignedBrick, HsmmBeatSlotInfo } from './vocalHsmmTokenBuilder';

function createEmptyGridSteps(beatSlots: HsmmBeatSlotInfo[]): VocalStepData[] {
  const steps: VocalStepData[] = [];
  for (const slot of beatSlots) {
    const isExplicitRest = slot.isInitialRest || (slot.isRest && !slot.isSustainedHold);
    for (let s = 0; s < slot.resolution; s++) {
      steps.push({
        stepIndex: steps.length,
        active: false,
        note: '',
        midiNumber: isExplicitRest ? null : 0,
        velocity: 0,
        decay: slot.stepDurationSec,
      });
    }
  }
  return steps;
}

function placeBrickRootOnStep(
  steps: VocalStepData[],
  stepIdx: number,
  syllable: string,
  ev: VocalAcousticEvent,
  isMelisma: boolean,
  pitchOffsetSemitones: number
): void {
  const rawMidi = ev.preliminaryMidiFloat + pitchOffsetSemitones;
  const roundedMidi = Math.max(24, Math.min(108, Math.round(rawMidi)));
  steps[stepIdx] = {
    ...steps[stepIdx],
    active: true,
    note: midiToNoteName(roundedMidi),
    midiNumber: roundedMidi,
    originalVoiceMidi: Math.round(rawMidi * 100) / 100,
    syllable: isMelisma ? '_' : syllable,
    syllableAttack: !isMelisma,
    isMelisma,
    isTie: false,
    velocity: 100,
    physicalOnsetSec: ev.physicalOnsetSec,
    pCenterSec: ev.pCenterSec,
    audioStartSec: ev.pCenterSec,
    audioEndSec: ev.vowelEndSec,
  };
}

function tryMergeIsoPitchMelisma(
  prevStep: VocalStepData,
  melEv: VocalAcousticEvent,
  pitchOffsetSemitones: number
): boolean {
  const melRawMidi = melEv.preliminaryMidiFloat + pitchOffsetSemitones;
  const prevRawMidi = prevStep.originalVoiceMidi ?? prevStep.midiNumber ?? melRawMidi;
  if (Math.abs(melRawMidi - prevRawMidi) < 0.75) {
    prevStep.audioEndSec = Math.max(prevStep.audioEndSec ?? melEv.vowelEndSec, melEv.vowelEndSec);
    return true;
  }
  return false;
}

function hasCoherentVoicedCurveInStep(
  analyticalCurve: PitchCurvePoint[],
  audioToGrid: (t: number) => number,
  winStartSec: number,
  winEndSec: number,
  refMidi: number
): boolean {
  if (!analyticalCurve?.length) return false;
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

function extendTiesAcrossSustainedSpans(params: {
  steps: VocalStepData[];
  beatSlots: HsmmBeatSlotInfo[];
  analyticalCurve: PitchCurvePoint[];
  audioToGrid: (t: number) => number;
  gridStartSec: number;
  beatDurationSec: number;
  trimEndSec: number;
}): void {
  const { steps, beatSlots, analyticalCurve, audioToGrid, gridStartSec, beatDurationSec, trimEndSec } = params;
  const blockedStep = new Uint8Array(steps.length);
  const holdSlotStep = new Uint8Array(steps.length);

  for (const slot of beatSlots) {
    if (slot.isInitialRest || (slot.isRest && !slot.isSustainedHold)) {
      for (let i = slot.beatStartStep; i < slot.beatEndStep && i < steps.length; i++) blockedStep[i] = 1;
    } else if (slot.isExplicitLeadingSilence && slot.beatStartStep < steps.length) {
      blockedStep[slot.beatStartStep] = 1;
    }
    if (slot.isSustainedHold) {
      for (let i = slot.beatStartStep; i < slot.beatEndStep && i < steps.length; i++) holdSlotStep[i] = 1;
    }
  }

  for (let i = 0; i < steps.length; i++) {
    const root = steps[i];
    if (!root.active || root.isTie || root.note === '───') continue;
    const endGridSec =
      root.audioEndSec !== undefined
        ? audioToGrid(root.audioEndSec)
        : getStepTimeWindowSec(steps, i, gridStartSec, beatDurationSec).endSec;
    const refMidi = root.originalVoiceMidi ?? root.midiNumber ?? 60;

    for (let j = i + 1; j < steps.length; j++) {
      if (blockedStep[j] || (steps[j].active && !steps[j].isTie && steps[j].note !== '───')) break;
      const win = getStepTimeWindowSec(steps, j, gridStartSec, beatDurationSec);
      if (win.startSec >= trimEndSec) break;
      const coveredByEvent = endGridSec - win.startSec >= Math.min(0.028, win.durationSec * 0.28);
      const coveredByHoldVoicing =
        !coveredByEvent &&
        holdSlotStep[j] === 1 &&
        hasCoherentVoicedCurveInStep(analyticalCurve, audioToGrid, win.startSec, win.endSec, refMidi);

      if (!coveredByEvent && !coveredByHoldVoicing) break;
      steps[j] = {
        ...steps[j],
        active: true,
        note: '───',
        midiNumber: root.midiNumber,
        syllable: '',
        syllableAttack: false,
        isMelisma: false,
        isTie: true,
        velocity: 90,
      };
    }
  }
}

/**
 * Projette les briques alignées `HsmmAlignedBrick[]` sur la grille de pas Maracatu
 * en plaçant les mélismes legato (`_`) et les liaisons (`───`) fidèles à la durée voisée réelle.
 */
export function placeAlignedBricksOnGrid(params: {
  alignedBricks: HsmmAlignedBrick[];
  beatSlots: HsmmBeatSlotInfo[];
  analyticalCurve: PitchCurvePoint[];
  audioToGrid: (t: number) => number;
  hasTimeAnchors: boolean;
  gridStartSec: number;
  beatDurationSec: number;
  trimEndSec: number;
  pitchOffsetSemitones: number;
}): VocalStepData[] {
  const {
    alignedBricks,
    beatSlots,
    analyticalCurve,
    audioToGrid,
    hasTimeAnchors,
    gridStartSec,
    beatDurationSec,
    trimEndSec,
    pitchOffsetSemitones,
  } = params;
  const steps = createEmptyGridSteps(beatSlots);
  if (alignedBricks.length === 0) return steps;

  if (hasTimeAnchors) {
    const byBeat = new Map<string, HsmmAlignedBrick[]>();
    for (const br of alignedBricks) {
      const arr = byBeat.get(br.beatKey);
      if (arr) arr.push(br);
      else byBeat.set(br.beatKey, [br]);
    }
    for (const slot of beatSlots) {
      const bricks = byBeat.get(slot.beatKey);
      if (!bricks?.length || slot.isInitialRest || (slot.isRest && !slot.isSustainedHold) || slot.isSustainedHold) {
        continue;
      }

      let subdivs: number[];
      const anchorSylCount = slot.anchor?.syllables?.length ?? 0;
      if (
        bricks.length <= slot.resolution &&
        bricks.every((b) => b.hasExplicitSubdivs && b.tokenIndices.length === 1) &&
        bricks.length === anchorSylCount
      ) {
        subdivs = bricks.map((b) => Math.max(0, Math.min(slot.resolution - 1, b.expectedSubdiv)));
      } else {
        const beatEvents = bricks.flatMap((b) => [b.primaryEvent, ...b.melismaEvents]);
        const onsetProfile = computeVowelOnsetStrength(
          undefined,
          undefined,
          analyticalCurve,
          slot.beatStartSec,
          beatDurationSec,
          slot.resolution,
          beatEvents,
          { audioToGrid, hasLeadingRest: slot.hasLeadingRest }
        );
        subdivs = scoreMaracatuSubBeatPattern({
          syllableCount: Math.min(slot.resolution, bricks.length),
          profile: onsetProfile,
          hasLeadingRest: slot.hasLeadingRest,
          hasTrailingPickup: bricks[bricks.length - 1]?.hasTrailingPickup,
          isDownbeatLocked: bricks[0]?.isDownbeatLocked,
        }).subdivs;
      }

      const minSub = slot.hasLeadingRest ? 1 : 0;
      const usedSteps: number[] = [];
      for (let k = 0; k < bricks.length; k++) {
        const prevSub = usedSteps.length > 0 ? usedSteps[usedSteps.length - 1] - slot.beatStartStep : minSub - 1;
        const targetSub = Math.max(prevSub + 1, Math.min(slot.resolution - 1, subdivs[k] ?? prevSub + 1));
        const stepIdx = Math.min(steps.length - 1, slot.beatStartStep + targetSub);
        usedSteps.push(stepIdx);
        placeBrickRootOnStep(steps, stepIdx, bricks[k].syllable, bricks[k].primaryEvent, bricks[k].isExplicitMelisma, pitchOffsetSemitones);
      }

      for (let k = 0; k < bricks.length; k++) {
        const nextLimit = k + 1 < usedSteps.length ? usedSteps[k + 1] : slot.beatEndStep;
        let minMelIdx = usedSteps[k] + 1;
        let lastActiveIdx = usedSteps[k];
        for (const melEv of bricks[k].melismaEvents) {
          if (tryMergeIsoPitchMelisma(steps[lastActiveIdx], melEv, pitchOffsetSemitones)) continue;
          if (minMelIdx >= nextLimit || minMelIdx >= steps.length) break;
          const rel = Math.round((audioToGrid(melEv.pCenterSec) - slot.beatStartSec) / slot.stepDurationSec);
          const melIdx = Math.max(minMelIdx, Math.min(nextLimit - 1, slot.beatStartStep + rel));
          placeBrickRootOnStep(steps, melIdx, '_', melEv, true, pitchOffsetSemitones);
          lastActiveIdx = melIdx;
          minMelIdx = melIdx + 1;
        }
      }
    }
  } else {
    let minFreeIdx = 0;
    for (const br of alignedBricks) {
      const evChain = [{ ev: br.primaryEvent, syl: br.syllable, isMel: br.isExplicitMelisma }];
      for (const mEv of br.melismaEvents) evChain.push({ ev: mEv, syl: '_', isMel: true });
      let lastPlacedIdx = -1;
      for (const item of evChain) {
        if (item.isMel && lastPlacedIdx >= 0 && tryMergeIsoPitchMelisma(steps[lastPlacedIdx], item.ev, pitchOffsetSemitones)) {
          continue;
        }
        const gP = audioToGrid(item.ev.pCenterSec);
        let bestIdx = minFreeIdx;
        let bestDist = Infinity;
        for (let i = minFreeIdx; i < steps.length; i++) {
          const w = getStepTimeWindowSec(steps, i, gridStartSec, beatDurationSec);
          if (w.startSec >= trimEndSec) break;
          const d = Math.abs(gP - w.startSec);
          if (d < bestDist) { bestDist = d; bestIdx = i; }
        }
        if (bestIdx < steps.length) {
          placeBrickRootOnStep(steps, bestIdx, item.syl, item.ev, item.isMel, pitchOffsetSemitones);
          lastPlacedIdx = bestIdx;
          minFreeIdx = bestIdx + 1;
        }
      }
    }
  }

  extendTiesAcrossSustainedSpans({ steps, beatSlots, analyticalCurve, audioToGrid, gridStartSec, beatDurationSec, trimEndSec });
  return steps;
}
