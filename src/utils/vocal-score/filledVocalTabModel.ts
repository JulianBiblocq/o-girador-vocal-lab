/**
 * filledVocalTabModel.ts
 * Modèle pur de la Tablature de Chant à 4 étages :
 * - détection des temps en triolet (`tripletSlot: 1 | 2 | 3 | 'unused'`),
 * - exclusion systématique du 4e pas technique `'unused'`,
 * - géométrie LCM(3, 4) = 12 unités par temps (3 unités/double-croche binaire, 4 unités/tiers de triolet),
 * - calcul des durées soudées `/` inter-temps (base 4 binaire, base 3 triolet).
 */
import type { ScoreStepLike } from './stepsToTwoStaffMeasures';
import { formatTabPitchToken, type TabPitchNotation } from './scoreTheoryHelper';

export const GRID_UNITS_PER_BEAT = 12;

export interface TabEventCell {
  beatIndex: number;
  startUnit: number;
  spanUnits: number;
  isTripletStart: boolean;
  subdivCode: string;
  noteCode: string;
  syllableCode: string;
}

export interface MeasureTabModel {
  beatsCount: number;
  beatIsTriplet: boolean[];
  events: TabEventCell[];
}

interface LogicalTabSlot {
  beatIdx: number;
  isTriplet: boolean;
  unitStart: number;
  unitWidth: 3 | 4;
  step: ScoreStepLike;
}

/**
 * Détecte si un temps de 4 entrées canoniques porte un triolet (`tripletSlot: 1 | 2 | 3 | 'unused'`).
 */
export function isMeasureBeatTriplet(steps: ScoreStepLike[], beatIdx: number): boolean {
  const start = beatIdx * 4;
  for (let k = 0; k < 4; k++) {
    const slot = steps[start + k]?.tripletSlot;
    if (slot === 1 || slot === 2 || slot === 3 || slot === 'unused') {
      return true;
    }
  }
  return false;
}

/**
 * Indique si un pas vocal est sonnant et doit produire une attaque ou une tenue dans la tablature.
 */
export function isTabStepSoundingActive(step?: ScoreStepLike): boolean {
  if (!step || step.tripletSlot === 'unused') return false;
  return Boolean(step.active && step.syllable !== '0' && step.syllable !== '𝄽');
}

function isStepIsoTie(step?: ScoreStepLike): boolean {
  if (!isTabStepSoundingActive(step)) return false;
  const rawSyl = String(step?.syllable || '').trim();
  if (step?.isMelisma || rawSyl === '_') return false;
  return Boolean(step?.isTie || step?.note === '───');
}

function buildLogicalMeasureSlots(steps: ScoreStepLike[], beatsCount: number): {
  beatIsTriplet: boolean[];
  slots: LogicalTabSlot[];
} {
  const total = Math.max(4, beatsCount * 4);
  const norm = Array.from(
    { length: total },
    (_, i) => steps[i] || { stepIndex: i, active: false, midiNumber: 0 }
  );
  const beatIsTriplet: boolean[] = [];
  const slots: LogicalTabSlot[] = [];

  for (let b = 0; b < beatsCount; b++) {
    const beatSlice = norm.slice(b * 4, b * 4 + 4);
    const triplet = isMeasureBeatTriplet(norm, b);
    beatIsTriplet.push(triplet);

    if (triplet) {
      // Seuls les 3 tiers (tripletSlot 1, 2, 3) sont émis ; le 4e pas technique 'unused' est filtré.
      for (let k = 0; k < 3; k++) {
        const slotNum = (k + 1) as 1 | 2 | 3;
        const found = beatSlice.find((s) => s.tripletSlot === slotNum);
        const fallback = beatSlice[k]?.tripletSlot !== 'unused' ? beatSlice[k] : undefined;
        const step = found || fallback || {
          stepIndex: b * 4 + k,
          active: false,
          midiNumber: 0,
          tripletSlot: slotNum,
        };
        slots.push({
          beatIdx: b,
          isTriplet: true,
          unitStart: b * GRID_UNITS_PER_BEAT + k * 4,
          unitWidth: 4,
          step,
        });
      }
    } else {
      for (let k = 0; k < 4; k++) {
        slots.push({
          beatIdx: b,
          isTriplet: false,
          unitStart: b * GRID_UNITS_PER_BEAT + k * 3,
          unitWidth: 3,
          step: beatSlice[k],
        });
      }
    }
  }
  return { beatIsTriplet, slots };
}

function buildWeldedSubdivLabelFromSlots(slice: LogicalTabSlot[]): string {
  const countsByBeat: number[] = [];
  let prevBeat = -1;
  for (const slot of slice) {
    if (slot.beatIdx !== prevBeat) {
      countsByBeat.push(1);
      prevBeat = slot.beatIdx;
    } else {
      countsByBeat[countsByBeat.length - 1]++;
    }
  }
  return countsByBeat.join('/');
}

/**
 * Extrait le modèle tabulaire 4 étages d'une mesure (temps binaires base 4 & triolets base 3).
 */
export function extractMeasureTabModel(
  steps: ScoreStepLike[],
  beatsCount: number,
  rootPc: number,
  notation: TabPitchNotation,
  lang: 'fr' | 'br',
  rhythmOnly = false
): MeasureTabModel {
  const { beatIsTriplet, slots } = buildLogicalMeasureSlots(steps, beatsCount);
  const events: TabEventCell[] = [];
  let i = 0;

  while (i < slots.length) {
    const head = slots[i];
    if (!isTabStepSoundingActive(head.step)) {
      let end = i + 1;
      while (
        end < slots.length &&
        slots[end].beatIdx === head.beatIdx &&
        !isTabStepSoundingActive(slots[end].step)
      ) {
        end++;
      }
      const slice = slots.slice(i, end);
      const spanUnits = slice.reduce((acc, s) => acc + s.unitWidth, 0);
      events.push({
        beatIndex: head.beatIdx,
        startUnit: head.unitStart,
        spanUnits,
        isTripletStart: head.isTriplet,
        subdivCode: String(slice.length),
        noteCode: '0',
        syllableCode: '0',
      });
      i = end;
      continue;
    }

    let end = i + 1;
    while (end < slots.length && isStepIsoTie(slots[end].step)) {
      end++;
    }
    const slice = slots.slice(i, end);
    const spanUnits = slice.reduce((acc, s) => acc + s.unitWidth, 0);
    const rawSyl = String(head.step.syllable || '').trim().replace(/───/g, '');
    const isMel = Boolean(head.step.isMelisma || rawSyl === '_');
    const isIncomingTie = Boolean(head.step.isTie || head.step.note === '───');
    events.push({
      beatIndex: head.beatIdx,
      startUnit: head.unitStart,
      spanUnits,
      isTripletStart: head.isTriplet,
      subdivCode: buildWeldedSubdivLabelFromSlots(slice),
      noteCode: rhythmOnly ? '—' : formatTabPitchToken(head.step.midiNumber || 60, rootPc, notation, lang),
      syllableCode: isMel || isIncomingTie ? '_' : (rawSyl || '•'),
    });
    i = end;
  }

  return { beatsCount, beatIsTriplet, events };
}
