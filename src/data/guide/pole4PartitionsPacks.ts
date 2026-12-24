/**
 * pole4PartitionsPacks.ts
 * Pôle 4 du Guide Interactif Cantador (`ca-10` à `ca-12`) :
 * Partition 2 portées & Tablature 4E, Packs Toadas Cloud & sauvegardes `.json`, Démo 1-clic & Vue Élève.
 */
import { buildCantadorGuideMedia, type GuidePoleDef } from './guideTypes';

export const POLE_4_PARTITIONS_PACKS: GuidePoleDef = {
  id: 'pole-4',
  num: '04',
  title: {
    fr: 'Partitions, Packs & Mode Démo',
    pt: 'Partituras, Pacotes & Modo Demo',
  },
  subtitle: {
    fr: 'Imprimer des partitions 2 portées et Tablatures 4E, publier des packs Cloud et découvrir l’outil en 1 clic.',
    pt: 'Imprimir partituras em 2 pautas e Tablaturas 4E, publicar pacotes na Nuvem e testar o estúdio em 1 clique.',
  },
  cards: [
    {
      id: 'ca-10',
      code: 'CA-10',
      orquestradorId: 'ca-10-partitions-deux-portees',
      poleId: 'pole-4',
      level: 'studio',
      title: {
        fr: 'Imprimer la Partition 2 Portées & la Tablature 4E',
        pt: 'Imprimir a Partitura em 2 Pautas & a Tablatura 4E',
      },
      goal: {
        fr: 'Produire des feuilles claires et imprimables combinant appel Puxador, réponse Coro, paroles alignées et accords.',
        pt: 'Gerar folhas limpas e imprimíveis reunindo solo Puxador, resposta Coro, letra alinhada e acordes.',
      },
      context: {
        fr: 'Cantador génère automatiquement la partition vocale à 2 portées et la Tablature 4 Étages avec tonalité, BPM, diapason `referencePitchHz` et balises `<u>` propres.',
        pt: 'O Cantador gera automaticamente a partitura vocal em 2 pautas e a Tablatura 4 Andares com tom, BPM, diapasão `referencePitchHz` e marcas `<u>` limpas.',
      },
      steps: {
        fr: [
          'Ouvrez le menu « Sauvegarder & Exporter » ou la vue Fiche & Paroles pour prévisualiser le rendu complet.',
          'Vérifiez la clé, le diapason La, les liaisons `_` et les silences explicites `𝄽` sur les deux portées.',
          'Affichez la Tablature 4 Étages lorsque votre troupe préfère une lecture rythmique visuelle par subdivisions.',
          'Imprimez ou exportez en PDF pour le cahier de chants de votre association.',
        ],
        pt: [
          'Abra o menu « Salvar & Exportar » ou a tela Ficha & Letra para pré-visualizar o conjunto.',
          'Confira clave, diapasão Lá, ligaduras `_` e pausas explícitas `𝄽` nas duas pautas.',
          'Exiba a Tablatura 4 Andares quando o grupo preferir leitura rítmica visual por subdivisões.',
          'Imprima ou exporte em PDF para o caderno de cantos da associação.',
        ],
      },
      tip: {
        fr: 'En mode Clair parchemin, les contrastes d’impression respectent les codes pupitres Puxador (#9a3412) et Coro (#0f766e).',
        pt: 'No modo Claro pergaminho, os contrastes de impressão preservam as cores Puxador (#9a3412) e Coro (#0f766e).',
      },
      media: buildCantadorGuideMedia(
        'ca-10',
        'image',
        'Partition vocale deux portées et Tablature 4 Étages',
        'Partitura vocal em duas pautas e Tablatura 4 Andares'
      ),
    },
    {
      id: 'ca-11',
      code: 'CA-11',
      orquestradorId: 'ca-11-packs-toadas-cloud',
      poleId: 'pole-4',
      level: 'studio',
      title: {
        fr: 'Publier un Pack Toada Cloud & sauvegarder / restaurer `.json`',
        pt: 'Publicar um Pacote Toada em Nuvem & salvar / restaurar `.json`',
      },
      goal: {
        fr: 'Archiver ou diffuser toute la Toada (audio, MIDI, paroles, accords, lexique) sans jamais perdre une prise.',
        pt: 'Arquivar ou distribuir toda a Toada (áudio, MIDI, letra, acordes, léxico) sem nunca perder uma tomada.',
      },
      context: {
        fr: 'Chaque pack publié dans `/toada_packs` porte `grammarVersion: 2`, `referencePitchHz` et reste cloisonné au `groupId` ; l’export `.json` garantit une sauvegarde locale intégrale.',
        pt: 'Cada pacote publicado em `/toada_packs` carrega `grammarVersion: 2`, `referencePitchHz` e fica isolado no `groupId`; o `.json` garante backup local integral.',
      },
      steps: {
        fr: [
          'Ouvrez le menu « Sauvegarder & Exporter » dans l’en-tête Studio.',
          'Publiez le Pack Cloud pour rendre la Toada immédiatement accessible aux élèves et à Sequenciador.',
          'Téléchargez un Pack `.json` ou un export audio complet `.wav` pour archiver une version de référence.',
          'Restaurez à tout moment une archive `.json` depuis le menu « Toadas » sans quitter le navigateur.',
        ],
        pt: [
          'Abra o menu « Salvar & Exportar » no cabeçalho do Estúdio.',
          'Publique o Pacote em Nuvem para disponibilizar a Toada na hora aos alunos e ao Sequenciador.',
          'Baixe um Pacote `.json` ou o áudio completo `.wav` para arquivar uma versão de referência.',
          'Restaure qualquer backup `.json` pelo menu « Toadas » sem sair do navegador.',
        ],
      },
      tip: {
        fr: 'L’autosauvegarde IndexedDB protège vos modifications toutes les 800 ms, même en répétition sans réseau.',
        pt: 'O salvamento automático no IndexedDB protege suas edições a cada 800 ms, mesmo em ensaio sem internet.',
      },
      media: buildCantadorGuideMedia(
        'ca-11',
        'image',
        'Menu Sauvegarder, Exporter Pack Toada Cloud et restauration JSON',
        'Menu Salvar, Exportar Pacote Toada Nuvem e restauração JSON'
      ),
    },
    {
      id: 'ca-12',
      code: 'CA-12',
      orquestradorId: 'ca-12-ponts-organizador-sequenciador',
      poleId: 'pole-4',
      level: 'practice',
      title: {
        fr: 'Explorer la démo 1-clic « De Norte a Sul » & la Vue Élève',
        pt: 'Explorar a demo 1-clique « De Norte a Sul » & a Visão Aluno',
      },
      goal: {
        fr: 'Tester immédiatement tous les écrans de Cantador (Livrets 1 à 5) sans compte Cloud et sans écraser ses projets.',
        pt: 'Testar de imediato todas as telas do Cantador (Livretos 1 a 5) sem conta em Nuvem e sem sobrescrever seus projetos.',
      },
      context: {
        fr: 'Le preset « De Norte a Sul » (88 BPM, Ré Mineur, 12 blocs, voix formantique en RAM) se lance en un clic depuis le menu Toadas ou via `?demo=1`.',
        pt: 'O preset « De Norte a Sul » (88 BPM, Ré Menor, 12 blocos, voz formântica em RAM) abre em 1 clique no menu Toadas ou via `?demo=1`.',
      },
      steps: {
        fr: [
          'Ouvrez le menu « Toadas » en haut à gauche et cliquez sur « Charger la Toada de démo (De Norte a Sul) ».',
          'Parcourez les 5 Livrets : frise 12 blocs, onde découpable, Piano Roll 60 FPS, accords, lexique et QCM.',
          'Lancez `?demo=1&mode=eleve` pour présenter l’interface épurée dédiée aux chanteurs du groupe.',
          'En session `?demo=1`, votre dernière Toada locale reste intacte dans IndexedDB.',
        ],
        pt: [
          'Abra o menu « Toadas » no topo esquerdo e clique em « Carregar Toada de demonstração (De Norte a Sul) ».',
          'Percorra os 5 Livretos: regência de 12 blocos, onda recortável, Piano Roll 60 FPS, acordes, léxico e quiz.',
          'Abra `?demo=1&mode=eleve` para apresentar a interface limpa dedicada aos cantores do grupo.',
          'Na sessão `?demo=1`, sua última Toada local permanece intacta no IndexedDB.',
        ],
      },
      tip: {
        fr: 'Combinez `?demo=1&lang=pt&livret=melodia` pour ouvrir directement un atelier précis dans la langue voulue.',
        pt: 'Combine `?demo=1&lang=pt&livret=melodia` para abrir diretamente uma oficina específica no idioma desejado.',
      },
      media: buildCantadorGuideMedia(
        'ca-12',
        'image',
        'Menu Toadas avec chargement 1-clic de la démo De Norte a Sul et Vue Élève',
        'Menu Toadas com abertura em 1 clique da demo De Norte a Sul e Visão Aluno'
      ),
    },
  ],
};
