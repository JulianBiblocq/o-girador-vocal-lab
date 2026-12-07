/**
 * pitchOctaveGuider.ts
 * Aiguillage d'octave non-destructif (±12 ST), centre modal de phrase (`phraseModalMidi`)
 * et repliement automatique (+12 ST) des décrochages sous-harmoniques non validés spectralement (< 138 lignes).
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import { midiToFrequency } from '../utils/noteUtils';
import { requantizeStepsInTimeRange } from './pitchToStepsQuantizer';
import { hasFrankSubOctaveSpectralSupport } from './yinHarmonicValidator';
import type { DecodedSyllableNote } from './syllableNoteViterbiDecoder';
import type { AlignedSyllableWindow } from './syllableVocalDtwAligner';

/** Centre modal de la phrase pondéré par rms * confidence^2 hors 15 % des trames les plus graves. */
export function computeCurvePhraseModalMidi(curve: PitchCurvePoint[]): number | null {
  const pts = (curve || [])
    .filter((p) => p.voiced !== false && Number.isFinite(p.midiFloat) && p.midiFloat >= 30 && p.midiFloat <= 96)
    .map((p) => ({ midi: p.midiFloat, w: Math.max(1e-6, (p.rms ?? 0.12) * Math.pow(p.confidence ?? 0.8, 2)) }))
    .sort((a, b) => a.midi - b.midi);
  if (!pts.length) return null;
  const trimmed = pts.length >= 5 ? pts.slice(Math.floor(pts.length * 0.15)) : pts;
  let bestMidi = trimmed[Math.floor(trimmed.length / 2)].midi, maxScore = -1;
  for (const probe of trimmed) {
    let acc = 0;
    for (const it of trimmed) { const d = (it.midi - probe.midi) / 1.6; acc += it.w * Math.exp(-0.5 * d * d); }
    if (acc > maxScore) { maxScore = acc; bestMidi = probe.midi; }
  }
  return bestMidi;
}

/** Replie de +12 ST toute syllabe tombée à -12 ± 1.8 ST sous la médiane locale ou sous le plancher d'Ambitus sans support spectral impair. */
export function rectifySubOctaveSyllableDrops(params: {
  decoded: DecodedSyllableNote[]; windows: AlignedSyllableWindow[]; pitchCurve: PitchCurvePoint[];
  pcm?: Float32Array | null; sampleRate?: number; ambitusFloorMidi?: number | null; maxMidi?: number;
}): DecodedSyllableNote[] {
  const { decoded, windows, pitchCurve, pcm, sampleRate = 48000, ambitusFloorMidi = null, maxMidi = 96 } = params;
  if (!decoded.length) return decoded;
  const phraseModal = computeCurvePhraseModalMidi(pitchCurve);

  return decoded.map((dec, k) => {
    const m = dec.chosenMidi;
    if (m + 12 > maxMidi) return dec;
    const neighborMidis: number[] = [];
    for (let d = -2; d <= 2; d++) {
      if (d === 0 || k + d < 0 || k + d >= decoded.length) continue;
      const nm = decoded[k + d].chosenMidi;
      if (phraseModal === null || phraseModal - nm < 9.5) neighborMidis.push(nm);
    }
    neighborMidis.sort((a, b) => a - b);
    const localMed = neighborMidis.length > 0 ? neighborMidis[Math.floor(neighborMidis.length / 2)] : phraseModal;
    const dropFromLocal = localMed !== null ? localMed - m : 0;
    const dropFromPhrase = phraseModal !== null ? phraseModal - m : 0;
    const isSubOctaveJump = (dropFromLocal >= 10.2 && dropFromLocal <= 13.8) || (dropFromPhrase >= 10.2 && dropFromPhrase <= 13.8);
    const isBelowAmbitus = ambitusFloorMidi !== null && m < ambitusFloorMidi;
    if (!isSubOctaveJump && !isBelowAmbitus) return dec;

    const w = windows[k];
    const hasSpectralProof = pcm && pcm.length > 256 && w
      ? hasFrankSubOctaveSpectralSupport(pcm, sampleRate, w.audioStartSec, w.audioEndSec, midiToFrequency(m))
      : (dec.pitchConfidence >= 0.88 && !isBelowAmbitus);
    if (hasSpectralProof) return dec;

    const foldedMidi = m + 12;
    const orig = dec.originalVoiceMidi !== undefined && Math.abs(dec.originalVoiceMidi - m) < 3.5 ? dec.originalVoiceMidi + 12 : dec.originalVoiceMidi;
    return { ...dec, chosenMidi: foldedMidi, altMidi: Math.min(maxMidi, dec.altMidi + 12), originalVoiceMidi: orig };
  });
}

export function shiftPitchCurveOctaveInRange(
  curve: PitchCurvePoint[], startSec: number, endSec: number, octaveDelta: -1 | 1
): PitchCurvePoint[] {
  if (!curve || curve.length === 0) return [];
  const shift = octaveDelta * 12.0;
  return curve.map((pt) => {
    if (pt.timeSec >= startSec - 0.005 && pt.timeSec <= endSec + 0.005 && pt.midiFloat >= 24) {
      return { ...pt, midiFloat: Math.round(Math.max(24, Math.min(96, pt.midiFloat + shift)) * 100) / 100 };
    }
    return pt;
  });
}

export function alignPitchCurveOctaveToBricks(
  curve: PitchCurvePoint[], steps: VocalStepData[], stepDurationSec: number, _anacrusisStepsCount = 0, tGridStart = 0
): PitchCurvePoint[] {
  if (!curve?.length || !steps?.length || stepDurationSec <= 0) return curve;
  const searchWindowSteps = Math.max(1, Math.round(0.080 / stepDurationSec));
  return curve.map((pt) => {
    if (pt.midiFloat < 24) return pt;
    const centerIdx = Math.floor(Math.max(0, pt.timeSec - tGridStart) / stepDurationSec);
    let targetMidi = steps[centerIdx]?.active && (steps[centerIdx].midiNumber ?? 0) > 0 ? (steps[centerIdx].midiNumber ?? 0) : 0;
    for (let dist = 1; targetMidi <= 0 && dist <= searchWindowSteps; dist++) {
      const left = centerIdx - dist, right = centerIdx + dist;
      if (left >= 0 && steps[left]?.active && (steps[left].midiNumber ?? 0) > 0) targetMidi = steps[left].midiNumber ?? 0;
      else if (right < steps.length && steps[right]?.active && (steps[right].midiNumber ?? 0) > 0) targetMidi = steps[right].midiNumber ?? 0;
    }
    if (targetMidi <= 0) return pt;
    const delta = pt.midiFloat - targetMidi;
    const newMidi = delta >= 8.5 && delta <= 15.5 ? pt.midiFloat - 12.0 : (delta <= -8.5 && delta >= -15.5 ? pt.midiFloat + 12.0 : pt.midiFloat);
    return { ...pt, midiFloat: Math.round(newMidi * 100) / 100 };
  });
}

export function applyOctaveShiftToMelodia(
  rawCurve: PitchCurvePoint[], allSteps: VocalStepData[], region: { startSec: number; endSec: number } | null,
  totalDurationSec: number, delta: -1 | 1, hasAnac: boolean, beatsPerMeasure: number, beatResolution = 4
): { newCurve: PitchCurvePoint[]; newSteps: VocalStepData[] } {
  const sStart = region ? region.startSec : 0, sEnd = region ? region.endSec : totalDurationSec;
  const newCurve = shiftPitchCurveOctaveInRange(rawCurve, sStart, sEnd, delta);
  const tGridStart = hasAnac ? 0 : 0.15, gridDur = Math.max(0.05, totalDurationSec - tGridStart - 0.25);
  const stepDur = (allSteps[0]?.decay > 0 && allSteps[0]?.decay < 5) ? allSteps[0].decay : (gridDur / (allSteps.length || 1));
  const newSteps = requantizeStepsInTimeRange(newCurve, allSteps, sStart, sEnd, stepDur, hasAnac ? beatsPerMeasure * beatResolution : 0, tGridStart);
  return { newCurve, newSteps };
}
