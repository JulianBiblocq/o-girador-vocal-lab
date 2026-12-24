/**
 * pole5EcosystemBridges.ts
 * Pôle 5 OBLIGATOIRE du Guide Interactif Cantador (`ca-13` à `ca-16`) :
 * Les 4 ponts concrets (reçu ↔ envoyé) entre Cantador et l'écosystème O Girador.
 */
import { buildCantadorGuideMedia, type GuidePoleDef } from './guideTypes';
import { POLE_5_SEQ_AND_SSO_CARDS } from './pole5BridgeCardsSeqSso';

export const POLE_5_ECOSYSTEM_BRIDGES: GuidePoleDef = {
  id: 'pole-5',
  num: '05',
  title: {
    fr: 'Ponts avec l’Écosystème O Girador',
    pt: 'Pontes com o Ecossistema O Girador',
  },
  subtitle: {
    fr: 'Ce que Cantador reçoit et envoie concrètement avec Organizador, Afinador, Sequenciador et Orquestrador.',
    pt: 'O que o Cantador recebe e envia concretamente com Organizador, Afinador, Sequenciador e Orquestrador.',
  },
  cards: [
    {
      id: 'ca-13',
      code: 'CA-13',
      poleId: 'pole-5',
      level: 'studio',
      bridgeId: 'pont-organizador-cantador',
      diagramId: 'ecosystem-bridges',
      title: {
        fr: 'Synchroniser les fiches & le Varal avec Organizador',
        pt: 'Sincronizar fichas & o Varal com o Organizador',
      },
      goal: {
        fr: 'Éviter toute double saisie entre le répertoire associatif d’Organizador et le studio vocal Cantador.',
        pt: 'Evitar redigitação entre o repertório associativo do Organizador e o estúdio vocal Cantador.',
      },
      context: {
        fr: 'Reçoit : `/documents`, `rawTxtCode`, `parolesOriginales`, cadenas SSOT BPM/Tonalité. Envoie : Grammaire Vocale v2, `notesLexique`, `questionsQcm` et fiches prêtes pour le Varal.',
        pt: 'Recebe: `/documents`, `rawTxtCode`, `parolesOriginales`, cadeado SSOT BPM/Tom. Envia: Gramática Vocal v2, `notesLexique`, `questionsQcm` e fichas prontas para o Varal.',
      },
      steps: {
        fr: [
          'Depuis le menu « Toadas », ouvrez la bibliothèque « Toadas Organizador » de votre association.',
          'Importez une fiche `/documents` : le BPM, la tonalité et les créneaux Puxador/Coro se verrouillent automatiquement.',
          'Complétez les mélodies, le lexique culturel (`notesLexique`) et les questions QCM (`questionsQcm`).',
          'Cliquez sur « Synchroniser vers Organizador » pour mettre à jour le Varal des élèves sans écraser l’audio.',
        ],
        pt: [
          'Pelo menu « Toadas », abra a biblioteca « Toadas Organizador » da sua associação.',
          'Importe uma ficha `/documents`: BPM, tonalidade e blocos Puxador/Coro alinham-se automaticamente.',
          'Complete melodias, léxico cultural (`notesLexique`) e questões de quiz (`questionsQcm`).',
          'Clique em « Sincronizar com Organizador » para atualizar o Varal dos alunos sem apagar o áudio.',
        ],
      },
      tip: {
        fr: 'Les balises `<u>` de début de syllabe dans `parolesOriginales` préservent un texte sans tirets sur les fiches élèves du Varal.',
        pt: 'As tags `<u>` de início de sílaba em `parolesOriginales` preservam o texto limpo sem hífens nas fichas do Varal.',
      },
      media: buildCantadorGuideMedia(
        'ca-13',
        'image',
        'Pont Organizador ↔ Cantador : import /documents, cadenas SSOT et synchronisation Varal',
        'Ponte Organizador ↔ Cantador: importação /documents, cadeado SSOT e sincronização Varal'
      ),
    },
    {
      id: 'ca-14',
      code: 'CA-14',
      poleId: 'pole-5',
      level: 'practice',
      bridgeId: 'pont-afinador-cantador',
      title: {
        fr: 'Partager le Diapason La (`referencePitchHz`) & l’Ambitus avec Afinador',
        pt: 'Compartilhar o Diapasão Lá (`referencePitchHz`) & o Âmbito com o Afinador',
      },
      goal: {
        fr: 'Chanter exactement sur la hauteur acoustique de la cloche et garder un profil vocal cohérent sur tous vos appareils.',
        pt: 'Cantar exatamente na altura acústica da campana e manter seu perfil vocal sincronizado em todos os dispositivos.',
      },
      context: {
        fr: 'Reçoit : diapason officiel `referencePitchHz` [415–466 Hz] publié par Afinador (`/groups/{groupId}/config/batuqueTuning`). Envoie : profil vocal `vocalProfile` (ambitus validé).',
        pt: 'Recebe: diapasão oficial `referencePitchHz` [415–466 Hz] publicado pelo Afinador (`/groups/{groupId}/config/batuqueTuning`). Envia: perfil vocal `vocalProfile` (âmbito validado).',
      },
      steps: {
        fr: [
          'Vérifiez le poinçon Diapason dans l’en-tête : Cantador adopte automatiquement le `referencePitchHz` de la troupe.',
          'En séance libre, ajustez manuellement la fréquence entre 415 et 466 Hz sans modifier la tonique `referencePitch`.',
          'Terminez votre parcours Mon Ambitus : votre `vocalProfile` est synchronisé et réhydraté automatiquement sur vos sessions.',
        ],
        pt: [
          'Confira o selo Diapasão no cabeçalho: o Cantador adota automaticamente o `referencePitchHz` do grupo.',
          'Em sessão livre, ajuste manualmente entre 415 e 466 Hz sem alterar a nota tônica `referencePitch`.',
          'Conclua a jornada Meu Âmbito: seu `vocalProfile` é sincronizado e restaurado automaticamente nas sessões.',
        ],
      },
      tip: {
        fr: 'Cantador enregistre aussi `recordedAtPitchHz` sur chaque prise afin que la transposition reste juste si la cloche change.',
        pt: 'O Cantador também grava `recordedAtPitchHz` em cada tomada para manter a transposição exata se a campana mudar.',
      },
      media: buildCantadorGuideMedia(
        'ca-14',
        'image',
        'Pont Afinador ↔ Cantador : diapason referencePitchHz et profil vocal',
        'Ponte Afinador ↔ Cantador: diapasão referencePitchHz e perfil vocal'
      ),
    },
    ...POLE_5_SEQ_AND_SSO_CARDS,
  ],
};
