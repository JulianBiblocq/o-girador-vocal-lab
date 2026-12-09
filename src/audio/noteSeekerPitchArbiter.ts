/**
 * noteSeekerPitchArbiter.ts
 * Moteur d'arbitrage croisé sur doublage lent (SWIPE' + Prosogram) :
 * - Reprojette la prise lente vers les briques d'origine avec compensation du temps de réaction humain
 * - Replie optionnellement l'octave (±12 ST) vers la prise originale si fredonnée à l'octave
 * - Met à jour uniquement la partition (`note`, `midiNumber`, `isUncertain: false`) sans jamais muter l'audio original (< 180 L utiles).
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import { midiToNoteName } from '../utils/noteUtils';
import { findLastTiedStepIndex, getStepTimeWindowSec } from '../utils/tripletBeatHelper';
import { isUncertainVocalAttackStep, sanitizeVocalStepsInvariants } from '../utils/vocalStepInvariants';
import { extractContinuousPitchCurve } from './pitchExtractor';
import { prepareProsogramCurve, integrateProsogramNucleus } from './prosogramPitchIntegrator';
import { projectOriginalTimeToSlowSec } from './slowReferenceStretchPlayer';

export type ArbiterBrickFilterMode = 'uncertain_only' | 'all_in_range';

export interface ArbitratedBrickOutcome {
  rootStepIndex: number;
  syllable: string;
  previousMidi: number | null;
  arbitratedMidi: number;
  arbitratedNote: string;
  confidence: number;
  foldedOctaveShift: number;
}

export interface NoteSeekerArbitrationParams {
  steps: VocalStepData[];
  slowPcm: Float32Array;
  sampleRate: number;
  windowStartSec: number;
  windowEndSec?: number;
  speedRatio: number;
  reactionOffsetSec: number;
  tGridStart: number;
  beatDurationSec: number;
  filterMode: ArbiterBrickFilterMode;
  alignOctaveToOriginal: boolean;
  referencePitchHz?: number;
  rawOriginalPitchCurve?: PitchCurvePoint[];
}

export interface NoteSeekerArbitrationResult {
  updatedSteps: VocalStepData[];
  arbitratedBricks: ArbitratedBrickOutcome[];
  slowPitchCurve: PitchCurvePoint[];
}

/**
 * Replie une hauteur MIDI détectée en doublage lent d'un multiple de 12 demi-tons
 * lorsqu'elle a été fredonnée une ou deux octaves plus bas/haut que la voix originale.
 */
export function foldSlowPitchToOriginalOctave(slowMidiFloat: number, referenceMidi?: number | null): { midi: number; octaveShift: number } {
  if (!Number.isFinite(slowMidiFloat) || slowMidiFloat <= 0) return { midi: 60, octaveShift: 0 };
  if (typeof referenceMidi !== 'number' || !Number.isFinite(referenceMidi) || referenceMidi <= 0) {
    return { midi: slowMidiFloat, octaveShift: 0 };
  }
  let best = slowMidiFloat;
  let bestDist = Math.abs(slowMidiFloat - referenceMidi);
  let bestShift = 0;
  for (const shift of [-24, -12, 12, 24]) {
    const candidate = slowMidiFloat + shift;
    if (candidate < 30 || candidate > 96) continue;
    const dist = Math.abs(candidate - referenceMidi);
    if (dist + 0.5 < bestDist) {
      bestDist = dist;
      best = candidate;
      bestShift = shift;
    }
  }
  return { midi: best, octaveShift: bestShift };
}

/**
 * Calcule automatiquement une plage temporelle resserrée autour des notes douteuses `?`
 * (avec marge de ±`padBeats` temps) sur l'axe du Piano Roll.
 */
export function computeUncertainRangeSec(
  steps: VocalStepData[],
  tGridStart: number,
  beatDurationSec: number,
  totalDurationSec: number,
  padBeats = 1
): { startSec: number; endSec: number } | null {
  let minStart = Infinity;
  let maxEnd = -Infinity;
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    if (!isUncertainVocalAttackStep(st)) continue;
    const nom = getStepTimeWindowSec(steps, i, tGridStart, beatDurationSec, true);
    const s = st.audioStartSec !== undefined && st.audioEndSec !== undefined && st.audioEndSec > st.audioStartSec
      ? st.audioStartSec
      : nom.startSec;
    const e = st.audioStartSec !== undefined && st.audioEndSec !== undefined && st.audioEndSec > st.audioStartSec
      ? st.audioEndSec
      : nom.endSec;
    minStart = Math.min(minStart, s);
    maxEnd = Math.max(maxEnd, e);
  }
  if (!Number.isFinite(minStart) || !Number.isFinite(maxEnd)) return null;
  const padSec = Math.max(0, padBeats) * Math.max(0.1, beatDurationSec);
  const startSec = Math.max(0, minStart - padSec);
  const endSec = Math.min(Math.max(startSec + 0.25, totalDurationSec), maxEnd + padSec);
  return { startSec, endSec };
}

function resolveMedianCurveMidi(curve: PitchCurvePoint[] | undefined, startSec: number, endSec: number): number | null {
  if (!curve?.length) return null;
  const vals = curve
    .filter((pt) => pt.timeSec >= startSec && pt.timeSec <= endSec && pt.voiced !== false && !pt.isBridge && pt.midiFloat > 0)
    .map((pt) => pt.midiFloat)
    .sort((a, b) => a - b);
  return vals.length > 0 ? vals[Math.floor(vals.length / 2)] : null;
}

/**
 * Arbitre les briques MIDI ciblées à partir d'une prise vocale lente enregistrée par le Puxador.
 * Ne mute jamais `steps` en entrée ni aucun tampon audio du motif.
 */
export function arbitrateStepsFromSlowDubbing(params: NoteSeekerArbitrationParams): NoteSeekerArbitrationResult {
  const {
    steps, slowPcm, sampleRate, windowStartSec, windowEndSec, speedRatio, reactionOffsetSec,
    tGridStart, beatDurationSec, filterMode, alignOctaveToOriginal, referencePitchHz, rawOriginalPitchCurve,
  } = params;

  if (!steps.length || !slowPcm.length || sampleRate <= 0) {
    return { updatedSteps: steps, arbitratedBricks: [], slowPitchCurve: [] };
  }

  const slowCurve = extractContinuousPitchCurve(slowPcm, {
    sampleRate,
    referencePitchHz,
    hopSec: 0.005,
    vocalBounds: { minMidi: 34, maxMidi: 86 },
  });
  const preparedSlow = prepareProsogramCurve(slowCurve, slowPcm, sampleRate);
  const slowDurationSec = slowPcm.length / sampleRate;
  const nextSteps = steps.map((st) => ({ ...st }));
  const arbitratedBricks: ArbitratedBrickOutcome[] = [];

  for (let i = 0; i < nextSteps.length; i++) {
    const root = nextSteps[i];
    if (root.tripletSlot === 'unused' || !root.active || root.isTie || root.note === '───') continue;
    const endIdx = findLastTiedStepIndex(nextSteps, i);
    if (filterMode === 'uncertain_only' && !isUncertainVocalAttackStep(root)) {
      i = endIdx;
      continue;
    }

    const nom = getStepTimeWindowSec(nextSteps, i, tGridStart, beatDurationSec, true);
    const hasBounds = root.audioStartSec !== undefined && root.audioEndSec !== undefined && root.audioEndSec > root.audioStartSec;
    const origStart = hasBounds ? root.audioStartSec! : nom.startSec;
    const origEnd = hasBounds ? root.audioEndSec! : nom.endSec;
    if (origEnd < windowStartSec - 0.04 || (windowEndSec !== undefined && origStart > windowEndSec + 0.04)) {
      i = endIdx;
      continue;
    }

    const slowStart = Math.max(0, projectOriginalTimeToSlowSec(origStart, windowStartSec, speedRatio, reactionOffsetSec));
    const slowEnd = Math.min(slowDurationSec, Math.max(slowStart + 0.04, projectOriginalTimeToSlowSec(origEnd, windowStartSec, speedRatio, reactionOffsetSec)));
    const prosogramEst = slowStart < slowDurationSec ? integrateProsogramNucleus(preparedSlow, slowStart, slowEnd, 0) : null;
    const rawSlowMidi = prosogramEst?.calibratedMidiFloat ?? (slowStart < slowDurationSec ? resolveMedianCurveMidi(slowCurve, slowStart, slowEnd) : null);
    if (rawSlowMidi === null || !Number.isFinite(rawSlowMidi) || rawSlowMidi <= 0) {
      i = endIdx;
      continue;
    }

    const origRefMidi =
      (typeof root.originalVoiceMidi === 'number' && root.originalVoiceMidi > 0 ? root.originalVoiceMidi : null) ??
      resolveMedianCurveMidi(rawOriginalPitchCurve, origStart, origEnd) ??
      (typeof root.midiNumber === 'number' && root.midiNumber > 0 ? root.midiNumber : null);

    const folded = alignOctaveToOriginal
      ? foldSlowPitchToOriginalOctave(rawSlowMidi, origRefMidi)
      : { midi: rawSlowMidi, octaveShift: 0 };
    const arbitratedMidi = Math.max(30, Math.min(96, Math.round(folded.midi)));
    const arbitratedNote = midiToNoteName(arbitratedMidi);
    const confidence = Math.round((prosogramEst?.avgConfidence ?? 0.92) * 100) / 100;

    arbitratedBricks.push({
      rootStepIndex: i,
      syllable: root.syllable || '',
      previousMidi: root.midiNumber ?? null,
      arbitratedMidi,
      arbitratedNote,
      confidence,
      foldedOctaveShift: folded.octaveShift,
    });

    nextSteps[i] = {
      ...nextSteps[i],
      midiNumber: arbitratedMidi,
      note: arbitratedNote,
      isUncertain: false,
      alternativeNote: undefined,
      doubtReason: undefined,
      pitchConfidence: Math.max(0.85, confidence),
      manualPitchMoved: true,
    };
    for (let k = i + 1; k <= endIdx; k++) {
      if (nextSteps[k].tripletSlot === 'unused') continue;
      nextSteps[k] = {
        ...nextSteps[k],
        midiNumber: arbitratedMidi,
        isUncertain: false,
        alternativeNote: undefined,
        doubtReason: undefined,
      };
    }
    i = endIdx;
  }

  return {
    updatedSteps: sanitizeVocalStepsInvariants(nextSteps),
    arbitratedBricks,
    slowPitchCurve: slowCurve,
  };
}
