/**
 * PianoRollCanvas.tsx — Canvas interactif du Piano Roll avec pilotage direct sans chasse aux pixels :
 * Double-clic brique = 0% ⇄ 100%, Poignée 10px ou Maj+Glisser = Doser 0..100%, Alt+Clic = Note chantée, Scrub 80 ms (< 138 lignes).
 */
import React, { useEffect, useRef, useCallback, useState } from 'react';
import type { PitchCurvePoint, VocalStepData } from '../../types/vocalPack.types';
import type { PatternHarmonyGrid } from '../../types/harmony.types';
import type { ScaleType } from '../../audio/scaleQuantizer';
import { drawPianoRollGrid } from './pianoRollDrawer';
import { findBrickRange, moveBrick, glueBrickToNext, splitTieAtStep, eraseBrick, createSingleNote, setBrickMelodynePullPct, type PianoRollTool } from './pianoRollInteractions';
import { resizeBrickRightEdge } from './pianoRollBrickInteractions';
import { toggleBrickMelodynePullOnDoubleClick, computeDraggedMelodynePullPct, snapBrickToOriginalVoiceMidi } from './pianoRollBrickHitTester';
import { resolveSmartToolHoverZone, linkAdjacentBricksSmart, type SmartToolHoverState } from './pianoRollSmartTool';
import { getStepHorizontalBoundsPx, resolveStepIndexAtXPx } from '../../utils/tripletBeatHelper';
import { getToolCursorStyle } from '../../utils/toolCursors';

export interface PianoRollCanvasProps {
  width: number; height: number; minMidi: number; maxMidi: number; rowHeight: number; beatsPerMeasure: number; beatResolutions: number[];
  allSteps: VocalStepData[]; pitchCurve: PitchCurvePoint[]; rawPitchCurve?: PitchCurvePoint[]; regions?: import('../../types/vocalPack.types').MelodyneRegion[]; totalDurationSec: number; anacrusisDurationSec: number;
  seekStartSec: number; isPlaying: boolean; activeTool: PianoRollTool; hasAnacrusis?: boolean; t1OffsetSec?: number; bpm?: number; selectedStepIdx?: number | null;
  getPlayheadSec?: () => number; onOpenContextMenu: (x: number, y: number) => void; onUpdateSteps: (newSteps: VocalStepData[], commit?: boolean) => void;
  onPlayNotePreview: (midi: number, durationSec?: number) => void; onOpenTextInput: (stepIndex: number, rect: { x: number; y: number; w: number; h: number }) => void;
  onSelectStep?: (idx: number | null) => void; onBrickMoved?: (rootIdx: number, newSteps: VocalStepData[]) => void; onHoverMidiChange?: (midi: number | null) => void;
  harmonyGrid?: PatternHarmonyGrid; pitchShiftSemitones?: number; allowedPitchClasses?: Set<number> | null; tonic?: string; scaleType?: ScaleType; rootPitchClass?: number | null; preferFlats?: boolean; readOnly?: boolean; foldNotesView?: boolean;
}
export const PianoRollCanvas: React.FC<PianoRollCanvasProps> = (p) => {
  const canvasRef = useRef<HTMLCanvasElement>(null), dragRef = useRef<any>(null), smartHoverRef = useRef<SmartToolHoverState | null>(null);
  const [hoveredBrickRootIdx, setHoveredBrickRootIdx] = useState<number | null>(null);
  const [activePullDragRootIdx, setActivePullDragRootIdx] = useState<number | null>(null), [hoverCursor, setHoverCursor] = useState<string | null>(null);
  const draw = useCallback(() => {
    const canvas = canvasRef.current; if (!canvas || p.width <= 0 || p.height <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== p.width * dpr || canvas.height !== p.height * dpr) { canvas.width = p.width * dpr; canvas.height = p.height * dpr; }
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    drawPianoRollGrid(ctx, { ...p, dpr, hoveredBrickRootIdx, activePullDragRootIdx, smartHover: p.activeTool === 'pointer' && !p.readOnly ? smartHoverRef.current : null, playheadSec: p.isPlaying && p.getPlayheadSec ? p.getPlayheadSec() : -1 });
  }, [p, hoveredBrickRootIdx, activePullDragRootIdx]);
  useEffect(() => {
    const obs = new MutationObserver(() => draw());
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); return () => obs.disconnect();
  }, [draw]);
  useEffect(() => {
    draw(); if (!p.isPlaying) return;
    let animId = requestAnimationFrame(function tick() { draw(); animId = requestAnimationFrame(tick); }); return () => cancelAnimationFrame(animId);
  }, [p.isPlaying, draw]);

  const getCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(p.width - 1, e.clientX - rect.left)), y = Math.max(0, Math.min(p.height - 1, e.clientY - rect.top));
    return { stepIdx: resolveStepIndexAtXPx(p.allSteps, x, p.width, p.beatResolutions?.[0] || 4), midi: p.maxMidi - Math.min(p.maxMidi - p.minMidi, Math.max(0, Math.floor(y / p.rowHeight))), x, y };
  };
  const resolveHover = (x: number, y: number, stepIdx: number) => resolveSmartToolHoverZone({ x, y, stepIdx, allSteps: p.allSteps, width: p.width, maxMidi: p.maxMidi, rowHeight: p.rowHeight, selectedStepIdx: p.selectedStepIdx, foldNotesView: p.foldNotesView });
  const triggerTextInput = (stepIdx: number) => {
    const range = findBrickRange(p.allSteps, stepIdx), targetIdx = range ? range.rootIndex : stepIdx, bounds = getStepHorizontalBoundsPx(p.allSteps, targetIdx, p.width);
    p.onOpenTextInput(targetIdx, { x: bounds.xPx, y: (p.maxMidi - (p.allSteps[targetIdx]?.midiNumber ?? p.minMidi)) * p.rowHeight, w: Math.max(24, bounds.widthPx), h: p.rowHeight });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { stepIdx, midi, x, y } = getCoords(e);
    if (e.button === 2) { e.preventDefault(); e.stopPropagation(); if (!p.readOnly) p.onOpenContextMenu(e.clientX, e.clientY); return; }
    if (p.readOnly) { const s = p.allSteps[stepIdx]; if (s?.active && (s.midiNumber ?? 0) > 0) p.onPlayNotePreview(s.midiNumber ?? 60); return; }
    if (p.activeTool === 'erase') { p.onSelectStep?.(null); return p.onUpdateSteps(eraseBrick(p.allSteps, stepIdx), true); }
    if (p.activeTool === 'glue' || p.activeTool === 'paste') return p.onUpdateSteps(glueBrickToNext(p.allSteps, stepIdx), true);
    if (p.activeTool === 'cut' || p.activeTool === 'split') return p.onUpdateSteps(splitTieAtStep(p.allSteps, stepIdx), true);
    if (p.activeTool === 'text' || p.activeTool === 'lyric') return triggerTextInput(stepIdx);
    if (p.activeTool === 'draw_move' && !p.allSteps[stepIdx]?.active) {
      const targetMidi = p.foldNotesView ? 60 : midi;
      p.onSelectStep?.(stepIdx); p.onUpdateSteps(createSingleNote(p.allSteps, stepIdx, targetMidi), false);
      if (!p.foldNotesView) p.onPlayNotePreview(targetMidi, 0.08);
      e.currentTarget.setPointerCapture(e.pointerId); dragRef.current = { mode: 'resize', rootIdx: stepIdx, lastEnd: stepIdx, changed: true }; return;
    }
    const hz = resolveHover(x, y, stepIdx);
    if (p.activeTool === 'pointer' && !e.shiftKey && !e.altKey) {
      if (hz.zone === 'link_gap' && hz.linkCandidate) { const lk = linkAdjacentBricksSmart(p.allSteps, hz.linkCandidate.leftRootIndex, hz.linkCandidate.rightRootIndex); p.onUpdateSteps(lk, true); p.onBrickMoved?.(hz.linkCandidate.leftRootIndex, lk); return; }
      if (hz.zone === 'split_bottom' && hz.splitStepIndex !== null) { const sp = splitTieAtStep(p.allSteps, hz.splitStepIndex); p.onSelectStep?.(hz.splitStepIndex); p.onUpdateSteps(sp, true); p.onBrickMoved?.(hz.splitStepIndex, sp); return; }
    }
    if (hz.rootIndex === null) { p.onSelectStep?.(null); return; }
    p.onSelectStep?.(hz.rootIndex);
    if (e.altKey && !p.foldNotesView) {
      const { steps: snapped, targetMidi } = snapBrickToOriginalVoiceMidi(p.allSteps, hz.rootIndex, p.rawPitchCurve?.length ? p.rawPitchCurve : p.pitchCurve, p.hasAnacrusis !== false ? 0 : (p.t1OffsetSec ?? 0.15), p.bpm ? 60 / p.bpm : 0.6);
      if (targetMidi !== null) { p.onUpdateSteps(snapped, true); p.onBrickMoved?.(hz.rootIndex, snapped); p.onPlayNotePreview(targetMidi, 0.08); }
      return;
    }
    const rootStep = p.allSteps[hz.rootIndex], rootMidi = rootStep.midiNumber ?? 60;
    e.currentTarget.setPointerCapture(e.pointerId);
    if ((e.shiftKey || hz.zone === 'variaudio_top') && !p.foldNotesView) {
      setActivePullDragRootIdx(hz.rootIndex);
      dragRef.current = { mode: 'variaudio_pull', viaShift: e.shiftKey, allowDownFromZero: !e.shiftKey, rootIdx: hz.rootIndex, startY: e.clientY, startPull: rootStep.melodynePullPct ?? 0, committed: false, changed: false };
    } else if (hz.zone === 'resize_right') dragRef.current = { mode: 'resize', rootIdx: hz.rootIndex, lastEnd: hz.endIndex, committed: false, changed: false };
    else if (!p.foldNotesView) dragRef.current = { mode: 'move', rootIdx: hz.rootIndex, lastMidi: rootMidi, committed: false, changed: false };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { stepIdx, midi, x, y } = getCoords(e);
    p.onHoverMidiChange?.(p.foldNotesView ? null : midi);
    if (!dragRef.current) {
      const hz = resolveHover(x, y, stepIdx); smartHoverRef.current = hz; setHoveredBrickRootIdx(hz.rootIndex);
      setHoverCursor(e.shiftKey && hz.rootIndex !== null ? 'ns-resize' : p.activeTool === 'pointer' && hz.zone !== 'empty' ? hz.cursor : null); draw(); return;
    }
    const d = dragRef.current;
    if (d.mode === 'variaudio_pull' && Math.abs(d.startY - e.clientY) >= 2) {
      d.changed = true;
      p.onUpdateSteps(setBrickMelodynePullPct(p.allSteps, d.rootIdx, computeDraggedMelodynePullPct(d.startPull, d.startY, e.clientY, d.allowDownFromZero)), false);
    } else if (d.mode === 'move' && midi !== d.lastMidi) {
      d.lastMidi = midi; d.changed = true;
      p.onUpdateSteps(moveBrick(p.allSteps, d.rootIdx, midi), false); p.onPlayNotePreview(midi, 0.08);
    } else if (d.mode === 'resize' && stepIdx !== d.lastEnd) {
      d.lastEnd = stepIdx; d.changed = true;
      p.onUpdateSteps(resizeBrickRightEdge(p.allSteps, d.rootIdx, stepIdx), false);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current) return;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
    const d = dragRef.current; setActivePullDragRootIdx(null);
    if (d.mode === 'variaudio_pull' && !d.changed && !d.viaShift) { const s = toggleBrickMelodynePullOnDoubleClick(p.allSteps, d.rootIdx); p.onUpdateSteps(s, true); p.onBrickMoved?.(d.rootIdx, s); }
    else if (d.changed) { p.onUpdateSteps(p.allSteps, true); p.onBrickMoved?.(d.rootIdx, p.allSteps); }
    dragRef.current = null;
  };

  return (
    <canvas
      ref={canvasRef}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); if (!p.readOnly) p.onOpenContextMenu(e.clientX, e.clientY); }}
      onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={handlePointerUp}
      onPointerLeave={() => { smartHoverRef.current = null; setHoveredBrickRootIdx(null); setHoverCursor(null); p.onHoverMidiChange?.(null); draw(); }}
      onDoubleClick={(e) => {
        if (p.readOnly) return;
        const { stepIdx, midi, x, y } = getCoords(e), hz = resolveHover(x, y, stepIdx);
        if (p.activeTool === 'text' || p.activeTool === 'lyric' || p.foldNotesView) { triggerTextInput(stepIdx); return; }
        if (hz.rootIndex !== null) { const s = toggleBrickMelodynePullOnDoubleClick(p.allSteps, hz.rootIndex); p.onUpdateSteps(s, true); p.onBrickMoved?.(hz.rootIndex, s); return; }
        p.onSelectStep?.(stepIdx); p.onUpdateSteps(createSingleNote(p.allSteps, stepIdx, midi), true); p.onPlayNotePreview(midi, 0.08);
      }}
      style={{ width: `${p.width}px`, height: `${p.height}px`, cursor: p.readOnly ? 'default' : (hoverCursor ?? getToolCursorStyle(p.activeTool)) }}
      className="block select-none"
    />
  );
};
