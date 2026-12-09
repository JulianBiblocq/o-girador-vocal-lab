/**
 * vocalDspTaskRunner.ts
 * Exécuteur pur partageable (Web Worker + Fallback Node.js) pour les 4 familles DSP de Cantador (< 115 lignes).
 * Zéro dépendance à window, document ou AudioContext — 100 % Float32Array et objets sérialisables.
 */
import { extractPatternMelodicData } from '../audio/melodicExtractionHelper';
import { extractContinuousPitchCurve } from '../audio/pitchExtractor';
import { segmentVocalAcousticEvents } from '../audio/vocalEventSegmenter';
import { resolveCanonicalGridOrigin, lockVocalGridPhase, projectPitchCurveToMetricGrid } from '../audio/vocalGridPhaseLocker';
import { buildLinearMelodiaAnalysisPcm } from '../audio/melodiaPhaseSnapHelper';
import { reanalyzeNotesOnAlignedSyllables } from '../audio/syllableGuidedPitchReanalyzer';
import { computeCorrectedPitchCurve, correctAudioPitchWithMelodyne } from '../audio/melodynePitchCorrector';
import { shiftVocalPitchFormantPreserved } from '../audio/formantPreservingPitchShifter';
import { createPaddedPreviewBuffer, encodePcmToWavArrayBuffer } from '../utils/wavEncoder';
import { sanitizeVocalTuningCents } from '../utils/projectExtractionOptions';
import type {
  VocalDspTaskType,
  VocalDspPayloadMap,
  VocalDspResultMap,
  ReanalyzeSyllablesTaskPayload,
  ReanalyzeSyllablesTaskResult,
  RenderVoiceTaskPayload,
  RenderVoiceTaskResult,
  EncodeWavTaskPayload,
  EncodeWavTaskResult,
} from './vocalDspProtocol.types';

function ensureOwnedFloat32(candidate: Float32Array, source: Float32Array): Float32Array {
  return candidate.buffer === source.buffer ? candidate.slice() : candidate;
}

function executeReanalyzeBatch(payload: ReanalyzeSyllablesTaskPayload): ReanalyzeSyllablesTaskResult {
  const items = (payload.items || []).map((item) => {
    const sr = item.recordingSampleRate || item.sampleRate || 48000;
    const beatsPerMeasure = item.beatsPerMeasure || 4;
    const subdivPerBeat = item.subdivPerBeat || 4;
    const hasAnacrusis = item.hasAnacrusis !== false;
    const origin = item.bpm
      ? resolveCanonicalGridOrigin({
          bpm: item.bpm,
          beatsPerMeasure,
          measuresCount: item.measuresCount || 2,
          hasAnacrusis,
          explicitT1OffsetSec: item.t1Sec,
          subdivPerBeat,
          totalSteps: item.steps.length,
        })
      : null;

    let f0Source = item.analysisPcm && item.analysisPcm.length > 0 ? item.analysisPcm : null;
    let isLinear = Boolean(item.isLinearPreConditioned && f0Source);
    if (!f0Source && item.rawRecordingPcm && item.rawRecordingPcm.length > 0 && item.bpm) {
      const built = buildLinearMelodiaAnalysisPcm({
        cleanPCM: item.pcm,
        sampleRate: item.sampleRate || sr,
        recPcm: item.rawRecordingPcm,
        recSampleRate: item.recordingSampleRate || sr,
        recT1OffsetSec: item.recordingT1OffsetSec,
        bpm: item.bpm,
        beatsPerMeasure,
        measuresCount: item.measuresCount || 2,
        hasAnacrusis,
        subdivPerBeat,
        patternT1Sec: item.t1Sec,
        trimStartSec: item.trimStartSec,
        trimEndSec: item.trimEndSec,
      });
      f0Source = built.analysisPcm;
      isLinear = built.isLinearAnalysis;
    }
    if (!f0Source) {
      f0Source = item.pcm ?? null;
      isLinear = Boolean(item.isLinearPreConditioned && f0Source?.length);
    }

    const hasPcm = Boolean(f0Source && f0Source.length > 0);
    const durSec = item.totalDurationSec ?? origin?.totalDurationSec ?? (hasPcm ? f0Source!.length / sr : 0);
    const hasPureAnalytical = Boolean(item.pitchCurve?.length && item.pitchCurve.some((pt) => pt.vocalState !== undefined));
    const shouldExtract = Boolean(
      item.extractCurveFromPcm && hasPcm && (!item.reuseAnalyticalCurveIfAvailable || !hasPureAnalytical)
    );
    const audioCurve = shouldExtract
      ? extractContinuousPitchCurve(f0Source!, {
          sampleRate: sr,
          totalDurationSec: durSec,
          trimStartSec: 0,
          trimEndSec: durSec,
          tessitura: item.tessitura,
          vocalBounds: item.vocalBounds,
          referencePitchHz: item.referencePitchHz,
          isLinearPreConditioned: isLinear,
          puxadorProfile: item.puxadorProfile,
        })
      : (item.pitchCurve || []);

    const canonicalT1 = item.t1Sec ?? origin?.canonicalT1Sec;
    let effGroove = item.grooveOffsetSec ?? item.deltaT0Sec ?? 0;
    let effAlpha = item.alphaRubato ?? 1;

    if (item.estimateGrooveInWorker && hasPcm && item.bpm && canonicalT1 !== undefined) {
      const anacLen = hasAnacrusis ? beatsPerMeasure * subdivPerBeat : 0;
      const vocalEvents = segmentVocalAcousticEvents(f0Source!, sr, audioCurve, {
        puxadorProfile: item.puxadorProfile,
      });
      const locked = lockVocalGridPhase({
        pcm: f0Source!,
        sampleRate: sr,
        nominalT1Sec: canonicalT1,
        bpm: item.bpm,
        beatsPerMeasure,
        hasAnacrusis,
        timeAnchors: item.timeAnchors,
        anacrusisSteps: hasAnacrusis ? item.steps.slice(0, anacLen) : [],
        mainSteps: hasAnacrusis ? item.steps.slice(anacLen) : item.steps,
        referenceMidiNotes: item.referenceMidiNotes,
        subdivPerBeat,
        vocalEvents,
      });
      effGroove = locked.grooveOffsetSec;
      effAlpha = locked.alphaRubato;
    }

    const beatDurationSec = item.beatDurationSec ?? origin?.beatDurationSec;
    const steps = reanalyzeNotesOnAlignedSyllables({
      steps: item.steps,
      pitchCurve: audioCurve,
      gridStartSec: item.gridStartSec ?? origin?.gridStartSec,
      stepDurationSec: item.stepDurationSec,
      beatDurationSec,
      tonic: item.tonic,
      scaleType: item.scaleType,
      allowedPitchClasses: item.allowedPitchClasses,
      vocalBounds: item.vocalBounds,
      referenceMidiNotes: item.referenceMidiNotes,
      pcm: f0Source,
      sampleRate: sr,
      t1Sec: canonicalT1,
      deltaT0Sec: effGroove,
      grooveOffsetSec: effGroove,
      alphaRubato: effAlpha,
      vocalTuningCents: item.vocalTuningCents,
      puxadorProfile: item.puxadorProfile,
    });
    const curve = canonicalT1 !== undefined && audioCurve.length > 0
      ? projectPitchCurveToMetricGrid(audioCurve, canonicalT1, effGroove, effAlpha)
      : audioCurve;
    return { id: item.id, steps, pitchCurve: curve, grooveOffsetSec: effGroove, alphaRubato: effAlpha };
  });
  return { items };
}

function executeRenderVoice(payload: RenderVoiceTaskPayload): RenderVoiceTaskResult {
  const { mode, pcm, sampleRate } = payload;
  const totalDur = payload.totalDurationSec ?? (pcm.length / Math.max(1, sampleRate));
  const curve = payload.rawPitchCurve || [], steps = payload.allSteps || [], regions = payload.regions || [];
  const shift = payload.shiftSemitones ?? 0;
  const cents = sanitizeVocalTuningCents(payload.vocalTuningCents);
  const renderMode = payload.voiceTuningRenderMode ?? 'tune_voice_to_ref';
  const tuningSt = Math.abs(cents) >= 3 ? cents / 100 : 0;
  const audioTuningSt = renderMode === 'natural_synth_match' ? 0 : tuningSt;

  if (mode === 'formant_shift') {
    const shifted = shiftVocalPitchFormantPreserved(pcm, sampleRate, shift + audioTuningSt);
    return { processedPCM: ensureOwnedFloat32(shifted, pcm) };
  }

  const transpoSt = mode === 'melodyne_and_shift' ? shift : 0;
  const correctedCurve = computeCorrectedPitchCurve(curve, steps, totalDur, regions, payload.tGridStart, payload.gridDur, { vocalTuningCents: cents });
  if (curve.length === 0 && Math.abs(audioTuningSt + transpoSt) >= 0.025) {
    const shifted = shiftVocalPitchFormantPreserved(pcm, sampleRate, audioTuningSt + transpoSt);
    return { processedPCM: ensureOwnedFloat32(shifted, pcm), correctedCurve };
  }

  const melodyned = correctAudioPitchWithMelodyne(
    pcm, sampleRate, totalDur, curve, steps, regions, payload.tGridStart, payload.gridDur, undefined, undefined,
    {
      vocalTuningCents: cents,
      voiceTuningRenderMode: renderMode,
      transpositionSemitones: transpoSt,
      referencePitchHz: payload.referencePitchHz,
    }
  );
  return { processedPCM: ensureOwnedFloat32(melodyned, pcm), correctedCurve };
}

function executeEncodeWav(payload: EncodeWavTaskPayload): EncodeWavTaskResult {
  const pad = payload.cleanPadding;
  const workingPcm = pad
    ? createPaddedPreviewBuffer(
        payload.pcm, payload.sampleRate, pad.totalDurationSec, pad.trimStartSec, pad.trimEndSec,
        pad.latencyOffsetMs ?? 0, pad.lowCutEnabled ?? true, pad.normalizeRMS ?? true,
        pad.enableTonePolish ?? true, pad.rawT1OffsetSec, pad.cleanT1OffsetSec
      )
    : payload.pcm;
  const wavArrayBuffer = encodePcmToWavArrayBuffer(workingPcm, payload.sampleRate, payload.targetSampleRate);
  const outRate = payload.targetSampleRate && payload.targetSampleRate > 0 ? payload.targetSampleRate : payload.sampleRate;
  return { wavArrayBuffer, sampleRate: outRate, durationSec: workingPcm.length / Math.max(1, payload.sampleRate) };
}

export function runVocalDspTask<T extends VocalDspTaskType>(
  taskType: T,
  payload: VocalDspPayloadMap[T]
): VocalDspResultMap[T] {
  switch (taskType) {
    case 'EXTRACT_MELODIC_DATA': {
      const res = extractPatternMelodicData(payload as VocalDspPayloadMap['EXTRACT_MELODIC_DATA']);
      const cleanPCM = ensureOwnedFloat32(res.cleanPCM, (payload as VocalDspPayloadMap['EXTRACT_MELODIC_DATA']).rawPCM);
      return { ...res, cleanPCM } as VocalDspResultMap[T];
    }
    case 'REANALYZE_ALIGNED_SYLLABLES':
      return executeReanalyzeBatch(payload as ReanalyzeSyllablesTaskPayload) as VocalDspResultMap[T];
    case 'RENDER_CORRECTED_OR_SHIFTED_VOICE':
      return executeRenderVoice(payload as RenderVoiceTaskPayload) as VocalDspResultMap[T];
    case 'ENCODE_WAV':
      return executeEncodeWav(payload as EncodeWavTaskPayload) as VocalDspResultMap[T];
  }
}

export function collectResultTransferables<T extends VocalDspTaskType>(
  taskType: T,
  result: VocalDspResultMap[T]
): Transferable[] {
  if (taskType === 'EXTRACT_MELODIC_DATA') return [(result as VocalDspResultMap['EXTRACT_MELODIC_DATA']).cleanPCM.buffer];
  if (taskType === 'RENDER_CORRECTED_OR_SHIFTED_VOICE') return [(result as RenderVoiceTaskResult).processedPCM.buffer];
  if (taskType === 'ENCODE_WAV') return [(result as EncodeWavTaskResult).wavArrayBuffer];
  return [];
}
