/**
 * vocalTab4EDecoder.ts
 * Décodage optique pur de la Feuille 5 ([CODE: CHANT-TAB-4E]) via vocalDurationWeldParser :
 * - durées soudées inter-temps par `/` (ex: `4/4`, `1/1`, `4/3`),
 * - silences `0`, notes (`C4`, `Bb3`, `F#`, `Do`), mélismes `_`,
 * - détection exacte des triolets (`isTriplet`, `(3)`, `┌3┐` ou somme du temps === 3 en mesure binaire)
 *   produisant `tripletSlot: 1 | 2 | 3 | 'unused'` sur les 4 entrées canoniques du temps.
 */
import type { ScannedTab4EBeat, ScannedVocalPatternBlock, ScannedVocalStepCell } from '../../types/vocalPaperWorkshop.types';
import { parseWeldedDurationTokens } from '../vocalDurationWeldParser';
import { isBinaryTimeSignature, isTripletBeatMarkerText } from './vocalPaperTripletHelper';

const SOLFEGE_MAP: Record<string, string> = {
  DO: 'C', 'DÓ': 'C', RE: 'D', 'RÉ': 'D', MI: 'E', FA: 'F', 'FÁ': 'F', SOL: 'G', LA: 'A', 'LÁ': 'A', SI: 'B',
};

interface ParsedPitch { pitchKey: string; octaveShift: number; }
interface RawBeatSeg { dur: number; isRest: boolean; isContinuation: boolean; pitch: ParsedPitch | null; rawSyl: string; samePitchHold: boolean; mustEndBeat: boolean; }
interface DecodedBeatGroup { beatNumber?: number | string | null; explicitTriplet: boolean; segs: RawBeatSeg[]; }

function parseTab4EPitchToken(raw?: string): ParsedPitch | null {
  const clean = String(raw || '').trim().replace(/\u266F/g, '#').replace(/\u266D/g, 'b');
  if (!clean || clean === '0' || clean === '𝄽' || clean === '-' || clean === '—') return null;
  const m = clean.match(/^(Do|Dó|Re|Ré|Mi|Fa|Fá|Sol|La|Lá|Si|[A-Ga-g])([#b])?(-?\d)?$/i);
  if (!m) return null;
  const base = SOLFEGE_MAP[m[1].toUpperCase()] || m[1].toUpperCase();
  const acc = m[2] ? (m[2] === 'b' ? 'B' : '#') : '';
  const pitchKey = `${base}${acc}`;
  const explicitOct = m[3] !== undefined ? parseInt(m[3], 10) : 4;
  // Dans vocalPaperToProjectConverter, baseA3Midi = 57 : A, A#, Bb, B à octaveShift=0 sont en octave 3 (mais Ab = G#4).
  const isLowAtoB = (base === 'A' && acc !== 'B') || base === 'B';
  return { pitchKey, octaveShift: isLowAtoB ? explicitOct - 3 : explicitOct - 4 };
}

function buildBeatSegmentsFromTokens(
  subdivStr: string,
  noteTokens: string[],
  sylTokens: string[],
  state: { lastPitch: ParsedPitch | null; hasAnyPitch: boolean }
): RawBeatSeg[] {
  const durEvents = parseWeldedDurationTokens(subdivStr.replace(/\+/g, ' '), false);
  const segs: RawBeatSeg[] = [];
  for (let i = 0; i < durEvents.length; i++) {
    const ev = durEvents[i];
    const rawNote = noteTokens[i] ?? '';
    const rawSyl = sylTokens[i] ?? '';
    const isRest = rawNote === '0' || rawNote === '𝄽' || rawSyl === '0' || rawSyl === '𝄽';
    let effPitch: ParsedPitch | null = null;
    let samePitchHold = false;
    if (!isRest) {
      const parsed = parseTab4EPitchToken(rawNote);
      if (parsed) { state.lastPitch = parsed; state.hasAnyPitch = true; }
      effPitch = parsed || state.lastPitch;
      samePitchHold = Boolean((rawSyl === '_' || rawSyl === '───') && !parsed);
    }
    ev.parts.forEach((partDur, pIdx) => {
      segs.push({
        dur: Math.max(1, Math.round(partDur)),
        isRest,
        isContinuation: pIdx > 0,
        pitch: effPitch,
        rawSyl: pIdx === 0 ? rawSyl : '───',
        samePitchHold: pIdx > 0 || samePitchHold,
        mustEndBeat: pIdx < ev.parts.length - 1,
      });
    });
  }
  return segs;
}

function resolveBeatGroupsFromExplicitBeats(
  beats: ScannedTab4EBeat[],
  explicitTripletSet: Set<number>,
  state: { lastPitch: ParsedPitch | null; hasAnyPitch: boolean }
): DecodedBeatGroup[] {
  const groups: DecodedBeatGroup[] = [];
  let carry: RawBeatSeg[] = [];

  for (let b = 0; b < beats.length && b < 8; b++) {
    const bt = beats[b] || {};
    const subStr = Array.isArray(bt.subdivisions) ? bt.subdivisions.map(String).join(' ') : String(bt.subdivisions || '');
    const noteToks = Array.isArray(bt.notes) ? bt.notes.map(String) : [];
    const sylToks = Array.isArray(bt.syllables) ? bt.syllables.map(String) : [];
    const rawSegs = buildBeatSegmentsFromTokens(subStr, noteToks, sylToks, state);
    const beatSegs: RawBeatSeg[] = [...carry];
    carry = [];
    let overflowed = false;
    for (const seg of rawSegs) {
      if (overflowed) carry.push(seg);
      else { beatSegs.push(seg); if (seg.mustEndBeat) overflowed = true; }
    }
    groups.push({
      beatNumber: bt.beatNumber,
      explicitTriplet: Boolean(bt.isTriplet) || isTripletBeatMarkerText(bt.beatNumber) || explicitTripletSet.has(b),
      segs: beatSegs,
    });
  }
  if (carry.length > 0 && groups.length < 8) {
    groups.push({ beatNumber: null, explicitTriplet: explicitTripletSet.has(groups.length), segs: carry });
  }
  return groups;
}

function canHitExactBeatSum(segs: RawBeatSeg[], startIdx: number, target: number): boolean {
  let acc = 0;
  for (let i = startIdx; i < segs.length; i++) {
    acc += segs[i].dur;
    if (acc === target) return true;
    if (acc > target || segs[i].mustEndBeat) return false;
  }
  return false;
}

function packFlatSegmentsIntoBeats(
  segs: RawBeatSeg[],
  block: ScannedVocalPatternBlock,
  explicitTripletSet: Set<number>,
  isBinaryMeter: boolean
): DecodedBeatGroup[] {
  const groups: DecodedBeatGroup[] = [];
  let cursor = 0;

  while (cursor < segs.length && groups.length < 8) {
    const bIdx = groups.length;
    const explicitTriplet = explicitTripletSet.has(bIdx) || isTripletBeatMarkerText(block.beatNumbers?.[bIdx]);
    const can4 = !explicitTriplet && canHitExactBeatSum(segs, cursor, 4);
    const can3 = canHitExactBeatSum(segs, cursor, 3);
    const capacity = explicitTriplet || (isBinaryMeter && !can4 && can3) ? 3 : 4;

    const beatSegs: RawBeatSeg[] = [];
    let acc = 0;
    while (cursor < segs.length) {
      const seg = segs[cursor];
      if (beatSegs.length > 0 && seg.isContinuation) break;
      if (beatSegs.length > 0 && acc + seg.dur > capacity) break;
      beatSegs.push(seg);
      acc += seg.dur;
      cursor++;
      if (seg.mustEndBeat || acc >= capacity) break;
    }
    groups.push({ beatNumber: block.beatNumbers?.[bIdx] ?? null, explicitTriplet, segs: beatSegs });
  }
  return groups;
}

export function decodeChantTab4EBlock(block: ScannedVocalPatternBlock, timeSignature?: string): ScannedVocalPatternBlock {
  const hasBeatsArr = Array.isArray(block.beats) && block.beats.length > 0;
  const isTab4E = block.sheetCode === 'CHANT-TAB-4E' || hasBeatsArr || Boolean(block.subdivisionLine || block.notesLine || block.syllablesLine);
  if (!isTab4E) return block;
  if (!hasBeatsArr && Array.isArray(block.cells) && block.cells.length > 0 && !block.subdivisionLine) return block;

  const isBinaryMeter = isBinaryTimeSignature(timeSignature || block.timeSignature);
  const explicitTripletSet = new Set<number>(Array.isArray(block.tripletBeats) ? block.tripletBeats : []);
  (block.beatNumbers || []).forEach((v, idx) => { if (isTripletBeatMarkerText(v)) explicitTripletSet.add(idx); });
  const pitchState = { lastPitch: null as ParsedPitch | null, hasAnyPitch: false };

  let groups: DecodedBeatGroup[] = [];
  if (hasBeatsArr) {
    groups = resolveBeatGroupsFromExplicitBeats(block.beats!, explicitTripletSet, pitchState);
  } else if (String(block.subdivisionLine || '').includes('|')) {
    const subParts = String(block.subdivisionLine || '').split('|');
    const hasNotePipes = String(block.notesLine || '').includes('|');
    const hasSylPipes = String(block.syllablesLine || '').includes('|');
    const flatNotes = String(block.notesLine || '').trim().split(/\s+/).filter(Boolean);
    const flatSyls = String(block.syllablesLine || '').trim().split(/\s+/).filter(Boolean);
    const noteParts = hasNotePipes ? String(block.notesLine || '').split('|') : [];
    const sylParts = hasSylPipes ? String(block.syllablesLine || '').split('|') : [];
    let flatNoteIdx = 0;
    let flatSylIdx = 0;
    const synthBeats: ScannedTab4EBeat[] = subParts.map((part, idx) => {
      const evCount = parseWeldedDurationTokens(part.replace(/\+/g, ' '), false).length;
      const notes = hasNotePipes ? String(noteParts[idx] || '').trim().split(/\s+/).filter(Boolean) : flatNotes.slice(flatNoteIdx, flatNoteIdx + evCount);
      const syllables = hasSylPipes ? String(sylParts[idx] || '').trim().split(/\s+/).filter(Boolean) : flatSyls.slice(flatSylIdx, flatSylIdx + evCount);
      flatNoteIdx += evCount;
      flatSylIdx += evCount;
      return { beatNumber: block.beatNumbers?.[idx] ?? null, isTriplet: explicitTripletSet.has(idx), subdivisions: [part.trim()], notes, syllables };
    });
    groups = resolveBeatGroupsFromExplicitBeats(synthBeats, explicitTripletSet, pitchState);
  } else {
    const noteTokens = String(block.notesLine || '').trim().split(/\s+/).filter(Boolean);
    const sylTokens = String(block.syllablesLine || '').trim().split(/\s+/).filter(Boolean);
    const flatSegs = buildBeatSegmentsFromTokens(String(block.subdivisionLine || ''), noteTokens, sylTokens, pitchState);
    if (flatSegs.length === 0) return block;
    groups = packFlatSegmentsIntoBeats(flatSegs, block, explicitTripletSet, isBinaryMeter);
  }

  const cells: ScannedVocalStepCell[] = [];
  const detectedTripletBeats: number[] = [];

  groups.forEach((grp, bIdx) => {
    const baseIdx = bIdx * 4;
    const sumSubdiv = grp.segs.reduce((acc, s) => acc + s.dur, 0);
    const isTriplet = grp.explicitTriplet || (isBinaryMeter && sumSubdiv === 3);
    const maxSlots = isTriplet ? 3 : 4;
    if (isTriplet) detectedTripletBeats.push(bIdx);

    let slotCursor = 0;
    for (const seg of grp.segs) {
      for (let k = 0; k < seg.dur && slotCursor < maxSlots; k++) {
        const stepIndex = baseIdx + slotCursor;
        const tMeta = isTriplet ? { isTriplet: true, tripletSlot: (slotCursor + 1) as 1 | 2 | 3 } : {};
        if (seg.isRest) {
          if (isTriplet) cells.push({ stepIndex, durationSteps: 0, syllable: '', isTie: false, ...tMeta });
        } else {
          const isTieStep = k > 0 || seg.isContinuation || seg.samePitchHold;
          cells.push({
            stepIndex,
            durationSteps: 1,
            syllable: isTieStep ? '───' : (seg.rawSyl || (seg.pitch ? 'LA' : '')),
            pitchKey: isTieStep ? undefined : seg.pitch?.pitchKey,
            octaveShift: isTieStep ? 0 : (seg.pitch?.octaveShift ?? 0),
            isTie: isTieStep,
            ...tMeta,
          });
        }
        slotCursor++;
      }
    }
    if (isTriplet) {
      while (slotCursor < 3) {
        cells.push({ stepIndex: baseIdx + slotCursor, durationSteps: 0, syllable: '', isTie: false, isTriplet: true, tripletSlot: (slotCursor + 1) as 1 | 2 | 3 });
        slotCursor++;
      }
      cells.push({ stepIndex: baseIdx + 3, durationSteps: 0, syllable: '', isTie: false, isTriplet: true, tripletSlot: 'unused' });
    }
  });

  const derivedBeatNumbers = block.beatNumbers || (hasBeatsArr
    ? Array.from({ length: 8 }, (_, i) => groups[i]?.beatNumber ?? null)
    : [1, 2, 3, 4, 1, 2, 3, 4]);

  return {
    ...block,
    rhythmOnlyMode: !pitchState.hasAnyPitch && Boolean(block.rhythmOnlyMode),
    beatNumbers: derivedBeatNumbers,
    tripletBeats: Array.from(new Set([...(block.tripletBeats || []), ...detectedTripletBeats])),
    cells,
  };
}
