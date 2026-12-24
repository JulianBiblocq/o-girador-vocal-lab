/**
 * deNorteASulBlocks.ts
 * Les 12 créneaux alternés Question (Puxador `#9a3412`) → Réponse (Coro `#0f766e`)
 * de la Toada de démonstration « De Norte a Sul » (Ré Mineur, 88 BPM, Grammaire Vocale v2).
 */
import type { VocalRole, PatternHarmonyGrid } from '../../types/toadaProject.types';
import {
  NEGRO_ANACRUSIS,
  NEGRO_MAIN,
  TROUXE_MAIN,
  MARACA_MAIN,
  MAIS_MAIN,
  ESTRELA_MAIN,
  ENOBAQUE_MAIN,
  SOU_MAIN,
  type DemoNoteToken,
} from './deNorteASulMelodies';

export type { DemoNoteToken };

export interface DemoBlockBlueprint {
  id: string;
  cardIndex: number;
  name: string;
  role: VocalRole;
  measuresCount: 1 | 2;
  hasAnacrusis: boolean;
  anacrusisBeats: number;
  rawLineCode: string;
  assignedLyricsText: string;
  assignedPhoneticText: string;
  harmonyGrid: PatternHarmonyGrid;
  anacrusisNotes: DemoNoteToken[];
  mainNotes: DemoNoteToken[];
}

const HARMONY_DM_2M: PatternHarmonyGrid = {
  measures: [
    { measureIndex: 0, chordsByBeat: { 0: 'Dm', 2: 'Gm' } },
    { measureIndex: 1, chordsByBeat: { 0: 'A7', 2: 'Dm' } },
  ],
};

const HARMONY_DM_1M: PatternHarmonyGrid = {
  measures: [{ measureIndex: 0, chordsByBeat: { 0: 'Dm', 2: 'Gm' } }],
};

const HARMONY_A7_DM_1M: PatternHarmonyGrid = {
  measures: [{ measureIndex: 0, chordsByBeat: { 0: 'A7', 2: 'Dm' } }],
};

export const DE_NORTE_A_SUL_BLOCKS: DemoBlockBlueprint[] = [
  {
    id: 'demo-pat-01-pux-negro', cardIndex: 0, name: 'Negro', role: 'puxador', measuresCount: 2, hasAnacrusis: true, anacrusisBeats: 2,
    rawLineCode: "*[3]0 Negro [4]vem de Lu[1]anda [2]Trazen[3]_ do'o [4]baque vir[1]ado [2]nação*",
    assignedLyricsText: "Negro vem de Luanda Trazendo'o baque virado nação",
    assignedPhoneticText: 'Négrou vein di louanda trazendou baqui viradou naçan',
    harmonyGrid: HARMONY_DM_2M, anacrusisNotes: NEGRO_ANACRUSIS, mainNotes: NEGRO_MAIN,
  },
  {
    id: 'demo-pat-02-cor-negro', cardIndex: 1, name: 'Negro', role: 'coro', measuresCount: 2, hasAnacrusis: true, anacrusisBeats: 2,
    rawLineCode: "[3]0 Negro [4]vem de Lu[1]anda [2]Trazen[3]_ do'o [4]baque vir[1]ado [2]nação [3]0 [4]0",
    assignedLyricsText: "Negro vem de Luanda Trazendo'o baque virado nação",
    assignedPhoneticText: 'Négrou vein di louanda trazendou baqui viradou naçan',
    harmonyGrid: HARMONY_DM_2M, anacrusisNotes: NEGRO_ANACRUSIS, mainNotes: NEGRO_MAIN,
  },
  {
    id: 'demo-pat-03-pux-trouxe', cardIndex: 2, name: 'Trouxe', role: 'puxador', measuresCount: 1, hasAnacrusis: false, anacrusisBeats: 0,
    rawLineCode: "*[1]0 [2]0 Trouxe'a [3]caixa, Trouxe'o [4]gonguê*",
    assignedLyricsText: "Trouxe'a caixa, Trouxe'o gonguê",
    assignedPhoneticText: 'Trossi a caïcha, trossi ou gongué',
    harmonyGrid: HARMONY_DM_1M, anacrusisNotes: [], mainNotes: TROUXE_MAIN,
  },
  {
    id: 'demo-pat-04-cor-maraca', cardIndex: 3, name: 'A maraca', role: 'coro', measuresCount: 2, hasAnacrusis: false, anacrusisBeats: 0,
    rawLineCode: "[1]0 [2]0 A ma[3]raca e'o [4]tambor [1]_ [2]_ [3]_ [4]_",
    assignedLyricsText: "A maraca e'o tambor",
    assignedPhoneticText: 'A maraca i ou tambor',
    harmonyGrid: HARMONY_DM_2M, anacrusisNotes: [], mainNotes: MARACA_MAIN,
  },
  {
    id: 'demo-pat-05-pux-mais', cardIndex: 4, name: 'Mais', role: 'puxador', measuresCount: 1, hasAnacrusis: false, anacrusisBeats: 0,
    rawLineCode: '*[1]0 Mais [2]é no [3]baque do [4]maracatu*',
    assignedLyricsText: 'Mais é no baque do maracatu',
    assignedPhoneticText: 'Mas é nou baqui dou maracatou',
    harmonyGrid: HARMONY_DM_1M, anacrusisNotes: [], mainNotes: MAIS_MAIN,
  },
  {
    id: 'demo-pat-06-cor-estrela', cardIndex: 5, name: 'Estrela', role: 'coro', measuresCount: 1, hasAnacrusis: false, anacrusisBeats: 0,
    rawLineCode: "[1]0 Es[2]trela Bri[3]lhante Brilha [4]de norte'a sul",
    assignedLyricsText: "Estrela Brilhante Brilha de norte'a sul",
    assignedPhoneticText: 'Istrela brilianti brilia di norti a soul',
    harmonyGrid: HARMONY_A7_DM_1M, anacrusisNotes: [], mainNotes: ESTRELA_MAIN,
  },
  {
    id: 'demo-pat-07-pux-enobaque', cardIndex: 6, name: 'É no baque', role: 'puxador', measuresCount: 1, hasAnacrusis: false, anacrusisBeats: 0,
    rawLineCode: '*[1]0 [2]É no [3]baque do [4]maracatu*',
    assignedLyricsText: 'É no baque do maracatu',
    assignedPhoneticText: 'É nou baqui dou maracatou',
    harmonyGrid: HARMONY_DM_1M, anacrusisNotes: [], mainNotes: ENOBAQUE_MAIN,
  },
  {
    id: 'demo-pat-08-cor-sou', cardIndex: 7, name: 'Sou batuqueiro', role: 'coro', measuresCount: 1, hasAnacrusis: false, anacrusisBeats: 0,
    rawLineCode: '[1]0 [2]Sou batu[3]queiro de [4]Cangarussu',
    assignedLyricsText: 'Sou batuqueiro de Cangarussu',
    assignedPhoneticText: 'So batouqueïrou di Cangaroussou',
    harmonyGrid: HARMONY_A7_DM_1M, anacrusisNotes: [], mainNotes: SOU_MAIN,
  },
  {
    id: 'demo-pat-09-pux-mais-bis', cardIndex: 8, name: 'Mais (bis)', role: 'puxador', measuresCount: 1, hasAnacrusis: false, anacrusisBeats: 0,
    rawLineCode: '*[1]0 Mais [2]é no [3]baque do [4]maracatu*',
    assignedLyricsText: 'Mais é no baque do maracatu',
    assignedPhoneticText: 'Mas é nou baqui dou maracatou',
    harmonyGrid: HARMONY_DM_1M, anacrusisNotes: [], mainNotes: MAIS_MAIN,
  },
  {
    id: 'demo-pat-10-cor-estrela-bis', cardIndex: 9, name: 'Estrela (bis)', role: 'coro', measuresCount: 1, hasAnacrusis: false, anacrusisBeats: 0,
    rawLineCode: "[1]0 Es[2]trela Bri[3]lhante Brilha [4]de norte'a sul",
    assignedLyricsText: "Estrela Brilhante Brilha de norte'a sul",
    assignedPhoneticText: 'Istrela brilianti brilia di norti a soul',
    harmonyGrid: HARMONY_A7_DM_1M, anacrusisNotes: [], mainNotes: ESTRELA_MAIN,
  },
  {
    id: 'demo-pat-11-pux-enobaque-bis', cardIndex: 10, name: 'É no baque (bis)', role: 'puxador', measuresCount: 1, hasAnacrusis: false, anacrusisBeats: 0,
    rawLineCode: '*[1]0 [2]É no [3]baque do [4]maracatu*',
    assignedLyricsText: 'É no baque do maracatu',
    assignedPhoneticText: 'É nou baqui dou maracatou',
    harmonyGrid: HARMONY_DM_1M, anacrusisNotes: [], mainNotes: ENOBAQUE_MAIN,
  },
  {
    id: 'demo-pat-12-cor-sou-bis', cardIndex: 11, name: 'Sou batuqueiro (bis)', role: 'coro', measuresCount: 1, hasAnacrusis: false, anacrusisBeats: 0,
    rawLineCode: '[1]0 [2]Sou batu[3]queiro de [4]Cangarussu',
    assignedLyricsText: 'Sou batuqueiro de Cangarussu',
    assignedPhoneticText: 'So batouqueïrou di Cangaroussou',
    harmonyGrid: HARMONY_A7_DM_1M, anacrusisNotes: [], mainNotes: SOU_MAIN,
  },
];
