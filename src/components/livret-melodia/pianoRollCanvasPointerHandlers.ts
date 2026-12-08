/**
 * pianoRollCanvasPointerHandlers.ts
 * Gestionnaires de pointeur et double-clic du Canvas Piano Roll (Lot 9b, < 130 lignes utiles) :
 * Corps de brique réservé au glisser-déposer 2D, fine barre supérieure VariAudio pour l'Auto-Tune,
 * aucune bascule involontaire au clic simple ni au double-clic sur le corps.
 */
import type React from 'react';
import { createSingleNote, setBrickMelodynePullPct } from './pianoRollInteractions';
import { resizeBrickRightEdge } from './pianoRollBrickInteractions';
import { toggleBrickMelodynePullOnDoubleClick, computeDraggedMelodynePullPct } from './pianoRollBrickHitTester';
import {
  createMoveBrickDragState,
  stepMoveBrickDrag,
  shouldToggleVariAudioOnDoubleClick,
} from './pianoRollPointerDrag';
import {
  getCanvasPointerCoords,
  resolveCanvasHover,
  triggerCanvasTextInput,
  tryHandleActiveToolPointerDown,
  tryHandleSmartSubzoneAction,
  type CanvasPointerContext,
} from './pianoRollCanvasToolActions';

export type { CanvasPointerContext };

export function handleCanvasPointerDown(e: React.PointerEvent<HTMLCanvasElement>, ctx: CanvasPointerContext): void {
  const { stepIdx, midi, x, y } = getCanvasPointerCoords(e, ctx);
  if (e.button === 2) {
    e.preventDefault();
    e.stopPropagation();
    if (!ctx.readOnly) ctx.onOpenContextMenu(e.clientX, e.clientY);
    return;
  }
  if (ctx.readOnly) {
    const s = ctx.allSteps[stepIdx];
    if (s?.active && (s.midiNumber ?? 0) > 0) ctx.onPlayNotePreview(s.midiNumber ?? 60);
    return;
  }
  if (tryHandleActiveToolPointerDown(e, ctx, stepIdx, midi)) return;

  const hz = resolveCanvasHover(ctx, x, y, stepIdx);
  if (hz.rootIndex === null) {
    if (!tryHandleSmartSubzoneAction(e, ctx, hz)) ctx.onSelectStep?.(null);
    return;
  }
  ctx.onSelectStep?.(hz.rootIndex);
  if (tryHandleSmartSubzoneAction(e, ctx, hz)) return;

  const rootStep = ctx.allSteps[hz.rootIndex];
  const rootMidi = rootStep.midiNumber ?? 60;
  e.currentTarget.setPointerCapture(e.pointerId);
  if ((e.shiftKey || hz.zone === 'variaudio_top') && !ctx.foldNotesView) {
    ctx.setActivePullDragRootIdx(hz.rootIndex);
    ctx.dragRef.current = {
      mode: 'variaudio_pull',
      viaShift: e.shiftKey,
      allowDownFromZero: !e.shiftKey,
      rootIdx: hz.rootIndex,
      startY: e.clientY,
      startPull: rootStep.melodynePullPct ?? 0,
      changed: false,
      latestSteps: ctx.allSteps,
    };
  } else if (hz.zone === 'resize_right') {
    ctx.dragRef.current = {
      mode: 'resize',
      rootIdx: hz.rootIndex,
      lastEnd: hz.endIndex ?? hz.rootIndex,
      changed: false,
      latestSteps: ctx.allSteps,
    };
  } else {
    ctx.setHoverCursor('grabbing');
    ctx.dragRef.current = createMoveBrickDragState({
      allSteps: ctx.allSteps,
      rootIdx: hz.rootIndex,
      startX: x,
      startY: y,
      width: ctx.width,
      rootMidi,
    });
  }
}

export function handleCanvasPointerMove(e: React.PointerEvent<HTMLCanvasElement>, ctx: CanvasPointerContext): void {
  const { stepIdx, midi, x, y } = getCanvasPointerCoords(e, ctx);
  ctx.onHoverMidiChange?.(ctx.foldNotesView ? null : midi);
  const d = ctx.dragRef.current;
  if (!d) {
    const hz = resolveCanvasHover(ctx, x, y, stepIdx);
    ctx.smartHoverRef.current = hz;
    ctx.setHoveredBrickRootIdx(hz.rootIndex);
    ctx.setHoverCursor(
      e.shiftKey && hz.rootIndex !== null
        ? 'ns-resize'
        : ctx.activeTool === 'pointer' && hz.zone !== 'empty'
          ? hz.cursor
          : null
    );
    ctx.draw();
    return;
  }
  if (d.mode === 'variaudio_pull' && Math.abs(d.startY - e.clientY) >= 2) {
    d.changed = true;
    const next = setBrickMelodynePullPct(
      ctx.allSteps,
      d.rootIdx,
      computeDraggedMelodynePullPct(d.startPull, d.startY, e.clientY, d.allowDownFromZero)
    );
    d.latestSteps = next;
    ctx.onUpdateSteps(next, false);
  } else if (d.mode === 'move') {
    const res = stepMoveBrickDrag(d, {
      x,
      y,
      midi,
      width: ctx.width,
      resPerBeat: ctx.beatResolutions?.[0] || 4,
      foldNotesView: ctx.foldNotesView,
    });
    if (res.updated) {
      ctx.onSelectStep?.(res.nextRootIdx);
      ctx.onUpdateSteps(res.steps, false);
      if (res.midiChanged) ctx.onPlayNotePreview(res.newMidi, 0.08);
    }
  } else if (d.mode === 'resize' && stepIdx !== d.lastEnd) {
    d.lastEnd = stepIdx;
    d.changed = true;
    const next = resizeBrickRightEdge(ctx.allSteps, d.rootIdx, stepIdx);
    d.latestSteps = next;
    ctx.onUpdateSteps(next, false);
  }
}

export function handleCanvasPointerUp(e: React.PointerEvent<HTMLCanvasElement>, ctx: CanvasPointerContext): void {
  const d = ctx.dragRef.current;
  if (!d) return;
  try {
    e.currentTarget.releasePointerCapture(e.pointerId);
  } catch {
    // Capture déjà relâchée par le navigateur
  }
  ctx.setActivePullDragRootIdx(null);
  ctx.setHoverCursor(null);
  if (d.changed) {
    const committedRoot = d.mode === 'move' ? d.currentRootIdx : d.rootIdx;
    ctx.onUpdateSteps(d.latestSteps, true);
    ctx.onBrickMoved?.(committedRoot, d.latestSteps);
  }
  ctx.dragRef.current = null;
}

export function handleCanvasDoubleClick(e: React.MouseEvent<HTMLCanvasElement>, ctx: CanvasPointerContext): void {
  if (ctx.readOnly) return;
  const { stepIdx, midi, x, y } = getCanvasPointerCoords(e, ctx);
  const hz = resolveCanvasHover(ctx, x, y, stepIdx);
  if (ctx.activeTool === 'text' || ctx.activeTool === 'lyric' || ctx.foldNotesView) {
    triggerCanvasTextInput(ctx, stepIdx);
    return;
  }
  if (shouldToggleVariAudioOnDoubleClick(hz) && hz.rootIndex !== null) {
    const s = toggleBrickMelodynePullOnDoubleClick(ctx.allSteps, hz.rootIndex);
    ctx.onUpdateSteps(s, true);
    ctx.onBrickMoved?.(hz.rootIndex, s);
    return;
  }
  if (hz.rootIndex !== null || ctx.allSteps[stepIdx]?.active) return;
  ctx.onSelectStep?.(stepIdx);
  ctx.onUpdateSteps(createSingleNote(ctx.allSteps, stepIdx, midi), true);
  ctx.onPlayNotePreview(midi, 0.08);
}
