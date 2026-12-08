/**
 * enharmonicNoteFormatter.ts
 * Formatage UI enharmonique (dièses ♯ / bémols ♭) en notation lettre et solfège FR / PT-BR
 * dérivé de l'armure sur le cycle des quintes (`getKeySignatureInfo`), sans jamais altérer
 * le stockage ASCII `#` canonique (`step.note`, `sungScaleRoot`, `/toada_packs`).
 */
import { getTonicSemitone, type ScaleType } from '../audio/scaleQuantizer';
import { noteNameToMidi } from './noteUtils';

export interface KeySignatureInfo {
  accidentalsCount: number;
  accidentalSymbol: '♯' | '♭' | '';
  badge: string;
}

const MAJOR_KEY_SIGNATURE: ReadonlyArray<{ count: number; symbol: '♯' | '♭' | '' }> = [
  { count: 0, symbol: '' },
  { count: 5, symbol: '♭' },
  { count: 2, symbol: '♯' },
  { count: 3, symbol: '♭' },
  { count: 4, symbol: '♯' },
  { count: 1, symbol: '♭' },
  { count: 6, symbol: '♯' },
  { count: 1, symbol: '♯' },
  { count: 4, symbol: '♭' },
  { count: 3, symbol: '♯' },
  { count: 2, symbol: '♭' },
  { count: 5, symbol: '♯' },
];

export const SHARP_LETTER_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
export const FLAT_LETTER_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

export const SHARP_SOLFEGE_FR = ['Do', 'Do#', 'Ré', 'Ré#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'] as const;
export const FLAT_SOLFEGE_FR = ['Do', 'Réb', 'Ré', 'Mib', 'Mi', 'Fa', 'Solb', 'Sol', 'Lab', 'La', 'Sib', 'Si'] as const;

export const SHARP_SOLFEGE_BR = ['Dó', 'Dó#', 'Ré', 'Ré#', 'Mi', 'Fá', 'Fá#', 'Sol', 'Sol#', 'Lá', 'Lá#', 'Si'] as const;
export const FLAT_SOLFEGE_BR = ['Dó', 'Réb', 'Ré', 'Mib', 'Mi', 'Fá', 'Solb', 'Sol', 'Láb', 'Lá', 'Sib', 'Si'] as const;

/**
 * Calcule le nombre d'altérations à l'armure sur le cycle des quintes pour un couple `(Tonique, Mode)`.
 */
export function getKeySignatureInfo(rootPitchClass: number, mode: ScaleType): KeySignatureInfo {
  const r = ((Math.round(rootPitchClass) % 12) + 12) % 12;
  let relMajor = r;
  if (mode === 'natural_minor' || mode === 'minor' || mode === 'harmonic_minor' || mode === 'pentatonic_minor') {
    relMajor = (r + 3) % 12;
  } else if (mode === 'dorian') {
    relMajor = (r + 10) % 12;
  } else if (mode === 'mixolydian') {
    relMajor = (r + 5) % 12;
  }
  const info = MAJOR_KEY_SIGNATURE[relMajor] ?? { count: 0, symbol: '' };
  const badge = info.count === 0 ? '0 alt.' : `${info.count}${info.symbol}`;
  return { accidentalsCount: info.count, accidentalSymbol: info.symbol, badge };
}

/**
 * Indique si l'affichage UI doit privilégier les bémols (`Bb, Eb, Ab, Db, Gb` / `Sib, Mib, Lab...`)
 * à partir de l'armure de la tonalité active (`accidentalSymbol === '♭'`).
 */
export function shouldPreferFlatsForScale(
  tonicOrRootPc?: string | number | null,
  scaleType?: ScaleType | null
): boolean {
  if (tonicOrRootPc === undefined || tonicOrRootPc === null || tonicOrRootPc === '') {
    return false;
  }
  if (scaleType === 'chromatic') {
    return typeof tonicOrRootPc === 'string' && /^[A-G]b/i.test(tonicOrRootPc.trim());
  }
  const rootPc = typeof tonicOrRootPc === 'number'
    ? ((Math.round(tonicOrRootPc) % 12) + 12) % 12
    : getTonicSemitone(tonicOrRootPc);
  const mode: ScaleType = scaleType ?? 'natural_minor';
  return getKeySignatureInfo(rootPc, mode).accidentalSymbol === '♭';
}

/** Formate une classe de hauteur (0..11) en notation lettre anglo-saxonne (`Bb` vs `A#`). */
export function formatPitchClassLetter(pitchClass: number, preferFlats = false): string {
  const pc = ((Math.round(pitchClass) % 12) + 12) % 12;
  return (preferFlats ? FLAT_LETTER_NAMES : SHARP_LETTER_NAMES)[pc];
}

/** Formate une classe de hauteur (0..11) en solfège FR ou PT-BR (`Sib` vs `La#`, `Fá#` vs `Solb`). */
export function formatPitchClassSolfege(
  pitchClass: number,
  lang: 'fr' | 'br' = 'fr',
  preferFlats = false
): string {
  const pc = ((Math.round(pitchClass) % 12) + 12) % 12;
  if (lang === 'br') {
    return (preferFlats ? FLAT_SOLFEGE_BR : SHARP_SOLFEGE_BR)[pc];
  }
  return (preferFlats ? FLAT_SOLFEGE_FR : SHARP_SOLFEGE_FR)[pc];
}

/** Formate une hauteur MIDI en notation lettre enharmonique UI (`Bb3` vs `A#3`). */
export function formatMidiNoteLabel(midi: number, preferFlats = false): string {
  const rounded = Math.round(midi);
  const octave = Math.floor(rounded / 12) - 1;
  return `${formatPitchClassLetter(rounded, preferFlats)}${octave}`;
}

/** Formate une note stockée ASCII `#` (`'A#3'`) en notation lettre UI (`'Bb3'` si `preferFlats`). */
export function formatStoredNoteLabel(storedNote?: string | null, preferFlats = false): string {
  if (!storedNote || storedNote === '───') {
    return storedNote ?? '';
  }
  const trimmed = storedNote.trim();
  if (!/^[A-Ga-g][#b]?-?\d+$/.test(trimmed)) {
    return storedNote;
  }
  return formatMidiNoteLabel(noteNameToMidi(trimmed), preferFlats);
}

/** Formate une hauteur MIDI en solfège enharmonique UI FR / PT-BR (`Sib3`, `Fa#3`, `Fá#3`). */
export function formatMidiSolfegeLabel(
  midi: number,
  lang: 'fr' | 'br' = 'fr',
  preferFlats = false
): string {
  const rounded = Math.round(midi);
  const octave = Math.floor(rounded / 12) - 1;
  return `${formatPitchClassSolfege(rounded, lang, preferFlats)}${octave}`;
}

/** Formate une note stockée ASCII `#` (`'A#3'`) en solfège enharmonique UI FR / PT-BR. */
export function formatStoredNoteSolfege(
  storedNote: string,
  lang: 'fr' | 'br' = 'fr',
  preferFlats = false
): string {
  const match = (storedNote || 'A3').trim().match(/^([A-Ga-g][#b]?)(-?\d+)$/);
  if (!match) {
    return storedNote;
  }
  const pc = getTonicSemitone(match[1].toUpperCase());
  return `${formatPitchClassSolfege(pc, lang, preferFlats)}${match[2]}`;
}
