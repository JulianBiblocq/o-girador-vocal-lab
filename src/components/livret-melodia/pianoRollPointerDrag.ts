/**
 * pianoRollPointerDrag.ts
 * Machine à états pure du glisser-déposer 2D (note + temps + mode replié) et VariAudio
 * pour `PianoRollCanvas` (< 120 lignes utiles).
 */
import type { VocalStepData } from '../../types/vocalPack.types';
import { getStepHorizontalBoundsPx, resolveStepIndexAtXPx } from '../../utils/tripletBeatHelper';
import {
  buildUsableStepIndices,
  rawIndexToUsableIndex,
  shiftBrickHorizontally,
} from '../../utils/pianoRollBrickShift';
import { moveBrick } from './pianoRollInteractions';
import type { SmartToolHoverState } from './pianoRollSmartTool';

export type PianoRollDragState =
  | {
      mode: 'variaudio_pull';
      viaShift: boolean;
      allowDownFromZero: boolean;
      rootIdx: number;
      startY: number;
      startPull: number;
      changed: boolean;
      latestSteps: VocalStepData[];
    }
  | {
      mode: 'resize';
      rootIdx: number;
      lastEnd: number;
      changed: boolean;
      latestSteps: VocalStepData[];
    }
  | {
      mode: 'move';
      initialSteps: VocalStepData[];
      initialRootIdx: number;
      initialUsableIdx: number;
      initialMidi: number;
      currentRootIdx: number;
      lastUsableIdx: number;
      lastMidi: number;
      startX: number;
      startY: number;
      grabOffsetPx: number;
      firstStepWidthPx: number;
      unlockedX: boolean;
      unlockedY: boolean;
      changed: boolean;
      latestSteps: VocalStepData[];
    };

export const HORIZONTAL_DRAG_THRESHOLD_PX = 6;
export const VERTICAL_DRAG_THRESHOLD_PX = 4;

/**
 * Initialise l'état de glisser-déposer 2D d'une brique en mémorisant l'offset sous la main.
 */
export function createMoveBrickDragState(params: {
  allSteps: VocalStepData[];
  rootIdx: number;
  startX: number;
  startY: number;
  width: number;
  rootMidi: number;
}): Extract<PianoRollDragState, { mode: 'move' }> {
  const { allSteps, rootIdx, startX, startY, width, rootMidi } = params;
  const usable = buildUsableStepIndices(allSteps);
  const initialUsableIdx = rawIndexToUsableIndex(usable, rootIdx);
  const rootBounds = getStepHorizontalBoundsPx(allSteps, rootIdx, width, false);
  return {
    mode: 'move',
    initialSteps: allSteps,
    initialRootIdx: rootIdx,
    initialUsableIdx,
    initialMidi: rootMidi,
    currentRootIdx: rootIdx,
    lastUsableIdx: initialUsableIdx,
    lastMidi: rootMidi,
    startX,
    startY,
    grabOffsetPx: startX - rootBounds.xPx,
    firstStepWidthPx: Math.max(4, rootBounds.widthPx),
    unlockedX: false,
    unlockedY: false,
    changed: false,
    latestSteps: allSteps,
  };
}

/**
 * Calcule le pas suivant d'un glisser-déposer horizontal / vertical / 2D à partir de `initialSteps`.
 */
export function stepMoveBrickDrag(
  drag: Extract<PianoRollDragState, { mode: 'move' }>,
  params: {
    x: number;
    y: number;
    midi: number;
    width: number;
    resPerBeat: number;
    foldNotesView?: boolean;
  }
): {
  steps: VocalStepData[];
  nextRootIdx: number;
  newMidi: number;
  midiChanged: boolean;
  updated: boolean;
} {
  const { x, y, midi, width, resPerBeat, foldNotesView = false } = params;
  if (!drag.unlockedX && Math.abs(x - drag.startX) >= HORIZONTAL_DRAG_THRESHOLD_PX) {
    drag.unlockedX = true;
  }
  if (!foldNotesView && !drag.unlockedY && Math.abs(y - drag.startY) >= VERTICAL_DRAG_THRESHOLD_PX) {
    drag.unlockedY = true;
  }

  let targetUsableIdx = drag.initialUsableIdx;
  if (drag.unlockedX) {
    const usable = buildUsableStepIndices(drag.initialSteps);
    const anchorCenterX = Math.max(
      0,
      Math.min(width - 1, x - drag.grabOffsetPx + drag.firstStepWidthPx * 0.5)
    );
    const rawStepIdx = resolveStepIndexAtXPx(drag.initialSteps, anchorCenterX, width, resPerBeat);
    targetUsableIdx = rawIndexToUsableIndex(usable, rawStepIdx);
  }

  const targetMidi = !foldNotesView && drag.unlockedY ? midi : drag.initialMidi;
  if (targetUsableIdx === drag.lastUsableIdx && targetMidi === drag.lastMidi) {
    return {
      steps: drag.latestSteps,
      nextRootIdx: drag.currentRootIdx,
      newMidi: drag.lastMidi,
      midiChanged: false,
      updated: false,
    };
  }

  const shifted = shiftBrickHorizontally(drag.initialSteps, drag.initialRootIdx, targetUsableIdx);
  const nextRootIdx = shifted.newRootIndex;
  const finalSteps =
    targetMidi !== drag.initialMidi ? moveBrick(shifted.steps, nextRootIdx, targetMidi) : shifted.steps;
  const midiChanged = !foldNotesView && targetMidi !== drag.lastMidi;

  drag.lastUsableIdx = targetUsableIdx;
  drag.lastMidi = targetMidi;
  drag.currentRootIdx = nextRootIdx;
  drag.changed = true;
  drag.latestSteps = finalSteps;

  return {
    steps: finalSteps,
    nextRootIdx,
    newMidi: targetMidi,
    midiChanged,
    updated: true,
  };
}

/**
 * Un double-clic sur brique ne bascule VariAudio `0 % ⇄ 100 %` que s'il vise strictement
 * la fine barre supérieure `variaudio_top`.
 */
export function shouldToggleVariAudioOnDoubleClick(hoverZone: SmartToolHoverState): boolean {
  return hoverZone.zone === 'variaudio_top' && hoverZone.rootIndex !== null;
}
