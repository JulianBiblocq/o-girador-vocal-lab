/**
 * vocalPaperTripletHelper.ts
 * Détection et normalisation canonique des temps en triolet (`tripletSlot: 1 | 2 | 3 | 'unused'`)
 * pour les feuilles CHANT-TAB-4E, CHANT-NOTES et CHANT-RYTHME de l'Atelier Papier du Chant.
 */
import type { ScannedVocalStepCell } from '../../types/vocalPaperWorkshop.types';

const TRIPLET_MARKER_RE = /\(\s*3\s*\)|┌\s*3\s*┐|³|\btriolet\b|\btercina\b/i;

/**
 * Détecte un marqueur manuscrit de triolet dans un en-tête de temps (`(3)`, `┌3┐`, `³`).
 */
export function isTripletBeatMarkerText(val: unknown): boolean {
  if (val === null || val === undefined) return false;
  return TRIPLET_MARKER_RE.test(String(val));
}

/**
 * Indique si la signature rythmique est binaire (4/4, 2/4, 3/4...) par opposition aux mesures ternaires (6/8, 12/8).
 */
export function isBinaryTimeSignature(sig?: string): boolean {
  const [numStr, denStr] = String(sig || '4/4').trim().split('/');
  const num = parseInt(numStr, 10) || 4;
  const den = parseInt(denStr, 10) || 4;
  return !(den === 8 && num >= 6 && num % 3 === 0);
}

/**
 * Collecte les indices de temps (0-based) portant un triolet sur une liste de cellules scannées.
 */
export function collectTripletBeatIndicesFromCells(
  cells: ScannedVocalStepCell[] = [],
  explicitBeats?: number[],
  beatNumbers?: Array<number | string | null>
): Set<number> {
  const set = new Set<number>();
  if (Array.isArray(explicitBeats)) {
    for (const b of explicitBeats) {
      if (Number.isInteger(b) && b >= 0) set.add(b);
    }
  }
  if (Array.isArray(beatNumbers)) {
    beatNumbers.forEach((raw, col) => {
      if (isTripletBeatMarkerText(raw)) set.add(col);
    });
  }
  for (const c of cells) {
    if (!c || typeof c.stepIndex !== 'number' || c.stepIndex < 0) continue;
    if (c.isTriplet || c.tripletSlot !== undefined) {
      set.add(Math.floor(c.stepIndex / 4));
    }
  }
  return set;
}

function remapRawSubOffsetsToTripletSlots(subs: number[]): number[] {
  if (subs.length >= 3) return subs.map((_, idx) => Math.min(2, idx));
  if (subs.length === 2) {
    const [a, b] = subs;
    if (a === 0 && b === 3) return [0, 2];
    if (a >= 1 && b === 3) return [1, 2];
    return [Math.min(2, a), Math.min(2, b)];
  }
  if (subs.length === 1) {
    return [subs[0] >= 3 ? 2 : subs[0]];
  }
  return [];
}

/**
 * Aligne les cellules sur leurs pas canoniques (`0..totalSteps-1`) en garantissant pour tout temps triolet
 * un placement strict sur les 3 tiers (`tripletSlot: 1 | 2 | 3`) et un 4e pas `'unused'` masqué.
 */
export function expandCellsToStepMapWithTriplets(
  cells: ScannedVocalStepCell[] = [],
  totalSteps: number,
  tripletBeats: Set<number>
): Map<number, ScannedVocalStepCell> {
  const normalizedCells: ScannedVocalStepCell[] = [];
  const byTripletBeat = new Map<number, ScannedVocalStepCell[]>();

  for (const raw of cells) {
    if (!raw || typeof raw.stepIndex !== 'number' || raw.stepIndex < 0 || raw.stepIndex >= totalSteps) continue;
    const beatIdx = Math.floor(raw.stepIndex / 4);
    if (!tripletBeats.has(beatIdx)) {
      normalizedCells.push({ ...raw });
      continue;
    }
    if (raw.tripletSlot === 'unused') continue;
    const list = byTripletBeat.get(beatIdx) || [];
    list.push({ ...raw });
    byTripletBeat.set(beatIdx, list);
  }

  for (const [beatIdx, beatCells] of byTripletBeat.entries()) {
    const base = beatIdx * 4;
    const hasExplicitSlot = beatCells.some((c) => c.tripletSlot === 1 || c.tripletSlot === 2 || c.tripletSlot === 3);
    if (hasExplicitSlot) {
      for (const c of beatCells) {
        const sub = c.tripletSlot === 1 ? 0 : c.tripletSlot === 2 ? 1 : c.tripletSlot === 3 ? 2 : Math.min(2, c.stepIndex - base);
        normalizedCells.push({
          ...c,
          stepIndex: base + sub,
          isTriplet: true,
          tripletSlot: (sub + 1) as 1 | 2 | 3,
        });
      }
      continue;
    }

    const sorted = [...beatCells].sort((a, b) => a.stepIndex - b.stepIndex);
    const hasSub3 = sorted.some((c) => c.stepIndex - base >= 3);
    const mappedSubs = hasSub3
      ? remapRawSubOffsetsToTripletSlots(sorted.map((c) => Math.max(0, Math.min(3, c.stepIndex - base))))
      : sorted.map((c) => Math.max(0, Math.min(2, c.stepIndex - base)));

    sorted.forEach((c, idx) => {
      const sub = mappedSubs[idx] ?? Math.min(2, idx);
      normalizedCells.push({
        ...c,
        stepIndex: base + sub,
        isTriplet: true,
        tripletSlot: (sub + 1) as 1 | 2 | 3,
      });
    });
  }

  const stepMap = new Map<number, ScannedVocalStepCell>();
  for (const c of normalizedCells) {
    stepMap.set(c.stepIndex, c);
  }

  // Expansion des durées > 1 en sautant systématiquement le 4e slot technique `'unused'` des temps triolets.
  for (const c of normalizedCells) {
    const dur = Math.round(Number(c.durationSteps || 1));
    if (dur <= 1) continue;
    let remaining = dur - 1;
    let cursor = c.stepIndex + 1;
    while (remaining > 0 && cursor < totalSteps) {
      const curBeat = Math.floor(cursor / 4);
      const curSub = cursor % 4;
      if (tripletBeats.has(curBeat) && curSub === 3) {
        cursor++;
        continue;
      }
      if (!stepMap.has(cursor)) {
        const inTriplet = tripletBeats.has(curBeat);
        stepMap.set(cursor, {
          stepIndex: cursor,
          durationSteps: 1,
          isTie: true,
          syllable: '───',
          ...(inTriplet ? { isTriplet: true, tripletSlot: (curSub + 1) as 1 | 2 | 3 } : {}),
        });
      }
      remaining--;
      cursor++;
    }
  }

  // Complète chaque temps triolet avec ses 3 tiers explicites et son 4e pas technique `'unused'`.
  for (const beatIdx of tripletBeats) {
    const base = beatIdx * 4;
    if (base + 3 >= totalSteps) continue;
    for (let k = 0; k < 3; k++) {
      const idx = base + k;
      const existing = stepMap.get(idx);
      const slot = (k + 1) as 1 | 2 | 3;
      if (existing) {
        stepMap.set(idx, { ...existing, isTriplet: true, tripletSlot: slot });
      } else {
        stepMap.set(idx, {
          stepIndex: idx,
          durationSteps: 0,
          syllable: '',
          isTie: false,
          isTriplet: true,
          tripletSlot: slot,
        });
      }
    }
    stepMap.set(base + 3, {
      stepIndex: base + 3,
      durationSteps: 0,
      syllable: '',
      isTie: false,
      isTriplet: true,
      tripletSlot: 'unused',
    });
  }

  return stepMap;
}
