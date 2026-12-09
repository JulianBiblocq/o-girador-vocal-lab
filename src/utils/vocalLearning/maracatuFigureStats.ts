/**
 * maracatuFigureStats.ts
 * Détection des figures rythmiques structurelles Maracatu (`1-2-4`, `_2-3-4`, `+1T`)
 * et des transitions d'intervalles validées pour le journal différentiel universel.
 */
import type { VocalStepData } from '../../types/vocalPack.types';

export type MaracatuFigureTag = '1-2-4' | '_2-3-4' | '+1T';

export function detectValidatedMaracatuFigures(
  mainSteps: VocalStepData[],
  measuresCount: number,
  beatsPerMeasure = 4
): MaracatuFigureTag[] {
  const found = new Set<MaracatuFigureTag>();
  const bodySteps = measuresCount * beatsPerMeasure * 4;
  for (let b = 0; b + 3 < mainSteps.length && b < bodySteps; b += 4) {
    const isAtt = (idx: number) => {
      const s = mainSteps[idx];
      return Boolean(s && s.active && !s.isTie && s.note !== '───' && s.tripletSlot !== 'unused');
    };
    if (isAtt(b) && isAtt(b + 1) && !isAtt(b + 2) && isAtt(b + 3)) found.add('1-2-4');
    if (!isAtt(b) && isAtt(b + 1) && isAtt(b + 2) && isAtt(b + 3)) found.add('_2-3-4');
  }
  if (mainSteps.length > bodySteps) {
    for (let i = bodySteps; i < mainSteps.length; i++) {
      const s = mainSteps[i];
      if (s && s.active && !s.isTie && s.note !== '───') {
        found.add('+1T');
        break;
      }
    }
  }
  return Array.from(found);
}

export function extractIntervalTransitions(steps: VocalStepData[]): Record<string, number> {
  const counts: Record<string, number> = {};
  let prevMidi: number | null = null;
  for (const s of steps) {
    if (!s || !s.active || s.isTie || s.note === '───' || s.tripletSlot === 'unused' || s.midiNumber === null) {
      continue;
    }
    if (prevMidi !== null) {
      const diff = Math.round(s.midiNumber - prevMidi);
      const key = diff >= 0 ? `+${diff}` : `${diff}`;
      counts[key] = (counts[key] || 0) + 1;
    }
    prevMidi = s.midiNumber;
  }
  return counts;
}
