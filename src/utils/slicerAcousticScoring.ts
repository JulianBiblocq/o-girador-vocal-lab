/**
 * slicerAcousticScoring.ts
 * Notation acoustique objective des tranches Slicer (saturation >= -0.5 dBFS, niveau RMS vocal,
 * adéquation de durée) et résolution de l'ordre réel du conducteur (`project.slots`) (< 145 L utiles).
 */
import type { ToadaArrangementSlot, VocalPatternItem, VocalRole } from '../types/toadaProject.types';
import type { PreAssignMode, SliceSegment } from '../types/slicerSegments.types';
import { resolvePatternMeasuresCount } from './slicerMasterT1Refiner';

export const SLICER_CLIP_THRESHOLD_DBFS = -0.5;

export interface SliceAcousticQuality {
  peakDbfs: number;
  rmsDbfs: number;
  isClipped: boolean;
  isTooQuiet: boolean;
  durationSec: number;
  expectedDurationSec: number;
  isTruncated: boolean;
  durationAdequacy: number;
  score: number;
}

export interface RepetitionCandidateInfo {
  segmentId: string;
  segmentIndex: number;
  startSec: number;
  endSec: number;
  patternId: string;
  occurrenceIndex: number;
  occurrenceTotal: number;
  isWinner: boolean;
  quality: SliceAcousticQuality;
}

export interface RepetitionGroup {
  patternId: string;
  patternName: string;
  role: VocalRole;
  measuresCount: number;
  winningSliceId: string;
  candidates: RepetitionCandidateInfo[];
}

export interface SliceTriageAnalysis {
  groups: RepetitionGroup[];
  bySegmentId: Record<string, RepetitionCandidateInfo>;
  winningSliceByPatternId: Record<string, string>;
  effectiveAssignCount: number;
}

export function isIgnoredSliceTarget(targetPatternId?: string | null): boolean {
  return !targetPatternId || targetPatternId === 'ignore' || targetPatternId === 'ignored';
}

export function buildConductorSlotSequence(
  patterns: VocalPatternItem[],
  slots: ToadaArrangementSlot[] | undefined,
  roleFilter: PreAssignMode
): VocalPatternItem[] {
  const byId = new Map(patterns.map((p) => [p.id, p]));
  const seq: VocalPatternItem[] = [];
  for (const slot of slots || []) {
    if (roleFilter === 'puxador' || roleFilter === 'all') {
      const p = slot.puxadorPatternId ? byId.get(slot.puxadorPatternId) : undefined;
      if (p) seq.push(p);
    }
    if (roleFilter === 'coro' || roleFilter === 'all') {
      const c = slot.coroPatternId ? byId.get(slot.coroPatternId) : undefined;
      if (c && (roleFilter === 'coro' || c.id !== slot.puxadorPatternId)) seq.push(c);
    }
  }
  if (seq.length > 0) return seq;
  if (roleFilter === 'all') return patterns;
  const filtered = patterns.filter((p) => p.role === roleFilter);
  return filtered.length > 0 ? filtered : patterns;
}

export function extractConductorRoleOccurrences(
  patterns: VocalPatternItem[],
  slots: ToadaArrangementSlot[] | undefined,
  defaultRole: VocalRole
): Array<{ pat: VocalPatternItem; slotIndex: number }> {
  const targetRole: VocalRole = defaultRole === 'coro' ? 'coro' : 'puxador';
  const byId = new Map(patterns.map((p) => [p.id, p]));
  const occs: Array<{ pat: VocalPatternItem; slotIndex: number }> = [];
  (slots || []).forEach((slot, slotIndex) => {
    const id = targetRole === 'coro' ? slot.coroPatternId : slot.puxadorPatternId;
    const pat = id ? byId.get(id) : undefined;
    if (pat) occs.push({ pat, slotIndex });
  });
  if (occs.length > 0) return occs;
  const rolePats = patterns.filter((p) => p.role === targetRole);
  const fallback = rolePats.length > 0 ? rolePats : patterns;
  return fallback.map((pat) => ({ pat, slotIndex: -1 }));
}

export function computeGapMeasuresBetweenSlotIndices(
  slots: ToadaArrangementSlot[] | undefined,
  patterns: VocalPatternItem[],
  prevSlotIndex: number,
  curSlotIndex: number,
  beatsPerMeasure = 4
): number {
  if (!slots || slots.length === 0 || curSlotIndex <= prevSlotIndex) return 0;
  let gapM = 0;
  for (let k = prevSlotIndex + 1; k < curSlotIndex; k++) {
    const slot = slots[k];
    const pux = slot.puxadorPatternId ? patterns.find((p) => p.id === slot.puxadorPatternId) : undefined;
    const cor = slot.coroPatternId ? patterns.find((p) => p.id === slot.coroPatternId) : undefined;
    const fallbackM = Math.max(1, Math.min(8, slot.advanceMeasures ?? 1));
    gapM += Math.max(
      resolvePatternMeasuresCount(pux, beatsPerMeasure),
      resolvePatternMeasuresCount(cor, beatsPerMeasure),
      pux || cor ? 1 : fallbackM
    );
  }
  return gapM;
}

export function computeSliceAcousticQuality(params: {
  pcm?: Float32Array | null;
  sampleRate?: number;
  segment: SliceSegment;
  pattern?: VocalPatternItem;
  bpm: number;
  beatsPerMeasure?: number;
}): SliceAcousticQuality {
  const { pcm, sampleRate, segment, pattern, bpm, beatsPerMeasure = 4 } = params;
  const durationSec = Math.max(0.05, segment.endSec - segment.startSec);
  const mCount = pattern?.measuresCount ?? segment.measuresCount ?? 2;
  const beatDur = 60 / (bpm > 0 ? bpm : 88);
  const measureDur = beatsPerMeasure * beatDur;
  const hasAna = (pattern?.hasAnacrusis ?? segment.hasAnacrusis) !== false;
  const anacBeats = pattern?.anacrusisBeats ?? segment.anacrusisBeats ?? (hasAna ? 2 : 0);
  const expectedDurationSec = mCount * measureDur;
  const idealMaxSec = expectedDurationSec + anacBeats * beatDur + beatDur + 0.35 * measureDur;
  const ratio = durationSec / Math.max(0.1, expectedDurationSec);
  const isTruncated = ratio < 0.65;
  const durationAdequacy = ratio < 0.85
    ? Math.max(0, Math.pow(ratio / 0.85, 1.6))
    : durationSec <= idealMaxSec
      ? 1
      : Math.max(0.45, 1 - (durationSec - idealMaxSec) / Math.max(1, expectedDurationSec));

  let peakDbfs = -12;
  let rmsDbfs = -20;
  if (pcm && pcm.length > 0 && sampleRate && sampleRate > 0) {
    const i0 = Math.max(0, Math.floor(segment.startSec * sampleRate));
    const i1 = Math.min(pcm.length, Math.ceil(segment.endSec * sampleRate));
    if (i1 > i0) {
      let peak = 0;
      let sumSq = 0;
      for (let i = i0; i < i1; i++) {
        const v = Math.abs(pcm[i] || 0);
        if (v > peak) peak = v;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / (i1 - i0));
      peakDbfs = peak > 1e-6 ? 20 * Math.log10(peak) : -96;
      rmsDbfs = rms > 1e-6 ? 20 * Math.log10(rms) : -96;
    } else {
      peakDbfs = -96;
      rmsDbfs = -96;
    }
  }

  const isClipped = peakDbfs >= SLICER_CLIP_THRESHOLD_DBFS;
  const isTooQuiet = rmsDbfs < -38;
  const presence = Math.max(0, Math.min(1, (rmsDbfs + 48) / 14));
  const clipPts = (!isClipped ? (peakDbfs <= -1.0 ? 45 : 42) : (peakDbfs >= -0.1 ? 0 : 5)) * presence;
  const rmsPts = rmsDbfs < -45
    ? 0
    : rmsDbfs <= -24
      ? ((rmsDbfs + 45) / 21) * 25
      : rmsDbfs <= -8
        ? 25
        : Math.max(12, 25 - (rmsDbfs + 8) * 1.5);
  const durPts = 30 * durationAdequacy;
  const score = Math.round(Math.max(0, Math.min(100, clipPts + rmsPts + durPts)));

  return {
    peakDbfs: Math.round(peakDbfs * 10) / 10,
    rmsDbfs: Math.round(rmsDbfs * 10) / 10,
    isClipped,
    isTooQuiet,
    durationSec: Math.round(durationSec * 100) / 100,
    expectedDurationSec: Math.round(expectedDurationSec * 100) / 100,
    isTruncated,
    durationAdequacy: Math.round(durationAdequacy * 100) / 100,
    score,
  };
}
