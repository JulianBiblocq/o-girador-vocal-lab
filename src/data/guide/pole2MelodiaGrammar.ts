/**
 * pole2MelodiaGrammar.ts
 * Pôle 2 du Guide Interactif Cantador (`ca-04` à `ca-06`) :
 * Piano Roll 60 FPS & Melodyne (`_`), Cherche-Notes Arbitre & bijection `<u>` ↔ `-`, Accords MIDI & Lexique/Quiz.
 */
import { buildCantadorGuideMedia, type GuidePoleDef } from './guideTypes';

export const POLE_2_MELODIA_GRAMMAR: GuidePoleDef = {
  id: 'pole-2',
  num: '02',
  title: {
    fr: 'Mélodie, Piano Roll & Grammaire v2',
    pt: 'Melodia, Piano Roll & Gramática v2',
  },
  subtitle: {
    fr: 'Sculpter la ligne vocale à 60 FPS, retoucher en Melodyne, arbitrer les notes douteuses et harmoniser en MIDI.',
    pt: 'Esculpir a linha vocal a 60 FPS, ajustar no Melodyne, arbitrar notas duvidosas e harmonizar em MIDI.',
  },
  cards: [
    {
      id: 'ca-04',
      code: 'CA-04',
      orquestradorId: 'ca-04-piano-roll-mestre-coro',
      poleId: 'pole-2',
      level: 'studio',
      diagramId: 'vocal-grammar-v2',
      shortcut: { fr: 'Clic droit (Outils) · Ctrl+Z', pt: 'Clique direito (Ferramentas) · Ctrl+Z' },
      title: {
        fr: 'Éditer le Piano Roll 60 FPS & retoucher en Melodyne (`_`)',
        pt: 'Editar o Piano Roll 60 FPS & ajustar no Melodyne (`_`)',
      },
      goal: {
        fr: 'Aligner chaque brique mélodique sur la courbe vocale verte et lier les mélismes sans casser le naturel de la voix.',
        pt: 'Alinhar cada bloco melódico à curva vocal verde e ligar melismas sem perder a naturalidade da voz.',
      },
      context: {
        fr: 'Le Livret 4 superpose les briques MIDI en Grammaire Vocale v2 (`0` silence `𝄽`, `_` tenue/mélisme, `-` coupe syllabique, `\'` élision) et la retouche VariAudio / Melodyne.',
        pt: 'O Livreto 4 sobrepõe os blocos MIDI em Gramática Vocal v2 (`0` pausa `𝄽`, `_` sustentação/melisma, `-` hífen silábico, `\'` elisão) e o ajuste VariAudio / Melodyne.',
      },
      steps: {
        fr: [
          'Glissez une brique verticalement pour corriger la hauteur ou étirez son bord pour ajuster sa durée.',
          'Utilisez `_` pour prolonger une voyelle ou glisser en mélisme legato sans ré-attaque syllabique.',
          'Créez une zone Melodyne `[In ── Out]` ou dosez le curseur de justesse (0 % brute à 100 % calée).',
          'Basculez entre « Voix seule », « Guide MIDI » et « Voix + Guide » pour valider la justesse.',
        ],
        pt: [
          'Arraste um bloco na vertical para corrigir a altura ou estique sua borda para ajustar a duração.',
          'Use `_` para sustentar uma vogal ou deslizar em melisma legato sem novo ataque silábico.',
          'Crie uma zona Melodyne `[In ── Out]` ou dose o controle de afinação (0 % bruta a 100 % cravada).',
          'Alterne entre « Só Voz », « Só Guia MIDI » e « Voz + Guia » para validar a afinação.',
        ],
      },
      tip: {
        fr: 'Un réglage Melodyne entre 40 % et 60 % corrige une légère dérive tout en préservant le grain expressif du puxador.',
        pt: 'Um ajuste Melodyne entre 40 % e 60 % corrige desvios leves preservando o timbre expressivo do puxador.',
      },
      media: buildCantadorGuideMedia(
        'ca-04',
        'video',
        'Livret 4 Piano Roll 60 FPS avec courbe vocale et zones Melodyne',
        'Livreto 4 Piano Roll 60 FPS com curva vocal e zonas Melodyne'
      ),
    },
    {
      id: 'ca-05',
      code: 'CA-05',
      orquestradorId: 'ca-05-coupe-syllabique-varal',
      poleId: 'pole-2',
      level: 'studio',
      title: {
        fr: 'Arbitrer au Cherche-Notes & vérifier la bijection `<u>` ↔ `-`',
        pt: 'Arbitrar no Busca-Notas & conferir a bijeção `<u>` ↔ `-`',
      },
      goal: {
        fr: 'Lever tout doute sur une note rapide ou ornée et garantir une découpe syllabique identique entre Varal et Atelier Papier.',
        pt: 'Resolver dúvidas em notas rápidas ou ornamentadas e garantir divisão silábica idêntica entre Varal e Oficina de Papel.',
      },
      context: {
        fr: 'Le tiroir Cherche-Notes Arbitre ralentit la boucle sur les notes signalées incertaines, tandis que `<u>` marque chaque attaque syllabique en bijection `1:1` avec `-`.',
        pt: 'A gaveta Busca-Notas Árbitro desacelera o loop nas notas sinalizadas incertas, enquanto `<u>` marca cada ataque silábico em bijeção `1:1` com `-`.',
      },
      steps: {
        fr: [
          'Ouvrez le Cherche-Notes Arbitre depuis la barre du Piano Roll pour isoler les notes marquées en doute.',
          'Comparez la voix ralentie et la note cible candidate puis validez la hauteur retenue en un clic.',
          'Contrôlez dans l’éditeur Letra que les syllabes d’un même mot sont coupées par `-` et les silences par `0`.',
          'Vérifiez que les extensions visuelles `───` restent filtrées des vues karaoké et des paroles imprimées.',
        ],
        pt: [
          'Abra o Busca-Notas Árbitro na barra do Piano Roll para isolar as notas marcadas como incertas.',
          'Compare a voz lenta com a nota candidata e confirme a altura escolhida em um clique.',
          'Verifique no editor Letra que sílabas da mesma palavra usam `-` e silêncios usam `0`.',
          'Confirme que extensões visuais `───` são ocultadas das telas de karaokê e letras impressas.',
        ],
      },
      tip: {
        fr: 'N’utilisez jamais un tiret `-` isolé pour coder un silence ou une tenue : ce rôle appartient strictement à `0` et `_`.',
        pt: 'Nunca use hífen `-` isolado para pausa ou sustentação: esse papel pertence estritamente a `0` e `_`.',
      },
      media: buildCantadorGuideMedia(
        'ca-05',
        'image',
        'Cherche-Notes Arbitre et éditeur de syllabes Letra en Grammaire v2',
        'Busca-Notas Árbitro e editor de sílabas Letra em Gramática v2'
      ),
    },
    {
      id: 'ca-06',
      code: 'CA-06',
      orquestradorId: 'ca-06-elisions-soudures',
      poleId: 'pole-2',
      level: 'studio',
      title: {
        fr: 'Poser les Accords MIDI, élisions (`\'`) & enrichir Lexique / Quiz',
        pt: 'Definir Acordes MIDI, elisões (`\'`) & enriquecer Léxico / Quiz',
      },
      goal: {
        fr: 'Soutenir la justesse harmonique des chanteurs et documenter le sens culturel des mots brésiliens et yorùbá.',
        pt: 'Apoiar a afinação harmônica dos cantores e documentar o sentido cultural dos termos brasileiros e yorùbá.',
      },
      context: {
        fr: 'La grille harmonique (`Dm`, `Gm`, `A7`, `Dm`), les élisions vocaliques `\'` (`do\'o`, `Trouxe\'a`), le lexique bilingue et le QCM accompagnent la Toada jusqu’au Varal.',
        pt: 'A grade harmônica (`Dm`, `Gm`, `A7`, `Dm`), as elisões vocálicas `\'` (`do\'o`, `Trouxe\'a`), o léxico bilíngue e o quiz seguem a Toada até o Varal.',
      },
      steps: {
        fr: [
          'Cliquez sur le bouton « Accords » dans la barre du Livret 4 pour afficher la grille d’accords par temps.',
          'Saisissez les accords de la tonalité (ex. `Dm`, `Gm`, `A7`) et choisissez le profil d’accompagnement MIDI.',
          'Normalisez les rencontres de voyelles chantées sur un même pas avec l’apostrophe `\'` et les soudures avec `/`.',
          'Ouvrez la modale Lexique & Quiz pour valider les termes détectés automatiquement et leurs conseils de diction.',
        ],
        pt: [
          'Clique no botão « Acordes » na barra do Livreto 4 para exibir a grade de acordes por tempo.',
          'Informe os acordes da tonalidade (ex.: `Dm`, `Gm`, `A7`) e escolha o perfil de acompanhamento MIDI.',
          'Normalize encontros de vogais no mesmo passo com apóstrofo `\'` e ligaduras de duração com `/`.',
          'Abra o modal Léxico & Quiz para validar os termos detectados e suas dicas de dicção.',
        ],
      },
      tip: {
        fr: 'Les accords chiffrés `[G/B]` et les signatures `[sig:4/4]` sont protégés automatiquement par le parseur de Grammaire Vocale v2.',
        pt: 'Acordes cifrados `[G/B]` e fórmulas `[sig:4/4]` são protegidos automaticamente pelo analisador da Gramática Vocal v2.',
      },
      media: buildCantadorGuideMedia(
        'ca-06',
        'image',
        'Grille d’accords MIDI et modale Lexique culturel bilingue',
        'Grade de acordes MIDI e modal de Léxico cultural bilíngue'
      ),
    },
  ],
};
