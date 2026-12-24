/**
 * maracatuYorubaLexicon.ts
 * Termes Yoruba, Afro-brésiliens et Spirituels du Maracatu Nação (11 entrées FR / PT-BR).
 */
import type { LexiconItem } from './lexicon.types';
import { ORIXAS_YORUBA_LEXICON } from './orixasYorubaLexicon';

const TERREIRO_CORTE_LEXICON: LexiconItem[] = [
  {
    id: 'nago',
    category: 'yoruba',
    br: 'Nagô',
    fr: 'Héritage culturel, religieux et linguistique Yorùbá du Nordeste brésilien',
    pt: 'Herança cultural, religiosa e linguística iorubá presente nos terreiros e Nações do Nordeste',
    phonetique: 'Na-gô',
    conseilDiction: "'ô' fermé et soutenu sans diphtongue.",
    conseilDictionPt: "Mantenha o « ô » fechado e firme, sem abrir nem deixar a afinação cair no fim da sustentação.",
    soundCardId: 'open_closed_e_o',
    quizQuestion: "Que désigne le terme « Nagô » à Recife et Olinda ?",
    quizOptions: ["L'héritage yoruba et les Nations", "Une confrérie de marins", "Un tissu brodé", "Le chef de guerre"],
    quizCorrectIndex: 0,
  },
  {
    id: 'calunga',
    category: 'maracatu',
    br: 'Calunga',
    fr: 'Poupée sacrée en bois portée par la Dama do Paço, réceptacle des ancêtres dans le Maracatu Nação',
    pt: 'Boneca sagrada de madeira conduzida pela Dama do Paço, receptáculo da força ancestral no Maracatu Nação',
    phonetique: 'Ca-loun-ga',
    conseilDiction: "Syllabe 'lun' nasalisée 'loun', articulation ferme.",
    conseilDictionPt: "Apoie a sílaba tônica « lun » com nasalidade cheia e evite engolir o « ga » final.",
    soundCardId: 'final_o_e',
    quizQuestion: "Qu'est-ce que la « Calunga » dans une Nação de Maracatu ?",
    quizOptions: ["La poupée sacrée chargée de la force des ancêtres", "Le trône royal", "La cloche double", "La bannière"],
    quizCorrectIndex: 0,
  },
  {
    id: 'dama_do_paco',
    category: 'maracatu',
    br: 'Dama do Paço',
    fr: 'Dame du Palais portant la poupée sacrée Calunga en tête du cortège royal',
    pt: 'Dama do Paço: figura central da corte que conduz e dança com a Calunga sagrada à frente do cortejo',
    phonetique: 'Da-ma dou Pa-ssou',
    conseilDiction: "'do' adouci vers [ʊ], 'ço' doux sans pincer la finale.",
    conseilDictionPt: "Mantenha a ligação fluida em « Dama do Paço » com elevação leve do « o » átono final sem fechar demais.",
    soundCardId: 'final_o_e',
    quizQuestion: "Quel est le rôle crucial de la « Dama do Paço » ?",
    quizOptions: ["Porter la Calunga sacrée devant le cortège royal", "Jouer du gonguê", "Donner le départ", "Couronner la reine"],
    quizCorrectIndex: 0,
  },
  {
    id: 'terreiro',
    category: 'maracatu',
    br: 'Terreiro',
    fr: 'Lieu de culte afro-brésilien où s’ancre la tradition spirituelle du Maracatu Nação',
    pt: 'Espaço sagrado de culto afro-brasileiro onde se enraíza a tradição espiritual do Maracatu Nação',
    phonetique: 'Tèr-hê-i-rou',
    conseilDiction: "Double 'rr' soufflé de la gorge, 'ei' diphtongué avec précision.",
    conseilDictionPt: "Sopre o « rr » com clareza sem raspar a garganta e sustente o ditongo « ei » com estabilidade.",
    soundCardId: 'r_rr',
    quizQuestion: "Qu'est-ce qu'un « Terreiro » ?",
    quizOptions: ["L'espace sacré où s'enracine la tradition", "Une place de marché", "Un instrument", "Une fête profane"],
    quizCorrectIndex: 0,
  },
];

export const MARACATU_YORUBA_LEXICON: LexiconItem[] = [
  ...ORIXAS_YORUBA_LEXICON,
  ...TERREIRO_CORTE_LEXICON,
];
