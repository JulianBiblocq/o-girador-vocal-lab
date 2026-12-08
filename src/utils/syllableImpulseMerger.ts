/**
 * syllableImpulseMerger.ts
 * Auto-regroupement phonologique des syllabes par impulsion vocale dans chaque temps [1]..[4] :
 * - Priorité 0a : synalèphe vocalique pure (`V + V` -> `"e'o"`)
 * - Priorité 0b : synalèphe inter-mots portugaise `CV + V` (`"te " + "in"` -> `"te'in"`)
 * - Priorité 1 : réduction intra-mot (apocope / syncope d'atone)
 * + opérations 1-clic Joindre / Scinder sans décalage inter-temps.
 */
import type { VocalStepData } from '../types/vocalPack.types';
import { midiToNoteName } from './noteUtils';
import { syllabifySingleWord } from './syllableSplitter';
import {
  canElidePtBrSyllablePair,
  evaluatePtBrSynalephaPair,
  formatPtBrSynalepha,
} from './ptBrSynalephaHelper';

const VOWEL_ONLY_SYL = /^[aáàâãeéêèëiíïoóôõuúü]+$/i;

/**
 * Fusionne deux syllabes consécutives en respectant la synalèphe PT-BR (`V+V` et `CV+V`)
 * et la jointure intra-mot vs inter-mots.
 */
export function mergeTwoSyllables(left: string, right: string): string {
  const l = left || '';
  const r = right || '';
  if (!l) return r;
  if (!r) return l;

  if (canElidePtBrSyllablePair(l, r)) {
    return formatPtBrSynalepha(l, r);
  }

  const rightHasSpace = r.endsWith(' ');
  const lClean = l.trimEnd();
  const rClean = r.trim();
  if (VOWEL_ONLY_SYL.test(lClean) && VOWEL_ONLY_SYL.test(rClean)) {
    return `${lClean}'${rClean}${rightHasSpace ? ' ' : ''}`;
  }
  if (!l.endsWith(' ')) {
    return `${lClean}${rClean}${rightHasSpace ? ' ' : ''}`;
  }
  return `${lClean} ${rClean}${rightHasSpace ? ' ' : ''}`;
}

function selectBestSynalephaPairIndex(
  list: string[],
  targetKind: 'vv_pure' | 'cv_v_atone'
): number {
  let bestIdx = -1;
  let bestScore = -1;
  for (let i = 1; i < list.length; i++) {
    const ev = evaluatePtBrSynalephaPair(list[i - 1], list[i]);
    if (ev.eligible && ev.kind === targetKind && ev.priorityScore > bestScore) {
      bestScore = ev.priorityScore;
      bestIdx = i - 1;
    }
  }
  return bestIdx;
}

/**
 * Réduit une liste de syllabes vers le nombre d'impulsions vocales détectées
 * en privilégiant les synalèphes PT-BR `V+V` puis `CV+V` avant toute contraction intra-mot.
 */
export function mergeSyllablesToImpulseCount(syllables: string[], targetImpulses: number): string[] {
  const k = Math.max(1, targetImpulses);
  if (!syllables || syllables.length <= k) {
    return [...(syllables || [])];
  }
  const list = [...syllables];

  while (list.length > k) {
    // Priorité 0a : synalèphe vocalique pure inter-mots (ex: ["lou ", "e ", "o ", "ba"] -> ["lou ", "e'o ", "ba"])
    let mergeIdx = selectBestSynalephaPairIndex(list, 'vv_pure');

    // Repli legacy V+V sans espaces de fin de mot
    if (mergeIdx === -1 && !list.some((s) => s.endsWith(' '))) {
      for (let i = 1; i < list.length; i++) {
        if (VOWEL_ONLY_SYL.test(list[i - 1].trim()) && VOWEL_ONLY_SYL.test(list[i].trim())) {
          mergeIdx = i - 1;
          break;
        }
      }
    }

    // Priorité 0b : synalèphe CV+V portugaise (ex: ["noi", "te ", "in", "tei", "ra "] -> ["noi", "te'in", "tei", "ra "])
    if (mergeIdx === -1) {
      mergeIdx = selectBestSynalephaPairIndex(list, 'cv_v_atone');
    }

    // Priorité 1 : réduction intra-mot (apocope / syncope d'atone)
    if (mergeIdx === -1 && list.some((s) => s.endsWith(' '))) {
      for (let i = list.length - 1; i >= 1; i--) {
        if (!list[i - 1].endsWith(' ')) {
          mergeIdx = i - 1;
          break;
        }
      }
    }

    // Priorité 2 : repli sur les deux dernières syllabes
    if (mergeIdx === -1) {
      mergeIdx = list.length - 2;
    }
    list.splice(mergeIdx, 2, mergeTwoSyllables(list[mergeIdx], list[mergeIdx + 1]));
  }
  return list;
}

export function countVocalImpulsesInBeatSteps(stepsInBeat: VocalStepData[], writtenSylCount: number): number {
  if (writtenSylCount <= 1 || !stepsInBeat || stepsInBeat.length === 0) {
    return Math.max(1, writtenSylCount);
  }
  let impulses = 0;
  let prevMidi = 0;
  for (let i = 0; i < stepsInBeat.length; i++) {
    const st = stepsInBeat[i];
    const stMidi = st.midiNumber ?? 0;
    if (!st.active || stMidi <= 0) {
      prevMidi = 0;
      continue;
    }
    const isAttack = st.note !== '───' && !st.isTie;
    const pitchChanged = prevMidi > 0 && Math.abs(stMidi - prevMidi) >= 1;
    if (isAttack || pitchChanged || impulses === 0) {
      impulses++;
    }
    prevMidi = stMidi;
  }
  return Math.max(1, Math.min(writtenSylCount, impulses || writtenSylCount));
}

export function joinSyllableWithPrevious(steps: VocalStepData[], targetStepIdx: number, stepsPerBeat = 4): VocalStepData[] {
  const roots = steps.map((s, idx) => (s.active && s.note !== '───' && !s.isTie ? idx : -1)).filter((idx) => idx !== -1);
  const pos = roots.indexOf(targetStepIdx);
  if (pos <= 0) return steps;
  const prevRootIdx = roots[pos - 1];
  const next = steps.map((s) => ({ ...s }));
  next[prevRootIdx].syllable = mergeTwoSyllables(next[prevRootIdx].syllable || '', next[targetStepIdx].syllable || '');
  const prevMidi = next[prevRootIdx].midiNumber;
  const curMidi = next[targetStepIdx].midiNumber;
  const sameBeat = Math.floor(prevRootIdx / stepsPerBeat) === Math.floor(targetStepIdx / stepsPerBeat);

  if (prevMidi === curMidi || sameBeat) {
    let endMerge = targetStepIdx;
    while (endMerge + 1 < next.length && next[endMerge + 1].active && next[endMerge + 1].note === '───') {
      endMerge++;
    }
    for (let i = prevRootIdx + 1; i <= endMerge; i++) {
      if (next[i].tripletSlot === 'unused') continue;
      next[i] = { ...next[i], active: true, midiNumber: prevMidi, note: '───', isTie: true, syllable: '', syllableAttack: false, velocity: 90, isUncertain: false, alternativeNote: undefined, doubtReason: undefined };
    }
  } else {
    for (let k = pos; k < roots.length - 1; k++) {
      next[roots[k]].syllable = next[roots[k + 1]].syllable || '';
    }
    next[roots[roots.length - 1]].syllable = '';
  }
  return next;
}

export function splitBrickAndSyllableAt(steps: VocalStepData[], rootStepIdx: number, customInputText?: string): VocalStepData[] {
  const root = steps[rootStepIdx];
  if (!root || !root.active || root.note === '───') return steps;
  let endIdx = rootStepIdx;
  while (endIdx + 1 < steps.length && steps[endIdx + 1].active && steps[endIdx + 1].note === '───') {
    endIdx++;
  }

  let splitIdx = endIdx > rootStepIdx ? rootStepIdx + Math.max(1, Math.floor((endIdx - rootStepIdx + 1) / 2)) : -1;
  if (splitIdx === -1 && rootStepIdx + 1 < steps.length && !steps[rootStepIdx + 1].active && steps[rootStepIdx + 1].tripletSlot !== 'unused') {
    splitIdx = rootStepIdx + 1;
  }
  if (splitIdx === -1) return steps;

  const rawSyl = (customInputText ?? root.syllable ?? '').trim();
  const hadTrailingSpace = (customInputText ?? root.syllable ?? '').endsWith(' ');
  let leftSyl = rawSyl;
  let rightSyl = '';

  if (/\s+|-/.test(rawSyl)) {
    const parts = rawSyl.split(/[\s-]+/).filter(Boolean);
    leftSyl = parts[0] || '';
    rightSyl = parts.slice(1).join('') + (hadTrailingSpace ? ' ' : '');
  } else {
    const autoParts = syllabifySingleWord(rawSyl);
    if (autoParts.length >= 2) {
      leftSyl = autoParts[0].trimEnd();
      rightSyl = autoParts.slice(1).map((s) => s.trim()).join('') + (hadTrailingSpace ? ' ' : '');
    } else if (rawSyl.length >= 2) {
      const half = Math.ceil(rawSyl.length / 2);
      leftSyl = rawSyl.slice(0, half);
      rightSyl = rawSyl.slice(half) + (hadTrailingSpace ? ' ' : '');
    }
  }

  const next = steps.map((s) => ({ ...s }));
  next[rootStepIdx] = { ...next[rootStepIdx], syllable: leftSyl };
  const rootMidi = root.midiNumber ?? 60;
  next[splitIdx] = {
    ...next[splitIdx],
    active: true,
    midiNumber: rootMidi,
    note: midiToNoteName(rootMidi),
    isTie: false,
    syllableAttack: true,
    syllable: rightSyl,
    velocity: 100,
    isUncertain: false,
    alternativeNote: undefined,
    doubtReason: undefined,
  };
  return next;
}
