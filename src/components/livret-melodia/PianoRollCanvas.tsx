/**
 * PianoRollCanvas.tsx — Canvas interactif du Piano Roll Lot 9b (< 110 lignes utiles) :
 * Corps de brique réservé au glisser-déposer 2D (Note + Temps + mode Rythme replié),
 * fine barre supérieure VariAudio pour l'Auto-Tune, zéro déclenchement involontaire au clic.
 */
import React, { useEffect, useRef, useCallback, useState } from 'react';
import type { PitchCurvePoint, VocalStepData, MelodyneRegion } from '../../types/vocalPack.types';
import type { PatternHarmonyGrid } from '../../types/harmony.types';
import type { ScaleType } from '../../audio/scaleQuantizer';
import { drawPianoRollGrid } from './pianoRollDrawer';
import type { PianoRollTool } from './pianoRollInteractions';
import type { SmartToolHoverState } from './pianoRollSmartTool';
import type { PianoRollDragState } from './pianoRollPointerDrag';
import {
  handleCanvasPointerDown,
  handleCanvasPointerMove,
  handleCanvasPointerUp,
  handleCanvasDoubleClick,
  type CanvasPointerContext,
} from './pianoRollCanvasPointerHandlers';
import { getToolCursorStyle } from '../../utils/toolCursors';

export interface PianoRollCanvasProps {
  width: number; height: number; minMidi: number; maxMidi: number; rowHeight: number; beatsPerMeasure: number; beatResolutions: number[];
  allSteps: VocalStepData[]; pitchCurve: PitchCurvePoint[]; rawPitchCurve?: PitchCurvePoint[]; regions?: MelodyneRegion[]; totalDurationSec: number; anacrusisDurationSec: number;
  seekStartSec: number; isPlaying: boolean; activeTool: PianoRollTool; hasAnacrusis?: boolean; t1OffsetSec?: number; bpm?: number; selectedStepIdx?: number | null;
  getPlayheadSec?: () => number; onOpenContextMenu: (x: number, y: number) => void; onUpdateSteps: (newSteps: VocalStepData[], commit?: boolean) => void;
  onPlayNotePreview: (midi: number, durationSec?: number) => void; onOpenTextInput: (stepIndex: number, rect: { x: number; y: number; w: number; h: number }) => void;
  onSelectStep?: (idx: number | null) => void; onBrickMoved?: (rootIdx: number, newSteps: VocalStepData[]) => void; onHoverMidiChange?: (midi: number | null) => void;
  harmonyGrid?: PatternHarmonyGrid; pitchShiftSemitones?: number; allowedPitchClasses?: Set<number> | null; tonic?: string; scaleType?: ScaleType; rootPitchClass?: number | null; preferFlats?: boolean; readOnly?: boolean; foldNotesView?: boolean;
}

export const PianoRollCanvas: React.FC<PianoRollCanvasProps> = (p) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<PianoRollDragState | null>(null);
  const smartHoverRef = useRef<SmartToolHoverState | null>(null);
  const [hoveredBrickRootIdx, setHoveredBrickRootIdx] = useState<number | null>(null);
  const [activePullDragRootIdx, setActivePullDragRootIdx] = useState<number | null>(null);
  const [hoverCursor, setHoverCursor] = useState<string | null>(null);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || p.width <= 0 || p.height <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== p.width * dpr || canvas.height !== p.height * dpr) {
      canvas.width = p.width * dpr;
      canvas.height = p.height * dpr;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawPianoRollGrid(ctx, {
      ...p,
      dpr,
      hoveredBrickRootIdx,
      activePullDragRootIdx,
      smartHover: p.activeTool === 'pointer' && !p.readOnly ? smartHoverRef.current : null,
      playheadSec: p.isPlaying && p.getPlayheadSec ? p.getPlayheadSec() : -1,
    });
  }, [p, hoveredBrickRootIdx, activePullDragRootIdx]);

  useEffect(() => {
    const obs = new MutationObserver(() => draw());
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, [draw]);

  useEffect(() => {
    draw();
    if (!p.isPlaying) return;
    let animId = requestAnimationFrame(function tick() {
      draw();
      animId = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(animId);
  }, [p.isPlaying, draw]);

  const pointerCtx: CanvasPointerContext = {
    ...p,
    dragRef,
    smartHoverRef,
    setHoveredBrickRootIdx,
    setActivePullDragRootIdx,
    setHoverCursor,
    draw,
  };

  return (
    <canvas
      ref={canvasRef}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!p.readOnly) p.onOpenContextMenu(e.clientX, e.clientY);
      }}
      onPointerDown={(e) => handleCanvasPointerDown(e, pointerCtx)}
      onPointerMove={(e) => handleCanvasPointerMove(e, pointerCtx)}
      onPointerUp={(e) => handleCanvasPointerUp(e, pointerCtx)}
      onPointerCancel={(e) => handleCanvasPointerUp(e, pointerCtx)}
      onPointerLeave={() => {
        smartHoverRef.current = null;
        setHoveredBrickRootIdx(null);
        setHoverCursor(null);
        p.onHoverMidiChange?.(null);
        draw();
      }}
      onDoubleClick={(e) => handleCanvasDoubleClick(e, pointerCtx)}
      style={{ width: `${p.width}px`, height: `${p.height}px`, cursor: p.readOnly ? 'default' : (hoverCursor ?? getToolCursorStyle(p.activeTool)) }}
      className="block select-none"
    />
  );
};
