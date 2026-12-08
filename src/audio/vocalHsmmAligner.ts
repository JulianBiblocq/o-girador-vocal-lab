/**
 * vocalHsmmAligner.ts
 * Aligneur conjoint Semi-Markov (`HSMM`) en une passe directe (Démontage de R9) :
 * associe Syllabes (`grammarVersion: 2`) <-> `VocalAcousticEvent[]` <-> Grille Maracatu
 * avec `(grooveOffsetSec, alphaRubato)` non-destructif, puis décode les hauteurs en une passe
 * (`Prosogram + Viterbi` ou `forcedMelodyAligner`) et annote les enveloppes Melodyne 5.
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import type { TimeAnchor } from '../types/toadaDocument.types';
import type { EffectiveVocalBounds } from '../utils/ambitusStorage';
import { getEffectiveVocalBounds } from '../utils/ambitusStorage';
import { midiToNoteName } from '../utils/noteUtils';
import { findLastTiedStepIndex, getStepTimeWindowSec } from '../utils/tripletBeatHelper';
import type { PhoneticPCenterProfile } from './pCenterPhoneticDetector';
import type { VocalAcousticEvent } from './vocalEventTypes';
import { buildQuantizerGridSlots, projectVocalEventsFreeMode } from './vocalEventGridProjector';
import { buildAllowedPitchClasses, type ScaleType } from './scaleQuantizer';
import { estimateProsogramTuningOffset, prepareProsogramCurve, PROSOGRAM_RESIDUAL_TUNING_MAX_ST } from './prosogramPitchIntegrator';
import { shiftPitchCurveBySemitones } from './melodynePitchCorrector';
import { sanitizeVocalTuningCents } from '../utils/projectExtractionOptions';
import { decodeSyllableNotesViterbi } from './syllableNoteViterbiDecoder';
import { computeAnalyticalPhraseModalMidi } from './globalViterbiF0Tracker';
import { alignStepsWithReferenceMidiNotes } from './forcedMelodyAligner';
import { annotateBricksConsonantAndEnvelope } from './sibilantBreathMasker';
import type { AlignedSyllableWindow } from './syllableVocalDtwAligner';
import { buildHsmmSyllableTokens } from './vocalHsmmTokenBuilder';
import { runVocalHsmmDp } from './vocalHsmmTransitionScorer';
import { placeAlignedBricksOnGrid } from './vocalHsmmGridPlacer';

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
}

export interface VocalHsmmAlignResult {
  anacrusisSteps: VocalStepData[];
  mainSteps: VocalStepData[];
  allSteps: VocalStepData[];
  totalSteps: number;
}

function buildAudioToGridMapper(t1OffsetSec: number, grooveOffsetSec = 0, alphaRubato = 1): (audioSec: number) => number {
  const effAlpha = Math.max(0.75, Math.min(1.35, alphaRubato || 1));
  if (Math.abs(effAlpha - 1) < 0.004 && Math.abs(grooveOffsetSec) < 0.002) {
    return (t: number) => t;
  }
  return (t: number) => t1OffsetSec + (t - t1OffsetSec - grooveOffsetSec) / effAlpha;
}

function resolveScaleSet(
  tonic: string,
  scaleType: ScaleType,
  allowedPitchClasses?: Set<number> | number[] | null
): Set<number> | null {
  if (allowedPitchClasses instanceof Set) {
    return allowedPitchClasses.size > 0 && allowedPitchClasses.size < 12 ? allowedPitchClasses : null;
  }
  if (Array.isArray(allowedPitchClasses) && allowedPitchClasses.length > 0 && allowedPitchClasses.length < 12) {
    return new Set(allowedPitchClasses);
  }
  return scaleType !== 'chromatic' ? buildAllowedPitchClasses(tonic, scaleType, null) : null;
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
  } = params;
  const effTuningCents = sanitizeVocalTuningCents(vocalTuningCents);
  const hasGlobalTuning = Math.abs(effTuningCents) >= 1;
  const decodingCurve = hasGlobalTuning ? shiftPitchCurveBySemitones(analyticalCurve, effTuningCents / 100) : analyticalCurve;

  const beatDuration = 60 / Math.max(30, bpm || 88);
  const measureDuration = beatsPerMeasure * beatDuration;
  const gridStartSec = hasAnacrusis ? t1OffsetSec - measureDuration : t1OffsetSec;
  const audioToGrid = buildAudioToGridMapper(t1OffsetSec, grooveOffsetSec, alphaRubato);
  const scaleSet = resolveScaleSet(tonic, scaleType, allowedPitchClasses);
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
    const tuningFree = estimateProsogramTuningOffset(decodingCurve, {
      windows: vocalEvents.map((ev) => ({ startSec: ev.pCenterSec, endSec: ev.vowelEndSec })),
      pcm,
      sampleRate,
      allowedPitchClasses: scaleSet,
      ...(hasGlobalTuning ? { maxOffsetSt: PROSOGRAM_RESIDUAL_TUNING_MAX_ST } : {}),
    });
    steps = projectVocalEventsFreeMode({
      events: vocalEvents.map((ev) => (hasGlobalTuning ? { ...ev, preliminaryMidiFloat: ev.preliminaryMidiFloat + effTuningCents / 100 } : ev)),
      slots,
      audioToGrid,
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
      audioToGrid,
      beatDurationSec: beatDuration,
      referenceMidiNotes,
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
    const annotated = annotateBricksConsonantAndEnvelope(forced, pcm, sampleRate, gridStartSec, beatDuration, analyticalCurve);
    return {
      anacrusisSteps: hasAnacrusis ? annotated.slice(0, anacCount) : [],
      mainSteps: (hasAnacrusis ? annotated.slice(anacCount) : annotated).map((s, idx) => ({ ...s, stepIndex: idx })),
      allSteps: annotated,
      totalSteps: annotated.length,
    };
  }

  const windows: AlignedSyllableWindow[] = [];
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    if (st.tripletSlot === 'unused' || !st.active || st.isTie || st.note === '───') continue;
    const endIdx = findLastTiedStepIndex(steps, i);
    const nom = getStepTimeWindowSec(steps, i, gridStartSec, beatDuration);
    const hasAudio = st.audioStartSec !== undefined && st.audioEndSec !== undefined && st.audioEndSec > st.audioStartSec;
    windows.push({
      rootIndex: i,
      endIndex: endIdx,
      nomStartSec: nom.startSec,
      nomEndSec: nom.endSec,
      audioStartSec: hasAudio ? st.audioStartSec! : nom.startSec,
      audioEndSec: hasAudio ? st.audioEndSec! : nom.endSec,
      hasVoicedIsland: hasAudio,
      physicalOnsetSec: st.physicalOnsetSec,
      pCenterSec: st.pCenterSec,
    });
    i = endIdx;
  }

  if (windows.length > 0) {
    const preparedProsogram = prepareProsogramCurve(decodingCurve, pcm, sampleRate, pCenterProfile);
    const voicedWins = windows.filter((w) => w.hasVoicedIsland).map((w) => ({ startSec: w.audioStartSec, endSec: w.audioEndSec }));
    const tuningOffset = estimateProsogramTuningOffset(decodingCurve, {
      windows: voicedWins,
      prepared: preparedProsogram,
      allowedPitchClasses: scaleSet,
      ...(hasGlobalTuning ? { maxOffsetSt: PROSOGRAM_RESIDUAL_TUNING_MAX_ST } : {}),
    });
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
  }

  const annotated = annotateBricksConsonantAndEnvelope(steps, pcm, sampleRate, gridStartSec, beatDuration, analyticalCurve);
  return {
    anacrusisSteps: hasAnacrusis ? annotated.slice(0, anacCount) : [],
    mainSteps: (hasAnacrusis ? annotated.slice(anacCount) : annotated).map((s, idx) => ({ ...s, stepIndex: idx })),
    allSteps: annotated,
    totalSteps: annotated.length,
  };
}
