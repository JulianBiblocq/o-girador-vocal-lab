/**
 * pianoRollCurveDrawer.ts
 * Étage 5.2 : Double courbe Melodyne temps réel alignée sur `midiToY` et `tGridStart` :
 * 1) Courbe originale chantée toujours en pointillés fins discrets,
 * 2) Courbe corrigée active en trait plein lumineux pilotée en temps réel par `Voix : 0..100%` et `melodynePullPct` (< 108 lignes).
 */
import type { PitchCurvePoint, VocalStepData, MelodyneRegion } from '../../types/vocalPack.types';
import { isVoicedPitchPoint, shouldConnectPitchPoints } from '../../audio/pitchCurveCleaner';
import { smoothPerceptualPitchCurve } from '../../audio/vocalPerceptualCurveSmoother';
import { computeCorrectedPitchCurve, filterManualMelodyneRegions } from '../../audio/melodynePitchCorrector';

export function midiToY(midiFloat: number, maxMidi = 72, rowHeight = 28): number {
  return (maxMidi - midiFloat) * rowHeight + rowHeight * 0.5;
}

export function getBrickVerticalBounds(
  midiNumber: number,
  maxMidi = 72,
  rowHeight = 28
): { y: number; h: number; centerY: number } {
  const centerY = midiToY(midiNumber, maxMidi, rowHeight);
  const h = Math.max(4, rowHeight - 3);
  return { y: centerY - h * 0.5, h, centerY };
}

export function traceContinuousPitchPath(
  ctx: CanvasRenderingContext2D,
  curve: PitchCurvePoint[],
  tGridStart: number,
  gridDur: number,
  width: number,
  maxMidi: number,
  rowHeight: number
): void {
  if (!curve || curve.length < 2 || gridDur <= 0 || width <= 0) return;
  ctx.beginPath();
  let prevVoiced: PitchCurvePoint | null = null;

  for (let i = 0; i < curve.length; i++) {
    const pt = curve[i];
    if (!isVoicedPitchPoint(pt)) {
      prevVoiced = null;
      continue;
    }
    const x = ((pt.timeSec - tGridStart) / gridDur) * width;
    const y = midiToY(pt.midiFloat, maxMidi, rowHeight);
    if (prevVoiced && shouldConnectPitchPoints(prevVoiced, pt, 0.045)) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
    prevVoiced = pt;
  }
  ctx.stroke();
}

export function drawDualMelodynePitchCurves(params: {
  ctx: CanvasRenderingContext2D;
  allSteps: VocalStepData[];
  pitchCurve: PitchCurvePoint[];
  rawPitchCurve?: PitchCurvePoint[];
  regions?: MelodyneRegion[];
  tGridStart: number;
  gridDur: number;
  totalDurationSec: number;
  width: number;
  maxMidi: number;
  rowHeight: number;
  isLight: boolean;
}): void {
  const {
    ctx, allSteps, pitchCurve, rawPitchCurve, regions = [],
    tGridStart, gridDur, totalDurationSec, width, maxMidi, rowHeight, isLight,
  } = params;
  const sourceRaw = rawPitchCurve && rawPitchCurve.length > 1 ? rawPitchCurve : pitchCurve;
  if (!sourceRaw || sourceRaw.length < 2) return;

  const manualRegions = filterManualMelodyneRegions(regions);
  const cleanedRaw = sourceRaw.some((p) => p.isBridge === true) ? sourceRaw : smoothPerceptualPitchCurve(sourceRaw);
  const hasBrickPull = allSteps.some((s) => s.active && s.note !== '───' && (s.melodynePullPct ?? 0) > 0);
  const hasActiveRegions = manualRegions.some((r) => (r.pitchCenterPct ?? 0) > 0 || (r.driftCorrectionPct ?? 0) > 0 || (r.flattenPct ?? 0) > 0);
  const effTotalDur = Math.max(totalDurationSec, tGridStart + gridDur);

  const correctedSource = hasBrickPull || hasActiveRegions
    ? computeCorrectedPitchCurve(cleanedRaw, allSteps, effTotalDur, manualRegions, tGridStart, gridDur)
    : pitchCurve && pitchCurve.length > 1 && pitchCurve !== rawPitchCurve
      ? (pitchCurve.some((p) => p.isBridge === true) ? pitchCurve : smoothPerceptualPitchCurve(pitchCurve))
      : cleanedRaw;

  // 1. Courbe originale chantée en pointillés fins discrets (référence immuable)
  ctx.save();
  ctx.lineWidth = 1.4;
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = isLight ? 'rgba(5, 150, 105, 0.44)' : 'rgba(110, 231, 183, 0.42)';
  traceContinuousPitchPath(ctx, cleanedRaw, tGridStart, gridDur, width, maxMidi, rowHeight);
  ctx.restore();

  // 2. Courbe corrigée active en trait plein lumineux par-dessus
  ctx.save();
  ctx.lineWidth = hasBrickPull || hasActiveRegions ? 2.6 : 2.3;
  ctx.setLineDash([]);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = hasBrickPull || hasActiveRegions ? (isLight ? '#059669' : '#34d399') : '#10b981';
  traceContinuousPitchPath(ctx, correctedSource, tGridStart, gridDur, width, maxMidi, rowHeight);
  ctx.restore();
}
