/**
 * syllableGuidedPitchReanalyzer.ts
 * Étage 3 & 4 : Alignement DTW Semi-Markov guidé par `(t1Sec, deltaT0Sec, alphaRubato)` (±160 ms)
 * suivi du décodage conjoint Viterbi + intégrateur psychoacoustique Prosogram sans déplacer les briques (< 110 lignes).
 */
import type { VocalStepData, PitchCurvePoint } from '../types/vocalPack.types';
import type { PuxadorVocalProfile } from '../types/puxadorVocalProfile.types';
import { resolvePuxadorDspOverrides } from './puxadorProfileDspAdapter';
import { midiToNoteName } from '../utils/noteUtils';
import { getEffectiveVocalBounds, type EffectiveVocalBounds } from '../utils/ambitusStorage';
import { buildAllowedPitchClasses, type ScaleType } from './scaleQuantizer';
import { cleanConsonantDipsInPitchCurve } from './vowelCorePitchEstimator';
import { estimateProsogramTuningOffset, prepareProsogramCurve } from './prosogramPitchIntegrator';
import { shiftPitchCurveBySemitones } from './melodynePitchCorrector';
import { sanitizeVocalTuningCents } from '../utils/projectExtractionOptions';
import { alignSyllablesWithVocalDtw } from './syllableVocalDtwAligner';
import { decodeSyllableNotesViterbi } from './syllableNoteViterbiDecoder';
import { computeAnalyticalPhraseModalMidi } from './globalViterbiF0Tracker';
import { alignStepsWithReferenceMidiNotes } from './forcedMelodyAligner';
import { annotateBricksConsonantAndEnvelope } from './sibilantBreathMasker';
import { foldIsoPitchAutoMelismas } from './vocalHsmmPlateauSplitter';
import { sanitizeVocalStepsInvariants } from '../utils/vocalStepInvariants';

export interface ReanalyzeSyllablesOptions {
  steps: VocalStepData[];
  pitchCurve: PitchCurvePoint[];
  gridStartSec?: number;
  stepDurationSec?: number;
  beatDurationSec?: number;
  tonic?: string;
  scaleType?: ScaleType;
  allowedPitchClasses?: Set<number> | number[] | null;
  vocalBounds?: Partial<EffectiveVocalBounds>;
  referenceMidiNotes?: number[] | null;
  pcm?: Float32Array | null;
  sampleRate?: number;
  t1Sec?: number;
  deltaT0Sec?: number;
  grooveOffsetSec?: number;
  alphaRubato?: number;
  vocalTuningCents?: number;
  puxadorProfile?: PuxadorVocalProfile | null;
}

export function reanalyzeNotesOnAlignedSyllables(options: ReanalyzeSyllablesOptions): VocalStepData[] {
  const {
    steps,
    pitchCurve,
    gridStartSec = 0,
    stepDurationSec,
    beatDurationSec,
    tonic = 'C',
    scaleType = 'chromatic',
    allowedPitchClasses,
    vocalBounds,
    referenceMidiNotes,
    pcm,
    sampleRate = 48000,
    t1Sec,
    deltaT0Sec = 0,
    grooveOffsetSec,
    alphaRubato = 1,
    vocalTuningCents,
    puxadorProfile,
  } = options;
  const dspOverrides = resolvePuxadorDspOverrides(puxadorProfile);
  const effGroove = grooveOffsetSec ?? deltaT0Sec ?? 0;
  const effBeatDur = beatDurationSec ?? ((stepDurationSec ?? 0.15) * 4);
  if (!steps || steps.length === 0 || effBeatDur <= 0) return steps;
  const effTuningCents = sanitizeVocalTuningCents(vocalTuningCents);
  const hasGlobalTuning = Math.abs(effTuningCents) >= 1;

  const isAnalyticalAnnotated = (pitchCurve || []).some((p) => p.vocalState !== undefined);
  const cleanCurve = isAnalyticalAnnotated
    ? pitchCurve
    : cleanConsonantDipsInPitchCurve(pitchCurve || [], 0.075, 1.8, pcm, sampleRate);
  const alignedWindows = alignSyllablesWithVocalDtw({
    steps,
    pitchCurve: cleanCurve,
    gridStartSec,
    beatDurationSec: effBeatDur,
    pcm,
    sampleRate,
    referenceMidiNotes,
    t1Sec,
    deltaT0Sec: effGroove,
    grooveOffsetSec: effGroove,
    alphaRubato,
    puxadorProfile,
  });

  if (referenceMidiNotes && referenceMidiNotes.length > 0) {
    const withBounds = steps.map((s) => ({ ...s }));
    for (const w of alignedWindows) {
      if (withBounds[w.rootIndex]) {
        withBounds[w.rootIndex] = {
          ...withBounds[w.rootIndex],
          audioStartSec: w.audioStartSec,
          audioEndSec: w.audioEndSec,
          ...(Number.isFinite(w.physicalOnsetSec) ? { physicalOnsetSec: w.physicalOnsetSec } : {}),
          ...(Number.isFinite(w.pCenterSec) ? { pCenterSec: w.pCenterSec } : {}),
        };
      }
    }
    const forced = alignStepsWithReferenceMidiNotes({
      steps: withBounds,
      referenceMidiNotes,
      pitchCurve: cleanCurve,
      gridStartSec,
      beatDurationSec: effBeatDur,
      pcm,
      sampleRate,
    });
    return sanitizeVocalStepsInvariants(
      annotateBricksConsonantAndEnvelope(forced, pcm, sampleRate, gridStartSec, effBeatDur, cleanCurve, puxadorProfile)
    );
  }

  const scaleSet: Set<number> | null = allowedPitchClasses instanceof Set
    ? allowedPitchClasses
    : Array.isArray(allowedPitchClasses) && allowedPitchClasses.length > 0 && allowedPitchClasses.length < 12
      ? new Set(allowedPitchClasses)
      : scaleType !== 'chromatic' ? buildAllowedPitchClasses(tonic, scaleType, null) : null;

  const decodingCurve = hasGlobalTuning ? shiftPitchCurveBySemitones(cleanCurve, effTuningCents / 100) : cleanCurve;
  const preparedProsogram = prepareProsogramCurve(decodingCurve, pcm, sampleRate);
  const voicedWindows = alignedWindows
    .filter((w) => w.hasVoicedIsland)
    .map((w) => ({ startSec: w.audioStartSec, endSec: w.audioEndSec }));
  const tuningOffset = hasGlobalTuning
    ? 0
    : estimateProsogramTuningOffset(decodingCurve, {
        windows: voicedWindows,
        prepared: preparedProsogram,
        allowedPitchClasses: scaleSet,
      }) + (dspOverrides?.naturalTuningOffsetSt ?? 0);

  const baseBounds = getEffectiveVocalBounds();
  const minMidi = Math.max(36, Math.round((vocalBounds?.minMidi ?? baseBounds.minMidi) - 6));
  const maxMidi = Math.min(96, Math.round((vocalBounds?.maxMidi ?? baseBounds.maxMidi) + 6));
  const phraseModal = computeAnalyticalPhraseModalMidi(decodingCurve);
  const comfortMidi = Math.round(phraseModal ?? vocalBounds?.comfortMidi ?? baseBounds.comfortMidi ?? 60);

  const decoded = decodeSyllableNotesViterbi({
    windows: alignedWindows,
    pitchCurve: decodingCurve,
    tuningOffset,
    scaleSet,
    preparedProsogram,
    minMidi,
    maxMidi,
    comfortMidi,
    existingMidis: alignedWindows.map((w) => steps[w.rootIndex]?.midiNumber ?? null),
    prosogramAdaptive: dspOverrides?.prosogramAdaptive,
  });

  const out = steps.map((s) => ({ ...s }));
  for (let k = 0; k < alignedWindows.length; k++) {
    const { rootIndex: i, endIndex: endIdx, audioStartSec, audioEndSec, physicalOnsetSec, pCenterSec } = alignedWindows[k];
    const dec = decoded[k];
    out[i] = {
      ...out[i],
      midiNumber: dec.chosenMidi,
      note: midiToNoteName(dec.chosenMidi),
      originalVoiceMidi: dec.originalVoiceMidi ?? out[i].originalVoiceMidi,
      audioStartSec,
      audioEndSec,
      manualPitchMoved: false,
      ...(Number.isFinite(physicalOnsetSec) ? { physicalOnsetSec } : {}),
      ...(Number.isFinite(pCenterSec) ? { pCenterSec } : {}),
      isUncertain: dec.isUncertain,
      pitchConfidence: dec.pitchConfidence,
      alternativeNote: dec.isUncertain ? midiToNoteName(dec.altMidi) : undefined,
      doubtReason: dec.isUncertain ? dec.doubtReason : undefined,
    };
    for (let t = i + 1; t <= endIdx; t++) {
      if (out[t].tripletSlot !== 'unused') {
        out[t] = {
          ...out[t],
          midiNumber: dec.chosenMidi,
          originalVoiceMidi: dec.originalVoiceMidi,
          manualPitchMoved: false,
          isUncertain: false,
          alternativeNote: undefined,
          doubtReason: undefined,
        };
      }
    }
  }
  const folded = foldIsoPitchAutoMelismas(out);
  return sanitizeVocalStepsInvariants(
    annotateBricksConsonantAndEnvelope(folded, pcm, sampleRate, gridStartSec, effBeatDur, cleanCurve, puxadorProfile)
  );
}
