/**
 * pianoRollCanvasToolActions.ts
 * Actions directes d'outils et de saisie texte sur le Canvas Piano Roll (< 100 lignes utiles).
 */
import type React from 'react';
import type { PitchCurvePoint, VocalStepData } from '../../types/vocalPack.types';
import { getStepHorizontalBoundsPx, resolveStepIndexAtXPx } from '../../utils/tripletBeatHelper';
import {
  findBrickRange,
  glueBrickToNext,
  splitTieAtStep,
  eraseBrick,
  createSingleNote,
  type PianoRollTool,
} from './pianoRollInteractions';
import { snapBrickToOriginalVoiceMidi } from './pianoRollBrickHitTester';
import {
  resolveSmartToolHoverZone,
  linkAdjacentBricksSmart,
  type SmartToolHoverState,
} from './pianoRollSmartTool';
import type { PianoRollDragState } from './pianoRollPointerDrag';

export interface CanvasPointerContext {
  width: number;
  height: number;
  minMidi: number;
  maxMidi: number;
  rowHeight: number;
  beatResolutions: number[];
  allSteps: VocalStepData[];
  pitchCurve: PitchCurvePoint[];
  rawPitchCurve?: PitchCurvePoint[];
  activeTool: PianoRollTool;
  hasAnacrusis?: boolean;
  t1OffsetSec?: number;
  bpm?: number;
  selectedStepIdx?: number | null;
  readOnly?: boolean;
  foldNotesView?: boolean;
  onOpenContextMenu: (x: number, y: number) => void;
  onUpdateSteps: (newSteps: VocalStepData[], commit?: boolean) => void;
  onPlayNotePreview: (midi: number, durationSec?: number) => void;
  onOpenTextInput: (stepIndex: number, rect: { x: number; y: number; w: number; h: number }) => void;
  onSelectStep?: (idx: number | null) => void;
  onBrickMoved?: (rootIdx: number, newSteps: VocalStepData[]) => void;
  onHoverMidiChange?: (midi: number | null) => void;
  dragRef: React.MutableRefObject<PianoRollDragState | null>;
  smartHoverRef: React.MutableRefObject<SmartToolHoverState | null>;
  setHoveredBrickRootIdx: (idx: number | null) => void;
  setActivePullDragRootIdx: (idx: number | null) => void;
  setHoverCursor: (cursor: string | null) => void;
  draw: () => void;
}

export function getCanvasPointerCoords(
  e: React.MouseEvent<HTMLCanvasElement>,
  p: Pick<CanvasPointerContext, 'width' | 'height' | 'minMidi' | 'maxMidi' | 'rowHeight' | 'allSteps' | 'beatResolutions'>
) {
  const rect = e.currentTarget.getBoundingClientRect();
  const x = Math.max(0, Math.min(p.width - 1, e.clientX - rect.left));
  const y = Math.max(0, Math.min(p.height - 1, e.clientY - rect.top));
  const stepIdx = resolveStepIndexAtXPx(p.allSteps, x, p.width, p.beatResolutions?.[0] || 4);
  const midi = p.maxMidi - Math.min(p.maxMidi - p.minMidi, Math.max(0, Math.floor(y / p.rowHeight)));
  return { stepIdx, midi, x, y };
}

export function resolveCanvasHover(ctx: CanvasPointerContext, x: number, y: number, stepIdx: number): SmartToolHoverState {
  return resolveSmartToolHoverZone({
    x,
    y,
    stepIdx,
    allSteps: ctx.allSteps,
    width: ctx.width,
    maxMidi: ctx.maxMidi,
    rowHeight: ctx.rowHeight,
    selectedStepIdx: ctx.selectedStepIdx,
    foldNotesView: ctx.foldNotesView,
  });
}

export function triggerCanvasTextInput(ctx: CanvasPointerContext, stepIdx: number): void {
  const range = findBrickRange(ctx.allSteps, stepIdx);
  const targetIdx = range ? range.rootIndex : stepIdx;
  const bounds = getStepHorizontalBoundsPx(ctx.allSteps, targetIdx, ctx.width);
  const yPos = ctx.foldNotesView ? 29 : (ctx.maxMidi - (ctx.allSteps[targetIdx]?.midiNumber ?? ctx.minMidi)) * ctx.rowHeight;
  ctx.onOpenTextInput(targetIdx, { x: bounds.xPx, y: yPos, w: Math.max(24, bounds.widthPx), h: ctx.rowHeight });
}

export function tryHandleActiveToolPointerDown(
  e: React.PointerEvent<HTMLCanvasElement>,
  ctx: CanvasPointerContext,
  stepIdx: number,
  midi: number
): boolean {
  if (ctx.activeTool === 'erase') {
    ctx.onSelectStep?.(null);
    ctx.onUpdateSteps(eraseBrick(ctx.allSteps, stepIdx), true);
    return true;
  }
  if (ctx.activeTool === 'glue' || ctx.activeTool === 'paste') {
    ctx.onUpdateSteps(glueBrickToNext(ctx.allSteps, stepIdx), true);
    return true;
  }
  if (ctx.activeTool === 'cut' || ctx.activeTool === 'split') {
    ctx.onUpdateSteps(splitTieAtStep(ctx.allSteps, stepIdx), true);
    return true;
  }
  if (ctx.activeTool === 'text' || ctx.activeTool === 'lyric') {
    triggerCanvasTextInput(ctx, stepIdx);
    return true;
  }
  if (ctx.activeTool === 'draw_move' && !ctx.allSteps[stepIdx]?.active) {
    const targetMidi = ctx.foldNotesView ? 60 : midi;
    const created = createSingleNote(ctx.allSteps, stepIdx, targetMidi);
    ctx.onSelectStep?.(stepIdx);
    ctx.onUpdateSteps(created, false);
    if (!ctx.foldNotesView) ctx.onPlayNotePreview(targetMidi, 0.08);
    e.currentTarget.setPointerCapture(e.pointerId);
    ctx.dragRef.current = { mode: 'resize', rootIdx: stepIdx, lastEnd: stepIdx, changed: true, latestSteps: created };
    return true;
  }
  return false;
}

export function tryHandleSmartSubzoneAction(
  e: React.PointerEvent<HTMLCanvasElement>,
  ctx: CanvasPointerContext,
  hz: SmartToolHoverState
): boolean {
  if (ctx.activeTool === 'pointer' && !e.shiftKey && !e.altKey) {
    if (hz.zone === 'link_gap' && hz.linkCandidate) {
      const lk = linkAdjacentBricksSmart(ctx.allSteps, hz.linkCandidate.leftRootIndex, hz.linkCandidate.rightRootIndex);
      ctx.onUpdateSteps(lk, true);
      ctx.onBrickMoved?.(hz.linkCandidate.leftRootIndex, lk);
      return true;
    }
    if (hz.zone === 'split_bottom' && hz.splitStepIndex !== null) {
      const sp = splitTieAtStep(ctx.allSteps, hz.splitStepIndex);
      ctx.onSelectStep?.(hz.splitStepIndex);
      ctx.onUpdateSteps(sp, true);
      ctx.onBrickMoved?.(hz.splitStepIndex, sp);
      return true;
    }
  }
  if (e.altKey && !ctx.foldNotesView && hz.rootIndex !== null) {
    const { steps: snapped, targetMidi } = snapBrickToOriginalVoiceMidi(
      ctx.allSteps,
      hz.rootIndex,
      ctx.rawPitchCurve?.length ? ctx.rawPitchCurve : ctx.pitchCurve,
      ctx.hasAnacrusis !== false ? 0 : (ctx.t1OffsetSec ?? 0.15),
      ctx.bpm ? 60 / ctx.bpm : 0.6
    );
    if (targetMidi !== null) {
      ctx.onUpdateSteps(snapped, true);
      ctx.onBrickMoved?.(hz.rootIndex, snapped);
      ctx.onPlayNotePreview(targetMidi, 0.08);
    }
    return true;
  }
  return false;
}
