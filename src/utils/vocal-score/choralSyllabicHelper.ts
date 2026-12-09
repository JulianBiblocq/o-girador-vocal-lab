/**
 * choralSyllabicHelper.ts
 * Algorithme pur de typage syllabique choral (`single | begin | middle | end`) :
 * alignement séquentiel sur les mots du texte de référence et repli sur tirets papier (`MAR-`).
 */
import {
  buildWordStream,
  cleanReferenceLyricsText,
  normalizeMatchToken,
  stripSyllableDisplayText,
  type WordStreamIndex,
} from './choralLyricsNormalizer';

export type ChoralSyllabicType = 'single' | 'begin' | 'middle' | 'end';
export {
  buildWordStream,
  cleanReferenceLyricsText,
  normalizeMatchToken,
  stripSyllableDisplayText,
  type WordStreamIndex,
};

function classifyByExplicitHyphens(rawSyllables: string[]): ChoralSyllabicType[] {
  let wordOpen = false;
  return rawSyllables.map((raw) => {
    const t = String(raw || '').trim();
    const startsHyphen = t.startsWith('-') && t.length > 1;
    const endsHyphen = t.endsWith('-') && t.length > 1;
    const isCont = wordOpen || startsHyphen;
    const type: ChoralSyllabicType = isCont ? (endsHyphen ? 'middle' : 'end') : (endsHyphen ? 'begin' : 'single');
    wordOpen = endsHyphen;
    return type;
  });
}

function findSubsequenceSpan(stream: string, startPos: number, normSyl: string): [number, number] | null {
  if (!normSyl || startPos >= stream.length) return null;
  let cursor = startPos;
  let first = -1;
  for (let i = 0; i < normSyl.length; i++) {
    const limit = Math.min(stream.length, cursor + (i === 0 ? 5 : 3));
    let found = -1;
    for (let j = cursor; j < limit; j++) {
      if (stream[j] === normSyl[i]) {
        found = j;
        break;
      }
    }
    if (found < 0) return null;
    if (first < 0) first = found;
    cursor = found + 1;
  }
  return first >= 0 ? [first, cursor] : null;
}

/**
 * Détermine la séquence chorale (`single | begin | middle | end`) des syllabes actives
 * par alignement séquentiel sur le texte de référence, avec repli sur tirets explicites.
 */
export function classifyChoralSyllables(rawSyllables: string[] = [], referenceText = ''): ChoralSyllabicType[] {
  if (!Array.isArray(rawSyllables) || rawSyllables.length === 0) return [];
  const ws = buildWordStream(referenceText);
  const hyphenFallback = classifyByExplicitHyphens(rawSyllables);
  if (!ws.stream) return hyphenFallback;

  const matched: Array<ChoralSyllabicType | null> = [];
  let pos = 0;
  let hits = 0;
  for (let i = 0; i < rawSyllables.length; i++) {
    const normSyl = normalizeMatchToken(rawSyllables[i]);
    if (!normSyl) {
      matched.push('single');
      continue;
    }
    let span: [number, number] | null = null;
    if (ws.stream.startsWith(normSyl, pos)) {
      span = [pos, pos + normSyl.length];
    } else {
      const idx = ws.stream.indexOf(normSyl, pos);
      span = idx >= 0 && idx - pos <= 6 ? [idx, idx + normSyl.length] : findSubsequenceSpan(ws.stream, pos, normSyl);
    }
    if (!span) {
      matched.push(null);
      continue;
    }
    const [mStart, mEnd] = span;
    const startsWord = mStart === ws.wordStart[ws.charWordId[mStart]];
    const endsWord = mEnd === ws.wordEnd[ws.charWordId[mEnd - 1]];
    pos = mEnd;
    hits++;
    matched.push(startsWord ? (endsWord ? 'single' : 'begin') : (endsWord ? 'end' : 'middle'));
  }

  if (hits === 0 || hits / rawSyllables.length < 0.4) return hyphenFallback;

  const out: ChoralSyllabicType[] = matched.map((v, idx) => v || hyphenFallback[idx] || 'single');
  let open = false;
  for (let i = 0; i < out.length; i++) {
    const startsNew = out[i] === 'single' || out[i] === 'begin';
    if (open && startsNew) {
      out[i - 1] = out[i - 1] === 'begin' ? 'single' : 'end';
      open = false;
    } else if (!open && !startsNew) {
      out[i] = out[i] === 'middle' ? 'begin' : 'single';
    }
    open = out[i] === 'begin' || out[i] === 'middle';
  }
  if (open && !String(rawSyllables[out.length - 1] || '').trim().endsWith('-')) {
    out[out.length - 1] = out[out.length - 1] === 'begin' ? 'single' : 'end';
  }
  return out;
}
