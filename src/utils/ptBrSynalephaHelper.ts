/**
 * ptBrSynalephaHelper.ts
 * Règles phonologiques du portugais brésilien chanté (`grammarVersion: 2`) :
 * - Priorité 0a : synalèphe vocalique pure `V + V` (`e'o`, `e'a`, `a'o`, `o'a`)
 * - Priorité 0b : mots-outils clitiques `do'o`, `da'a`, `de'o`, `no'o`, `que'o/a`
 * - Priorité 0c : synalèphe inter-mots lexicale `CV + V` sur voyelle orale atone finale (`te'in`, `xe'o`)
 * - Apocope finale atone PT-BR strictement restreinte aux syllabes post-toniques à attaque obstruante sourde (`qu-`, `t-`, `p-`, `c-`, `ç-`, `s-/ss-`, `ch-/x-`, `f-`).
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
const FUNCTION_WORD_CLITIC_RE = /^(?:do|da|de|no|na|que|se|me|te|lhe|pra|pro)$/i;
const RIGHT_VOWEL_OR_MUTE_H_RE = /^(?:h(?=[aáàâãeéêèëiíïoóôõuúü])|[aáàâãeéêèëiíïoóôõuúü])/i;
const ORAL_ATONE_FINAL_VOWEL_RE = /[aeo]$/i;
const NASAL_DIPHTHONG_END_RE = /[ãõ][aeo]$/i;
const STRESSED_DIACRITIC_RE = /[áàâãéêèíóôõúü]/i;
const VOICELESS_OBSTRUENT_ATONE_FINAL_RE = /^(?:qu|ch|ss|[tpcsçxf])(?:[aeo]s?)$/i;

/**
 * Évalue si deux syllabes consécutives peuvent fusionner par synalèphe inter-mots PT-BR (`V+V` ou `CV+V`)
 * et attribue un `priorityScore` hiérarchique privilégiant les clitiques (`e'o`, `do'o`) sur les fins lexicales (`ca'e`).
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

  const rightIsPureClitic = PURE_UNSTRESSED_MONO_RE.test(rightClean);

  if (VOWEL_ONLY_SYL_RE.test(leftClean)) {
    const leftIsPureClitic = PURE_UNSTRESSED_MONO_RE.test(leftClean);
    const priorityScore = leftIsPureClitic && rightIsPureClitic ? 2.5 : leftIsPureClitic ? 2.2 : 2.0;
    return { eligible: true, kind: 'vv_pure', priorityScore };
  }

  if (ORAL_ATONE_FINAL_VOWEL_RE.test(leftClean) && !NASAL_DIPHTHONG_END_RE.test(leftClean)) {
    if (FUNCTION_WORD_CLITIC_RE.test(leftClean) && rightIsPureClitic) {
      return { eligible: true, kind: 'cv_v_atone', priorityScore: 2.1 };
    }
    const isSameVowelCrase =
      rightIsPureClitic &&
      rightClean.length === 1 &&
      leftClean.slice(-1).toLowerCase() === rightClean.toLowerCase();
    return {
      eligible: true,
      kind: 'cv_v_atone',
      priorityScore: isSameVowelCrase ? 1.9 : 1.0,
    };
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
 * Détermine si une syllabe est une finale post-tonique portugaise à attaque obstruante sourde
 * (`qu-`, `t-`, `p-`, `c-`, `ç-`, `s-/ss-`, `ch-/x-`, `f-`) en `-a/-e/-o/-as/-es/-os` sans accent,
 * seule autorisée pour l'apocope sourde `1:0` (ex. `ba-que` `/bak/`, `noi-te`, `trou-xe`).
 * Interdit formellement toute sonante/liquide/battue/nasale (`r-`, `l-`, `lh-`, `m-`, `n-`, `nh-`, `v-`).
 */
export function isPtBrWeakFinalAtoneSyllable(syl: string, prevWasWordEnd?: boolean): boolean {
  const raw = (syl || '').normalize('NFC');
  const trimmed = raw.trim();
  if (!trimmed || SPECIAL_TOKEN_RE.test(trimmed) || trimmed.endsWith('-')) {
    return false;
  }
  const clean = trimmed.replace(/^[,.;:!?«»"'(]+|[,.;:!?«»"')]+$/g, '').trim();
  if (!clean || STRESSED_DIACRITIC_RE.test(clean)) {
    return false;
  }
  if (!VOICELESS_OBSTRUENT_ATONE_FINAL_RE.test(clean)) {
    return false;
  }
  if (prevWasWordEnd === true) {
    return false;
  }
  if (prevWasWordEnd === false) {
    return true;
  }
  return /\s$/.test(raw);
}
