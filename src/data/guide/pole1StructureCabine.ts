/**
 * pole1StructureCabine.ts
 * Pôle 1 du Guide Interactif Cantador (`ca-01` à `ca-03`) :
 * Structure & Atelier Papier 4 Étages (Livret 1), Cabine & Empreinte Puxador (Livret 2) et Découpe T1 / Slicer (Livret 3).
 */
import { buildCantadorGuideMedia, type GuidePoleDef } from './guideTypes';

export const POLE_1_STRUCTURE_CABINE: GuidePoleDef = {
  id: 'pole-1',
  num: '01',
  title: {
    fr: 'Structure, Cabine & Découpe',
    pt: 'Estrutura, Cabine & Recorte',
  },
  subtitle: {
    fr: 'Bâtir la trame Puxador/Coro au Livret 1, enregistrer au diapason de la cloche au Livret 2 et caler le Temps 1 au Livret 3.',
    pt: 'Montar a trama Puxador/Coro no Livreto 1, gravar no diapasão da campana no Livreto 2 e alinhar o Tempo 1 no Livreto 3.',
  },
  cards: [
    {
      id: 'ca-01',
      code: 'CA-01',
      orquestradorId: 'ca-01-diapason-cloche',
      poleId: 'pole-1',
      level: 'studio',
      title: {
        fr: 'Structurer la Toada & régler l’Atelier Papier 4 Étages',
        pt: 'Estruturar a Toada & configurar a Oficina de Papel 4 Andares',
      },
      goal: {
        fr: 'Construire les créneaux alternés Puxador / Coro et verrouiller tempo, mesure et diapason La avant la prise.',
        pt: 'Montar os blocos alternados Puxador / Coro e travar andamento, compasso e diapasão Lá antes da gravação.',
      },
      context: {
        fr: 'Le Livret 1 assemble la frise Conducteur, l’anacrouse, le diapason `referencePitchHz` [415–466 Hz] et la vue Atelier Papier 4 Étages sans écraser la tonique `referencePitch`.',
        pt: 'O Livreto 1 reúne a linha de Regência, a anacruse, o diapasão `referencePitchHz` [415–466 Hz] e a Oficina de Papel 4 Andares sem sobrescrever a tônica `referencePitch`.',
      },
      steps: {
        fr: [
          'Ajoutez ou ordonnez vos créneaux Puxador (#9a3412) et Coro (#0f766e) sur la frise Conducteur.',
          'Réglez pour chaque bloc le nombre de mesures, la signature et la présence d’anacrouse (élan M-1).',
          'Contrôlez le poinçon BPM, la tonalité et le diapason `referencePitchHz` dans l’en-tête Studio.',
          'Ouvrez l’Atelier Papier 4 Étages pour vérifier l’alignement des syllabes sur chaque temps.',
        ],
        pt: [
          'Adicione ou ordene os blocos Puxador (#9a3412) e Coro (#0f766e) na linha de Regência.',
          'Defina para cada bloco o número de compassos, a fórmula e a presença de anacruse (impulso C-1).',
          'Confira o selo de BPM, a tonalidade e o diapasão `referencePitchHz` no cabeçalho Estúdio.',
          'Abra a Oficina de Papel 4 Andares para validar o alinhamento das sílabas em cada tempo.',
        ],
      },
      tip: {
        fr: 'Quand une fiche vient d’Organizador, laissez le cadenas SSOT actif pour conserver un tempo et une structure identiques dans toute la troupe.',
        pt: 'Quando a ficha vier do Organizador, mantenha o cadeado SSOT ativo para preservar o andamento e a estrutura do grupo.',
      },
      media: buildCantadorGuideMedia(
        'ca-01',
        'image',
        'Livret 1 Structure et frise Conducteur Puxador / Coro de Cantador',
        'Livreto 1 Estrutura e linha de Regência Puxador / Coro do Cantador'
      ),
    },
    {
      id: 'ca-02',
      code: 'CA-02',
      orquestradorId: 'ca-02-baque-audio-seul',
      poleId: 'pole-1',
      level: 'studio',
      diagramId: 'cabine-signal-chain',
      shortcut: { fr: 'R (REC) · Espace', pt: 'R (REC) · Espaço' },
      title: {
        fr: 'Enregistrer en Cabine sur le Batuque seul & Empreinte Puxador',
        pt: 'Gravar na Cabine sobre o Batuque puro & Impressão Puxador',
      },
      goal: {
        fr: 'Capter une voix témoin propre et rythmiquement calée, bloc par bloc ou en prise continue.',
        pt: 'Captar uma voz guia limpa e alinhada ao pulso, bloco por bloco ou em tomada contínua.',
      },
      context: {
        fr: 'Au Livret 2, la Cabine diffuse le batuque seul (`baqueAudioUrl`) au casque, calibre l’Empreinte Puxador et mémorise le BPM physique d’enregistrement.',
        pt: 'No Livreto 2, a Cabine reproduz o batuque puro (`baqueAudioUrl`) no fone, calibra a Impressão Puxador e registra o BPM físico da tomada.',
      },
      steps: {
        fr: [
          'Choisissez le mode « Bloc actif » ou « Prise continue » et vérifiez le témoin micro en premier plan.',
          'Activez l’accompagnement percussions seules (`baqueAudioUrl`) ou l’appel précédent dans le casque.',
          'Lancez l’enregistrement, suivez le pré-compte et l’anacrouse, puis réécoutez la prise immédiatement.',
          'Enregistrez ou appliquez votre Empreinte Puxador pour améliorer le suivi F0 sur toutes les phrases suivantes.',
        ],
        pt: [
          'Escolha o modo « Bloco ativo » ou « Tomada contínua » e confira o medidor de microfone.',
          'Ative o acompanhamento só percussão (`baqueAudioUrl`) ou a chamada anterior no fone.',
          'Inicie a gravação, acompanhe a pré-contagem e a anacruse e ouça o resultado na hora.',
          'Salve ou aplique sua Impressão Puxador para refinar a detecção de F0 nas frases seguintes.',
        ],
      },
      tip: {
        fr: 'Privilégiez un casque fermé afin d’éviter que les alfaias ou le clic métronome ne repassent dans la capsule du micro.',
        pt: 'Prefira fone fechado para impedir que as alfaias ou o metrônomo vazem para a cápsula do microfone.',
      },
      media: buildCantadorGuideMedia(
        'ca-02',
        'video',
        'Livret 2 Cabine d’enregistrement vocal et ruban temporel',
        'Livreto 2 Cabine de gravação vocal e fita temporal'
      ),
    },
    {
      id: 'ca-03',
      code: 'CA-03',
      orquestradorId: 'ca-03-boucles-sections',
      poleId: 'pole-1',
      level: 'studio',
      title: {
        fr: 'Caler le Temps 1 (Trim T1) & découper au Slicer',
        pt: 'Alinhar o Tempo 1 (Trim T1) & recortar no Slicer',
      },
      goal: {
        fr: 'Nettoyer respirations et silences parasites tout en garantissant un ancrage rythmique exact au Temps 1.',
        pt: 'Limpar respirações e ruídos mantendo o encaixe rítmico exato no Tempo 1.',
      },
      context: {
        fr: 'Le Livret 3 réunit l’éditeur de forme d’onde (`WaveformTrimEditor`), les poignées Début/Fin, le marqueur T1 et le Slicer multi-blocs pour les prises longues.',
        pt: 'O Livreto 3 reúne o editor de forma de onda (`WaveformTrimEditor`), alças Início/Fim, marcador T1 e o Slicer multiblocos para tomadas longas.',
      },
      steps: {
        fr: [
          'Glissez les poignées Début et Fin pour isoler la phrase chantée sans couper l’attaque consonantique.',
          'Positionnez l’ancre T1 sur l’éclosion réelle du Temps 1 puis contrôlez au clic témoin.',
          'Si vous importez un chant complet, ouvrez le Slicer pour répartir automatiquement chaque tranche sur les créneaux.',
          'Cliquez sur « Extraire Melodia & Letra » pour générer les briques MIDI et ouvrir le Livret 4.',
        ],
        pt: [
          'Arraste as alças Início e Fim para isolar a frase cantada sem cortar o ataque da consoante.',
          'Posicione a âncora T1 na abertura real do Tempo 1 e confira com o clique guia.',
          'Ao importar um canto inteiro, abra o Slicer para distribuir automaticamente cada fatia nos blocos.',
          'Clique em « Extrair Melodia e Letra » para gerar os blocos MIDI e abrir o Livreto 4.',
        ],
      },
      tip: {
        fr: 'Activez le Coupe-bas Studio (90 Hz) dans le tiroir filtres pour supprimer les bruits de pas ou de pied de micro avant l’extraction.',
        pt: 'Ative o Corte de Graves (90 Hz) na gaveta de filtros para remover ruídos de passos antes da extração.',
      },
      media: buildCantadorGuideMedia(
        'ca-03',
        'video',
        'Livret 3 Éditeur de forme d’onde Trim T1 et Slicer multi-blocs',
        'Livreto 3 Editor de forma de onda Trim T1 e Slicer multiblocos'
      ),
    },
  ],
};
