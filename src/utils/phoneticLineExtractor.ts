/**
 * phoneticLineExtractor.ts
 * Nettoyage HTML pur et extraction de la ou des lignes phonétiques correspondant
 * à la phrase active (Livret 1, Vue Élève, Cartes Prononciation) (< 110 L utiles).
 */
import type { ToadaProject, VocalPatternItem } from '../types/toadaProject.types';
import { decodeHtmlEntities, scorePhoneticWindow, toPhoneticCanon } from './phoneticTextScoring';

export { decodeHtmlEntities };

export type PhoneticSource =
  | string
  | Array<{ puxador?: string; coro?: string; choeur?: string }>
  | null
  | undefined;

export interface PhoneticLineExtractionParams {
  rawPhonetic?: PhoneticSource;
  fallbackFullPhonetic?: PhoneticSource;
  activeLyrics?: string | null;
  lineIndex?: number;
  maxPreviewLength?: number;
}

/**
 * Découpe les blocs HTML (`<p>`, `<br>`, `<div>`, `\n`), retire toute balise HTML
 * et décode les entités courantes pour produire des lignes de texte pur.
 */
export function extractCleanPhoneticLines(raw?: PhoneticSource): string[] {
  if (!raw) return [];
  const rawChunks = Array.isArray(raw)
    ? raw.flatMap((item) => [item?.puxador, item?.coro, item?.choeur].filter((v): v is string => Boolean(v)))
    : [raw];

  const lines: string[] = [];
  for (const chunk of rawChunks) {
    const splitText = String(chunk)
      .replace(/\r\n?/g, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?(?:p|div|li|tr|h[1-6]|blockquote)[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, '');
    for (const part of splitText.split('\n')) {
      const cleaned = decodeHtmlEntities(part)
        .replace(/[\u00A0\s]+/g, ' ')
        .trim();
      if (cleaned && !/^_+[*]*$/.test(cleaned)) {
        lines.push(cleaned);
      }
    }
  }
  return lines;
}

function truncatePreview(text: string, maxLen: number): string {
  return text.length <= maxLen ? text : `${text.slice(0, Math.max(12, maxLen - 3)).trimEnd()}...`;
}

/**
 * Extrait la ligne (ou couple de lignes liées) phonétique correspondant à la phrase active,
 * sans jamais laisser passer la moindre balise HTML brute.
 */
export function extractPhoneticLineForPhrase(params: PhoneticLineExtractionParams): string | null {
  const rawLines = extractCleanPhoneticLines(params.rawPhonetic);
  if (rawLines.length === 1) return rawLines[0];

  const isFallbackOnly = rawLines.length === 0;
  const lines = isFallbackOnly ? extractCleanPhoneticLines(params.fallbackFullPhonetic) : rawLines;
  if (lines.length === 0) return null;

  const lyricCanon = params.activeLyrics ? toPhoneticCanon(params.activeLyrics) : '';
  const lineIndex = params.lineIndex;
  if (lyricCanon) {
    let bestScore = 0;
    let bestText = '';
    const maxSpan = Math.min(3, lines.length);
    for (let start = 0; start < lines.length; start++) {
      for (let span = 1; span <= maxSpan && start + span <= lines.length; span++) {
        const joined = lines.slice(start, start + span).join(' / ');
        const tieBonus = typeof lineIndex === 'number' && lineIndex >= 0 ? 0.015 / (1 + Math.abs(start - lineIndex)) : 0;
        const score = scorePhoneticWindow(lyricCanon, toPhoneticCanon(joined)) + tieBonus;
        if (score > bestScore) {
          bestScore = score;
          bestText = joined;
        }
      }
    }
    if (bestScore >= 0.42) return bestText;
  }

  if (isFallbackOnly) return null;
  if (typeof lineIndex === 'number' && lineIndex >= 0 && lineIndex < lines.length) {
    return lines[lineIndex];
  }
  return truncatePreview(lines[0], params.maxPreviewLength ?? 120);
}

/**
 * Résout la ligne `[Phon.]` propre d'un motif vocal à partir de son champ local ou, en repli,
 * de la fiche complète Organizador (`toadaMeta.parolesPhonetiques` ou dump legacy du motif #1).
 */
export function resolvePatternPhoneticLine(
  pattern: Pick<VocalPatternItem, 'id' | 'cardIndex' | 'assignedLyricsText' | 'assignedPhoneticText'>,
  project?: Pick<ToadaProject, 'patterns' | 'toadaMeta'>
): string | null {
  const patIdx = project?.patterns?.findIndex((p) => p.id === pattern.id);
  const lineIndex = typeof pattern.cardIndex === 'number'
    ? pattern.cardIndex
    : (patIdx !== undefined && patIdx >= 0 ? patIdx : undefined);
  const legacyDump = !pattern.assignedPhoneticText
    ? project?.patterns?.find((p) => Boolean(p.assignedPhoneticText && /<[a-z]/i.test(p.assignedPhoneticText)))?.assignedPhoneticText
    : undefined;
  return extractPhoneticLineForPhrase({
    rawPhonetic: pattern.assignedPhoneticText,
    fallbackFullPhonetic: project?.toadaMeta?.parolesPhonetiques || legacyDump,
    activeLyrics: pattern.assignedLyricsText,
    lineIndex,
  });
}
