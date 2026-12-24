/**
 * deNorteASulMelodies.ts
 * Séquences mélodiques et syllabiques en Ré Mineur (`Dm`) de la Toada « De Norte a Sul »
 * en Grammaire Vocale v2 (`_`, `'`, `-`, triolets, tenues `───`).
 */
import type { TripletSlot } from '../../types/vocalPack.types';

export interface DemoNoteToken {
  idx: number;
  midi: number;
  note: string;
  syllable?: string;
  isTie?: boolean;
  isMelisma?: boolean;
  tripletSlot?: TripletSlot;
}

export const NEGRO_ANACRUSIS: DemoNoteToken[] = [
  { idx: 9, midi: 60, note: 'C4', syllable: 'Ne-' },
  { idx: 10, midi: 60, note: '───', isTie: true },
  { idx: 11, midi: 60, note: 'C4', syllable: 'gro ' },
  { idx: 12, midi: 60, note: 'C4', syllable: 'vem ', tripletSlot: 1 },
  { idx: 13, midi: 60, note: 'C4', syllable: 'de ', tripletSlot: 2 },
  { idx: 14, midi: 58, note: 'Bb3', syllable: 'Lu-', tripletSlot: 3 },
];

export const NEGRO_MAIN: DemoNoteToken[] = [
  { idx: 0, midi: 57, note: 'A3', syllable: 'an-' },
  { idx: 1, midi: 57, note: '───', isTie: true },
  { idx: 2, midi: 57, note: '───', isTie: true },
  { idx: 3, midi: 53, note: 'F3', syllable: 'da ' },
  { idx: 4, midi: 57, note: 'A3', syllable: 'Tra-' },
  { idx: 5, midi: 57, note: '───', isTie: true },
  { idx: 6, midi: 55, note: 'G3', syllable: 'zen-' },
  { idx: 7, midi: 55, note: '───', isTie: true },
  { idx: 8, midi: 53, note: 'F3', syllable: '_', isMelisma: true },
  { idx: 9, midi: 53, note: '───', isTie: true },
  { idx: 11, midi: 55, note: 'G3', syllable: "do'o " },
  { idx: 12, midi: 55, note: 'G3', syllable: 'ba-' },
  { idx: 13, midi: 55, note: '───', isTie: true },
  { idx: 14, midi: 55, note: 'G3', syllable: 'que ' },
  { idx: 15, midi: 53, note: 'F3', syllable: 'vi-' },
  { idx: 16, midi: 57, note: 'A3', syllable: 'ra-' },
  { idx: 17, midi: 57, note: '───', isTie: true },
  { idx: 18, midi: 57, note: '───', isTie: true },
  { idx: 19, midi: 53, note: 'F3', syllable: 'do ' },
  { idx: 20, midi: 53, note: 'F3', syllable: 'na-' },
  { idx: 21, midi: 52, note: 'E3', syllable: '_', isMelisma: true },
  { idx: 22, midi: 50, note: 'D3', syllable: 'ção ' },
  { idx: 23, midi: 50, note: '───', isTie: true },
  { idx: 24, midi: 50, note: '───', isTie: true },
];

export const TROUXE_MAIN: DemoNoteToken[] = [
  { idx: 5, midi: 53, note: 'F3', syllable: 'Trou-', tripletSlot: 2 },
  { idx: 6, midi: 53, note: 'F3', syllable: "xe'a ", tripletSlot: 3 },
  { idx: 8, midi: 58, note: 'Bb3', syllable: 'cai-' },
  { idx: 9, midi: 58, note: '───', isTie: true },
  { idx: 10, midi: 58, note: 'Bb3', syllable: 'xa, ' },
  { idx: 11, midi: 58, note: 'Bb3', syllable: 'trou-' },
  { idx: 12, midi: 60, note: 'C4', syllable: "xe'o " },
  { idx: 14, midi: 58, note: 'Bb3', syllable: 'gon-' },
  { idx: 15, midi: 57, note: 'A3', syllable: 'guê ' },
  { idx: 16, midi: 57, note: '───', isTie: true },
];

export const MARACA_MAIN: DemoNoteToken[] = [
  { idx: 5, midi: 57, note: 'A3', syllable: 'A ' },
  { idx: 7, midi: 57, note: 'A3', syllable: 'ma-' },
  { idx: 8, midi: 55, note: 'G3', syllable: 'ra-' },
  { idx: 9, midi: 55, note: 'G3', syllable: 'ca ' },
  { idx: 11, midi: 55, note: 'G3', syllable: "e'o " },
  { idx: 12, midi: 55, note: 'G3', syllable: 'tam-' },
  { idx: 14, midi: 57, note: 'A3', syllable: 'bor ' },
  { idx: 15, midi: 57, note: '───', isTie: true },
  { idx: 16, midi: 57, note: '───', isTie: true },
  { idx: 17, midi: 57, note: '───', isTie: true },
  { idx: 18, midi: 57, note: '───', isTie: true },
  { idx: 19, midi: 57, note: '───', isTie: true },
  { idx: 20, midi: 55, note: 'G3', syllable: '_', isMelisma: true },
  { idx: 21, midi: 55, note: '───', isTie: true },
  { idx: 22, midi: 53, note: 'F3', syllable: '_', isMelisma: true },
  { idx: 23, midi: 53, note: '───', isTie: true },
];

export const MAIS_MAIN: DemoNoteToken[] = [
  { idx: 2, midi: 53, note: 'F3', syllable: 'Mais ' },
  { idx: 4, midi: 53, note: 'F3', syllable: 'é ' },
  { idx: 6, midi: 53, note: 'F3', syllable: 'no ' },
  { idx: 8, midi: 58, note: 'Bb3', syllable: 'ba-' },
  { idx: 9, midi: 58, note: 'Bb3', syllable: 'que ' },
  { idx: 11, midi: 58, note: 'Bb3', syllable: 'do ' },
  { idx: 12, midi: 58, note: 'Bb3', syllable: 'ma-' },
  { idx: 13, midi: 60, note: 'C4', syllable: 'ra-' },
  { idx: 14, midi: 58, note: 'Bb3', syllable: 'ca-' },
  { idx: 15, midi: 57, note: 'A3', syllable: 'tu ' },
  { idx: 16, midi: 57, note: '───', isTie: true },
];

export const ESTRELA_MAIN: DemoNoteToken[] = [
  { idx: 3, midi: 52, note: 'E3', syllable: 'Es-' },
  { idx: 4, midi: 57, note: 'A3', syllable: 'tre-' },
  { idx: 5, midi: 57, note: 'A3', syllable: 'la ' },
  { idx: 7, midi: 57, note: 'A3', syllable: 'Bri-' },
  { idx: 8, midi: 55, note: 'G3', syllable: 'lhan-' },
  { idx: 9, midi: 55, note: 'G3', syllable: 'te ' },
  { idx: 11, midi: 55, note: 'G3', syllable: 'Bri-' },
  { idx: 12, midi: 53, note: 'F3', syllable: 'lha ' },
  { idx: 13, midi: 53, note: 'F3', syllable: 'de ' },
  { idx: 14, midi: 55, note: 'G3', syllable: 'nor-' },
  { idx: 15, midi: 55, note: 'G3', syllable: "te'a " },
  { idx: 16, midi: 57, note: 'A3', syllable: 'sul ' },
  { idx: 17, midi: 57, note: '───', isTie: true },
];

export const ENOBAQUE_MAIN: DemoNoteToken[] = [
  { idx: 4, midi: 53, note: 'F3', syllable: 'É ' },
  { idx: 5, midi: 55, note: 'G3', syllable: '_', isMelisma: true },
  { idx: 6, midi: 53, note: 'F3', syllable: 'no ' },
  { idx: 8, midi: 58, note: 'Bb3', syllable: 'ba-' },
  { idx: 9, midi: 58, note: 'Bb3', syllable: 'que ' },
  { idx: 11, midi: 58, note: 'Bb3', syllable: 'do ' },
  { idx: 12, midi: 58, note: 'Bb3', syllable: 'ma-' },
  { idx: 13, midi: 60, note: 'C4', syllable: 'ra-' },
  { idx: 14, midi: 58, note: 'Bb3', syllable: 'ca-' },
  { idx: 15, midi: 57, note: 'A3', syllable: 'tu ' },
  { idx: 16, midi: 57, note: '───', isTie: true },
];

export const SOU_MAIN: DemoNoteToken[] = [
  { idx: 4, midi: 57, note: 'A3', syllable: 'Sou ', tripletSlot: 1 },
  { idx: 5, midi: 57, note: 'A3', syllable: 'ba-', tripletSlot: 2 },
  { idx: 6, midi: 57, note: 'A3', syllable: 'tu-', tripletSlot: 3 },
  { idx: 8, midi: 55, note: 'G3', syllable: 'quei-', tripletSlot: 1 },
  { idx: 9, midi: 55, note: 'G3', syllable: 'ro ', tripletSlot: 2 },
  { idx: 10, midi: 55, note: 'G3', syllable: 'de ', tripletSlot: 3 },
  { idx: 12, midi: 55, note: 'G3', syllable: 'Can-', tripletSlot: 1 },
  { idx: 13, midi: 53, note: 'F3', syllable: 'ga-', tripletSlot: 2 },
  { idx: 14, midi: 52, note: 'E3', syllable: 'rus-', tripletSlot: 3 },
  { idx: 16, midi: 50, note: 'D3', syllable: 'su ' },
  { idx: 17, midi: 50, note: '───', isTie: true },
];
