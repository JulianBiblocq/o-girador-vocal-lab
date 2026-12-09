/**
 * vocalHsmmGridPlacer.ts
 * Placement sur la grille métrique Maracatu (Binaire ou Triolet `³(...)`) des briques alignées
 * par le HSMM (`placeAlignedBricksOnGrid`) à partir des `pCenterSec` directement appariés,
 * sans éjection des têtes anticipées et dans le strict respect de `grammarVersion: 2`.
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import {
  scorePhraseBeatsBinaryVsTriplet,
  type BeatGridScoreDecision,
  type BeatGridScoreInput,
} from './tripletGridScorer';
import type { HsmmAlignedBrick, HsmmBeatSlotInfo } from './vocalHsmmTokenBuilder';
import {
  createEmptyGridSteps,
  initializeTripletBeatSteps,
  placeBrickRootOnStep,
  placeFreeModeBricks,
  tryMergeIsoPitchMelisma,
} from './vocalHsmmStepPlacementHelper';
import { extendTiesAcrossSustainedSpans, redistributeExitBeatSpillover } from './vocalHsmmTieExtender';
import { sanitizeVocalStepsInvariants } from '../utils/vocalStepInvariants';
import {
  applyProfileGrooveBiasToGridMapper,
  getSyllablePCenterOffsetSec,
  type ActivePuxadorDspOverrides,
} from './puxadorProfileDspAdapter';

function placeAnchoredBeatWithDecision(params: {
  steps: VocalStepData[];
  slot: HsmmBeatSlotInfo;
  bricks: HsmmAlignedBrick[];
  decision: BeatGridScoreDecision;
  audioToGrid: (t: number) => number;
  beatDurationSec: number;
  pitchOffsetSemitones: number;
}): void {
  const { steps, slot, bricks, decision, audioToGrid, beatDurationSec, pitchOffsetSemitones } = params;
  const isTriplet = decision.isTriplet && slot.resolution === 4 && slot.beatStartStep + 3 < steps.length;
  if (isTriplet) {
    initializeTripletBeatSteps(steps, slot, beatDurationSec);
  }
  const usableCount = isTriplet ? 3 : slot.resolution;
  const usableEndStep = Math.min(steps.length, slot.beatStartStep + usableCount);
  const subDurSec = beatDurationSec / usableCount;
  const minSub = slot.hasLeadingRest ? 1 : 0;

  const usedSteps: number[] = [];
  for (let k = 0; k < bricks.length && k < usableCount; k++) {
    const prevSub = usedSteps.length > 0 ? usedSteps[usedSteps.length - 1] - slot.beatStartStep : minSub - 1;
    const rawSub = decision.subdivs[k] ?? prevSub + 1;
    const targetSub = Math.max(prevSub + 1, Math.min(usableCount - 1, rawSub));
    const stepIdx = Math.min(usableEndStep - 1, slot.beatStartStep + targetSub);
    usedSteps.push(stepIdx);
    placeBrickRootOnStep({
      steps,
      stepIdx,
      syllable: bricks[k].syllable,
      ev: bricks[k].primaryEvent,
      isMelisma: bricks[k].isExplicitMelisma,
      isAutoMelisma: false,
      pitchOffsetSemitones,
    });
  }

  for (let k = 0; k < usedSteps.length; k++) {
    const nextLimit = k + 1 < usedSteps.length ? usedSteps[k + 1] : usableEndStep;
    let minMelIdx = usedSteps[k] + 1;
    let lastActiveIdx = usedSteps[k];
    for (const melEv of bricks[k].melismaEvents) {
      if (tryMergeIsoPitchMelisma(steps[lastActiveIdx], melEv, pitchOffsetSemitones)) {
        continue;
      }
      if (minMelIdx >= nextLimit || minMelIdx >= steps.length) {
        break;
      }
      const rel = Math.round((audioToGrid(melEv.pCenterSec) - slot.beatStartSec) / subDurSec);
      const melIdx = Math.max(minMelIdx, Math.min(nextLimit - 1, slot.beatStartStep + rel));
      placeBrickRootOnStep({
        steps,
        stepIdx: melIdx,
        syllable: '_',
        ev: melEv,
        isMelisma: true,
        isAutoMelisma: true,
        pitchOffsetSemitones,
      });
      lastActiveIdx = melIdx;
      minMelIdx = melIdx + 1;
    }
  }
}

/**
 * Projette les briques alignées `HsmmAlignedBrick[]` sur la grille de pas Maracatu
 * en arbitrant Binaire vs Triolet `³(...)` par mini-Viterbi 1D sur les `pCenterSec` appariés.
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
  dspOverrides?: ActivePuxadorDspOverrides | null;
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
    dspOverrides,
  } = params;
  const steps = createEmptyGridSteps(beatSlots);
  if (alignedBricks.length === 0) {
    return steps;
  }
  const gridProjector = applyProfileGrooveBiasToGridMapper(audioToGrid, dspOverrides);
  const adjustedBricks = dspOverrides
    ? alignedBricks.map((br) => {
        const off = getSyllablePCenterOffsetSec(dspOverrides, br.syllable);
        if (off === 0) return br;
        const nextP = Math.max(br.primaryEvent.physicalOnsetSec, Math.min(br.primaryEvent.vowelEndSec - 0.015, br.primaryEvent.pCenterSec + off));
        return { ...br, primaryEvent: { ...br.primaryEvent, pCenterSec: Math.round(nextP * 10000) / 10000 } };
      })
    : alignedBricks;

  if (hasTimeAnchors) {
    const byBeat = new Map<string, HsmmAlignedBrick[]>();
    for (const br of adjustedBricks) {
      const arr = byBeat.get(br.beatKey);
      if (arr) arr.push(br);
      else byBeat.set(br.beatKey, [br]);
    }
    redistributeExitBeatSpillover(byBeat, beatSlots, gridProjector, beatDurationSec);

    const activeBeats: Array<{ slot: HsmmBeatSlotInfo; bricks: HsmmAlignedBrick[] }> = [];
    const scoreInputs: BeatGridScoreInput[] = [];
    for (let bIdx = 0; bIdx < beatSlots.length; bIdx++) {
      const slot = beatSlots[bIdx];
      const bricks = byBeat.get(slot.beatKey);
      if (!bricks?.length || slot.isInitialRest || (slot.isRest && !slot.isSustainedHold) || slot.isSustainedHold) {
        continue;
      }
      const nextSlot = beatSlots[bIdx + 1];
      const nextBricks =
        nextSlot && !nextSlot.hasLeadingRest && !nextSlot.isRest && !nextSlot.isInitialRest && !nextSlot.isSustainedHold
          ? byBeat.get(nextSlot.beatKey)
          : undefined;
      const nextBeatFirstOnsetGridSec = nextBricks?.length
        ? gridProjector(nextBricks[0].primaryEvent.pCenterSec)
        : undefined;
      const anchorSylCount = slot.anchor?.syllables?.length ?? 0;
      const explicitSubdivs =
        bricks.length <= slot.resolution &&
        bricks.every((b) => b.hasExplicitSubdivs && b.tokenIndices.length === 1) &&
        bricks.length === anchorSylCount
          ? bricks.map((b) => Math.max(0, Math.min(slot.resolution - 1, b.expectedSubdiv)))
          : undefined;

      activeBeats.push({ slot, bricks });
      scoreInputs.push({
        beatIndex: bIdx,
        beatStartSec: slot.beatStartSec,
        beatDurationSec,
        resolution: slot.resolution,
        onsetGridSecs: bricks.map((b) => gridProjector(b.primaryEvent.pCenterSec)),
        nextBeatFirstOnsetGridSec,
        isDownbeatLocked: Boolean(bricks[0]?.isDownbeatLocked),
        hasLeadingRest: slot.hasLeadingRest,
        hasTrailingPickup: Boolean(bricks[bricks.length - 1]?.hasTrailingPickup),
        explicitSubdivs,
      });
    }

    const decisions = scorePhraseBeatsBinaryVsTriplet(scoreInputs);
    for (let k = 0; k < activeBeats.length; k++) {
      placeAnchoredBeatWithDecision({
        steps,
        slot: activeBeats[k].slot,
        bricks: activeBeats[k].bricks,
        decision: decisions[k],
        audioToGrid: gridProjector,
        beatDurationSec,
        pitchOffsetSemitones,
      });
    }
  } else {
    placeFreeModeBricks({
      steps,
      alignedBricks: adjustedBricks,
      audioToGrid: gridProjector,
      gridStartSec,
      beatDurationSec,
      trimEndSec,
      pitchOffsetSemitones,
    });
  }

  extendTiesAcrossSustainedSpans({
    steps,
    beatSlots,
    analyticalCurve,
    audioToGrid,
    gridStartSec,
    beatDurationSec,
    trimEndSec,
    sustainReleaseFloorDbDelta: dspOverrides?.sustainReleaseFloorDbDelta,
  });
  return sanitizeVocalStepsInvariants(steps);
}
