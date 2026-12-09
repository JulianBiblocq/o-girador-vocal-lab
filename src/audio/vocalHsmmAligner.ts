/**
 * vocalHsmmAligner.ts
 * Aligneur conjoint Semi-Markov (`HSMM`) en une passe directe (Démontage de R9) :
 * associe Syllabes (`grammarVersion: 2`) <-> `VocalAcousticEvent[]` <-> Grille Maracatu
 * avec `(grooveOffsetSec, alphaRubato)` non-destructif, puis décode les hauteurs en une passe
 * (`Prosogram + Viterbi` ou `forcedMelodyAligner`) et annote les enveloppes Melodyne 5.
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import type { TimeAnchor } from '../types/toadaDocument.types';
import type { PuxadorVocalProfile } from '../types/puxadorVocalProfile.types';
import type { EffectiveVocalBounds } from '../utils/ambitusStorage';
import { applyProfileGrooveBiasToGridMapper, resolvePuxadorDspOverrides } from './puxadorProfileDspAdapter';
import { getEffectiveVocalBounds } from '../utils/ambitusStorage';
import { midiToNoteName } from '../utils/noteUtils';
import type { PhoneticPCenterProfile } from './pCenterPhoneticDetector';
import type { VocalAcousticEvent } from './vocalEventTypes';
import { buildQuantizerGridSlots, projectVocalEventsFreeMode } from './vocalEventGridProjector';
import type { ScaleType } from './scaleQuantizer';
import { estimateProsogramTuningOffset, prepareProsogramCurve } from './prosogramPitchIntegrator';
import { shiftPitchCurveBySemitones } from './melodynePitchCorrector';
import { sanitizeVocalTuningCents } from '../utils/projectExtractionOptions';
import { decodeSyllableNotesViterbi } from './syllableNoteViterbiDecoder';
import { computeAnalyticalPhraseModalMidi } from './globalViterbiF0Tracker';
import { alignStepsWithReferenceMidiNotes } from './forcedMelodyAligner';
import { annotateBricksConsonantAndEnvelope } from './sibilantBreathMasker';
import { sanitizeVocalStepsInvariants } from '../utils/vocalStepInvariants';
import { buildHsmmSyllableTokens } from './vocalHsmmTokenBuilder';
import { runVocalHsmmDp } from './vocalHsmmTransitionScorer';
import { placeAlignedBricksOnGrid } from './vocalHsmmGridPlacer';
import {
  buildAudioToGridMapper,
  buildHsmmViterbiWindows,
  foldIsoPitchAutoMelismas,
  resolveHsmmScaleSet,
} from './vocalHsmmPlateauSplitter';

export interface VocalHsmmAlignParams {
  analyticalCurve: PitchCurvePoint[];
  vocalEvents: VocalAcousticEvent[];
  pCenterProfile?: PhoneticPCenterProfile;
  pcm?: Float32Array | null;
  sampleRate?: number;
  bpm: number;
  beatsPerMeasure: number;
  measuresCount: number;
  beatResolutions: number[];
  hasAnacrusis: boolean;
  t1OffsetSec: number;
  grooveOffsetSec?: number;
  alphaRubato?: number;
  trimStartSec: number;
  trimEndSec: number;
  tonic?: string;
  scaleType?: ScaleType;
  allowedPitchClasses?: Set<number> | number[] | null;
  vocalBounds?: Partial<EffectiveVocalBounds>;
  referenceMidiNotes?: number[] | null;
  timeAnchors?: TimeAnchor[];
  assignedLyricsText?: string;
  pitchOffsetSemitones?: number;
  vocalTuningCents?: number;
  puxadorProfile?: PuxadorVocalProfile | null;
}

export interface VocalHsmmAlignResult {
  anacrusisSteps: VocalStepData[];
  mainSteps: VocalStepData[];
  allSteps: VocalStepData[];
  totalSteps: number;
}

/**
 * Aligne en une passe directe (`HSMM`) et décode les notes (`Prosogram + Viterbi` ou `forcedMelodyAligner`).
 */
export function alignAndDecodeVocalHsmm(params: VocalHsmmAlignParams): VocalHsmmAlignResult {
  const {
    analyticalCurve,
    vocalEvents,
    pCenterProfile,
    pcm,
    sampleRate = 48000,
    bpm,
    beatsPerMeasure,
    measuresCount,
    beatResolutions,
    hasAnacrusis,
    t1OffsetSec,
    grooveOffsetSec = 0,
    alphaRubato = 1,
    trimStartSec,
    trimEndSec,
    tonic = 'C',
    scaleType = 'chromatic',
    allowedPitchClasses,
    vocalBounds,
    referenceMidiNotes,
    timeAnchors = [],
    assignedLyricsText,
    pitchOffsetSemitones = 0,
    vocalTuningCents,
    puxadorProfile,
  } = params;
  const dspOverrides = resolvePuxadorDspOverrides(puxadorProfile);
  const effTuningCents = sanitizeVocalTuningCents(vocalTuningCents);
  const hasGlobalTuning = Math.abs(effTuningCents) >= 1;
  const decodingCurve = hasGlobalTuning ? shiftPitchCurveBySemitones(analyticalCurve, effTuningCents / 100) : analyticalCurve;

  const beatDuration = 60 / Math.max(30, bpm || 88);
  const measureDuration = beatsPerMeasure * beatDuration;
  const gridStartSec = hasAnacrusis ? t1OffsetSec - measureDuration : t1OffsetSec;
  const audioToGrid = buildAudioToGridMapper(t1OffsetSec, grooveOffsetSec, alphaRubato);
  const freeGridMapper = applyProfileGrooveBiasToGridMapper(audioToGrid, dspOverrides);
  const scaleSet = resolveHsmmScaleSet(tonic, scaleType, allowedPitchClasses);
  const isScaleLocked = scaleSet !== null;
  const anacCount = hasAnacrusis ? beatsPerMeasure * (beatResolutions[0] || 4) : 0;

  let steps: VocalStepData[];
  if (timeAnchors.length === 0 && !assignedLyricsText?.trim()) {
    const slots = buildQuantizerGridSlots({
      t1OffsetSec,
      beatDurationSec: beatDuration,
      measureDurationSec: measureDuration,
      beatsPerMeasure,
      measuresCount,
      beatResolutions,
      hasAnacrusis,
    });
    const tuningFree = hasGlobalTuning
      ? 0
      : estimateProsogramTuningOffset(decodingCurve, {
          windows: vocalEvents.map((ev) => ({ startSec: ev.pCenterSec, endSec: ev.vowelEndSec })),
          pcm,
          sampleRate,
          allowedPitchClasses: scaleSet,
        }) + (dspOverrides?.naturalTuningOffsetSt ?? 0);
    steps = projectVocalEventsFreeMode({
      events: vocalEvents.map((ev) => (hasGlobalTuning ? { ...ev, preliminaryMidiFloat: ev.preliminaryMidiFloat + effTuningCents / 100 } : ev)),
      slots,
      audioToGrid: freeGridMapper,
      trimStartSec,
      trimEndSec,
      tuningOffset: tuningFree - pitchOffsetSemitones,
      isScaleLocked,
      tonic,
      scaleType,
      allowedPitchClasses: scaleSet,
    });
  } else {
    const { tokens, beatSlots } = buildHsmmSyllableTokens({
      bpm,
      beatsPerMeasure,
      measuresCount,
      beatResolutions,
      hasAnacrusis,
      t1OffsetSec,
      timeAnchors,
      assignedLyricsText,
    });
    const alignedBricks = runVocalHsmmDp({
      tokens,
      events: vocalEvents,
      audioToGrid: freeGridMapper,
      beatDurationSec: beatDuration,
      referenceMidiNotes,
      pCenterProfile,
      analyticalCurve: decodingCurve,
      dspOverrides,
    });
    steps = placeAlignedBricksOnGrid({
      alignedBricks,
      beatSlots,
      analyticalCurve: decodingCurve,
      audioToGrid,
      hasTimeAnchors: timeAnchors.length > 0,
      gridStartSec,
      beatDurationSec: beatDuration,
      trimEndSec,
      pitchOffsetSemitones: pitchOffsetSemitones + effTuningCents / 100,
      dspOverrides,
    });
  }

  if (referenceMidiNotes && referenceMidiNotes.length > 0) {
    const forced = alignStepsWithReferenceMidiNotes({
      steps,
      referenceMidiNotes,
      pitchCurve: analyticalCurve,
      gridStartSec,
      beatDurationSec: beatDuration,
      pcm,
      sampleRate,
    });
    const annotated = sanitizeVocalStepsInvariants(
      annotateBricksConsonantAndEnvelope(forced, pcm, sampleRate, gridStartSec, beatDuration, analyticalCurve, puxadorProfile)
    );
    return {
      anacrusisSteps: hasAnacrusis ? annotated.slice(0, anacCount) : [],
      mainSteps: (hasAnacrusis ? annotated.slice(anacCount) : annotated).map((s, idx) => ({ ...s, stepIndex: idx })),
      allSteps: annotated,
      totalSteps: annotated.length,
    };
  }

  const windows = buildHsmmViterbiWindows(steps, gridStartSec, beatDuration);

  if (windows.length > 0) {
    const preparedProsogram = prepareProsogramCurve(decodingCurve, pcm, sampleRate, pCenterProfile);
    const voicedWins = windows.filter((w) => w.hasVoicedIsland).map((w) => ({ startSec: w.audioStartSec, endSec: w.audioEndSec }));
    const tuningOffset = hasGlobalTuning
      ? 0
      : estimateProsogramTuningOffset(decodingCurve, {
          windows: voicedWins,
          prepared: preparedProsogram,
          allowedPitchClasses: scaleSet,
        }) + (dspOverrides?.naturalTuningOffsetSt ?? 0);
    const baseBounds = getEffectiveVocalBounds();
    const minMidi = Math.max(36, Math.round((vocalBounds?.minMidi ?? baseBounds.minMidi) - 6));
    const maxMidi = Math.min(96, Math.round((vocalBounds?.maxMidi ?? baseBounds.maxMidi) + 6));
    const phraseModal = computeAnalyticalPhraseModalMidi(decodingCurve);
    const comfortMidi = Math.round(phraseModal ?? vocalBounds?.comfortMidi ?? baseBounds.comfortMidi ?? 60);
    const decoded = decodeSyllableNotesViterbi({
      windows,
      pitchCurve: decodingCurve,
      tuningOffset: tuningOffset - pitchOffsetSemitones,
      scaleSet,
      preparedProsogram,
      minMidi,
      maxMidi,
      comfortMidi,
      existingMidis: windows.map((w) => steps[w.rootIndex]?.midiNumber ?? null),
      prosogramAdaptive: dspOverrides?.prosogramAdaptive,
    });

    for (let k = 0; k < windows.length; k++) {
      const w = windows[k];
      const dec = decoded[k];
      const chosen = dec.chosenMidi;
      steps[w.rootIndex] = {
        ...steps[w.rootIndex],
        midiNumber: chosen,
        note: midiToNoteName(chosen),
        originalVoiceMidi: dec.originalVoiceMidi ?? steps[w.rootIndex].originalVoiceMidi,
        manualPitchMoved: false,
        isUncertain: dec.isUncertain,
        pitchConfidence: dec.pitchConfidence,
        alternativeNote: dec.isUncertain ? midiToNoteName(dec.altMidi) : undefined,
        doubtReason: dec.isUncertain ? dec.doubtReason : undefined,
      };
      for (let t = w.rootIndex + 1; t <= w.endIndex; t++) {
        if (steps[t].tripletSlot !== 'unused') {
          steps[t] = {
            ...steps[t],
            midiNumber: chosen,
            originalVoiceMidi: dec.originalVoiceMidi,
            manualPitchMoved: false,
            isUncertain: false,
            alternativeNote: undefined,
            doubtReason: undefined,
          };
        }
      }
    }
    steps = foldIsoPitchAutoMelismas(steps);
  }

  const annotated = sanitizeVocalStepsInvariants(
    annotateBricksConsonantAndEnvelope(steps, pcm, sampleRate, gridStartSec, beatDuration, analyticalCurve, puxadorProfile)
  );
  return {
    anacrusisSteps: hasAnacrusis ? annotated.slice(0, anacCount) : [],
    mainSteps: (hasAnacrusis ? annotated.slice(anacCount) : annotated).map((s, idx) => ({ ...s, stepIndex: idx })),
    allSteps: annotated,
    totalSteps: annotated.length,
  };
}
