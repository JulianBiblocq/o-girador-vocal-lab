/**
 * commitTakeAsyncHelper.ts
 * Validation instantanée d'une prise vocale en Cabine (0 ms de gel UI sur A Fita)
 * suivie de l'analyse mélodique asynchrone complète v3.0 via le Web Worker DSP (< 95 lignes).
 */
import type { TimeSignatureString } from '../../types/vocalPack.types';
import type { ToadaProject, VocalPatternItem, VocalAudioVariant } from '../../types/toadaProject.types';
import type { EffectiveVocalBounds } from '../../utils/ambitusStorage';
import type { ScaleType } from '../../audio/scaleQuantizer';
import { autoDetectAndApplyACappellaScaleToProject } from '../../audio/projectScaleAnalyzer';
import { resolveFreshTimeAnchors } from '../../utils/timeAnchorParser';
import { buildPatternAnalysisFingerprint } from '../../utils/projectExtractionOptions';
import { autoSnapT1ToVocalOnset } from '../../audio/vocalOnsetDetector';
import { mergePunchInMeasure, prepareExistingTakeForPunchIn } from '../../audio/punchInMerger';
import { resolvePatternRecordedBpm } from '../../utils/patternAudioGeometry';
import { getDefaultBeatResolutions } from '../../utils/alignmentMath';
import { extractMelodicDataInWorker, isVocalDspCancelled } from '../../workers/vocalDspWorkerClient';

export interface CommitRecordedTakeParams {
  rawCapturedPcm: Float32Array;
  sampleRate: number;
  t1OffsetSec: number;
  totalRecordedSec: number;
  activePattern: VocalPatternItem;
  activeVariant: VocalAudioVariant;
  punchMeasureIndex: number | null;
  effectiveBpm: number;
  effectivePitch: string;
  timeSignature: TimeSignatureString;
  measuresCount: 1 | 2 | 3 | 4;
  hasAnacrusis: boolean;
  beatsPerMeasure: number;
  beatDuration: number;
  vocalBounds?: Partial<EffectiveVocalBounds>;
  referencePitchHz?: number;
  tonic?: string;
  scaleType?: ScaleType;
  allowedPitchClasses?: number[] | null;
  vocalTuningCents?: number;
  rawTxtCode?: string;
  project?: ToadaProject;
  loadProject?: (p: ToadaProject) => void;
  language?: 'fr' | 'br';
  updateVariant: (patternId: string, variantKey: string, partial: Partial<VocalAudioVariant>) => void;
  updatePattern?: (patternId: string, partial: Partial<VocalPatternItem>) => void;
  updatePatternAndVariant?: (patternId: string, variantKey: string, p: Partial<VocalPatternItem>, v: Partial<VocalAudioVariant>) => void;
}

export function commitRecordedTakeNonBlocking(params: CommitRecordedTakeParams): void {
  const {
    rawCapturedPcm, sampleRate: sr, t1OffsetSec, totalRecordedSec, activePattern, activeVariant,
    punchMeasureIndex, effectiveBpm, effectivePitch, timeSignature, measuresCount, hasAnacrusis,
    beatsPerMeasure, beatDuration, updateVariant, updatePattern, updatePatternAndVariant,
  } = params;

  const existingRec = activeVariant.recordingResult;
  const isPunchIn = Boolean(punchMeasureIndex && punchMeasureIndex >= 1 && existingRec?.pcm?.length);
  const measureDuration = beatsPerMeasure * beatDuration;
  const punchBase = isPunchIn && existingRec
    ? prepareExistingTakeForPunchIn(
        existingRec.pcm,
        sr,
        resolvePatternRecordedBpm(activePattern, effectiveBpm, activeVariant),
        effectiveBpm,
        existingRec.t1OffsetSec ?? t1OffsetSec
      )
    : null;
  const pcm = isPunchIn && punchBase && punchMeasureIndex
    ? mergePunchInMeasure({
        existingPCM: punchBase.pcm,
        punchPCM: rawCapturedPcm,
        sampleRate: sr,
        targetMeasureIndex: punchMeasureIndex,
        measuresCount,
        measureDurationSec: measureDuration,
        t1OffsetSec: punchBase.t1OffsetSec,
      })
    : rawCapturedPcm;

  const scaleFactor = punchBase ? punchBase.timeScaleRatio : 1.0;
  const finalTotalSec = isPunchIn && punchBase ? punchBase.pcm.length / sr : totalRecordedSec;
  const nextTrimStartSec = isPunchIn ? (activeVariant.trimStartSec ?? 0) * scaleFactor : 0;
  const nextTrimEndSec = isPunchIn && activeVariant.trimEndSec > 0
    ? Math.min(finalTotalSec, activeVariant.trimEndSec * scaleFactor)
    : finalTotalSec;
  const grammarVersion = activePattern.grammarVersion ?? params.project?.grammarVersion ?? 2;
  const freshAnchors = resolveFreshTimeAnchors(
    activePattern.rawLineCode,
    activePattern.timeAnchors,
    beatsPerMeasure,
    !hasAnacrusis,
    activePattern.assignedLyricsText,
    params.rawTxtCode,
    grammarVersion
  );
  const snappedT1 = isPunchIn && punchBase
    ? punchBase.t1OffsetSec
    : autoSnapT1ToVocalOnset({
        pcm, sampleRate: sr, bpm: effectiveBpm, timeAnchors: freshAnchors,
        anacrusisSteps: activePattern.anacrusisSteps, mainSteps: activePattern.mainSteps,
        hasAnacrusis, beatsPerMeasure, expectedT1Sec: t1OffsetSec,
      });

  const recResult = { pcm, sampleRate: sr, recordedBpm: effectiveBpm, t1OffsetSec: snappedT1 };
  const varUpdates: Partial<VocalAudioVariant> = {
    recordingResult: recResult,
    t1OffsetSec: snappedT1,
    trimStartSec: nextTrimStartSec,
    trimEndSec: nextTrimEndSec,
  };
  const isMainTake = activeVariant.speedRatio === 1.0 && activeVariant.pitchShiftSemitones === 0;
  const patUpdates: Partial<VocalPatternItem> = {
    ...(isMainTake
      ? {
          recordedBpm: effectiveBpm,
          baseBpm: effectiveBpm,
          bpm: effectiveBpm,
          recordingResult: recResult,
          t1OffsetSec: snappedT1,
          trimStartSec: nextTrimStartSec,
          trimEndSec: nextTrimEndSec,
          rawAudioSamples: pcm,
        }
      : { t1OffsetSec: snappedT1 }),
    pack: null, isMidiInitialized: false, midiLocked: false, hasCanonicalAlignment: false, correctedAudioSamples: null,
  };

  if (updatePatternAndVariant) updatePatternAndVariant(activePattern.id, activeVariant.variantKey, patUpdates, varUpdates);
  else { updateVariant(activePattern.id, activeVariant.variantKey, varUpdates); updatePattern?.(activePattern.id, patUpdates); }

  if (!isMainTake) return;
  extractMelodicDataInWorker({
    rawPCM: pcm, sampleRate: sr, bpm: effectiveBpm, timeSignature, measuresCount, beatsPerMeasure,
    beatResolutions: activePattern.pack?.metadata.beatResolutions || getDefaultBeatResolutions(timeSignature),
    hasAnacrusis, trimStartSec: nextTrimStartSec, trimEndSec: nextTrimEndSec, t1OffsetSec: snappedT1,
    referencePitch: effectivePitch, referencePitchHz: params.referencePitchHz,
    tonic: params.tonic, scaleType: params.scaleType, allowedPitchClasses: params.allowedPitchClasses,
    vocalTuningCents: params.vocalTuningCents,
    pitchShiftSemitones: activeVariant.pitchShiftSemitones,
    tessitura: activePattern.tessitura, vocalBounds: params.vocalBounds,
    assignedLyricsText: activePattern.assignedLyricsText, timeAnchors: freshAnchors,
    lowCutEnabled: activeVariant.lowCutEnabled, enableTonePolish: activeVariant.enableTonePolish !== false,
    referenceMidiNotes: activePattern.referenceMidiNotes, patternId: activePattern.id,
  }, { dedupeKey: `prise_extract_${activePattern.id}` }).then((res) => {
    const fp = buildPatternAnalysisFingerprint({
      pcmLength: pcm.length, t1OffsetSec: snappedT1, trimStartSec: nextTrimStartSec, trimEndSec: nextTrimEndSec,
      vocalBounds: params.vocalBounds, referencePitchHz: params.referencePitchHz,
    });
    const packWithRecordedBpm = res.pack
      ? { ...res.pack, metadata: { ...res.pack.metadata, bpm: effectiveBpm } }
      : res.pack;
    const patPatch: Partial<VocalPatternItem> = {
      recordedBpm: effectiveBpm, baseBpm: effectiveBpm, bpm: effectiveBpm,
      pack: packWithRecordedBpm, rawAudioSamples: res.cleanPCM, rawPitchCurve: res.pitchCurve, pitchCurve: res.pitchCurve,
      anacrusisSteps: res.anacrusisSteps, mainSteps: res.mainSteps, timeAnchors: freshAnchors,
      ...(res.vocalSyllableAnchors.length > 0 ? { vocalSyllableAnchors: res.vocalSyllableAnchors } : {}),
      initialAutoSnapshot: res.initialAutoSnapshot,
      grooveOffsetSec: res.grooveOffsetSec, alphaRubato: res.alphaRubato, analysisFingerprint: fp,
      hasCanonicalAlignment: true, isMidiInitialized: true, correctedAudioSamples: null,
    };
    const needsAutoScale = Boolean(
      params.project && params.loadProject && (!params.project.sungScaleRoot || params.project.pendingScaleConfirmation !== false)
    );
    if (needsAutoScale && params.project && params.loadProject) {
      const mergedProj: ToadaProject = {
        ...params.project,
        patterns: params.project.patterns.map((p) => {
          if (p.id !== activePattern.id) return p;
          const nextVariants = {
            ...(p.variants || {}),
            [activeVariant.variantKey]: { ...activeVariant, ...varUpdates },
          };
          return {
            ...p,
            ...patPatch,
            recordingResult: recResult,
            t1OffsetSec: snappedT1,
            trimStartSec: nextTrimStartSec,
            trimEndSec: nextTrimEndSec,
            variants: nextVariants,
          };
        }),
      };
      params.loadProject(autoDetectAndApplyACappellaScaleToProject(mergedProj, params.language ?? 'fr'));
      return;
    }
    updatePattern?.(activePattern.id, patPatch);
  }).catch((err) => { if (!isVocalDspCancelled(err)) console.warn('[commitTakeAsync] Worker error:', err); });
}
