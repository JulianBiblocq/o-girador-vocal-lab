/**
 * choralLyricsNormalizer.ts
 * Nettoyage pur des paroles de référence (conservation espaces de mots & élisions intra-mot)
 * et construction de l'index caractère -> mot pour l'alignement syllabique choral.
 */

export interface WordStreamIndex {
  words: string[];
  stream: string;
  charWordId: number[];
  wordStart: number[];
  wordEnd: number[];
}

const APOSTROPHE_RE = /[\u2019\u2018\u02BC\u2032\u203F]/g;
const CHORD_TAG_RE = /\[[A-G][b#]?(?:m|maj|min|dim|aug|sus|add|[0-9]|b5|#5|\/[A-G][b#]?)*\]/g;
const BEAT_TAG_RE = /\[(?:M\d+[•.:\u00b7])?(?:\d+(?:\.\d+)?|\+)\]/gi;
const DIRECTIVE_TAG_RE = /\[(?:sig:[^\]]+|sim|nosim|(?:PAUSE|SILENCE)[^\]]*)\]/gi;
const ROLE_PREFIX_RE = /^\s*(?:puxador|solo|coro|choeur|refr[aã]o)\s*[:-]\s*/i;

/**
 * Nettoie un texte de paroles brut en conservant les espaces de mots
 * et les apostrophes d'élision intra-mot (`Trazendo'o`, `d'água`, `e'o`).
 */
export function cleanReferenceLyricsText(rawText?: string | null): string {
  if (!rawText || typeof rawText !== 'string') return '';
  return rawText
    .replace(APOSTROPHE_RE, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6])>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(DIRECTIVE_TAG_RE, ' ')
    .replace(BEAT_TAG_RE, '')
    .replace(CHORD_TAG_RE, '')
    .replace(ROLE_PREFIX_RE, '')
    .replace(/^\s*[*!+/]+\s*/gm, '')
    .replace(/[*_]/g, '')
    .replace(/───|𝄽/gu, ' ')
    .replace(/(?<![\p{L}\d])0(?![\p{L}\d])/gu, ' ')
    .replace(/(\p{L})-\s+(?=\p{L})/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeMatchToken(text = ''): string {
  return String(text || '')
    .replace(APOSTROPHE_RE, "'")
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function stripSyllableDisplayText(rawSyl = ''): string {
  const cleaned = String(rawSyl || '').replace(APOSTROPHE_RE, "'").replace(/───/g, '').trim();
  if (!cleaned || cleaned === '0' || cleaned === '𝄽' || cleaned === '_') return '';
  return cleaned.replace(/^-+|-+$/g, '').trim();
}

export function buildWordStream(referenceText = ''): WordStreamIndex {
  const clean = cleanReferenceLyricsText(referenceText);
  if (!clean) return { words: [], stream: '', charWordId: [], wordStart: [], wordEnd: [] };
  const words: string[] = [];
  const charWordId: number[] = [];
  const wordStart: number[] = [];
  const wordEnd: number[] = [];
  let stream = '';
  for (const rawW of clean.split(/\s+/).filter(Boolean)) {
    const norm = normalizeMatchToken(rawW);
    if (!norm) continue;
    const wIdx = words.length;
    words.push(rawW);
    wordStart.push(stream.length);
    stream += norm;
    wordEnd.push(stream.length);
    for (let k = 0; k < norm.length; k++) charWordId.push(wIdx);
  }
  return { words, stream, charWordId, wordStart, wordEnd };
}
