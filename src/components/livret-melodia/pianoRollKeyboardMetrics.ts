/**
 * pianoRollKeyboardMetrics.ts
 * Constantes et helpers géométriques purs du clavier gauche du Piano Roll (`KEYBOARD_WIDTH`,
 * `midiToRowY`, `resolveActiveMidiAtSec`) partagés sans casser React Fast Refresh.
 */
import type { VocalStepData } from '../../types/vocalPack.types';
import { resolveStepIndexAtXPx } from '../../utils/tripletBeatHelper';

export const KEYBOARD_WIDTH = 64;

export type PianoRollRowHeightPreset = 'S' | 'M' | 'L';

export const PIANO_ROLL_ROW_HEIGHT_PRESETS: Record<PianoRollRowHeightPreset, number> = {
  S: 22,
  M: 28,
  L: 36,
};

export const DEFAULT_ROW_HEIGHT_PRESET: PianoRollRowHeightPreset = 'M';
export const DEFAULT_ROW_HEIGHT = PIANO_ROLL_ROW_HEIGHT_PRESETS.M;

export function midiToRowY(midi: number, maxMidi: number, rowHeight: number): number {
  return (maxMidi - midi) * rowHeight;
}

export function resolveActiveMidiAtSec(
  allSteps: VocalStepData[],
  sec: number,
  hasAnacrusis = true,
  t1OffsetSec?: number,
  bpm = 88,
  beatsPerMeasure = 4,
  subdivPerBeat = 4
): number | null {
  if (sec < 0 || !allSteps.length) return null;
  const beatDur = 60 / Math.max(20, bpm);
  const stepDur = beatDur / subdivPerBeat;
  const effT1 = t1OffsetSec ?? (hasAnacrusis ? beatsPerMeasure * beatDur : 0.15);
  const tGridStart = hasAnacrusis ? effT1 - beatsPerMeasure * beatDur : effT1;
  const ratio = (sec - tGridStart) / Math.max(0.001, allSteps.length * stepDur);
  if (ratio < 0 || ratio >= 1) return null;
  const st = allSteps[resolveStepIndexAtXPx(allSteps, ratio * 1000, 1000, subdivPerBeat)];
  return st?.active && (st.midiNumber ?? 0) > 0 ? (st.midiNumber as number) : null;
}
