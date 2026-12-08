/**
 * pianoRollBrickHitTester.ts
 * Détection et dosage VariAudio sur les briques du Piano Roll (< 105 lignes) :
 * - Fine barre supérieure dédiée (`y ∈ [by - 5, by + 4]`, `x ∈ [bx + 4, bx + bw - marge]`)
 * - Double-clic strictement sur cette barre supérieure : bascule `0 % ⇄ 100 %`
 * - Dosage progressif (`0..100 %`) au glisser vertical ou `Shift + Glisser`
 * - `Alt + Clic` : aimantation instantanée sur la hauteur vocale brute (`Math.round(originalVoiceMidi)`).
 */
import type { PitchCurvePoint, VocalStepData } from '../../types/vocalPack.types';
import { getStepHorizontalBoundsPx, getStepTimeWindowSec } from '../../utils/tripletBeatHelper';
import { estimateVowelPlateauKdeMode } from '../../audio/vowelCorePitchEstimator';
import { getBrickVerticalBounds } from './pianoRollCurveDrawer';
import { findBrickRange, moveBrick, setBrickMelodynePullPct } from './pianoRollInteractions';

export const VARIAUDIO_TOP_OFFSET_ABOVE_PX = 5;
export const VARIAUDIO_TOP_OFFSET_BELOW_PX = 4;

export function getBrickVariAudioHandleHorizontalBounds(
  bx: number,
  bw: number
): { leftX: number; rightX: number } {
  const leftMargin = bw >= 12 ? 4 : 2;
  const rightMargin = bw >= 24 ? 8 : 3;
  const leftX = bx + leftMargin;
  const rightX = Math.max(leftX, bx + bw - rightMargin);
  return { leftX, rightX };
}

export function isOnBrickVariAudioHandle(
  x: number,
  y: number,
  rootIndex: number,
  endIndex: number,
  midiNumber: number,
  stepW: number,
  maxMidi: number,
  rowHeight: number,
  allSteps?: VocalStepData[]
): boolean {
  const bounds = allSteps && allSteps.length > 0
    ? getStepHorizontalBoundsPx(allSteps, rootIndex, stepW * allSteps.length)
    : { xPx: rootIndex * stepW, widthPx: stepW * (endIndex - rootIndex + 1), hidden: false };
  if (bounds.hidden) return false;
  const bx = bounds.xPx, bw = Math.max(4, bounds.widthPx - 2);
  const { y: by } = getBrickVerticalBounds(midiNumber, maxMidi, rowHeight);
  const { leftX, rightX } = getBrickVariAudioHandleHorizontalBounds(bx, bw);
  return (
    x >= leftX &&
    x <= rightX &&
    y >= by - VARIAUDIO_TOP_OFFSET_ABOVE_PX &&
    y <= by + VARIAUDIO_TOP_OFFSET_BELOW_PX
  );
}

export function toggleBrickMelodynePullOnDoubleClick(steps: VocalStepData[], stepIndex: number): VocalStepData[] {
  const range = findBrickRange(steps, stepIndex);
  if (!range) return steps;
  const currentPct = Math.round(steps[range.rootIndex]?.melodynePullPct ?? 0);
  const nextPct = currentPct >= 100 ? 0 : 100;
  return setBrickMelodynePullPct(steps, range.rootIndex, nextPct);
}

export function computeDraggedMelodynePullPct(
  startPull: number,
  startClientY: number,
  currentClientY: number,
  allowDownFromZero = false
): number {
  const dy = startClientY - currentClientY;
  const delta = startPull === 0 && dy < 0 && allowDownFromZero ? Math.abs(dy) * 1.6 : dy * 1.6;
  return Math.max(0, Math.min(100, Math.round(startPull + delta)));
}

export function snapBrickToOriginalVoiceMidi(
  steps: VocalStepData[],
  stepIndex: number,
  rawPitchCurve?: PitchCurvePoint[],
  tGridStart = 0,
  beatDurSec = 0.6
): { steps: VocalStepData[]; targetMidi: number | null } {
  const range = findBrickRange(steps, stepIndex);
  if (!range) return { steps, targetMidi: null };
  const root = steps[range.rootIndex];
  let detectedFloat = typeof root.originalVoiceMidi === 'number' && Number.isFinite(root.originalVoiceMidi) && root.originalVoiceMidi >= 24
    ? root.originalVoiceMidi
    : null;

  if (detectedFloat === null && rawPitchCurve && rawPitchCurve.length > 0) {
    const nom = getStepTimeWindowSec(steps, range.rootIndex, tGridStart, beatDurSec);
    const sSec = root.audioStartSec ?? nom.startSec, eSec = root.audioEndSec ?? nom.endSec;
    const kde = estimateVowelPlateauKdeMode(rawPitchCurve, sSec, eSec);
    if (kde) detectedFloat = kde.modeMidiFloat;
  }

  if (detectedFloat === null) return { steps, targetMidi: null };
  const targetMidi = Math.max(24, Math.min(108, Math.round(detectedFloat)));
  const moved = moveBrick(steps, range.rootIndex, targetMidi).map((st, idx) =>
    idx >= range.rootIndex && idx <= range.endIndex
      ? { ...st, manualPitchMoved: false, originalVoiceMidi: detectedFloat! }
      : st
  );
  return { steps: moved, targetMidi };
}
