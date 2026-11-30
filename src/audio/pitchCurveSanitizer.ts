/**
 * pitchCurveSanitizer.ts
 * Post-traitement acoustique par îlot voisé (>= 25 ms) avec élimination des stalactites d'octave
 * déléguant le filtrage anti-aiguilles bilatéral et le lissage vibrato-safe à `cleanPitchCurve` (< 75 lignes).
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';
import { cleanPitchCurve, isVoicedPitchPoint, invalidatePitchPoint } from './pitchCurveCleaner';

export interface RawPitchPoint extends PitchCurvePoint {
  aperiodicity?: number;
}

export function sanitizePitchCurve(raw: RawPitchPoint[], noiseFloor = 0.0022): PitchCurvePoint[] {
  if (raw.length === 0) return [];

  const gated: PitchCurvePoint[] = raw.map((p) => {
    const unvoiced =
      p.voiced === false ||
      p.vocalState === 'silence' ||
      p.vocalState === 'unvoiced_consonant' ||
      (p.aperiodicity !== undefined && p.aperiodicity > 0.58) ||
      (p.rms !== undefined && p.rms < noiseFloor) ||
      ((p.zcr ?? 0) > 0.28 && p.hfDominant === true) ||
      p.midiFloat < 36 ||
      p.midiFloat > 88;
    return unvoiced ? invalidatePitchPoint(p) : { ...p, midi: p.midiFloat, voiced: true };
  });

  const voicedVals = gated.filter(isVoicedPitchPoint).map((p) => p.midiFloat).sort((a, b) => a - b);
  if (voicedVals.length < 4) return cleanPitchCurve(gated, { noiseFloor });
  const globalRefPitch = voicedVals[Math.floor(voicedVals.length * 0.60)];

  // Repliement anti-stalactite d'octave uniquement sur les trames voisées
  const foldbacked = gated.map((pt, i, arr) => {
    if (!isVoicedPitchPoint(pt)) return pt;
    const stableNeighbors: number[] = [];
    for (let j = Math.max(0, i - 50); j <= Math.min(arr.length - 1, i + 50); j++) {
      const nb = arr[j];
      if (isVoicedPitchPoint(nb) && Math.abs(nb.timeSec - pt.timeSec) <= 0.35 && Math.abs(nb.midiFloat - globalRefPitch) <= 8.5) {
        stableNeighbors.push(nb.midiFloat);
      }
    }
    if (stableNeighbors.length < 3) return pt;
    stableNeighbors.sort((a, b) => a - b);
    const localMed = stableNeighbors[Math.floor(stableNeighbors.length / 2)];
    const diff = localMed - pt.midiFloat;
    let newMidi = pt.midiFloat;
    if (diff >= 9.5 && diff <= 14.5 && Math.abs((pt.midiFloat + 12) - localMed) <= 1.8) newMidi = pt.midiFloat + 12;
    else if (diff <= -9.5 && diff >= -14.5 && Math.abs((pt.midiFloat - 12) - localMed) <= 1.8) newMidi = pt.midiFloat - 12;
    return { ...pt, midiFloat: newMidi, midi: newMidi };
  });

  return cleanPitchCurve(foldbacked, { noiseFloor });
}
