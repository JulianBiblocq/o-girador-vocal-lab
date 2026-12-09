/**
 * slicerConductorMatcher.ts
 * Appariement des tranches Slicer selon l'ordre réel du conducteur (`project.slots`)
 * et sélection exclusive des prises retenues pour l'assignation batch (< 95 L utiles).
 */
import type { ToadaArrangementSlot, VocalPatternItem } from '../types/toadaProject.types';
import type { PreAssignMode, SliceSegment } from '../types/slicerSegments.types';
import { buildConductorSlotSequence, isIgnoredSliceTarget } from './slicerAcousticScoring';
import { analyzeSliceRepetitions, applyAutoTriageScoresToSegments } from './slicerRepetitionTriageHelper';

export function matchDetectedSlicesToConductorSlots(params: {
  segments: SliceSegment[];
  patterns: VocalPatternItem[];
  slots?: ToadaArrangementSlot[];
  roleFilter: PreAssignMode;
  bpm: number;
  gridOffsetSec?: number;
  pcm?: Float32Array | null;
  sampleRate?: number;
  beatsPerMeasure?: number;
}): SliceSegment[] {
  const { segments, patterns, slots, roleFilter, bpm, gridOffsetSec = 0.1, pcm, sampleRate, beatsPerMeasure = 4 } = params;
  const expectedSeq = buildConductorSlotSequence(patterns, slots, roleFilter);
  const beatDur = 60 / (bpm > 0 ? bpm : 88);
  const measureDur = beatsPerMeasure * beatDur;
  let seqCursor = 0;

  const matched = segments.map((seg) => {
    if (seg.isPause) return { ...seg, targetPatternId: 'ignored' };
    if (seg.endSec - seg.startSec < 0.25 || expectedSeq.length === 0) {
      return { ...seg, targetPatternId: 'ignored', isWinningTake: false };
    }
    const pat = expectedSeq[seqCursor % expectedSeq.length];
    seqCursor++;
    const hasAna = pat.hasAnacrusis !== false;
    const anaBeats = pat.anacrusisBeats ?? (hasAna ? 2 : 0);
    const refT1 = hasAna ? seg.startSec + anaBeats * beatDur : seg.startSec;
    const metricT1Sec = seg.metricT1Sec ?? Math.max(0, Math.round((refT1 - gridOffsetSec) / measureDur) * measureDur + gridOffsetSec);
    return {
      ...seg,
      targetPatternId: pat.id,
      role: pat.role,
      name: pat.name,
      measuresCount: pat.measuresCount ?? seg.measuresCount ?? 2,
      hasAnacrusis: hasAna,
      anacrusisBeats: anaBeats,
      metricT1Sec,
      isWinningTake: undefined,
    };
  });

  return applyAutoTriageScoresToSegments(matched, { patterns, pcm, sampleRate, bpm, beatsPerMeasure });
}

export function selectWinningSegmentsForBatchAssign(
  segments: SliceSegment[],
  patterns: VocalPatternItem[] = [],
  pcm?: Float32Array | null,
  sampleRate?: number,
  bpm = 88,
  beatsPerMeasure = 4
): SliceSegment[] {
  const analysis = analyzeSliceRepetitions({ segments, patterns, pcm, sampleRate, bpm, beatsPerMeasure });
  const emittedPatterns = new Set<string>();
  const out: SliceSegment[] = [];
  for (const seg of segments) {
    if (seg.isPause || isIgnoredSliceTarget(seg.targetPatternId)) continue;
    if (seg.targetPatternId === 'new') {
      out.push(seg);
      continue;
    }
    if (emittedPatterns.has(seg.targetPatternId)) continue;
    if (analysis.winningSliceByPatternId[seg.targetPatternId] === seg.id) {
      emittedPatterns.add(seg.targetPatternId);
      out.push(seg);
    }
  }
  return out;
}
