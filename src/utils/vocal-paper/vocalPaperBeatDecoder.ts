/**
 * vocalPaperBeatDecoder.ts
 * Décodage universel des 8 colonnes de temps libres (32 subdivisions) des Feuilles 2 (CHANT-NOTES),
 * 3 (CHANT-RYTHME) et 5 (CHANT-TAB-4E), incluant la préservation stricte des temps en triolet (`tripletSlot`).
 */
import type { ScannedVocalPatternBlock, ScannedVocalStepCell } from '../../types/vocalPaperWorkshop.types';
import { decodeChantTab4EBlock } from './vocalTab4EDecoder';
import {
  collectTripletBeatIndicesFromCells,
  expandCellsToStepMapWithTriplets,
} from './vocalPaperTripletHelper';

function parseBeatDigit(val: number | string | null | undefined): number | null {
  if (val === null || val === undefined) return null;
  // Retire d'abord les marqueurs de triolet `(3)` / `┌3┐` pour lire uniquement le numéro de temps 1..4.
  const cleaned = String(val).replace(/\(\s*3\s*\)|┌\s*3\s*┐|³/g, '').trim();
  const m = cleaned.match(/[1-4]/);
  return m ? Number(m[0]) : null;
}

export function isCellActive(c?: ScannedVocalStepCell | null): boolean {
  if (!c || c.tripletSlot === 'unused') return false;
  const s = (c.syllable || '').trim();
  if (s === '0' || s === '𝄽') return false;
  return Boolean(c.isTie || (c.pitchKey && String(c.pitchKey).trim()) || (c.durationSteps && c.durationSteps > 0) || (s && s !== '_'));
}

export function resolveEightBeatNumbers(beatNumbers?: Array<number | string | null>): number[] {
  const raw = Array.from({ length: 8 }, (_, i) => parseBeatDigit(beatNumbers?.[i]));
  const anchorIdx = raw.findIndex((v) => v !== null);
  if (anchorIdx < 0) return [1, 2, 3, 4, 1, 2, 3, 4];
  const anchorVal = raw[anchorIdx]!;
  return raw.map((explicit, c) => explicit ?? ((((anchorVal - 1) + (c - anchorIdx)) % 4 + 4) % 4 + 1));
}

export type CanonicalScannedPatternBlock = ScannedVocalPatternBlock & {
  anacrusisTotalSteps?: number;
  anacrusisBeatsCount?: number;
};

export function normalizeScannedBlockToCanonical(
  rawInputBlock: CanonicalScannedPatternBlock,
  timeSignature?: string
): CanonicalScannedPatternBlock {
  const block = decodeChantTab4EBlock(rawInputBlock, timeSignature) as CanonicalScannedPatternBlock;
  const hasFreeGrid = Array.isArray(block.beatNumbers) || Array.isArray(block.cells);
  if (!hasFreeGrid) {
    const hasAna = Array.isArray(block.anacrusisCells) && block.anacrusisCells.some(isCellActive);
    const hasTail = Array.isArray(block.tailCells) && block.tailCells.some(isCellActive);
    const maxAnaIdx = (block.anacrusisCells || []).reduce((m, c) => Math.max(m, c?.stepIndex ?? 0), 0);
    return {
      ...block,
      measuresCount: (block.measuresCount || 1) as 1 | 2 | 3 | 4,
      hasAnacrusis: hasAna,
      hasTailBeat: hasTail,
      anacrusisTotalSteps: block.anacrusisTotalSteps ?? (maxAnaIdx >= 8 ? 16 : 8),
      anacrusisBeatsCount: block.anacrusisBeatsCount ?? (hasAna ? 2 : 0),
    };
  }

  const rawBeats = Array.from({ length: 8 }, (_, i) => parseBeatDigit(block.beatNumbers?.[i]));
  const resolvedBeats = resolveEightBeatNumbers(block.beatNumbers);
  const srcCells = block.cells || block.mainCells || [];
  const tripletCols = collectTripletBeatIndicesFromCells(srcCells, block.tripletBeats, block.beatNumbers);
  const stepMap = expandCellsToStepMapWithTriplets(srcCells, 32, tripletCols);

  const beatHasActive = (b: number) => [0, 1, 2, 3].some((s) => isCellActive(stepMap.get(b * 4 + s)));
  const firstT1 = resolvedBeats.indexOf(1);
  const startB = firstT1 >= 0 ? firstT1 : 0;
  const noCells = srcCells.length === 0;

  const anacrusisCells: ScannedVocalStepCell[] = [];
  const activeAnaCols = Array.from({ length: startB }, (_, b) => b).filter(beatHasActive);
  const hasAnacrusis = startB > 0 && (activeAnaCols.length > 0 || Boolean(block.hasAnacrusis) || noCells);
  if (hasAnacrusis) {
    for (let b = 0; b < startB; b++) {
      const beatNum = resolvedBeats[b];
      for (let s = 0; s < 4; s++) {
        const cell = stepMap.get(b * 4 + s);
        if (cell) anacrusisCells.push({ ...cell, stepIndex: (beatNum - 1) * 4 + s });
      }
    }
  }
  const firstAnaBeatNum = activeAnaCols.length > 0 ? resolvedBeats[activeAnaCols[0]] : resolvedBeats[0];
  const anacrusisBeatsCount = hasAnacrusis ? Math.max(1, 5 - firstAnaBeatNum) : 0;

  let measuresCount: 1 | 2 | 3 | 4 = 1;
  let hasTailBeat = false;
  let tailBeatCol = -1;
  if (startB === 0) {
    const secondHalfHas234 = [5, 6, 7].some((b) => beatHasActive(b) || (rawBeats[b] !== null && rawBeats[b]! >= 2));
    const tailOn4 = !secondHalfHas234 && (beatHasActive(4) || Boolean(block.hasTailBeat) || (noCells && rawBeats[4] === 1));
    if (tailOn4) {
      measuresCount = 1;
      hasTailBeat = true;
      tailBeatCol = 4;
    } else if (secondHalfHas234 || [4, 5, 6, 7].some(beatHasActive)) {
      measuresCount = 2;
    }
  } else {
    const cand = startB + 4;
    const laterHas234 = cand < 8 && Array.from({ length: 8 - (cand + 1) }, (_, k) => cand + 1 + k).some(beatHasActive);
    if (cand < 8 && resolvedBeats[cand] === 1 && !laterHas234 && (beatHasActive(cand) || Boolean(block.hasTailBeat) || noCells)) {
      hasTailBeat = true;
      tailBeatCol = cand;
    }
  }

  const mainCells: ScannedVocalStepCell[] = [];
  const tailCells: ScannedVocalStepCell[] = [];
  for (let bOff = 0; bOff < measuresCount * 4 && startB + bOff < 8; bOff++) {
    for (let s = 0; s < 4; s++) {
      const cell = stepMap.get((startB + bOff) * 4 + s);
      if (cell) mainCells.push({ ...cell, stepIndex: bOff * 4 + s });
    }
  }
  if (hasTailBeat && tailBeatCol >= 0) {
    for (let s = 0; s < 4; s++) {
      const cell = stepMap.get(tailBeatCol * 4 + s);
      if (cell) tailCells.push({ ...cell, stepIndex: s });
    }
  }
  return {
    ...block,
    beatNumbers: undefined,
    cells: undefined,
    beats: undefined,
    tripletBeats: undefined,
    subdivisionLine: undefined,
    notesLine: undefined,
    syllablesLine: undefined,
    measuresCount,
    hasAnacrusis,
    hasTailBeat,
    anacrusisCells,
    mainCells,
    tailCells,
    anacrusisTotalSteps: 16,
    anacrusisBeatsCount,
  };
}

export function mergeMultiLineScannedBlocks(
  blocks: ScannedVocalPatternBlock[],
  timeSignature?: string
): CanonicalScannedPatternBlock[] {
  const mergedMap = new Map<string, CanonicalScannedPatternBlock>();
  for (const rawBlock of blocks) {
    const norm = normalizeScannedBlockToCanonical(rawBlock, timeSignature);
    const key = (norm.code || 'P1').trim().toUpperCase();
    if (!mergedMap.has(key)) {
      mergedMap.set(key, { ...norm, code: key });
    } else {
      const prev = mergedMap.get(key)!;
      const offsetSteps = (prev.measuresCount || 1) * 16;
      prev.mainCells = [...(prev.mainCells || []), ...(norm.mainCells || []).map((c) => ({ ...c, stepIndex: c.stepIndex + offsetSteps }))];
      prev.measuresCount = Math.min(4, (prev.measuresCount || 1) + (norm.measuresCount || 1)) as 1 | 2 | 3 | 4;
      if (norm.hasTailBeat) {
        prev.hasTailBeat = true;
        prev.tailCells = norm.tailCells;
      }
    }
  }
  return Array.from(mergedMap.values());
}
