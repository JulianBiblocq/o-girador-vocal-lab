/**
 * pitchToStepsQuantizer.ts
 * Quantification MIDI sub-temps Maracatu « Event-First » (Lot 3) :
 * segmente d'abord le signal continu à 5 ms (`segmentVocalAcousticEvents`) avant toute projection
 * sur la grille rythmique en mode libre ou en mode ancré (`grammarVersion: 2`), avec repli
 * léger sur la courbe F0 seule pour les appels legacy sans PCM.
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import type { TimeAnchor } from '../types/toadaDocument.types';
import { midiToNoteName } from '../utils/noteUtils';
import type { ScaleType } from './scaleQuantizer';
import { getPatternT1OffsetSec } from '../utils/anacrusisTimingHelper';
import {
  filterConsonantPitchDips,
  computeVowelCoreMidi,
} from './pitchStepSegmentation';
import { reanalyzeNotesOnAlignedSyllables } from './syllableGuidedPitchReanalyzer';
import { maskSibilantsInPitchCurve, annotateBricksConsonantAndEnvelope } from './sibilantBreathMasker';
import { buildBeatLyricsMap } from '../utils/timeAnchorParser';
import { sanitizeVocalStepsInvariants } from '../utils/vocalStepInvariants';
import { segmentVocalAcousticEvents, segmentVocalEventsFromCurveOnly } from './vocalEventSegmenter';
import { estimateProsogramTuningOffset } from './prosogramPitchIntegrator';
import {
  buildQuantizerGridSlots,
  findBestEventForWindow,
  inferAudioToGridMapper,
  projectVocalEventsFreeMode,
} from './vocalEventGridProjector';
import { quantizeAnchoredBeatsWithEvents } from './vocalEventAnchoredQuantizer';

export interface QuantizerParams {
  pitchCurve: PitchCurvePoint[];
  bpm: number;
  beatsPerMeasure: number;
  measuresCount: number;
  beatResolutions: number[];
  trimStartSec: number;
  trimEndSec: number;
  hasAnacrusis?: boolean;
  t1OffsetSec?: number;
  pitchOffsetSemitones?: number;
  smoothingLevel?: number;
  tonic?: string;
  scaleType?: ScaleType;
  allowedPitchClasses?: Set<number> | number[] | null;
  pcm?: Float32Array;
  sampleRate?: number;
  timeAnchors?: TimeAnchor[];
  grooveOffsetSec?: number;
  alphaRubato?: number;
}

export interface QuantizedGridResult {
  anacrusisSteps: VocalStepData[];
  gridSteps: VocalStepData[];
  totalSteps: number;
}

/**
 * Quantifie une courbe F0 (et son PCM optionnel) en grille rythmique `anacrusisSteps` + `gridSteps`
 * via segmentation continue « Event-First » à `5 ms`.
 */
export function quantizePitchToSteps(params: QuantizerParams): QuantizedGridResult {
  const {
    bpm,
    beatsPerMeasure,
    measuresCount,
    beatResolutions,
    trimStartSec,
    trimEndSec,
    hasAnacrusis = true,
    tonic = 'C',
    scaleType = 'chromatic',
    allowedPitchClasses,
    pcm,
    sampleRate,
    timeAnchors = [],
  } = params;

  const isAnalyticalAnnotated = (params.pitchCurve || []).some((p) => p.vocalState !== undefined);
  const pitchCurve = isAnalyticalAnnotated
    ? params.pitchCurve
    : filterConsonantPitchDips(maskSibilantsInPitchCurve(params.pitchCurve, pcm, sampleRate));

  const allowedSize =
    allowedPitchClasses instanceof Set
      ? allowedPitchClasses.size
      : Array.isArray(allowedPitchClasses)
        ? allowedPitchClasses.length
        : 12;
  const isScaleLocked = scaleType !== 'chromatic' || (Boolean(allowedPitchClasses) && allowedSize > 0 && allowedSize < 12);
  const scaleSet = isScaleLocked
    ? allowedPitchClasses instanceof Set
      ? allowedPitchClasses
      : Array.isArray(allowedPitchClasses)
        ? new Set(allowedPitchClasses)
        : null
    : null;

  const beatDuration = 60 / bpm;
  const measureDuration = beatsPerMeasure * beatDuration;
  const t1 = params.t1OffsetSec ?? getPatternT1OffsetSec(hasAnacrusis, measureDuration);
  const hasAnac = hasAnacrusis !== false;
  const gridStartSec = hasAnac ? t1 - measureDuration : t1;
  const hasPcm = Boolean(pcm && pcm.length > 0 && sampleRate && sampleRate > 0);
  const vocalEvents = hasPcm && pcm && sampleRate
    ? segmentVocalAcousticEvents(pcm, sampleRate, pitchCurve)
    : segmentVocalEventsFromCurveOnly(pitchCurve);
  const tuningOffset = estimateProsogramTuningOffset(pitchCurve, {
    windows: vocalEvents.map((ev) => ({ startSec: ev.pCenterSec, endSec: ev.vowelEndSec })),
    pcm,
    sampleRate,
    allowedPitchClasses: scaleSet,
  });
  const effAlpha = params.alphaRubato ?? 1;
  const effGroove = params.grooveOffsetSec ?? 0;
  const audioToGrid =
    params.grooveOffsetSec !== undefined || params.alphaRubato !== undefined
      ? (audioSec: number) => t1 + (audioSec - t1 - effGroove) / Math.max(0.75, Math.min(1.35, effAlpha || 1))
      : inferAudioToGridMapper(pitchCurve);

  let rawSteps: VocalStepData[];
  if (timeAnchors.length === 0) {
    const slots = buildQuantizerGridSlots({
      t1OffsetSec: t1,
      beatDurationSec: beatDuration,
      measureDurationSec: measureDuration,
      beatsPerMeasure,
      measuresCount,
      beatResolutions,
      hasAnacrusis: hasAnac,
    });
    rawSteps = projectVocalEventsFreeMode({
      events: vocalEvents,
      slots,
      audioToGrid,
      trimStartSec,
      trimEndSec,
      tuningOffset,
      isScaleLocked,
      tonic,
      scaleType,
      allowedPitchClasses,
    });
  } else {
    const beatMap = buildBeatLyricsMap(timeAnchors, hasAnac);
    const anchorsHaveAnac =
      timeAnchors[0].measureOffset === 0 &&
      timeAnchors[0].beat > 1 &&
      timeAnchors.some((a) => a.measureOffset >= 1);
    rawSteps = quantizeAnchoredBeatsWithEvents({
      pitchCurve,
      vocalEvents,
      audioToGrid,
      beatMap,
      bpm,
      beatsPerMeasure,
      measuresCount,
      beatResolutions,
      t1,
      hasAnac,
      anchorsHaveAnac,
      trimStartSec,
      trimEndSec,
      tuningOffset,
      isScaleLocked,
      tonic,
      scaleType,
      allowedPitchClasses,
      scaleSet,
      pcm,
      sampleRate,
    });
  }

  const baseStepDur = beatDuration / (beatResolutions[0] || 4);
  const annotated = annotateBricksConsonantAndEnvelope(rawSteps, pcm, sampleRate, gridStartSec, beatDuration, pitchCurve);
  const calibrated =
    timeAnchors.length > 0 && !hasPcm
      ? reanalyzeNotesOnAlignedSyllables({
          steps: annotated,
          pitchCurve,
          gridStartSec,
          stepDurationSec: baseStepDur,
          beatDurationSec: beatDuration,
          tonic,
          scaleType,
          allowedPitchClasses,
          t1Sec: t1,
          grooveOffsetSec: effGroove,
          alphaRubato: effAlpha,
        })
      : annotated;

  const sanitized = sanitizeVocalStepsInvariants(calibrated);
  const anacrusisCount = hasAnac ? beatsPerMeasure * (beatResolutions[0] || 4) : 0;
  return {
    anacrusisSteps: hasAnac ? sanitized.slice(0, anacrusisCount) : [],
    gridSteps: (hasAnac ? sanitized.slice(anacrusisCount) : sanitized).map((st, i) => ({ ...st, stepIndex: i })),
    totalSteps: sanitized.length,
  };
}

/**
 * Ré-quantifie une plage temporelle locale en réutilisant le segmenteur continu sans coupe 0.70 st.
 */
export function requantizeStepsInTimeRange(
  curve: PitchCurvePoint[],
  existingSteps: VocalStepData[],
  startSec: number,
  endSec: number,
  stepDurationSec: number,
  _anacCount = 0,
  tGridStart = 0
): VocalStepData[] {
  if (!existingSteps || existingSteps.length === 0 || stepDurationSec <= 0) {
    return existingSteps;
  }
  const events = segmentVocalEventsFromCurveOnly(curve);
  const tuningOffset = estimateProsogramTuningOffset(curve, {
    windows: events.map((ev) => ({ startSec: ev.pCenterSec, endSec: ev.vowelEndSec })),
  });
  const audioToGrid = inferAudioToGridMapper(curve);
  const result = existingSteps.map((s) => ({ ...s }));

  for (let i = 0; i < result.length; i++) {
    if (result[i].tripletSlot === 'unused') {
      continue;
    }
    const sStart = tGridStart + i * stepDurationSec;
    const sEnd = sStart + stepDurationSec;
    if (sEnd <= startSec - 0.005 || sStart >= endSec + 0.005) {
      continue;
    }
    const ev = findBestEventForWindow(events, audioToGrid, sStart, sEnd);
    const local = ev
      ? { midi: Math.round(ev.preliminaryMidiFloat - tuningOffset), midiFloat: ev.preliminaryMidiFloat - tuningOffset }
      : computeVowelCoreMidi(curve, sStart, sEnd, tuningOffset);
    if (!local) {
      result[i] = { ...result[i], active: false, isTie: false, note: '', midiNumber: 0, velocity: 0, isUncertain: false, alternativeNote: undefined, doubtReason: undefined };
      continue;
    }
    const prev = i > 0 ? result[i - 1] : null;
    const isTie = Boolean(prev && prev.active && prev.midiNumber === local.midi && !result[i].syllableAttack);
    result[i] = {
      ...result[i],
      active: true,
      isTie,
      note: isTie ? '───' : midiToNoteName(local.midi),
      midiNumber: local.midi,
      velocity: isTie ? 90 : (result[i].velocity > 0 ? result[i].velocity : 100),
      decay: stepDurationSec,
      ...(isTie ? { isUncertain: false, alternativeNote: undefined, doubtReason: undefined } : {}),
    };
  }
  return sanitizeVocalStepsInvariants(
    reanalyzeNotesOnAlignedSyllables({
      steps: result,
      pitchCurve: curve,
      gridStartSec: tGridStart,
      stepDurationSec,
    })
  );
}
