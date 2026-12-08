/**
 * pianoRollBrickShift.ts
 * Translation horizontale pure d'une brique vocale (attaque + syllabe + tenues `───`)
 * sur les pas utilisables (`tripletSlot !== 'unused'`), avec ajustement souple des tenues
 * voisines et zéro écrasement de syllabe (< 140 lignes utiles).
 */
import type { VocalStepData } from '../types/vocalPack.types';
import { findBrickRange } from '../components/livret-melodia/pianoRollInteractions';
import { sanitizeVocalStepsInvariants } from './vocalStepInvariants';

export interface ShiftBrickHorizontalResult {
  steps: VocalStepData[];
  newRootIndex: number;
  newEndIndex: number;
  deltaUsable: number;
  moved: boolean;
}

/**
 * Construit la liste ordonnée des indices bruts utilisables (hors `tripletSlot === 'unused'`).
 */
export function buildUsableStepIndices(steps: VocalStepData[]): number[] {
  const usable: number[] = [];
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].tripletSlot !== 'unused') usable.push(i);
  }
  return usable;
}

/**
 * Projette un indice brut de `steps` vers son indice dans `usable`.
 */
export function rawIndexToUsableIndex(usable: number[], rawIdx: number): number {
  if (usable.length === 0) return 0;
  let best = 0;
  for (let u = 0; u < usable.length; u++) {
    if (usable[u] <= rawIdx) best = u;
    else break;
  }
  return best;
}

function isBrickAttackStep(step: VocalStepData): boolean {
  return Boolean(step.active && !step.isTie && step.note !== '───');
}

function clearMusicalStep(step: VocalStepData): VocalStepData {
  return {
    ...step,
    active: false,
    midiNumber: 0,
    note: '',
    syllable: '',
    syllableAttack: false,
    isTie: false,
    isMelisma: false,
    isAutoMelisma: false,
    velocity: 0,
    microtiming: undefined,
    melodynePullPct: 0,
    melodyneStartRatio: undefined,
    consonantHeadRatio: undefined,
    waveEnvelopeBins: undefined,
    originalVoiceMidi: undefined,
    manualPitchMoved: undefined,
    audioStartSec: undefined,
    audioEndSec: undefined,
    physicalOnsetSec: undefined,
    pCenterSec: undefined,
    isUncertain: false,
    pitchConfidence: undefined,
    alternativeNote: undefined,
    doubtReason: undefined,
  };
}

function writeMovedAttackStep(
  targetSlot: VocalStepData,
  srcRoot: VocalStepData,
  resetAudioTimestamps: boolean
): VocalStepData {
  return {
    ...clearMusicalStep(targetSlot),
    active: true,
    midiNumber: srcRoot.midiNumber,
    note: srcRoot.note,
    syllable: srcRoot.syllable,
    syllableAttack: srcRoot.syllableAttack,
    isTie: false,
    isMelisma: srcRoot.isMelisma,
    isAutoMelisma: srcRoot.isAutoMelisma,
    velocity: srcRoot.velocity > 0 ? srcRoot.velocity : 100,
    microtiming: srcRoot.microtiming,
    melodynePullPct: srcRoot.melodynePullPct ?? 0,
    melodyneStartRatio: srcRoot.melodyneStartRatio,
    consonantHeadRatio: srcRoot.consonantHeadRatio,
    waveEnvelopeBins: srcRoot.waveEnvelopeBins ? [...srcRoot.waveEnvelopeBins] : undefined,
    originalVoiceMidi: srcRoot.originalVoiceMidi,
    manualPitchMoved: srcRoot.manualPitchMoved,
    audioStartSec: resetAudioTimestamps ? undefined : srcRoot.audioStartSec,
    audioEndSec: resetAudioTimestamps ? undefined : srcRoot.audioEndSec,
    physicalOnsetSec: resetAudioTimestamps ? undefined : srcRoot.physicalOnsetSec,
    pCenterSec: resetAudioTimestamps ? undefined : srcRoot.pCenterSec,
    isUncertain: srcRoot.isUncertain,
    pitchConfidence: srcRoot.pitchConfidence,
    alternativeNote: srcRoot.alternativeNote,
    doubtReason: srcRoot.doubtReason,
  };
}

function writeMovedTieStep(targetSlot: VocalStepData, midiNumber: number | null, velocity: number): VocalStepData {
  return {
    ...clearMusicalStep(targetSlot),
    active: true,
    midiNumber,
    note: '───',
    isTie: true,
    velocity: velocity > 0 ? velocity : 90,
  };
}

/**
 * Déplace horizontalement la brique contenant `rootIdx` vers `targetUsableIdx` en conservant
 * les propriétés structurelles de la grille (`stepIndex`, `tripletSlot`, `decay`) et en
 * ajustant les tenues `───` voisines sans jamais écraser une attaque syllabique.
 */
export function shiftBrickHorizontally(
  steps: VocalStepData[],
  rootIdx: number,
  targetUsableIdx: number
): ShiftBrickHorizontalResult {
  const range = findBrickRange(steps, rootIdx);
  if (!range) {
    return { steps, newRootIndex: rootIdx, newEndIndex: rootIdx, deltaUsable: 0, moved: false };
  }
  const usable = buildUsableStepIndices(steps);
  const uRoot = rawIndexToUsableIndex(usable, range.rootIndex);
  const uEnd = rawIndexToUsableIndex(usable, range.endIndex);
  const brickLen = Math.max(1, uEnd - uRoot + 1);
  const desiredStart = Math.max(0, Math.min(usable.length - 1, targetUsableIdx));
  if (desiredStart === uRoot) {
    return { steps, newRootIndex: range.rootIndex, newEndIndex: range.endIndex, deltaUsable: 0, moved: false };
  }

  let actualStartU = uRoot;
  let actualEndU = uEnd;
  if (desiredStart < uRoot) {
    let prevAttackU = -1;
    for (let u = uRoot - 1; u >= 0; u--) {
      if (isBrickAttackStep(steps[usable[u]])) { prevAttackU = u; break; }
    }
    actualStartU = Math.max(desiredStart, prevAttackU + 1);
    if (actualStartU >= uRoot) {
      return { steps, newRootIndex: range.rootIndex, newEndIndex: range.endIndex, deltaUsable: 0, moved: false };
    }
    actualEndU = Math.min(usable.length - 1, actualStartU + brickLen - 1);
  } else {
    let nextAttackU = usable.length;
    for (let u = uEnd + 1; u < usable.length; u++) {
      if (isBrickAttackStep(steps[usable[u]])) { nextAttackU = u; break; }
    }
    actualStartU = Math.min(desiredStart, nextAttackU - 1);
    if (actualStartU <= uRoot) {
      return { steps, newRootIndex: range.rootIndex, newEndIndex: range.endIndex, deltaUsable: 0, moved: false };
    }
    actualEndU = Math.min(actualStartU + brickLen - 1, nextAttackU - 1);
  }

  const next = steps.slice();
  const srcRoot = steps[range.rootIndex];
  const tieVel = uEnd > uRoot ? (steps[usable[uRoot + 1]]?.velocity ?? 90) : 90;
  const purgeEndU = desiredStart < uRoot ? uEnd : uEnd;
  const purgeStartU = desiredStart < uRoot ? actualStartU : uRoot;
  for (let u = purgeStartU; u <= purgeEndU; u++) {
    next[usable[u]] = clearMusicalStep(next[usable[u]]);
  }

  const deltaUsable = actualStartU - uRoot;
  next[usable[actualStartU]] = writeMovedAttackStep(next[usable[actualStartU]], srcRoot, deltaUsable !== 0);
  for (let u = actualStartU + 1; u <= actualEndU; u++) {
    next[usable[u]] = writeMovedTieStep(next[usable[u]], srcRoot.midiNumber, tieVel);
  }

  return {
    steps: sanitizeVocalStepsInvariants(next),
    newRootIndex: usable[actualStartU],
    newEndIndex: usable[actualEndU],
    deltaUsable,
    moved: true,
  };
}
