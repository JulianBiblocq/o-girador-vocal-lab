/**
 * pianoRollDrawer.ts
 * Rendu Canvas 2D de la grille des notes (C2..C5, subdivisions binaires & triolets 1/3 - 2/3,
 * lignes hors-gamme en rouge, blobs vocaux RMS & double courbe Melodyne alignée sur `midiToY`) (< 128 lignes).
 */
import type { PitchCurvePoint, VocalStepData } from '../../types/vocalPack.types';
import type { PatternHarmonyGrid } from '../../types/harmony.types';
import type { ScaleType } from '../../audio/scaleQuantizer';
import { shouldPreferFlatsForScale } from '../../utils/enharmonicNoteFormatter';
import { isBeatTriplet } from '../../utils/tripletBeatHelper';
import { isVoicedPitchPoint } from '../../audio/pitchCurveCleaner';
import { drawPianoRollRows } from './pianoRollRowsDrawer';
import { drawPianoRollBricks, drawFoldedRhythmBricks } from './pianoRollBricksDrawer';
import { midiToY, getBrickVerticalBounds, drawDualMelodynePitchCurves } from './pianoRollCurveDrawer';
import { drawSmartToolHoverGhost } from './pianoRollSmartGhostDrawer';
import type { SmartToolHoverState } from './pianoRollSmartTool';

export { midiToY, getBrickVerticalBounds };

export interface DrawGridOptions {
  width: number; height: number; dpr: number; minMidi: number; maxMidi: number; rowHeight: number;
  beatsPerMeasure: number; beatResolutions: number[]; allSteps: VocalStepData[]; pitchCurve: PitchCurvePoint[];
  rawPitchCurve?: PitchCurvePoint[]; regions?: import('../../types/vocalPack.types').MelodyneRegion[]; totalDurationSec: number; anacrusisDurationSec: number; seekStartSec: number;
  playheadSec: number; isPlaying: boolean; hasAnacrusis?: boolean; t1OffsetSec?: number; bpm?: number;
  selectedStepIdx?: number | null; hoveredBrickRootIdx?: number | null; smartHover?: SmartToolHoverState | null;
  activePullDragRootIdx?: number | null;
  harmonyGrid?: PatternHarmonyGrid; pitchShiftSemitones?: number;
  allowedPitchClasses?: Set<number> | number[] | null; rootPitchClass?: number | null; tonic?: string;
  scaleType?: ScaleType; preferFlats?: boolean;
  foldNotesView?: boolean;
}

export function drawPianoRollGrid(ctx: CanvasRenderingContext2D, opts: DrawGridOptions): void {
  const {
    width, height, dpr, minMidi, maxMidi, rowHeight, beatsPerMeasure, beatResolutions,
    allSteps, pitchCurve, totalDurationSec, anacrusisDurationSec, seekStartSec, playheadSec,
    isPlaying, hasAnacrusis = true, bpm, selectedStepIdx, hoveredBrickRootIdx, harmonyGrid,
    pitchShiftSemitones, allowedPitchClasses, rootPitchClass, tonic, foldNotesView = false,
  } = opts;
  ctx.save(); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, width, height);

  const beatDur = bpm ? 60 / bpm : (hasAnacrusis && beatsPerMeasure > 0 ? anacrusisDurationSec / beatsPerMeasure : 0.6);
  const subdivPerBeat = beatResolutions[0] || 4, stepDurSec = beatDur / subdivPerBeat;
  const totalSteps = Math.max(1, allSteps.length > 0 ? allSteps.length : Math.round(totalDurationSec / stepDurSec));
  const stepW = width / totalSteps, beatW = stepW * subdivPerBeat, gridDur = totalSteps * stepDurSec;
  const totalBeats = Math.max(1, Math.ceil(totalSteps / subdivPerBeat));
  const effT1Sec = opts.t1OffsetSec ?? (hasAnacrusis ? beatsPerMeasure * beatDur : 0.15);
  const tGridStart = hasAnacrusis ? effT1Sec - beatsPerMeasure * beatDur : effT1Sec;
  const isLight = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light';

  if (foldNotesView) {
    ctx.fillStyle = isLight ? 'rgba(245, 240, 230, 0.7)' : 'rgba(28, 25, 23, 0.85)';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = isLight ? 'rgba(180, 83, 9, 0.25)' : 'rgba(245, 158, 11, 0.25)';
    ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, height / 2); ctx.lineTo(width, height / 2); ctx.stroke();
  } else {
    drawPianoRollRows({
      ctx, width, minMidi, maxMidi, rowHeight, harmonyGrid, playheadSec, seekStartSec,
      isPlaying, beatsPerMeasure, beatDurationSec: beatDur, hasAnacrusis, pitchShiftSemitones,
      allowedPitchClasses, rootPitchClass, tonic,
    });
  }

  for (let b = 0; b < totalBeats; b++) {
    const bStart = b * subdivPerBeat, x = bStart * stepW;
    const nextBeatX = Math.min(width, (b + 1) * beatW), curBeatW = nextBeatX - x;
    ctx.fillStyle = b % 2 === 0 ? (isLight ? 'rgba(0, 0, 0, 0.015)' : 'rgba(255, 255, 255, 0.015)') : (isLight ? 'rgba(0, 0, 0, 0.05)' : 'rgba(0, 0, 0, 0.12)');
    ctx.fillRect(x, 0, curBeatW, height);

    const isT1 = hasAnacrusis ? (b === beatsPerMeasure) : (b === 0);
    const isExtraEnd = (b > 0 && b % beatsPerMeasure === 0 && (bStart + subdivPerBeat >= totalSteps));
    ctx.lineWidth = isT1 ? 2.5 : isExtraEnd ? 2 : b % beatsPerMeasure === 0 ? 1.5 : 1;
    ctx.strokeStyle = isT1 ? '#d4af37' : isExtraEnd ? '#f59e0b' : b % beatsPerMeasure === 0 ? (isLight ? 'rgba(26, 26, 26, 0.35)' : 'rgba(245, 240, 230, 0.45)') : (isLight ? 'rgba(26, 26, 26, 0.15)' : 'rgba(245, 240, 230, 0.22)');
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();

    const m1StartBeat = hasAnacrusis ? beatsPerMeasure : 0;
    const firstActiveStep = allSteps.findIndex((st, idx) => idx >= m1StartBeat * subdivPerBeat && st.active && (st.midiNumber ?? 0) > 0);
    if (b >= m1StartBeat && b < m1StartBeat + beatsPerMeasure && firstActiveStep > (b + 1) * subdivPerBeat - 1) {
      ctx.fillStyle = isLight ? 'rgba(180, 83, 9, 0.18)' : 'rgba(245, 158, 11, 0.18)';
      ctx.fillRect(x + 2, 2, Math.min(34, curBeatW - 4), 14);
      ctx.font = 'bold 9px monospace'; ctx.fillStyle = isLight ? '#92400e' : '#fcd34d';
      ctx.fillText(`𝄽 T${(b - m1StartBeat) + 1}`, x + 5, 12);
    }

    const triplet = isBeatTriplet(allSteps, bStart);
    ctx.strokeStyle = triplet ? (isLight ? 'rgba(180, 83, 9, 0.24)' : 'rgba(251, 191, 36, 0.25)') : (isLight ? 'rgba(26, 26, 26, 0.10)' : 'rgba(245, 240, 230, 0.12)');
    ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
    if (triplet) {
      for (const third of [1 / 3, 2 / 3]) { const tx = x + curBeatW * third; ctx.beginPath(); ctx.moveTo(tx, 0); ctx.lineTo(tx, height); ctx.stroke(); }
      ctx.setLineDash([]); ctx.font = 'bold 9px monospace'; ctx.fillStyle = isLight ? '#9a3412' : '#fbbf24';
      ctx.fillText('┌ 3 ┐', x + Math.max(4, curBeatW / 2 - 14), 11);
    } else {
      for (let s = 1; s < subdivPerBeat && bStart + s < totalSteps; s++) { const sx = (bStart + s) * stepW; ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, height); ctx.stroke(); }
      ctx.setLineDash([]);
    }
  }

  const baseGreenCurve = opts.rawPitchCurve && opts.rawPitchCurve.length > 1 ? opts.rawPitchCurve : pitchCurve;
  if (foldNotesView) {
    if (baseGreenCurve.length > 1) {
      ctx.fillStyle = isLight ? 'rgba(16, 185, 129, 0.18)' : 'rgba(16, 185, 129, 0.22)';
      for (const pt of baseGreenCurve) {
        if (!isVoicedPitchPoint(pt)) continue;
        const px = ((pt.timeSec - tGridStart) / gridDur) * width;
        const ampH = Math.max(8, Math.min(height - 14, (pt.confidence ?? 0.85) * (height - 18)));
        ctx.fillRect(px - 1.5, (height - ampH) / 2, 3, ampH);
      }
    }
    drawFoldedRhythmBricks(ctx, allSteps, stepW, height, selectedStepIdx);
  } else {
    const isTopHandleHovered = opts.smartHover?.zone === 'variaudio_top';
    const preferFlats = opts.preferFlats ?? shouldPreferFlatsForScale(rootPitchClass ?? tonic, opts.scaleType);
    drawPianoRollBricks({
      ctx, allSteps, stepW, minMidi, maxMidi, rowHeight, selectedStepIdx,
      hoveredBrickRootIdx, isTopHandleHovered, activePullDragRootIdx: opts.activePullDragRootIdx,
      preferFlats,
    });
    drawDualMelodynePitchCurves({
      ctx, allSteps, pitchCurve, rawPitchCurve: opts.rawPitchCurve, regions: opts.regions,
      tGridStart, gridDur, totalDurationSec, width, maxMidi, rowHeight, isLight,
    });
    drawSmartToolHoverGhost({ ctx, allSteps, width, maxMidi, rowHeight, hoveredBrickRootIdx, smartHover: opts.smartHover });
  }

  if (seekStartSec > 0 && (!isPlaying || playheadSec < 0)) {
    const xs = ((seekStartSec - tGridStart) / gridDur) * width;
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(xs, 0); ctx.lineTo(xs, height); ctx.stroke();
  }
  if (isPlaying && playheadSec >= 0) {
    const xp = ((playheadSec - tGridStart) / gridDur) * width;
    ctx.strokeStyle = isLight ? '#1a1a1a' : '#ffffff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(xp, 0); ctx.lineTo(xp, height); ctx.stroke();
  }
  ctx.restore();
}
