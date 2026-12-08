/**
 * beatRhythmHelpers.ts
 * Logique pure de cellule rythmique par temps : presets Maracatu, mini-pavés 1-clic et lecture de figure (< 120 lignes).
 */
import type { VocalStepData } from '../../types/vocalPack.types';
import { isBeatTriplet, applySmartTripletToBeat, findLastTiedStepIndex } from '../../utils/tripletBeatHelper';
import { midiToNoteName } from '../../utils/noteUtils';
import { DEFAULT_ACTIVE_STEP_VELOCITY, sanitizeVocalStepsInvariants } from '../../utils/vocalStepInvariants';

export interface BeatRhythmPreset { id: string; label: string; subdivs: number[]; titleFr: string; titleBr: string; }
export type SubdivVisualState = 'attack' | 'tie' | 'rest';
export interface BeatCellAnalysis {
  isSilent: boolean; isTriplet: boolean; pads: SubdivVisualState[]; badgeLabel: string; matchedPresetId: string | null;
}

export const MARACATU_BEAT_PRESETS: BeatRhythmPreset[] = [
  { id: '1---', label: '1───', subdivs: [0], titleFr: 'Temps plein tenu (Noire)', titleBr: 'Tempo inteiro sustentado (Semínima)' },
  { id: '1-3', label: '1 - 3', subdivs: [0, 2], titleFr: 'Temps + Contretemps (2 croches)', titleBr: 'Tempo + Contratempo (2 colcheias)' },
  { id: '2-4', label: '2 - 4', subdivs: [1, 3], titleFr: 'Syncopes Maracatu (2e et 4e doubles)', titleBr: 'Síncopes Maracatu (2ª e 4ª semicolcheias)' },
  { id: '1-2-4', label: '1 - 2 - 4', subdivs: [0, 1, 3], titleFr: 'Figure Maracatu 3 coups (1 - 2 - 4)', titleBr: 'Figura Maracatu 3 toques (1 - 2 - 4)' },
  { id: '_2-3-4', label: '_ 2 - 3 - 4', subdivs: [1, 2, 3], titleFr: 'Soupir sur le temps + 3 doubles (_ 2 - 3 - 4)', titleBr: 'Pausa na cabeça + 3 semicolcheias (_ 2 - 3 - 4)' },
  { id: '1-2-3-4', label: '1 - 2 - 3 - 4', subdivs: [0, 1, 2, 3], titleFr: '4 doubles-croches (1 - 2 - 3 - 4)', titleBr: '4 semicolcheias (1 - 2 - 3 - 4)' },
];

export function clearBeatToSilence(allSteps: VocalStepData[], beatIndex: number, resPerBeat = 4): VocalStepData[] {
  const bStart = beatIndex * resPerBeat, bEnd = Math.min(allSteps.length, bStart + resPerBeat);
  if (bStart < 0 || bStart >= allSteps.length) return allSteps;
  const next = allSteps.map((s) => ({ ...s }));
  const hadLocalRoot = allSteps.slice(bStart, bEnd).some((s) => s.active && !s.isTie && s.note !== '───');
  for (let i = bStart; i < bEnd; i++) {
    next[i] = { ...next[i], tripletSlot: undefined, active: false, isTie: false, midiNumber: 0, note: 'C4', syllable: '', velocity: 0, isUncertain: false, alternativeNote: undefined, doubtReason: undefined };
  }
  if (hadLocalRoot) {
    for (let k = bEnd; k < next.length && next[k].active && (next[k].isTie || next[k].note === '───'); k++) {
      next[k] = { ...next[k], active: false, isTie: false, midiNumber: 0, note: 'C4', syllable: '', velocity: 0, isUncertain: false, alternativeNote: undefined, doubtReason: undefined };
    }
  }
  return sanitizeVocalStepsInvariants(next);
}

export function applyBeatRhythmPreset(allSteps: VocalStepData[], beatIndex: number, presetSubdivsOrId: number[] | string, resPerBeat = 4): VocalStepData[] {
  const bStart = beatIndex * resPerBeat, bEnd = Math.min(allSteps.length, bStart + resPerBeat);
  if (presetSubdivsOrId === 'silence') return clearBeatToSilence(allSteps, beatIndex, resPerBeat);
  if (typeof presetSubdivsOrId === 'string' && (presetSubdivsOrId === '3' || presetSubdivsOrId === 'triplet' || presetSubdivsOrId.startsWith('³') || presetSubdivsOrId.startsWith('3:'))) {
    return applySmartTripletToBeat(allSteps, bStart);
  }
  const normKey = typeof presetSubdivsOrId === 'string' ? presetSubdivsOrId.replace(/\s+/g, '') : '';
  const found = typeof presetSubdivsOrId === 'string' ? MARACATU_BEAT_PRESETS.find((p) => p.id === normKey || p.label.replace(/\s+/g, '') === normKey) : undefined;
  const presetSubdivs = typeof presetSubdivsOrId === 'string' ? (found ? found.subdivs : [0]) : presetSubdivsOrId;
  if (bStart < 0 || bStart >= allSteps.length || presetSubdivs.length === 0) return allSteps;

  const next = allSteps.map((s) => ({ ...s })), syls: string[] = [], midis: number[] = [];
  let fallbackMidi = allSteps.find((s) => s.active && (s.midiNumber ?? 0) > 0)?.midiNumber ?? 60;
  for (let i = bStart; i < bEnd; i++) {
    const st = allSteps[i], stMidi = st.midiNumber ?? 0;
    if (st.active && stMidi > 0) fallbackMidi = stMidi;
    if (st.active && st.note !== '───' && st.tripletSlot !== 'unused') {
      if (st.syllable?.trim()) syls.push(st.syllable.trim());
      if (stMidi > 0) midis.push(stMidi);
    }
  }
  const targetCount = presetSubdivs.length, assignedSyls: string[] = new Array(targetCount).fill('');
  if (syls.length <= targetCount) { for (let k = 0; k < syls.length; k++) assignedSyls[k] = syls[k]; }
  else { for (let k = 0; k < targetCount - 1; k++) assignedSyls[k] = syls[k]; assignedSyls[targetCount - 1] = syls.slice(targetCount - 1).join(''); }

  const onsetSet = new Map<number, number>(presetSubdivs.map((sub, idx) => [sub, idx]));
  let curMidi = midis[0] || fallbackMidi, seenFirstOnset = false;
  for (let s = 0; s < bEnd - bStart; s++) {
    const idx = bStart + s, base = next[idx];
    const baseVel = typeof base.velocity === 'number' && Number.isFinite(base.velocity) && base.velocity > 0 ? base.velocity : DEFAULT_ACTIVE_STEP_VELOCITY;
    if (onsetSet.has(s)) {
      const k = onsetSet.get(s)!; curMidi = midis[Math.min(k, Math.max(0, midis.length - 1))] || fallbackMidi; seenFirstOnset = true;
      const keepDoubt = Boolean(base.active && !base.isTie && base.isUncertain);
      next[idx] = {
        ...base, tripletSlot: undefined, active: true, isTie: false, midiNumber: curMidi, note: midiToNoteName(curMidi),
        syllable: assignedSyls[k] || '', velocity: baseVel,
        isUncertain: keepDoubt,
        alternativeNote: keepDoubt ? base.alternativeNote : undefined,
        doubtReason: keepDoubt ? base.doubtReason : undefined,
      };
    } else if (seenFirstOnset) {
      const tieVel = typeof base.velocity === 'number' && Number.isFinite(base.velocity) && base.velocity > 0 ? base.velocity : 90;
      next[idx] = { ...base, tripletSlot: undefined, active: true, isTie: true, midiNumber: curMidi, note: '───', syllable: '', velocity: tieVel, isUncertain: false, alternativeNote: undefined, doubtReason: undefined };
    } else {
      next[idx] = { ...base, tripletSlot: undefined, active: false, isTie: false, midiNumber: 0, note: 'C4', syllable: '', velocity: 0, isUncertain: false, alternativeNote: undefined, doubtReason: undefined };
    }
  }
  return sanitizeVocalStepsInvariants(next);
}

export function toggleBeatSubdivision(allSteps: VocalStepData[], beatIndex: number, subIndex: number, resPerBeat = 4): VocalStepData[] {
  const bStart = beatIndex * resPerBeat, triplet = isBeatTriplet(allSteps, bStart), idx = bStart + subIndex;
  if (idx < 0 || idx >= allSteps.length || (triplet && subIndex >= 3)) return allSteps;
  const next = allSteps.map((s) => ({ ...s })), cur = next[idx];
  const localMidi = allSteps.slice(bStart, Math.min(allSteps.length, bStart + resPerBeat)).find((s) => s.active && (s.midiNumber ?? 0) > 0)?.midiNumber;
  const fallbackMidi = localMidi ?? allSteps.find((s) => s.active && (s.midiNumber ?? 0) > 0)?.midiNumber ?? 60;

  if (cur.active && !cur.isTie && cur.note !== '───') {
    const endTie = findLastTiedStepIndex(next, idx);
    for (let k = idx; k <= endTie; k++) {
      if (next[k].tripletSlot !== 'unused') next[k] = { ...next[k], active: false, isTie: false, midiNumber: 0, note: 'C4', syllable: '', velocity: 0, isUncertain: false, alternativeNote: undefined, doubtReason: undefined };
    }
    if (triplet && [0, 1, 2].every((t) => !next[bStart + t]?.active)) {
      for (let t = 0; t < Math.min(4, next.length - bStart); t++) next[bStart + t] = { ...next[bStart + t], tripletSlot: undefined };
    }
  } else {
    const midi = cur.active && (cur.midiNumber ?? 0) > 0 ? (cur.midiNumber as number) : fallbackMidi;
    next[idx] = { ...cur, active: true, isTie: false, midiNumber: midi, note: midiToNoteName(midi), syllable: cur.syllable || '', velocity: DEFAULT_ACTIVE_STEP_VELOCITY, isUncertain: false, alternativeNote: undefined, doubtReason: undefined };
  }
  return sanitizeVocalStepsInvariants(next);
}

export function analyzeBeatRhythmCell(allSteps: VocalStepData[], beatIndex: number, resPerBeat = 4): BeatCellAnalysis {
  const bStart = beatIndex * resPerBeat, isTriplet = isBeatTriplet(allSteps, bStart), slotCount = isTriplet ? 3 : resPerBeat;
  const pads: SubdivVisualState[] = Array.from({ length: slotCount }, (_, s) => {
    const st = allSteps[bStart + s];
    return !st || !st.active || st.tripletSlot === 'unused' ? 'rest' : st.isTie || st.note === '───' ? 'tie' : 'attack';
  });
  if (pads.every((p) => p === 'rest')) return { isSilent: true, isTriplet, pads, badgeLabel: '', matchedPresetId: 'silence' };
  if (isTriplet) {
    const badgeLabel = pads[0] === 'attack' && pads[1] === 'tie' && pads[2] === 'tie' ? '³(1───)' : pads.every((p) => p === 'tie') ? '³(───)' : `³(${pads.map((p, k) => (p === 'attack' ? String(k + 1) : '_')).join('-')})`;
    return { isSilent: false, isTriplet: true, pads, badgeLabel, matchedPresetId: 'triplet' };
  }
  const attacks = pads.map((p, i) => (p === 'attack' ? i : -1)).filter((i) => i >= 0), sig = attacks.join('-');
  if (!attacks.length) return { isSilent: false, isTriplet: false, pads, badgeLabel: '───', matchedPresetId: null };
  if (sig === '0') {
    const full = pads.slice(1).every((p) => p === 'tie'), hasTie = pads.slice(1).some((p) => p === 'tie');
    return { isSilent: false, isTriplet: false, pads, badgeLabel: full ? '1───' : hasTie ? '1──' : '1', matchedPresetId: full ? '1---' : null };
  }
  const map: Record<string, [string, string]> = { '0-2': ['1 - 3', '1-3'], '1-3': ['2 - 4', '2-4'], '0-1-3': ['1 - 2 - 4', '1-2-4'], '1-2-3': ['_ 2 - 3 - 4', '_2-3-4'], '0-1-2-3': ['1-2-3-4', '1-2-3-4'] };
  if (map[sig]) return { isSilent: false, isTriplet: false, pads, badgeLabel: map[sig][0], matchedPresetId: map[sig][1] };
  return { isSilent: false, isTriplet: false, pads, badgeLabel: `${attacks[0] > 0 ? '_ ' : ''}${attacks.map((a) => a + 1).join(' - ')}`, matchedPresetId: null };
}
