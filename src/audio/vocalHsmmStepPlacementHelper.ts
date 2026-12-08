/**
 * vocalHsmmStepPlacementHelper.ts
 * Primitives de création de grille vide, d'initialisation d'un temps en triolet `³(...)`
 * (contrat natif `tripletSlot: 1 | 2 | 3 | 'unused'`) et de pose des briques syllabiques / mélismes.
 */
import type { TripletSlot, VocalStepData } from '../types/vocalPack.types';
import { midiToNoteName } from '../utils/noteUtils';
import { getStepTimeWindowSec } from '../utils/tripletBeatHelper';
import type { VocalAcousticEvent } from './vocalEventTypes';
import type { HsmmAlignedBrick, HsmmBeatSlotInfo } from './vocalHsmmTokenBuilder';

/**
 * Initialise la grille de pas vide à partir des créneaux métriques `HsmmBeatSlotInfo[]`.
 */
export function createEmptyGridSteps(beatSlots: HsmmBeatSlotInfo[]): VocalStepData[] {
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

/**
 * Configure un temps en mode triolet `³(...)` selon le contrat natif `tripletBeatHelper.ts` :
 * pas `+0..+2` en `tripletSlot: 1 | 2 | 3` (`decay = T/3`) et pas `+3` en `tripletSlot: 'unused'`.
 */
export function initializeTripletBeatSteps(
  steps: VocalStepData[],
  slot: HsmmBeatSlotInfo,
  beatDurationSec: number
): void {
  const b0 = slot.beatStartStep;
  const tripletDecay = beatDurationSec / 3;
  for (let t = 0; t < 3 && b0 + t < steps.length; t++) {
    steps[b0 + t] = {
      ...steps[b0 + t],
      tripletSlot: (t + 1) as TripletSlot,
      active: false,
      isTie: false,
      isMelisma: false,
      isAutoMelisma: false,
      syllableAttack: false,
      note: '',
      midiNumber: t === 0 && slot.isExplicitLeadingSilence ? null : 0,
      syllable: '',
      velocity: 0,
      decay: tripletDecay,
      isUncertain: false,
      alternativeNote: undefined,
      doubtReason: undefined,
    };
  }
  if (b0 + 3 < steps.length) {
    steps[b0 + 3] = {
      ...steps[b0 + 3],
      tripletSlot: 'unused',
      active: false,
      isTie: false,
      isMelisma: false,
      isAutoMelisma: false,
      syllableAttack: false,
      note: '',
      midiNumber: null,
      syllable: '',
      velocity: 0,
      decay: 0,
      isUncertain: false,
      alternativeNote: undefined,
      doubtReason: undefined,
    };
  }
}

/**
 * Écrit une brique racine (attaque syllabique ou mélisme `_`) sur un pas donné tout en préservant
 * ses métadonnées temporelles (`tripletSlot`, `decay`) et acoustiques (`pCenterSec`, `audioEndSec`).
 */
export function placeBrickRootOnStep(params: {
  steps: VocalStepData[];
  stepIdx: number;
  syllable: string;
  ev: VocalAcousticEvent;
  isMelisma: boolean;
  isAutoMelisma: boolean;
  pitchOffsetSemitones: number;
}): void {
  const { steps, stepIdx, syllable, ev, isMelisma, isAutoMelisma, pitchOffsetSemitones } = params;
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
    isAutoMelisma: isMelisma && isAutoMelisma,
    isTie: false,
    velocity: 100,
    isUncertain: false,
    alternativeNote: undefined,
    doubtReason: undefined,
    physicalOnsetSec: ev.physicalOnsetSec,
    pCenterSec: ev.pCenterSec,
    audioStartSec: ev.pCenterSec,
    audioEndSec: ev.vowelEndSec,
  };
}

/**
 * Fusionne en amont de Viterbi un mélisme manifestement iso-hauteur (`< 0.75 ST`)
 * dans la durée `audioEndSec` de la brique porteuse précédente.
 */
export function tryMergeIsoPitchMelisma(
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

/**
 * Projette les briques alignées en mode libre (sans ancres de temps) sur le pas le plus proche
 * de chaque `pCenterSec` projeté sans jamais écraser un pas déjà occupé.
 */
export function placeFreeModeBricks(params: {
  steps: VocalStepData[];
  alignedBricks: HsmmAlignedBrick[];
  audioToGrid: (t: number) => number;
  gridStartSec: number;
  beatDurationSec: number;
  trimEndSec: number;
  pitchOffsetSemitones: number;
}): void {
  const { steps, alignedBricks, audioToGrid, gridStartSec, beatDurationSec, trimEndSec, pitchOffsetSemitones } = params;
  let minFreeIdx = 0;
  for (const br of alignedBricks) {
    const evChain = [{ ev: br.primaryEvent, syl: br.syllable, isMel: br.isExplicitMelisma, isAuto: false }];
    for (const mEv of br.melismaEvents) {
      evChain.push({ ev: mEv, syl: '_', isMel: true, isAuto: true });
    }
    let lastPlacedIdx = -1;
    for (const item of evChain) {
      if (item.isMel && lastPlacedIdx >= 0 && tryMergeIsoPitchMelisma(steps[lastPlacedIdx], item.ev, pitchOffsetSemitones)) {
        continue;
      }
      const gP = audioToGrid(item.ev.pCenterSec);
      let bestIdx = minFreeIdx;
      let bestDist = Infinity;
      for (let i = minFreeIdx; i < steps.length; i++) {
        const w = getStepTimeWindowSec(steps, i, gridStartSec, beatDurationSec, false);
        if (w.startSec >= trimEndSec) break;
        const d = Math.abs(gP - w.startSec);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      if (bestIdx < steps.length) {
        placeBrickRootOnStep({
          steps,
          stepIdx: bestIdx,
          syllable: item.syl,
          ev: item.ev,
          isMelisma: item.isMel,
          isAutoMelisma: item.isAuto,
          pitchOffsetSemitones,
        });
        lastPlacedIdx = bestIdx;
        minFreeIdx = bestIdx + 1;
      }
    }
  }
}
