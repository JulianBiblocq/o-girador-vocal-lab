/**
 * pianoRollBricksDrawer.ts — Rendu Canvas des briques MIDI centrées sur `midiToY(midi)`,
 * blobs vocaux RMS Melodyne, fine capsule supérieure VariAudio et badge lisible `XX %` (< 120 lignes).
 */
import type { PitchCurvePoint, VocalStepData } from '../../types/vocalPack.types';
import { getStepHorizontalBoundsPx, findLastTiedStepIndex } from '../../utils/tripletBeatHelper';
import { formatMidiNoteLabel, formatStoredNoteLabel } from '../../utils/enharmonicNoteFormatter';
import { drawMelismaLegatoSlurs } from './pianoRollMelismaSlur';
import { drawBrickConsonantAndWaveOverlay } from './pianoRollBrickWaveDrawer';
import { getBrickVerticalBounds } from './pianoRollCurveDrawer';
import { getBrickVariAudioHandleHorizontalBounds, isOnBrickVariAudioHandle } from './pianoRollBrickHitTester';

export { isOnBrickVariAudioHandle };

export interface DrawBricksParams {
  ctx: CanvasRenderingContext2D; allSteps: VocalStepData[]; stepW: number;
  minMidi: number; maxMidi: number; rowHeight: number;
  selectedStepIdx?: number | null; hoveredBrickRootIdx?: number | null;
  isTopHandleHovered?: boolean; activePullDragRootIdx?: number | null;
  preferFlats?: boolean;
}

export function drawPianoRollBricks(params: DrawBricksParams): void {
  const {
    ctx, allSteps, stepW, minMidi, maxMidi, rowHeight,
    selectedStepIdx, hoveredBrickRootIdx, isTopHandleHovered = false, activePullDragRootIdx = null,
    preferFlats = false,
  } = params;
  const gridWidth = stepW * allSteps.length;
  for (let i = 0; i < allSteps.length; i++) {
    const step = allSteps[i], midiNum = step.midiNumber ?? -1;
    if (step.tripletSlot === 'unused' || !step.active || step.note === '───' || midiNum < minMidi || midiNum > maxMidi) continue;
    const endIdx = findLastTiedStepIndex(allSteps, i);
    const bounds = getStepHorizontalBoundsPx(allSteps, i, gridWidth);
    if (bounds.hidden || bounds.widthPx <= 0) { i = endIdx; continue; }
    const x = bounds.xPx, w = Math.max(4, bounds.widthPx - 2);
    const { y, h, centerY } = getBrickVerticalBounds(midiNum, maxMidi, rowHeight);
    const pullPct = Math.max(0, Math.min(100, Math.round(step.melodynePullPct ?? 0)));
    const isSel = selectedStepIdx !== undefined && selectedStepIdx !== null && selectedStepIdx >= i && selectedStepIdx <= endIdx;
    const isHov = hoveredBrickRootIdx === i, isDraggingPull = activePullDragRootIdx === i;
    const isUncertain = Boolean(step.isUncertain), isMelisma = Boolean(step.isMelisma || step.syllable?.trim() === '_');
    const isLight = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light';

    ctx.fillStyle = isUncertain ? (isLight ? '#b45309' : '#78350f') : isMelisma ? (isSel ? '#0284c7' : '#0369a1') : pullPct > 0 ? (isSel ? '#b45309' : '#92400e') : (isSel ? '#d97706' : '#b45309');
    ctx.strokeStyle = isUncertain ? (isLight ? '#d97706' : '#fbbf24') : isMelisma ? '#7dd3fc' : pullPct > 0 ? '#fbbf24' : (isSel ? '#fde047' : '#f59e0b');
    ctx.lineWidth = isUncertain ? 2 : (isSel || pullPct > 0 ? 2.2 : 1.5);
    if (isUncertain) ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 3); ctx.fill(); ctx.stroke();
    if (isUncertain) ctx.setLineDash([]);

    const cutW = drawBrickConsonantAndWaveOverlay(ctx, step, x, y, w, h, isMelisma);
    const topBounds = getBrickVariAudioHandleHorizontalBounds(x, w);
    const capW = Math.max(4, topBounds.rightX - topBounds.leftX);
    if (pullPct > 0 || (isHov && isTopHandleHovered) || isDraggingPull) {
      ctx.fillStyle = isHov && isTopHandleHovered || isDraggingPull ? 'rgba(253, 224, 71, 0.55)' : 'rgba(253, 224, 71, 0.25)';
      ctx.fillRect(topBounds.leftX, y, capW, 3);
    } else if (w >= 14) {
      ctx.fillStyle = 'rgba(253, 230, 138, 0.28)';
      ctx.fillRect(topBounds.leftX, y + 0.5, capW, 2);
    }
    if (pullPct > 0) {
      ctx.fillStyle = '#fde047';
      ctx.fillRect(x + cutW, y, Math.max(2, (w - cutW) * (pullPct / 100)), 3);
    }
    if (w > 12) { ctx.fillStyle = '#fde68a'; ctx.fillRect(x + w - 3, y + 2, 1.5, h - 4); }
    ctx.fillStyle = isUncertain ? '#fef08a' : '#ffffff'; ctx.font = 'bold 9.5px sans-serif';
    const noteDisplay = midiNum > 0 ? formatMidiNoteLabel(midiNum, preferFlats) : formatStoredNoteLabel(step.note, preferFlats);
    const altDisplay = step.alternativeNote ? formatStoredNoteLabel(step.alternativeNote, preferFlats) : '';
    const noteHead = isUncertain ? (w >= 64 && altDisplay ? `? ${noteDisplay}/${altDisplay}` : `? ${noteDisplay}`) : noteDisplay;
    const sylLabel = isMelisma ? '↷' : (step.syllable?.trim() || '');
    ctx.fillText(sylLabel ? `${noteHead} · ${sylLabel}` : noteHead, x + 4, centerY + 3.5);

    const cx = x + w / 2, hy = y + 1;
    if (isDraggingPull || pullPct > 0 || (isHov && isTopHandleHovered)) {
      const badgeTxt = isDraggingPull ? `${pullPct} %` : `◆ ${pullPct}%`;
      ctx.font = isDraggingPull ? 'bold 12px monospace' : 'bold 11px monospace';
      const tw = ctx.measureText(badgeTxt).width + 10, bh = isDraggingPull ? 16 : 14;
      ctx.fillStyle = isDraggingPull ? '#7c2d12' : pullPct > 0 ? '#9a3412' : '#1a1a1a';
      ctx.strokeStyle = isDraggingPull || (isHov && isTopHandleHovered) ? '#fde047' : '#d4af37';
      ctx.lineWidth = isDraggingPull ? 1.8 : 1.2;
      ctx.beginPath(); ctx.roundRect(cx - tw / 2, hy - bh + 5, tw, bh, 3.5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.fillText(badgeTxt, cx - tw / 2 + 5, hy + 2.5);
    } else if (w >= 14) {
      ctx.fillStyle = 'rgba(154, 52, 18, 0.72)';
      ctx.beginPath(); ctx.moveTo(cx, hy - 2.5); ctx.lineTo(cx + 3, hy); ctx.lineTo(cx, hy + 2.5); ctx.lineTo(cx - 3, hy); ctx.closePath(); ctx.fill();
    }
    i = endIdx;
  }
  drawMelismaLegatoSlurs(ctx, allSteps, stepW, minMidi, maxMidi, rowHeight);
}

export function drawFoldedRhythmBricks(
  ctx: CanvasRenderingContext2D, allSteps: VocalStepData[], stepW: number, height: number, selectedStepIdx?: number | null
): void {
  const y = Math.round((height - 38) / 2), h = 38, gridWidth = stepW * allSteps.length;
  for (let i = 0; i < allSteps.length; i++) {
    const step = allSteps[i];
    if (step.tripletSlot === 'unused' || !step.active || step.note === '───') continue;
    const endIdx = findLastTiedStepIndex(allSteps, i), ties = endIdx - i;
    const bounds = getStepHorizontalBoundsPx(allSteps, i, gridWidth);
    if (bounds.hidden || bounds.widthPx <= 0) { i = endIdx; continue; }
    const x = bounds.xPx, w = Math.max(6, bounds.widthPx - 2);
    const isSel = selectedStepIdx !== undefined && selectedStepIdx !== null && selectedStepIdx >= i && selectedStepIdx <= endIdx;
    ctx.fillStyle = isSel ? '#d97706' : '#b45309'; ctx.strokeStyle = isSel ? '#fde047' : '#f59e0b'; ctx.lineWidth = isSel ? 2.2 : 1.5;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 4); ctx.fill(); ctx.stroke();
    drawBrickConsonantAndWaveOverlay(ctx, step, x, y, w, h, step.syllable?.trim() === '_');
    if (w > 12) { ctx.fillStyle = '#fde68a'; ctx.fillRect(x + w - 3, y + 3, 1.5, h - 6); }
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 10.5px monospace';
    const rawSyl = step.syllable?.trim() || '•';
    const syl = rawSyl === '_' ? '↷' : rawSyl, tieSuffix = ties > 0 ? ` ${'─'.repeat(Math.min(4, ties))}` : '';
    ctx.fillText(`${syl}${tieSuffix}`, x + 5, y + h / 2 + 4);
    i = endIdx;
  }
}

export function drawVariAudioPulledCurveOverlay(
  _ctx: CanvasRenderingContext2D, _allSteps: VocalStepData[], _pitchCurve: PitchCurvePoint[],
  _tGridStart: number, _gridDur: number, _width: number, _maxMidi: number, _rowHeight: number
): void {}
