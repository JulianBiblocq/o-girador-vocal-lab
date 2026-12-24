/**
 * pole5BridgeCardsSeqSso.ts
 * Fiches `ca-15` (Sequenciador ↔ Cantador) et `ca-16` (SSO Orquestrador & Vue Élève) du Pôle 5.
 */
import { buildCantadorGuideMedia, type GuideActionCard } from './guideTypes';

export const POLE_5_SEQ_AND_SSO_CARDS: readonly GuideActionCard[] = [
  {
    id: 'ca-15',
    code: 'CA-15',
    poleId: 'pole-5',
    level: 'studio',
    bridgeId: 'pont-sequenciador-cantador',
    bridgeAlias: 'pont-cantador-sequenciador',
    title: {
      fr: 'Échanger les Packs Vocaux & le Batuque maître avec Sequenciador',
      pt: 'Trocar Pacotes Vocais & o Batuque mestre com o Sequenciador',
    },
    goal: {
      fr: 'Chanter sur le vrai batuque de Sequenciador et y injecter la ligne vocale calée au millimètre.',
      pt: 'Cantar sobre o batuque real do Sequenciador e injetar nele a linha vocal alinhada com precisão.',
    },
    context: {
      fr: 'Reçoit : piste percussions seules (`baqueAudioUrl`), `/presets`, BPM maître et `/sections`. Envoie : `/toada_packs`, `.wav` Storage `vocalRecordings/`, ancres P-Center et grille harmonique MIDI.',
      pt: 'Recebe: faixa só percussão (`baqueAudioUrl`), `/presets`, BPM mestre e `/sections`. Envia: `/toada_packs`, `.wav` no Storage `vocalRecordings/`, âncoras P-Center e grade harmônica MIDI.',
    },
    steps: {
      fr: [
        'Ouvrez Cantador depuis un preset de Sequenciador (`?presetId=...`) pour hériter du BPM maître et du batuque seul.',
        'Enregistrez et validez vos blocs vocaux avec leurs ancres syllabiques P-Center et leur grille d’accords MIDI.',
        'Publiez vers `/toada_packs` : les prises `.wav` partent dans `vocalRecordings/` et la mélodie apparaît dans Sequenciador.',
        'Cliquez sur le raccourci « Sequenciador » de l’en-tête pour rouvrir directement le morceau lié.',
      ],
      pt: [
        'Abra o Cantador a partir de um preset do Sequenciador (`?presetId=...`) para herdar o BPM mestre e o batuque puro.',
        'Grave e valide os blocos vocais com âncoras silábicas P-Center e grade de acordes MIDI.',
        'Publique em `/toada_packs`: os arquivos `.wav` vão para `vocalRecordings/` e a melodia surge no Sequenciador.',
        'Clique no atalho « Sequenciador » no cabeçalho para reabrir diretamente a música vinculada.',
      ],
    },
    tip: {
      fr: 'Choisissez le mode d’export « Notes complètes » pour entendre la mélodie MIDI et les paroles synchronisées au centre de la Roda.',
      pt: 'Escolha o modo de exportação « Notas completas » para ouvir a melodia MIDI e a letra sincronizada no centro da Roda.',
    },
    media: buildCantadorGuideMedia(
      'ca-15',
      'image',
      'Pont Sequenciador ↔ Cantador : baqueAudioUrl, /toada_packs et ancres P-Center',
      'Ponte Sequenciador ↔ Cantador: baqueAudioUrl, /toada_packs e âncoras P-Center'
    ),
  },
  {
    id: 'ca-16',
    code: 'CA-16',
    poleId: 'pole-5',
    level: 'practice',
    bridgeId: 'pont-orquestrador-sso',
    bridgeAlias: 'pont-orquestrador-sso-axe',
    title: {
      fr: 'Naviguer en SSO 1 clic & partager la Vue Élève (`?mode=eleve`)',
      pt: 'Navegar em SSO 1 clique & compartilhar a Visão Aluno (`?mode=eleve`)',
    },
    goal: {
      fr: 'Passer sans reconnexion entre les applications de la suite O Girador et orienter les membres vers la bonne vue.',
      pt: 'Alternar sem novo login entre os aplicativos da suíte O Girador e direcionar cada membro para a tela certa.',
    },
    context: {
      fr: 'Reçoit : jeton SSO (`getCrossAppAuthToken`) et droits `canWriteCantador` d’Orquestrador. Envoie : navigation 1 clic vers Orquestrador, Organizador, Sequenciador, Afinador, Dançador et lien `?mode=eleve`.',
      pt: 'Recebe: token SSO (`getCrossAppAuthToken`) e permissões `canWriteCantador` do Orquestrador. Envia: navegação em 1 clique para Orquestrador, Organizador, Sequenciador, Afinador, Dançador e link `?mode=eleve`.',
    },
    steps: {
      fr: [
        'Connectez-vous une seule fois dans O Girador : vos droits Mestre, Puxador référent ou Élève s’appliquent automatiquement.',
        'Utilisez le raccourci d’en-tête pour revenir vers Organizador ou basculer vers Sequenciador sans ressaisir votre mot de passe.',
        'Partagez l’URL `?mode=eleve` aux chanteurs pour ouvrir directement l’espace d’entraînement épuré.',
        'Les Mestres et Puxadores référents peuvent basculer à tout moment entre Vue Élève et Studio.',
      ],
      pt: [
        'Faça login uma única vez no O Girador: seus papéis Mestre, Puxador referência ou Aluno aplicam-se automaticamente.',
        'Use o atalho do cabeçalho para voltar ao Organizador ou alternar ao Sequenciador sem digitar senha novamente.',
        'Compartilhe a URL `?mode=eleve` com os cantores para abrir direto o espaço limpo de treino.',
        'Mestres e Puxadores referência podem alternar a qualquer momento entre Visão Aluno e Estúdio.',
      ],
    },
    tip: {
      fr: 'Les permissions `canWriteCantador` se règlent centralement depuis votre association dans Organizador et Orquestrador.',
      pt: 'As permissões `canWriteCantador` são gerenciadas centralmente pela sua associação no Organizador e Orquestrador.',
    },
    media: buildCantadorGuideMedia(
      'ca-16',
      'image',
      'Pont SSO Orquestrador : navigation inter-applications O Girador et Vue Élève',
      'Ponte SSO Orquestrador: navegação entre aplicativos O Girador e Visão Aluno'
    ),
  },
];
