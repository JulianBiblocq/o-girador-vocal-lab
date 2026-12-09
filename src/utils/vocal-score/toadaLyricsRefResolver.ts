/**
 * toadaLyricsRefResolver.ts
 * Résolution du texte de référence d'un pattern (`lyrics > assignedLyricsText > rawLineCode > toadaDoc`)
 * et application du typage syllabique choral sur les pas d'un pattern (anacrouse + mesures principales).
 */
import {
  buildWordStream,
  classifyChoralSyllables,
  cleanReferenceLyricsText,
  normalizeMatchToken,
  stripSyllableDisplayText,
  type ChoralSyllabicType,
} from './choralSyllabicHelper';

export interface SyllabicStepCandidate {
  stepIndex?: number;
  active?: boolean;
  isTie?: boolean;
  isMelisma?: boolean;
  note?: string;
  midiNumber?: number;
  syllable?: string;
  syllableAttack?: boolean;
  tripletSlot?: 1 | 2 | 3 | 'unused';
  syllabic?: ChoralSyllabicType;
  hasMelismaExtend?: boolean;
}

export function extractToadaDocLyricLines(source: any = null): string[] {
  if (!source || typeof source !== 'object') return [];
  const rawTxt = source.rawTxtCode || source.toadaMeta?.rawTxtCode || source.activeToada?.rawTxtCode || '';
  const rawHtml = source.parolesOriginales || source.toadaMeta?.parolesOriginales || source.activeToada?.parolesOriginales || '';
  const lines: string[] = [];
  if (typeof rawTxt === 'string' && rawTxt.trim()) {
    for (const ln of rawTxt.split(/\r?\n/)) {
      const trimmed = ln.trim();
      if (!trimmed || /^#/.test(trimmed) || /^\[\s*(?:PAUSE|SILENCE|sig:)/i.test(trimmed)) continue;
      const clean = cleanReferenceLyricsText(trimmed);
      if (clean) lines.push(clean);
    }
  }
  if (lines.length === 0 && typeof rawHtml === 'string' && rawHtml.trim()) {
    const chunks = rawHtml.replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6])>/gi, '\n').split(/\r?\n/);
    for (const chunk of chunks) {
      const clean = cleanReferenceLyricsText(chunk);
      if (clean) lines.push(clean);
    }
  }
  return lines;
}

function collectPatternSyllableNeedle(pattern: any): string {
  if (!pattern) return '';
  const ana = pattern.hasAnacrusis === false ? [] : (pattern.anacrusisSteps || pattern.pack?.alignment?.anacrusis?.steps || []);
  const main = pattern.mainSteps || pattern.pack?.grid?.steps || [];
  let acc = '';
  for (const s of [...ana, ...main]) {
    if (!s || !s.active || s.tripletSlot === 'unused' || s.isTie || s.note === '───' || s.isMelisma) continue;
    const syl = stripSyllableDisplayText(s.syllable || '');
    if (syl) acc += normalizeMatchToken(syl);
  }
  return acc;
}

/**
 * Résout le texte de référence de la phrase selon l'ordre de priorité canonique :
 * `pattern.lyrics` > `pattern.assignedLyricsText` > `pattern.rawLineCode` > `sheetLines` > `toadaDoc`.
 */
export function resolvePatternReferenceLyrics(pattern: any, sourceDocOrProject: any = null, fallbackIndex = 0): string {
  if (!pattern) return '';
  for (const candidate of [pattern.lyrics, pattern.assignedLyricsText, pattern.rawLineCode]) {
    const cleaned = cleanReferenceLyricsText(candidate);
    if (cleaned) return cleaned;
  }
  const sheetLines: any[] = Array.isArray(sourceDocOrProject?.sheetLines) ? sourceDocOrProject.sheetLines : [];
  const docLines = [
    ...sheetLines.map((l) => cleanReferenceLyricsText(l?.text || l?.rawLineCode || '')).filter(Boolean),
    ...extractToadaDocLyricLines(sourceDocOrProject),
  ];
  if (docLines.length === 0) return '';

  const needle = collectPatternSyllableNeedle(pattern);
  if (needle.length >= 2) {
    const exactLine = docLines.find((l) => normalizeMatchToken(l) === needle);
    if (exactLine) return exactLine;
    const ws = buildWordStream(docLines.join(' '));
    const idx = ws.stream.indexOf(needle);
    if (idx >= 0) {
      const startWord = ws.charWordId[idx];
      const endWord = ws.charWordId[idx + needle.length - 1];
      return ws.words.slice(startWord, endWord + 1).join(' ');
    }
  }
  const cardIdx = typeof pattern.cardIndex === 'number' ? pattern.cardIndex : fallbackIndex;
  return docLines[cardIdx] || '';
}

/**
 * Applique le typage choral (`syllabic`) et le marqueur de mélisme (`hasMelismaExtend`)
 * sur l'ensemble ordonné (anacrouse + mesures principales) d'un pattern.
 */
export function applySyllabicTypesToPatternSteps<T extends SyllabicStepCandidate>(
  anaSteps: T[] = [],
  mainSteps: T[] = [],
  referenceText = '',
  includeAnacrusis = true
): { ana: T[]; main: T[] } {
  const nextAna = anaSteps.map((s) => ({ ...s }));
  const nextMain = mainSteps.map((s) => ({ ...s }));
  const combined = includeAnacrusis ? [...nextAna, ...nextMain] : [...nextMain];
  const attackSteps: Array<{ step: T; raw: string; display: string }> = [];
  let lastAttack: T | null = null;

  for (const st of combined) {
    if (!st || !st.active || st.tripletSlot === 'unused') continue;
    const rawTrim = String(st.syllable || '').trim();
    if (rawTrim === '0' || rawTrim === '𝄽') continue;
    if (st.isTie || st.note === '───') continue;
    if (st.isMelisma || rawTrim === '_') {
      if (lastAttack) lastAttack.hasMelismaExtend = true;
      continue;
    }
    const display = stripSyllableDisplayText(rawTrim);
    if (!display) continue;
    attackSteps.push({ step: st, raw: rawTrim, display });
    lastAttack = st;
  }

  if (attackSteps.length === 0) return { ana: nextAna, main: nextMain };
  const types = classifyChoralSyllables(attackSteps.map((a) => a.raw), referenceText);
  attackSteps.forEach((item, idx) => {
    item.step.syllable = item.display;
    item.step.syllabic = types[idx] || 'single';
  });
  return { ana: nextAna, main: nextMain };
}
