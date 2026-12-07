/**
 * ptBrSynalephaHelper.ts
 * Règles phonologiques du portugais brésilien chanté (`grammarVersion: 2`) :
 * - Priorité 0a : synalèphe vocalique pure `V + V` (`e'o`, `a'o`, `ou'a`)
 * - Priorité 0b : synalèphe inter-mots `CV + V` sur voyelle orale atone finale (`-a`, `-e`, `-o` -> `te'in`, `xe'o`)
 * - Détection des finales atones faibles PT-BR sujettes à l'apocope chuchotée (`-e`, `-o`, `-a`, `-es`, `-os`, `-as`).
 */

export type PtBrSynalephaKind = 'vv_pure' | 'cv_v_atone';

export interface PtBrSynalephaEval {
  eligible: boolean;
  kind: PtBrSynalephaKind | null;
  priorityScore: number;
}

const SPECIAL_TOKEN_RE = /^(?:0|𝄽|_|~|-+|───)$/;
const VOWEL_ONLY_SYL_RE = /^[aáàâãeéêèëiíïoóôõuúü]+$/i;
const PURE_UNSTRESSED_MONO_RE = /^(?:e|o|a|ou|ao|i|u)$/i;
const RIGHT_VOWEL_OR_MUTE_H_RE = /^(?:h(?=[aáàâãeéêèëiíïoóôõuúü])|[aáàâãeéêèëiíïoóôõuúü])/i;
const ORAL_ATONE_FINAL_VOWEL_RE = /[aeo]$/i;
const NASAL_DIPHTHONG_END_RE = /[ãõ][aeo]$/i;
const STRESSED_DIACRITIC_RE = /[áàâãéêèíóôõúü]/i;
const WEAK_FINAL_ATONE_END_RE = /(?:a|e|o|as|es|os)$/i;

/**
 * Évalue si deux syllabes consécutives peuvent fusionner par synalèphe inter-mots PT-BR (`V+V` ou `CV+V`).
 */
export function evaluatePtBrSynalephaPair(
  leftSyl: string,
  rightSyl: string,
  explicitWordBoundary?: boolean
): PtBrSynalephaEval {
  const leftRaw = (leftSyl || '').normalize('NFC');
  const rightRaw = (rightSyl || '').normalize('NFC');
  const leftClean = leftRaw.trim();
  const rightClean = rightRaw.trim();

  if (!leftClean || !rightClean) {
    return { eligible: false, kind: null, priorityScore: 0 };
  }
  if (SPECIAL_TOKEN_RE.test(leftClean) || SPECIAL_TOKEN_RE.test(rightClean)) {
    return { eligible: false, kind: null, priorityScore: 0 };
  }
  if (leftClean.endsWith('-')) {
    return { eligible: false, kind: null, priorityScore: 0 };
  }

  const hasWordBoundary = explicitWordBoundary !== undefined ? explicitWordBoundary : /\s$/.test(leftRaw);
  if (!hasWordBoundary) {
    return { eligible: false, kind: null, priorityScore: 0 };
  }
  if (!RIGHT_VOWEL_OR_MUTE_H_RE.test(rightClean)) {
    return { eligible: false, kind: null, priorityScore: 0 };
  }

  if (VOWEL_ONLY_SYL_RE.test(leftClean)) {
    const priorityScore = PURE_UNSTRESSED_MONO_RE.test(leftClean) ? 2.2 : 2.0;
    return { eligible: true, kind: 'vv_pure', priorityScore };
  }

  if (ORAL_ATONE_FINAL_VOWEL_RE.test(leftClean) && !NASAL_DIPHTHONG_END_RE.test(leftClean)) {
    return { eligible: true, kind: 'cv_v_atone', priorityScore: 1.0 };
  }

  return { eligible: false, kind: null, priorityScore: 0 };
}

/**
 * Indique si deux syllabes consécutives forment une paire éligible à la synalèphe inter-mots PT-BR.
 */
export function canElidePtBrSyllablePair(
  leftSyl: string,
  rightSyl: string,
  explicitWordBoundary?: boolean
): boolean {
  return evaluatePtBrSynalephaPair(leftSyl, rightSyl, explicitWordBoundary).eligible;
}

/**
 * Formate une synalèphe PT-BR avec apostrophe ASCII `'` (`grammarVersion: 2`)
 * en conservant l'espace de fin de mot uniquement si `rightSyl` terminait un mot.
 */
export function formatPtBrSynalepha(leftSyl: string, rightSyl: string): string {
  const leftTrimmed = (leftSyl || '').normalize('NFC').trimEnd();
  const rightNorm = (rightSyl || '').normalize('NFC');
  const rightClean = rightNorm.trim();
  const rightHasTrailingSpace = /\s$/.test(rightNorm);
  if (!leftTrimmed) {
    return rightNorm;
  }
  if (!rightClean) {
    return leftSyl;
  }
  return `${leftTrimmed}'${rightClean}${rightHasTrailingSpace ? ' ' : ''}`;
}

/**
 * Détermine si une syllabe est une finale atone portugaise faible (`-a/-e/-o/-as/-es/-os` sans accent)
 * susceptible d'apocope ou de chuchotement en fin de mot / de phrase.
 */
export function isPtBrWeakFinalAtoneSyllable(syl: string, prevWasWordEnd?: boolean): boolean {
  const raw = (syl || '').normalize('NFC');
  const clean = raw.trim().replace(/-+$/, '').trim();
  if (!clean || SPECIAL_TOKEN_RE.test(clean) || raw.trim().endsWith('-')) {
    return false;
  }
  if (STRESSED_DIACRITIC_RE.test(clean)) {
    return false;
  }
  if (!WEAK_FINAL_ATONE_END_RE.test(clean)) {
    return false;
  }
  if (prevWasWordEnd === false) {
    return true;
  }
  return /\s$/.test(raw);
}
