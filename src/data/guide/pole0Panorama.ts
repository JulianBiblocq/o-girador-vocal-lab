/**
 * pole0Panorama.ts
 * Pôle 0 (Panorama) du Guide Interactif de Cantador : promesse autonome et connectée,
 * 4 piliers vocaux et 2 parcours types (Mestre / Puxador Référent & Chanteur / Élève).
 */
import type { GuidePanoramaDef, GuidePoleDef } from './guideTypes';

export const CANTADOR_PANORAMA: GuidePanoramaDef = {
  promise: {
    fr: 'Cantador fonctionne en toute autonomie 100 % hors-ligne pour enregistrer, découper et répéter vos Toadas, et se relie en un clic aux applications de la suite O Girador pour partager fiches, diapason et packs vocaux.',
    pt: 'O Cantador funciona de forma autônoma 100 % offline para gravar, recortar e ensaiar suas Toadas, e conecta-se em um clique aos aplicativos da suíte O Girador para compartilhar fichas, diapasão e pacotes vocais.',
  },
  pillars: [
    {
      id: 'structure-papier',
      icon: 'layers',
      title: {
        fr: 'Structure & Atelier Papier 4 Étages',
        pt: 'Estrutura & Oficina de Papel 4 Andares',
      },
      description: {
        fr: 'Organisez vos appels Puxador et réponses Coro en créneaux séquentiels, avec anacrouse, triolets et cadenas SSOT.',
        pt: 'Organize chamadas do Puxador e respostas do Coro em blocos sequenciais, com anacruse, tercinas e cadeado SSOT.',
      },
    },
    {
      id: 'cabine-decoupe',
      icon: 'mic',
      title: {
        fr: 'Cabine, Diapason La & Découpe T1',
        pt: 'Cabine, Diapasão Lá & Recorte T1',
      },
      description: {
        fr: 'Enregistrez sur le batuque seul calé sur `referencePitchHz` [415–466 Hz], puis ajustez le Temps 1 au Slicer.',
        pt: 'Grave sobre o batuque puro alinhado a `referencePitchHz` [415–466 Hz] e ajuste o Tempo 1 no Slicer.',
      },
    },
    {
      id: 'piano-roll-v2',
      icon: 'music',
      title: {
        fr: 'Piano Roll 60 FPS & Grammaire v2',
        pt: 'Piano Roll 60 FPS & Gramática v2',
      },
      description: {
        fr: 'Affinez la hauteur en Melodyne (`_`), arbitrez au Cherche-Notes et posez accords MIDI, élisions et lexique.',
        pt: 'Ajuste a afinação no Melodyne (`_`), arbitre no Busca-Notas e adicione acordes MIDI, elisões e léxico.',
      },
    },
    {
      id: 'treino-ponts',
      icon: 'cloud',
      title: {
        fr: 'Entraînement, Diction & Ponts O Girador',
        pt: 'Treino, Dicção & Pontes O Girador',
      },
      description: {
        fr: 'Letra ao Vivo 75/88/100 %, 6 cartes PT-BR, Miroir Mestre → Moi, Ambitus et ponts vers Organizador, Afinador et Sequenciador.',
        pt: 'Letra ao Vivo 75/88/100 %, 6 cartões PT-BR, Espelho Mestre → Eu, Âmbito e pontes com Organizador, Afinador e Sequenciador.',
      },
    },
  ],
  tracks: [
    {
      id: 'studio',
      badge: {
        fr: 'Parcours Studio · Mestre / Puxador Référent',
        pt: 'Percurso Estúdio · Mestre / Puxador Referência',
      },
      title: {
        fr: 'Construire une Toada complète et publier le pack vocal pour tout le groupe',
        pt: 'Montar uma Toada completa e publicar o pacote vocal para todo o grupo',
      },
      points: {
        fr: [
          'Structurez les 12 créneaux Puxador/Coro au Livret 1 ou importez directement une fiche depuis Organizador.',
          'Enregistrez en Cabine sur le batuque seul (`baqueAudioUrl`) avec Empreinte Puxador, puis calez le Temps 1 au Livret 3.',
          'Corrigez les notes au Piano Roll 60 FPS (Melodyne `_`, Cherche-Notes Arbitre, accords MIDI) en Grammaire Vocale v2.',
          'Publiez le Pack Toada (`/toada_packs`), la partition 2 portées et la Tablature 4E pour Organizador et Sequenciador.',
        ],
        pt: [
          'Estruture os 12 blocos Puxador/Coro no Livreto 1 ou importe diretamente uma ficha do Organizador.',
          'Grave na Cabine sobre o batuque puro (`baqueAudioUrl`) com Impressão Puxador e alinhe o Tempo 1 no Livreto 3.',
          'Ajuste as notas no Piano Roll 60 FPS (Melodyne `_`, Busca-Notas Árbitro, acordes MIDI) em Gramática Vocal v2.',
          'Publique o Pacote Toada (`/toada_packs`), a partitura em 2 pautas e a Tablatura 4E para Organizador e Sequenciador.',
        ],
      },
    },
    {
      id: 'practice',
      badge: {
        fr: 'Parcours Pratique · Chanteur / Élève (`?mode=eleve`)',
        pt: 'Percurso Prática · Cantor / Aluno (`?mode=eleve`)',
      },
      title: {
        fr: 'Mémoriser les paroles, la justesse et la diction brésilienne à son rythme',
        pt: 'Memorizar a letra, a afinação e a dicção brasileira no seu próprio ritmo',
      },
      points: {
        fr: [
          'Ouvrez la démo 1-clic « De Norte a Sul » ou la Toada du groupe dans la vue épurée `?mode=eleve` sans risque de dérégler le projet.',
          'Mesurez votre tessiture dans Mon Ambitus pour vérifier la compatibilité et l’écart conseillé en demi-tons.',
          'Répétez sur Letra ao Vivo par paliers 75 → 88 → 100 % ou note par note dans l’Accordeur Vocal Lent.',
          'Affinez les sons du Nordeste avec les 6 cartes phonétiques, le Miroir Audio Mestre → Moi et les 3 Jeux de Voix.',
        ],
        pt: [
          'Abra a demonstração em 1 clique « De Norte a Sul » ou a Toada do grupo na visão limpa `?mode=eleve` sem alterar o projeto.',
          'Meça sua tessitura em Meu Âmbito para conferir o encaixe e o desvio sugerido em semitons.',
          'Ensaie no Letra ao Vivo por patamares 75 → 88 → 100 % ou nota a nota no Afinador Vocal Lento.',
          'Refine os sons do Nordeste com os 6 cartões fonéticos, o Espelho de Áudio Mestre → Eu e os 3 Jogos de Voz.',
        ],
      },
    },
  ],
};

export const POLE_0_PANORAMA: GuidePoleDef = {
  id: 'panorama',
  num: '00',
  title: {
    fr: 'Panorama Cantador',
    pt: 'Panorama Cantador',
  },
  subtitle: {
    fr: 'Vue d’ensemble du laboratoire vocal autonome & connecté, des 4 piliers et des 2 parcours métiers.',
    pt: 'Visão geral do laboratório vocal autônomo e conectado, dos 4 pilares e dos 2 percursos de uso.',
  },
  cards: [],
};
