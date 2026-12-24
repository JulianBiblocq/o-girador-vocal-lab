/**
 * deNorteASulMeta.ts
 * Métadonnées culturelles, paroles balisées `<u>`, phonétique naturelle, lexique bilingue FR | PT-BR,
 * grille d'accords (`Dm`, `Gm`, `A7`, `Dm`) et QCM de la Toada de démonstration « De Norte a Sul ».
 */
import type { ToadaDocument, ToadaLexiconEntry, ToadaQuizItem } from '../../types/toadaDocument.types';
import type { HarmonyConfig, PatternHarmonyGrid } from '../../types/harmony.types';
import { DEMO_TOADA_ID } from './demoSessionState';
import { DE_NORTE_A_SUL_BLOCKS } from './deNorteASulBlocks';

export const DE_NORTE_A_SUL_GLOBAL_HARMONY: PatternHarmonyGrid = {
  measures: [
    { measureIndex: 0, chordsByBeat: { 0: 'Dm', 2: 'Gm' } },
    { measureIndex: 1, chordsByBeat: { 0: 'A7', 2: 'Dm' } },
  ],
};

export const DE_NORTE_A_SUL_HARMONY_CONFIG: HarmonyConfig = {
  enabled: true,
  profile: 'maracatu',
  volume: 0.65,
  muteBass: false,
};

export const DE_NORTE_A_SUL_LEXICON: ToadaLexiconEntry[] = [
  {
    mot: 'Baque Virado',
    traductionFr: 'Rythme emblématique du Maracatu Nação de Recife',
    explication: 'Rythme emblématique du Maracatu Nação — Prononciation : ba-qui vi-ra-dou',
    explicationPt: 'Toque tradicional do Maracatu Nação pernambucano, marcado pelas alfaias e gonguê.',
    phonetique: 'ba-qui vi-ra-dou',
    conseilDiction: 'Adoucissez les finales : « baque » se ferme vers [i] et « virado » vers [ou].',
    conseilDictionPt: 'Arredonde as vogais finais sem forçar a garganta para manter o balanço do cortejo.',
    soundCardId: 'final_o_e',
    categorie: 'maracatu',
  },
  {
    mot: 'Nação',
    traductionFr: 'Nation (lignée traditionnelle et cortège de Maracatu)',
    explication: 'Nation traditionnelle de Maracatu — Prononciation : na-ssa-oun',
    explicationPt: 'Agremiação tradicional de Maracatu de Baque Virado com corte real e batuque próprio.',
    phonetique: 'na-ssa-oun',
    conseilDiction: 'Laissez résonner la diphtongue nasale « ão » dans le masque sans pincer le nez.',
    conseilDictionPt: 'Projete o ditongo nasal « ão » na máscara facial mantendo o sopro contínuo.',
    soundCardId: 'ao_am',
    categorie: 'maracatu',
  },
  {
    mot: 'Gonguê',
    traductionFr: 'Cloche en fer frappée à la baguette, repère d’accordage et de pulsation',
    explication: 'Cloche en fer du Maracatu — Prononciation : gon-gué',
    explicationPt: 'Sino de ferro percutido com baqueta que conduz a linha rítmica e a referência tonal do batuque.',
    phonetique: 'gon-gué',
    conseilDiction: 'Le « ê » final est fermé et projeté, à l’opposé d’un « é » très ouvert.',
    conseilDictionPt: 'Mantenha o « ê » fechado e firme, alinhado à altura do sino.',
    soundCardId: 'open_closed_e_o',
    categorie: 'maracatu',
  },
  {
    mot: 'Caixa',
    traductionFr: 'Caisse claire de guerre (tarol / caixa) du batuque',
    explication: 'Caisse claire du batuque — Prononciation : ca-ï-cha',
    explicationPt: 'Tambor com esteira responsável pela condução contínua e rufos do batuque.',
    phonetique: 'ca-ï-cha',
    conseilDiction: 'En portugais brésilien, le « x » de « caixa » et « trouxe » se prononce « ch » [ʃ].',
    conseilDictionPt: 'Articule o « x » com som claro de « ch » sem interromper a fluidez da sílaba.',
    soundCardId: 'x_ch',
    categorie: 'maracatu',
  },
  {
    mot: 'Brilhante',
    traductionFr: 'Brillante (référence aux nations historiques Estrela Brilhante)',
    explication: 'Brillante — Prononciation : bri-lian-tchi',
    explicationPt: 'Adjetivo ligado às nações históricas de Maracatu Nação de Recife e Igarassu.',
    phonetique: 'bri-lian-tchi',
    conseilDiction: 'Le digramme « lh » se mouille en [ʎ] (comme « ill » dans « famille »).',
    conseilDictionPt: 'Mantenha a consoante palatal « lh » suave para não travar a frase.',
    soundCardId: 'nh_lh',
    categorie: 'nordeste',
  },
  {
    mot: 'Batuqueiro',
    traductionFr: 'Percussionniste du batuque',
    explication: 'Percussionniste du batuque — Prononciation : ba-tou-queï-rou',
    explicationPt: 'Integrante do batuque que toca alfaia, caixa, gonguê, abê ou mineiro no cortejo.',
    phonetique: 'ba-tou-queï-rou',
    conseilDiction: 'Roulez légèrement le « r » intervocalique (un seul battement de langue).',
    conseilDictionPt: 'Use o « r » brando entre vogais para preservar o fraseado em tercina.',
    soundCardId: 'r_rr',
    categorie: 'maracatu',
  },
];

export const DE_NORTE_A_SUL_QUIZ: ToadaQuizItem[] = [
  {
    id: 'demo-qcm-1',
    question: 'D’où vient le chant évoqué dans la première phrase « Negro vem de Luanda » ?',
    options: ['De Luanda (Angola)', 'De Salvador da Bahia', 'De Rio de Janeiro', 'De Lisbonne'],
    correctIndex: 0,
    termeBr: 'Luanda',
    traductionFr: 'Luanda (mémoire afro-atlantique du Maracatu Nação)',
    phonetique: 'lou-an-da',
    extraitTexte: 'Negro vem de Luanda, trazendo o baque virado nação',
    type: 'sens_culturel',
  },
  {
    id: 'demo-qcm-2',
    question: 'Comment se prononce le « x » dans « Trouxe a caixa » ?',
    options: ['Comme « ch » [ʃ] (trossi / caïcha)', 'Comme « ks »', 'Comme « z »', 'Il est muet'],
    correctIndex: 0,
    termeBr: 'Caixa',
    traductionFr: 'Caisse claire du batuque',
    phonetique: 'ca-ï-cha',
    extraitTexte: 'Trouxe a caixa, trouxe o gonguê',
    type: 'phonetique',
  },
  {
    id: 'demo-qcm-3',
    question: 'Quel instrument en fer guide la pulsation et la hauteur dans « Trouxe o gonguê » ?',
    options: ['La cloche en fer (Gonguê)', 'Le surdo de samba', 'La flûte pífano', 'Le berimbau'],
    correctIndex: 0,
    termeBr: 'Gonguê',
    traductionFr: 'Cloche en fer du Maracatu',
    phonetique: 'gon-gué',
    extraitTexte: 'Trouxe a caixa, trouxe o gonguê',
    type: 'traduction_br_fr',
  },
];

export const DE_NORTE_A_SUL_META: Partial<ToadaDocument> = {
  id: DEMO_TOADA_ID,
  titre: 'De Norte a Sul',
  type: 'song',
  nacao: 'Maracatu Nação',
  rythme: 'Baque Virado',
  bpmDefaut: 88,
  signature: '4/4',
  timeSignature: '4/4',
  grammarVersion: 2,
  referencePitchHz: 440,
  tonaliteDefaut: 'Dm',
  tonaliteChanteeOrigine: 'Dm',
  sungScaleRoot: 'D',
  sungScaleMode: 'minor',
  troupeScaleRoot: 'D',
  transpositionSemitones: 0,
  parolesOriginales: [
    '<p><strong><u>Ne</u><u>gro</u> <u>vem</u> <u>de</u> <u>Lu</u><u>an</u><u>da</u>, <u>Tra</u><u>zen</u><u>do</u> o <u>ba</u><u>que</u> <u>vi</u><u>ra</u><u>do</u> <u>na</u><u>ção</u></strong></p>',
    '<p><u>Ne</u><u>gro</u> <u>vem</u> <u>de</u> <u>Lu</u><u>an</u><u>da</u>, <u>Tra</u><u>zen</u><u>do</u> o <u>ba</u><u>que</u> <u>vi</u><u>ra</u><u>do</u> <u>na</u><u>ção</u></p>',
    '<p><strong><u>Trou</u><u>xe</u> a <u>cai</u><u>xa</u>, <u>trou</u><u>xe</u> o <u>gon</u><u>guê</u></strong></p>',
    '<p><u>A</u> <u>ma</u><u>ra</u><u>ca</u> e o <u>tam</u><u>bor</u></p>',
    '<p><strong><u>Mais</u> <u>é</u> <u>no</u> <u>ba</u><u>que</u> <u>do</u> <u>ma</u><u>ra</u><u>ca</u><u>tu</u></strong></p>',
    '<p><u>Es</u><u>tre</u><u>la</u> <u>Bri</u><u>lhan</u><u>te</u> <u>bri</u><u>lha</u> <u>de</u> <u>nor</u><u>te</u> a <u>sul</u></p>',
    '<p><strong><u>É</u> <u>no</u> <u>ba</u><u>que</u> <u>do</u> <u>ma</u><u>ra</u><u>ca</u><u>tu</u></strong></p>',
    '<p><u>Sou</u> <u>ba</u><u>tu</u><u>quei</u><u>ro</u> <u>de</u> <u>Can</u><u>ga</u><u>rus</u><u>su</u></p>',
  ].join(''),
  parolesPhonetiques: DE_NORTE_A_SUL_BLOCKS.map((b) =>
    b.role === 'puxador' ? `<p><strong>${b.assignedPhoneticText}</strong></p>` : `<p>${b.assignedPhoneticText}</p>`
  ).join(''),
  rawTxtCode: DE_NORTE_A_SUL_BLOCKS.map((b) => b.rawLineCode).join('\n'),
  traduction:
    'L’homme noir vient de Luanda, apportant le baque virado de la nation. Il a apporté la caisse claire, le gonguê, le maraca et le tambour. C’est dans le baque du maracatu qu’Estrela Brilhante rayonne du nord au sud ; je suis batuqueiro de Cangarussu.',
  anecdote:
    'Toada classique du répertoire de Maracatu de Baque Virado (Pernambouc). Elle célèbre la filiation afro-atlantique depuis Luanda, les instruments du batuque (caixa, gonguê, maraca, tambour) et la forme responsoriale appel Puxador → réponse Coro.',
  notesLexique: DE_NORTE_A_SUL_LEXICON,
  questionsQcm: DE_NORTE_A_SUL_QUIZ,
  globalHarmonyGrid: DE_NORTE_A_SUL_GLOBAL_HARMONY,
};
