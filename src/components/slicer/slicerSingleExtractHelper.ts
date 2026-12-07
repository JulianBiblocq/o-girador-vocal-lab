/**
 * slicerSingleExtractHelper.ts
 * Helpers d'extraction mono-tranche et de détection RMS extraits pour alléger MasterTakeSlicerModal et SlicerMultiSection (< 55 lignes).
 */
import type { DecodedAudioResult } from '../../utils/directAudioImporter';
import type { VocalPatternItem, VocalRole } from '../../types/toadaProject.types';
import type { SliceSegment } from '../../types/slicerSegments.types';
import { extractPatternFromMaster } from '../../utils/masterTakeExtractor';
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

export function applySingleSliceExtraction(params: {
  audio: DecodedAudioResult; trimIn: number; trimOut: number; beatPegs: number[]; warpPct: number; phraseBpm: number;
  role: VocalRole; patternName: string; targetPatternId: string; measures: 1 | 2 | 3 | 4; hasAnacrusis: boolean;
  addPattern: (role: VocalRole, name?: string) => string; updatePattern: (id: string, partial: Partial<VocalPatternItem>) => void;
}): string {
  const res = extractPatternFromMaster({
    rawAudio: params.audio.pcm, sampleRate: params.audio.sampleRate, trimInSec: params.trimIn, trimOutSec: params.trimOut,
    beatPegs: params.beatPegs, warpPct: params.warpPct, phraseBpm: params.phraseBpm, role: params.role,
    patternName: params.patternName.trim() || `Pattern ${Date.now() % 100}`, measuresCount: params.measures,
    hasAnacrusis: params.hasAnacrusis, beatsPerMeasure: 4, beatResolutions: [4, 4, 4, 4], referencePitch: 'C4',
  });
  const patId = params.targetPatternId === 'new' ? params.addPattern(res.role, res.name) : params.targetPatternId;
  params.updatePattern(patId, {
    measuresCount: res.measuresCount, baseBpm: Math.round(res.phraseBpm), bpm: Math.round(res.phraseBpm),
    hasAnacrusis: res.hasAnacrusis, pack: res.pack, rawAudioSamples: res.cleanPCM, rawPitchCurve: res.pitchCurve,
    pitchCurve: res.pitchCurve, anacrusisSteps: res.anacrusisSteps, mainSteps: res.mainSteps, t1OffsetSec: res.t1OffsetSec,
    isMidiInitialized: true, midiLocked: true, hasCanonicalAlignment: true as any, correctedAudioSamples: null, melodyneRegions: [],
  });
  return res.name;
}
