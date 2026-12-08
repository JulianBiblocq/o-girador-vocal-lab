/**
 * slicerSingleExtractHelper.ts
 * Helpers d'extraction mono-tranche asynchrone (Worker v3.0) et de détection RMS
 * avec résolution complète des propriétés du bloc cible ou du projet actif (< 80 lignes).
 */
import type { DecodedAudioResult } from '../../utils/directAudioImporter';
import type { ToadaProject, VocalPatternItem, VocalRole } from '../../types/toadaProject.types';
import type { SliceSegment } from '../../types/slicerSegments.types';
import { getBeatsPerMeasure } from '../../utils/musicalMath';
import { getDefaultBeatResolutions } from '../../utils/alignmentMath';
import { resolveProjectExtractionOptions, buildPatternAnalysisFingerprint } from '../../utils/projectExtractionOptions';
import { extractPatternFromMasterAsync } from '../../utils/masterTakeExtractor';
import { detectVocalPhrases } from '../../audio/silenceDetector';
import { calculateSliceMetricT1Sec } from '../../utils/slicerAlignmentHelper';

export function buildDetectedRmsSlices(
  audio: DecodedAudioResult,
  patterns: VocalPatternItem[],
  defaultRole: VocalRole,
  bpm: number,
  gridOffsetSec: number
): SliceSegment[] {
  const detected = detectVocalPhrases(audio.pcm, audio.sampleRate);
  const rolePats = patterns.filter((p) => p.role === defaultRole);
  const list = rolePats.length > 0 ? rolePats : patterns;
  return detected.map((seg, idx) => {
    const pat = list[idx];
    const hasAnacrusis = pat ? pat.hasAnacrusis !== false : seg.hasAnacrusis !== false;
    const anacrusisBeats = pat?.anacrusisBeats ?? (hasAnacrusis ? 2 : 0);
    return {
      ...seg,
      targetPatternId: pat ? pat.id : 'new',
      role: pat?.role ?? defaultRole,
      name: pat?.name,
      measuresCount: pat?.measuresCount ?? seg.measuresCount ?? 2,
      hasAnacrusis,
      anacrusisBeats,
      metricT1Sec: calculateSliceMetricT1Sec(seg.startSec, bpm, gridOffsetSec, hasAnacrusis, anacrusisBeats),
    };
  });
}

export async function applySingleSliceExtraction(params: {
  project?: ToadaProject;
  audio: DecodedAudioResult; trimIn: number; trimOut: number; beatPegs: number[]; warpPct: number; phraseBpm: number;
  role: VocalRole; patternName: string; targetPatternId: string; measures: 1 | 2 | 3 | 4; hasAnacrusis: boolean;
  addPattern: (role: VocalRole, name?: string) => string; updatePattern: (id: string, partial: Partial<VocalPatternItem>) => void;
}): Promise<string> {
  const targetPat = params.targetPatternId !== 'new'
    ? params.project?.patterns.find((p) => p.id === params.targetPatternId)
    : undefined;
  const timeSignature = params.project?.timeSignature ?? '4/4';
  const beatsPerMeasure = getBeatsPerMeasure(timeSignature);
  const beatResolutions = targetPat?.pack?.metadata.beatResolutions || getDefaultBeatResolutions(timeSignature);
  const referencePitch = targetPat?.referencePitch ?? 'C4';
  const opts = resolveProjectExtractionOptions(params.project, targetPat);

  const res = await extractPatternFromMasterAsync({
    rawAudio: params.audio.pcm, sampleRate: params.audio.sampleRate, trimInSec: params.trimIn, trimOutSec: params.trimOut,
    beatPegs: params.beatPegs, warpPct: params.warpPct, phraseBpm: params.phraseBpm, role: params.role,
    patternName: params.patternName.trim() || targetPat?.name || `Pattern ${Date.now() % 100}`,
    measuresCount: params.measures, hasAnacrusis: params.hasAnacrusis,
    beatsPerMeasure, beatResolutions, referencePitch, timeSignature,
    lyricsText: targetPat?.assignedLyricsText, phoneticText: targetPat?.assignedPhoneticText,
    rawLineCode: targetPat?.rawLineCode, timeAnchors: targetPat?.timeAnchors,
    vocalBounds: opts.vocalBounds, referencePitchHz: opts.referencePitchHz,
    tonic: opts.tonic, scaleType: opts.scaleType, allowedPitchClasses: opts.allowedPitchClasses,
    referenceMidiNotes: targetPat?.referenceMidiNotes, tessitura: targetPat?.tessitura,
    lowCutEnabled: targetPat?.lowCutEnabled !== false, enableTonePolish: targetPat?.enableTonePolish !== false,
  });

  const patId = params.targetPatternId === 'new' ? params.addPattern(res.role, res.name) : params.targetPatternId;
  const recBpm = res.recordedBpm || Math.round(res.phraseBpm);
  const recResult = { pcm: res.warpedSlice, sampleRate: params.audio.sampleRate, recordedBpm: recBpm, t1OffsetSec: res.rawT1Sec };
  const fp = buildPatternAnalysisFingerprint({
    pcmLength: res.warpedSlice.length, t1OffsetSec: res.rawT1Sec, trimStartSec: 0,
    trimEndSec: res.warpedSlice.length / params.audio.sampleRate,
    vocalBounds: opts.vocalBounds, referencePitchHz: opts.referencePitchHz,
  });
  params.updatePattern(patId, {
    measuresCount: res.measuresCount, recordedBpm: recBpm, baseBpm: recBpm, bpm: recBpm,
    hasAnacrusis: res.hasAnacrusis, hasTailBeat: targetPat?.hasTailBeat, referencePitch,
    pack: res.pack, recordingResult: recResult, rawAudioSamples: res.cleanPCM,
    rawPitchCurve: res.pitchCurve, pitchCurve: res.pitchCurve,
    anacrusisSteps: res.anacrusisSteps, mainSteps: res.mainSteps,
    timeAnchors: res.effectiveAnchors ?? targetPat?.timeAnchors,
    t1OffsetSec: res.t1OffsetSec, trimStartSec: 0, trimEndSec: res.totalDurationSec,
    grooveOffsetSec: res.grooveOffsetSec, alphaRubato: res.alphaRubato, analysisFingerprint: fp,
    isMidiInitialized: true, midiLocked: true, hasCanonicalAlignment: true,
    correctedAudioSamples: null, melodyneRegions: [],
  });
  return res.name;
}
