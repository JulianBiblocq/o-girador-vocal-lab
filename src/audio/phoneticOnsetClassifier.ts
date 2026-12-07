/**
 * phoneticOnsetClassifier.ts
 * Classification phonétique PT-BR / Yoruba des attaques syllabiques pour l'horloge P-Center (Lot 2).
 * Isole le préfixe consonantique avant le premier noyau vocalique (y compris digrammes afro-brésiliens
 * `qu/gu` devant `e/i`, `ch/lh/nh/ss/rr`, `gb/kp/dj/tx`, `h` muet et prosthèses `esC-`).
 */
import type { TimeAnchor } from '../types/toadaDocument.types';
import type { VocalStepData } from '../types/vocalPack.types';

export type PhoneticOnsetClass =
  | 'vowel'
  | 'unvoiced_stop'
  | 'voiced_stop_flap'
  | 'voiced_sonorant_fricative'
  | 'sibilant_cluster'
  | 'unknown';

export interface PhoneticOnsetProfile {
  onsetClass: PhoneticOnsetClass;
  onsetPrefix: string;
  targetLeadSec: number;
  maxConsonantWindowSec: number;
  expectsVoicedBar: boolean;
  expectsUnvoicedFriction: boolean;
}

const PROFILES: Record<PhoneticOnsetClass, Omit<PhoneticOnsetProfile, 'onsetPrefix'>> = {
  vowel: {
    onsetClass: 'vowel',
    targetLeadSec: 0.006,
    maxConsonantWindowSec: 0.022,
    expectsVoicedBar: false,
    expectsUnvoicedFriction: false,
  },
  unvoiced_stop: {
    onsetClass: 'unvoiced_stop',
    targetLeadSec: 0.018,
    maxConsonantWindowSec: 0.045,
    expectsVoicedBar: false,
    expectsUnvoicedFriction: true,
  },
  voiced_stop_flap: {
    onsetClass: 'voiced_stop_flap',
    targetLeadSec: 0.032,
    maxConsonantWindowSec: 0.075,
    expectsVoicedBar: true,
    expectsUnvoicedFriction: false,
  },
  voiced_sonorant_fricative: {
    onsetClass: 'voiced_sonorant_fricative',
    targetLeadSec: 0.048,
    maxConsonantWindowSec: 0.100,
    expectsVoicedBar: true,
    expectsUnvoicedFriction: false,
  },
  sibilant_cluster: {
    onsetClass: 'sibilant_cluster',
    targetLeadSec: 0.068,
    maxConsonantWindowSec: 0.140,
    expectsVoicedBar: false,
    expectsUnvoicedFriction: true,
  },
  unknown: {
    onsetClass: 'unknown',
    targetLeadSec: 0.030,
    maxConsonantWindowSec: 0.135,
    expectsVoicedBar: true,
    expectsUnvoicedFriction: true,
  },
};

const SIBILANT_CLUSTERS = [
  'tx', 'ch', 'ss', 'rr', 'st', 'sp', 'sk', 'sc', 'sf',
  'tr', 'pr', 'cr', 'kr', 'fr', 'pl', 'cl', 'kl', 'fl',
  'ps', 'pt', 'ts', 'ks', 'ç', 's', 'x', 'f',
];

const VOICED_SONORANT_FRICATIVES = [
  'nh', 'lh', 'br', 'dr', 'gr', 'vr', 'bl', 'gl',
  'v', 'z', 'j', 'm', 'n', 'l',
];

const VOICED_STOPS_FLAPS = ['gb', 'dj', 'b', 'd', 'g', 'r'];
const UNVOICED_STOPS = ['kp', 'p', 't', 'c', 'k'];

function makeProfile(onsetClass: PhoneticOnsetClass, onsetPrefix: string): PhoneticOnsetProfile {
  return {
    ...PROFILES[onsetClass],
    onsetPrefix,
  };
}

function normalizeSyllableToken(syllableText?: string | null): string {
  if (!syllableText) {
    return '';
  }
  const stripped = syllableText
    .replace(/<[^>]*>/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .trim();

  if (!stripped || /^(?:0|𝄽|_|─+|-+|\*+)$/.test(stripped)) {
    return '';
  }

  // Préserver `ç` avant décomposition NFD afin de conserver la distinction sifflante `ç` vs `c` occlusive
  const withSentinel = stripped.toLowerCase().replace(/ç/g, '§');
  const folded = withSentinel
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/§/g, 'ç')
    .replace(/[^a-zç]/g, '');

  return folded;
}

/**
 * Classe l'attaque consonantique d'une syllabe portugaise ou yoruba selon son délai perceptuel P-Center.
 */
export function classifySyllablePhoneticOnset(syllableText?: string | null): PhoneticOnsetProfile {
  const token = normalizeSyllableToken(syllableText);
  if (!token) {
    return makeProfile('unknown', '');
  }

  // Prothèse `esC-` (ex. estrela, escola) : fricative sourde longue en attaque
  if (/^es[bcdfghjklmnpqrstvwxzç]/.test(token)) {
    const clusterMatch = token.match(/^es([^aeiou]+)/);
    return makeProfile('sibilant_cluster', clusterMatch ? `es${clusterMatch[1]}` : 'es');
  }

  // `h` muet initial devant voyelle (ex. hoje, hora) -> attaque vocalique directe
  if (/^h[aeiou]/.test(token)) {
    return makeProfile('vowel', 'h');
  }

  // Voyelle nue (ex. ão, agbê, é)
  if (/^[aeiou]/.test(token)) {
    return makeProfile('vowel', '');
  }

  // Digramme `qu` devant e/i/a/o (ex. quente, que, quase) -> occlusive sourde /k/
  if (/^qu[eiou]/.test(token) || /^qu[a]/.test(token)) {
    return makeProfile('unvoiced_stop', 'qu');
  }

  // Digramme `gu` devant e/i (ex. guê, guerra) -> occlusive voisée /g/
  if (/^gu[ei]/.test(token)) {
    return makeProfile('voiced_stop_flap', 'gu');
  }

  // `c` doux devant e/i (ex. céu, cidade) -> sifflante /s/
  if (/^c[ei]/.test(token)) {
    return makeProfile('sibilant_cluster', 'c');
  }

  // `g` doux devant e/i (ex. gente, gira) -> fricative voisée /ʒ/
  if (/^g[ei]/.test(token)) {
    return makeProfile('voiced_sonorant_fricative', 'g');
  }

  const prefixMatch = token.match(/^([^aeiou]+)/);
  const prefix = prefixMatch ? prefixMatch[1] : '';
  if (!prefix) {
    return makeProfile('unknown', '');
  }

  if (SIBILANT_CLUSTERS.some((pat) => prefix.startsWith(pat))) {
    return makeProfile('sibilant_cluster', prefix);
  }
  if (VOICED_SONORANT_FRICATIVES.some((pat) => prefix.startsWith(pat))) {
    return makeProfile('voiced_sonorant_fricative', prefix);
  }
  if (VOICED_STOPS_FLAPS.some((pat) => prefix.startsWith(pat))) {
    return makeProfile('voiced_stop_flap', prefix);
  }
  if (UNVOICED_STOPS.some((pat) => prefix.startsWith(pat))) {
    return makeProfile('unvoiced_stop', prefix);
  }

  return makeProfile('unknown', prefix);
}

function isUsableSyllableText(text?: string | null): boolean {
  if (!text) {
    return false;
  }
  const clean = text.trim();
  return clean.length > 0 && !/^(?:0|𝄽|_|─+|-+)$/.test(clean);
}

function isActiveAttackStep(step?: VocalStepData): boolean {
  if (!step || !step.active || step.isTie || step.note === '───' || step.tripletSlot === 'unused') {
    return false;
  }
  if (step.midiNumber !== null && step.midiNumber <= 0) {
    return false;
  }
  return true;
}

/**
 * Extrait le texte de la première syllabe chantée attendue (anacrouse, pas ou ancres v2).
 */
export function extractFirstSyllableText(params: {
  hasAnacrusis: boolean;
  anacrusisSteps?: VocalStepData[];
  mainSteps?: VocalStepData[];
  timeAnchors?: TimeAnchor[];
}): string | undefined {
  if (params.hasAnacrusis && params.anacrusisSteps?.length) {
    const firstAnac = params.anacrusisSteps.find(isActiveAttackStep);
    if (firstAnac && isUsableSyllableText(firstAnac.syllable)) {
      return firstAnac.syllable;
    }
  }

  if (params.mainSteps?.length) {
    const firstMain = params.mainSteps.find(isActiveAttackStep);
    if (firstMain && isUsableSyllableText(firstMain.syllable)) {
      return firstMain.syllable;
    }
  }

  const firstAnchor = params.timeAnchors?.find(
    (anchor) => !anchor.isInitialRest && !anchor.isRest && !anchor.isSustainedHold
  );
  if (!firstAnchor) {
    return undefined;
  }

  const firstAnchorSyl = firstAnchor.syllables?.find((syl) => isUsableSyllableText(syl));
  if (firstAnchorSyl) {
    return firstAnchorSyl;
  }

  if (isUsableSyllableText(firstAnchor.textSlice)) {
    return firstAnchor.textSlice?.trim().split(/\s+/)[0];
  }

  return undefined;
}
