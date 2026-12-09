/**
 * phoneticConsonantFamily.ts
 * Classification phonétique PT-BR/Yoruba en 5 familles d'attaque P-Center
 * et détection de classe vocalique (ouverte/nasale vs fermée) pour l'adaptation de timbre.
 */
import type { PhoneticConsonantFamily, VocalTimbreVowelClass } from '../types/puxadorVocalProfile.types';
import { classifySyllablePhoneticOnset } from './phoneticOnsetClassifier';

const CLUSTER_PREFIXES = [
  'es', 'st', 'sp', 'sk', 'sc', 'sf',
  'tr', 'pr', 'cr', 'kr', 'fr', 'pl', 'cl', 'kl', 'fl',
  'br', 'dr', 'gr', 'vr', 'bl', 'gl',
  'ps', 'pt', 'ts', 'ks',
];

const SIBILANT_PREFIXES = ['tx', 'ch', 'ss', 'rr', 'ç', 's', 'x', 'f'];

function normalizePlainSyllable(syllableText?: string | null): string {
  if (!syllableText) return '';
  const stripped = syllableText
    .replace(/<[^>]*>/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .trim();
  if (!stripped || /^(?:0|𝄽|_|─+|-+|\*+)$/.test(stripped)) return '';
  return stripped.toLowerCase();
}

/**
 * Classe l'attaque d'une syllabe dans l'une des 5 familles P-Center :
 * `'plosive' | 'sibilant' | 'cluster' | 'sonorant' | 'vowel'`.
 */
export function classifyConsonantFamily(syllableText?: string | null): PhoneticConsonantFamily {
  const onset = classifySyllablePhoneticOnset(syllableText);
  if (onset.onsetClass === 'vowel') return 'vowel';
  if (onset.onsetClass === 'unvoiced_stop' || onset.onsetClass === 'voiced_stop_flap') {
    if (onset.onsetPrefix === 'r') return 'sonorant';
    return 'plosive';
  }
  if (onset.onsetClass === 'voiced_sonorant_fricative') {
    if (CLUSTER_PREFIXES.some((pat) => onset.onsetPrefix.startsWith(pat))) return 'cluster';
    return 'sonorant';
  }
  if (onset.onsetClass === 'sibilant_cluster') {
    if (SIBILANT_PREFIXES.some((pat) => onset.onsetPrefix.startsWith(pat)) || onset.onsetPrefix === 'c') {
      return 'sibilant';
    }
    return 'cluster';
  }
  return 'vowel';
}

/**
 * Distingue les voyelles ouvertes ou nasales (H2/H3 dominants sur `a, ã, ão, é, ê, ô`)
 * des voyelles fermées (`i, u`) pour l'ajustement sous-harmonique par classe vocalique.
 */
export function classifyVowelTimbreClass(syllableText?: string | null): VocalTimbreVowelClass {
  const plain = normalizePlainSyllable(syllableText);
  if (!plain) return 'open_nasal';
  if (/[ãõâêôáéóà]|[aeiou][mn](?:[^aeiou]|$)/i.test(plain) || /[aeo]/i.test(plain.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) {
    return 'open_nasal';
  }
  return 'closed';
}
