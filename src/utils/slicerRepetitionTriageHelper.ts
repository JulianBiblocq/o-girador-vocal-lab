/**
 * slicerRepetitionTriageHelper.ts
 * Sas de tri des répétitions et prises multiples du Slicer Multi-Blocs :
 * groupement par patternId, pré-sélection du meilleur take et ré-exports (< 150 L utiles).
 */
import type { VocalPatternItem } from '../types/toadaProject.types';
import type { SliceSegment } from '../types/slicerSegments.types';
import {
  SLICER_CLIP_THRESHOLD_DBFS,
  isIgnoredSliceTarget,
  buildConductorSlotSequence,
  extractConductorRoleOccurrences,
  computeGapMeasuresBetweenSlotIndices,
  computeSliceAcousticQuality,
  type SliceAcousticQuality,
  type RepetitionCandidateInfo,
  type RepetitionGroup,
  type SliceTriageAnalysis,
} from './slicerAcousticScoring';
import {
  matchDetectedSlicesToConductorSlots,
  selectWinningSegmentsForBatchAssign,
} from './slicerConductorMatcher';

export {
  SLICER_CLIP_THRESHOLD_DBFS,
  isIgnoredSliceTarget,
  buildConductorSlotSequence,
  extractConductorRoleOccurrences,
  computeGapMeasuresBetweenSlotIndices,
  computeSliceAcousticQuality,
  matchDetectedSlicesToConductorSlots,
  selectWinningSegmentsForBatchAssign,
};
export type { SliceAcousticQuality, RepetitionCandidateInfo, RepetitionGroup, SliceTriageAnalysis };

export function analyzeSliceRepetitions(params: {
  segments: SliceSegment[];
  patterns: VocalPatternItem[];
  pcm?: Float32Array | null;
  sampleRate?: number;
  bpm: number;
  beatsPerMeasure?: number;
}): SliceTriageAnalysis {
  const { segments, patterns, pcm, sampleRate, bpm, beatsPerMeasure = 4 } = params;
  const patMap = new Map(patterns.map((p) => [p.id, p]));
  const grouped = new Map<string, Array<{ seg: SliceSegment; idx: number }>>();
  let newCount = 0;

  segments.forEach((seg, idx) => {
    if (seg.isPause || isIgnoredSliceTarget(seg.targetPatternId)) return;
    if (seg.targetPatternId === 'new') {
      newCount++;
      return;
    }
    const list = grouped.get(seg.targetPatternId) ?? [];
    list.push({ seg, idx });
    grouped.set(seg.targetPatternId, list);
  });

  const groups: RepetitionGroup[] = [];
  const bySegmentId: Record<string, RepetitionCandidateInfo> = {};
  const winningSliceByPatternId: Record<string, string> = {};

  grouped.forEach((entries, patternId) => {
    if (entries.length === 1) {
      winningSliceByPatternId[patternId] = entries[0].seg.id;
      return;
    }
    const pat = patMap.get(patternId);
    const qualities = entries.map((e) =>
      computeSliceAcousticQuality({ pcm, sampleRate, segment: e.seg, pattern: pat, bpm, beatsPerMeasure })
    );
    const explicitWinners = entries.filter((e) => e.seg.isWinningTake === true);
    let winningSliceId = entries[0].seg.id;
    if (explicitWinners.length === 1) {
      winningSliceId = explicitWinners[0].seg.id;
    } else {
      let bestScore = -1;
      entries.forEach((e, i) => {
        if (qualities[i].score > bestScore) {
          bestScore = qualities[i].score;
          winningSliceId = e.seg.id;
        }
      });
    }
    winningSliceByPatternId[patternId] = winningSliceId;
    const candidates: RepetitionCandidateInfo[] = entries.map((e, i) => {
      const info: RepetitionCandidateInfo = {
        segmentId: e.seg.id,
        segmentIndex: e.idx,
        startSec: e.seg.startSec,
        endSec: e.seg.endSec,
        patternId,
        occurrenceIndex: i + 1,
        occurrenceTotal: entries.length,
        isWinner: e.seg.id === winningSliceId,
        quality: qualities[i],
      };
      bySegmentId[e.seg.id] = info;
      return info;
    });
    groups.push({
      patternId,
      patternName: pat?.name ?? entries[0].seg.name ?? patternId,
      role: pat?.role ?? entries[0].seg.role ?? 'puxador',
      measuresCount: pat?.measuresCount ?? entries[0].seg.measuresCount ?? 2,
      winningSliceId,
      candidates,
    });
  });

  return {
    groups,
    bySegmentId,
    winningSliceByPatternId,
    effectiveAssignCount: Object.keys(winningSliceByPatternId).length + newCount,
  };
}

export function applyWinningTakeSelection(
  segments: SliceSegment[],
  patternId: string,
  winningSliceId: string
): SliceSegment[] {
  return segments.map((s) =>
    s.targetPatternId === patternId ? { ...s, isWinningTake: s.id === winningSliceId } : s
  );
}

export function applyAutoTriageScoresToSegments(
  segments: SliceSegment[],
  params: {
    patterns: VocalPatternItem[];
    pcm?: Float32Array | null;
    sampleRate?: number;
    bpm: number;
    beatsPerMeasure?: number;
  }
): SliceSegment[] {
  const analysis = analyzeSliceRepetitions({ segments, ...params });
  return segments.map((s) => {
    if (s.isPause || isIgnoredSliceTarget(s.targetPatternId)) return s;
    const info = analysis.bySegmentId[s.id];
    if (info) {
      return {
        ...s,
        isWinningTake: info.isWinner,
        qualityScore: info.quality.score,
        peakDbfs: info.quality.peakDbfs,
        isClipped: info.quality.isClipped,
      };
    }
    return { ...s, isWinningTake: true };
  });
}
