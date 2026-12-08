/**
 * ConductorWaveformTimeline.tsx
 * Timeline Audio Visuelle continue (Puxador + Coro) alignée 1:1 sur la géométrie audio unifiée
 * `resolvePatternPlaybackBuffer` (Repère B `cleanPCM` / Repère A `rec.pcm`).
 */
import React, { useRef, useEffect, useMemo } from 'react';
import type { ToadaProject, VocalPatternItem } from '../../types/toadaProject.types';
import { getBeatsPerMeasure } from '../../utils/musicalMath';
import { resolvePatternPlaybackBuffer } from '../../utils/patternAudioGeometry';
import { resolveConductorSlotTargetBpm } from '../../utils/slotEffectiveBpmResolver';
import { computeSlotsMeasureLayout } from './toadaTimingScheduler';
import type { ToadaPlayerEngine } from './ToadaPlayerEngine';

interface ConductorWaveformTimelineProps {
  project: ToadaProject;
  isPlaying: boolean;
  playerEngine: ToadaPlayerEngine;
}

export const ConductorWaveformTimeline: React.FC<ConductorWaveformTimelineProps> = ({
  project,
  isPlaying,
  playerEngine,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);

  const layouts = useMemo(
    () => computeSlotsMeasureLayout(project.slots, project.patterns),
    [project.slots, project.patterns]
  );
  const totalMeasures =
    layouts.length > 0
      ? layouts[layouts.length - 1].startMeasure + layouts[layouts.length - 1].advanceMeasures + 1
      : 8;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w <= 0 || h <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const mToX = (m: number) => ((m - 1) / Math.max(1, totalMeasures - 1)) * w;
    const projectBpm = project.bpm || 88;
    const beatsPerMeasure = getBeatsPerMeasure(project.timeSignature);

    for (let m = 1; m <= totalMeasures; m++) {
      const x = mToX(m);
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
      ctx.fillStyle = '#ef4444';
      ctx.font = 'bold 8px monospace';
      ctx.fillText(`M${m}`, Math.min(w - 20, x + 2), 9);
    }

    const drawPatternBlock = (
      pat: VocalPatternItem,
      startMeasure: number,
      slotBpm: number,
      yTop: number,
      boxH: number,
      showJoint: boolean
    ) => {
      const resolved = resolvePatternPlaybackBuffer(pat, slotBpm, { beatsPerMeasure });
      if (!resolved || resolved.activeDurationSec <= 0) return;

      const startM = startMeasure + resolved.offsetFromT1Sec / resolved.measureDurationSec;
      const durM = Math.max(0.1, resolved.activeDurationSec / resolved.measureDurationSec);
      const xStart = mToX(startM);
      const xEnd = mToX(startM + durM);
      const blkW = Math.max(2, xEnd - xStart);

      ctx.fillStyle = pat.role === 'coro' ? 'rgba(16, 185, 129, 0.25)' : 'rgba(217, 119, 6, 0.25)';
      ctx.fillRect(xStart, yTop, blkW, boxH);
      ctx.strokeStyle = pat.role === 'coro' ? '#10b981' : '#d97706';
      ctx.lineWidth = 1;
      ctx.strokeRect(xStart, yTop, blkW, boxH);

      if (showJoint) {
        ctx.fillStyle = pat.role === 'coro' ? '#10b981' : '#d97706';
        ctx.beginPath();
        ctx.arc(xEnd, yTop + boxH / 2, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    layouts.forEach((lay, idx) => {
      const slot = project.slots[lay.slotIndex];
      const slotBpm = resolveConductorSlotTargetBpm(slot, project.patterns, projectBpm, projectBpm);
      const puxPat = slot.puxadorPatternId
        ? project.patterns.find((p) => p.id === slot.puxadorPatternId)
        : undefined;
      const coroPat = slot.coroPatternId
        ? project.patterns.find((p) => p.id === slot.coroPatternId)
        : undefined;
      const hasBoth = Boolean(puxPat && coroPat);
      const trackH = h - 12;
      const showJoint = idx < layouts.length - 1;

      if (puxPat) {
        drawPatternBlock(puxPat, lay.startMeasure, slotBpm, 12, hasBoth ? trackH / 2 - 1 : trackH, showJoint);
      }
      if (coroPat) {
        drawPatternBlock(
          coroPat,
          lay.startMeasure,
          slotBpm,
          hasBoth ? 12 + trackH / 2 + 1 : 12,
          hasBoth ? trackH / 2 - 1 : trackH,
          showJoint
        );
      }
    });
  }, [project, totalMeasures, layouts]);

  useEffect(() => {
    if (!isPlaying) {
      if (playheadRef.current) playheadRef.current.style.display = 'none';
      return;
    }
    let id: number;
    const tick = () => {
      if (canvasRef.current && playheadRef.current) {
        const curM = playerEngine.getCurrentMeasure();
        const w = canvasRef.current.clientWidth;
        const x = Math.max(0, Math.min(w, ((curM - 1) / Math.max(1, totalMeasures - 1)) * w));
        playheadRef.current.style.display = 'block';
        playheadRef.current.style.transform = `translate3d(${x}px, 0, 0)`;
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [isPlaying, playerEngine, totalMeasures]);

  return (
    <div className="w-full h-11 relative rounded border border-[var(--cordel-border-panel)] bg-[var(--cordel-surface)] overflow-hidden mt-1.5 select-none">
      <canvas ref={canvasRef} className="w-full h-full block" />
      <div
        ref={playheadRef}
        className="absolute top-0 bottom-0 w-0.5 bg-sky-400 shadow-sm z-10 pointer-events-none hidden will-change-transform"
      />
    </div>
  );
};
