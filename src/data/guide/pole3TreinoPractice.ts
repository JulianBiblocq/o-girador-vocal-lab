/**
 * pole3TreinoPractice.ts
 * Pôle 3 du Guide Interactif Cantador (`ca-07` à `ca-09`) :
 * Livret 5 & Vue Élève (`?mode=eleve`) — Mon Ambitus, Letra ao Vivo 75/88/100 %, Jeux de Voix,
 * Accordeur Vocal Lent, 6 Cartes phonétiques PT-BR et Miroir Audio Mestre → Moi.
 */
import { buildCantadorGuideMedia, type GuidePoleDef } from './guideTypes';

export const POLE_3_TREINO_PRACTICE: GuidePoleDef = {
  id: 'pole-3',
  num: '03',
  title: {
    fr: 'Entraînement, Diction & Ambitus',
    pt: 'Treino, Dicção & Âmbito',
  },
  subtitle: {
    fr: 'Mesurer sa tessiture utile, répéter sur Letra ao Vivo, travailler les 6 sons clés du PT-BR et les 3 Jeux de Voix.',
    pt: 'Medir sua tessitura útil, ensaiar no Letra ao Vivo, treinar os 6 sons-chave do PT-BR e os 3 Jogos de Voz.',
  },
  cards: [
    {
      id: 'ca-07',
      code: 'CA-07',
      orquestradorId: 'ca-07-ambitus-4-etapes',
      poleId: 'pole-3',
      level: 'practice',
      diagramId: 'treino-ambitus-roda',
      title: {
        fr: 'Calibrer Mon Ambitus en 4 étapes & lire la jauge de compatibilité',
        pt: 'Calibrar Meu Âmbito em 4 etapas & ler o medidor de encaixe',
      },
      goal: {
        fr: 'Identifier ses notes graves et aiguës solides pour savoir immédiatement si une Toada correspond à son confort vocal.',
        pt: 'Descobrir suas notas graves e agudas firmes para saber na hora se uma Toada encaixa no seu conforto vocal.',
      },
      context: {
        fr: 'Dans l’atelier Mon Ambitus, une note n’est validée qu’avec une tenue stable de 2,0 s et une projection suffisante pour porter au-dessus du batuque.',
        pt: 'Na oficina Meu Âmbito, uma nota só é validada com sustentação estável de 2,0 s e projeção suficiente sobre o batuque.',
      },
      steps: {
        fr: [
          'Ouvrez l’onglet « Mon Ambitus » au Livret 5 (ou dans `?mode=eleve`).',
          'Enchaînez les 4 étapes : Balayage sirène, Limite grave, Limite aiguë puis Escalier de 5 notes.',
          'Consultez votre centre de confort, votre tessiture et la jauge verte ou ambre face à la Toada active.',
          'Utilisez le conseil de transposition en demi-tons si la Toada sort de votre zone de confort.',
        ],
        pt: [
          'Abra a aba « Meu Âmbito » no Livreto 5 (ou em `?mode=eleve`).',
          'Percorra as 4 etapas: Varredura sirene, Limite grave, Limite agudo e Escada de 5 notas.',
          'Veja seu centro de conforto, sua tessitura e o indicador frente à Toada ativa.',
          'Siga a sugestão de transposição em semitons caso a Toada ultrapasse sua região confortável.',
        ],
      },
      tip: {
        fr: 'Tenez-vous droit et projetez comme en répétition de rue : chuchoter fausserait vos limites réelles.',
        pt: 'Fique ereto e projete a voz como no ensaio de rua: sussurrar distorce seus limites reais.',
      },
      media: buildCantadorGuideMedia(
        'ca-07',
        'image',
        'Atelier Mon Ambitus avec jauge de compatibilité et tessiture',
        'Oficina Meu Âmbito com indicador de encaixe e tessitura'
      ),
    },
    {
      id: 'ca-08',
      code: 'CA-08',
      orquestradorId: 'ca-08-karaoke-jeux-voix',
      poleId: 'pole-3',
      level: 'practice',
      title: {
        fr: 'Chanter sur Letra ao Vivo (75/88/100 %), Jeux de Voix & Accordeur Lent',
        pt: 'Cantar no Letra ao Vivo (75/88/100 %), Jogos de Voz & Afinador Lento',
      },
      goal: {
        fr: 'Progresser par paliers de vitesse, affiner chaque intervalle à l’Accordeur Vocal Lent et renforcer la projection.',
        pt: 'Evoluir por patamares de velocidade, refinar cada intervalo no Afinador Vocal Lento e ganhar projeção.',
      },
      context: {
        fr: 'Letra ao Vivo réunit l’autoroute mélodique 60 FPS (paliers 75 → 88 → 100 %), le mode Pas-à-Pas (Accordeur Vocal Lent) et les 3 Jeux de Voix (Tir Franc, O Chamado, Voz no Passo).',
        pt: 'O Letra ao Vivo reúne a pista melódica 60 FPS (75 → 88 → 100 %), o modo Passo a Passo (Afinador Vocal Lento) e os 3 Jogos de Voz (Tiro Certo, O Chamado, Voz no Passo).',
      },
      steps: {
        fr: [
          'Dans « Letra ao Vivo », choisissez votre pupitre (Coro, Puxador ou Tout) et démarrez au palier 75 %.',
          'Basculez sur « Pas-à-pas (Cherche-Notes) » pour travailler lentement chaque note avec l’Accordeur Vocal Lent.',
          'Observez la jauge de projection Roda et débloquez automatiquement les paliers 88 % puis 100 %.',
          'Enchaînez l’onglet « Jeux de Voix » pour travailler attaque directe, résonance dans le masque et marche en 4 temps.',
        ],
        pt: [
          'Em « Letra ao Vivo », escolha seu naipe (Coro, Puxador ou Tudo) e comece no patamar de 75 %.',
          'Alterne para « Passo a passo (Busca-Notas) » para estudar lentamente cada nota com o Afinador Vocal Lento.',
          'Acompanhe o medidor de projeção da Roda e desbloqueie os patamares de 88 % e 100 %.',
          'Continue na aba « Jogos de Voz » para treinar ataque direto, ressonância na máscara e marcha em 4 tempos.',
        ],
      },
      tip: {
        fr: 'Sur le karaoké, les jetons techniques (`0`, `_`, `-`, `───`) sont masqués automatiquement pour laisser une lecture fluide.',
        pt: 'No karaokê, os símbolos técnicos (`0`, `_`, `-`, `───`) são ocultados automaticamente para leitura limpa.',
      },
      media: buildCantadorGuideMedia(
        'ca-08',
        'video',
        'Atelier Letra ao Vivo 60 FPS avec paliers de vitesse et jauge Roda',
        'Oficina Letra ao Vivo 60 FPS com patamares de velocidade e medidor Roda'
      ),
    },
    {
      id: 'ca-09',
      code: 'CA-09',
      orquestradorId: 'ca-09-cartes-phonetiques-ptbr',
      poleId: 'pole-3',
      level: 'practice',
      title: {
        fr: 'Travailler les 6 Cartes phonétiques PT-BR & le Miroir Mestre → Moi',
        pt: 'Treinar os 6 Cartões fonéticos PT-BR & o Espelho Mestre → Eu',
      },
      goal: {
        fr: 'Prononcer les sons caractéristiques du Nordeste et du Yorùbá et comparer immédiatement sa voix à celle du Mestre.',
        pt: 'Pronunciar os sons característicos do Nordeste e do Yorùbá e comparar na hora sua voz à do Mestre.',
      },
      context: {
        fr: 'L’onglet Diction croise les 6 cartes sonores (`ão/-am`, `nh/lh`, `x`, `-o/-e`, `r/rr`, `é/ó vs ê/ô`) avec la Toada active et l’écoute comparative Miroir Mestre → Moi.',
        pt: 'A aba Dicção cruza os 6 cartões sonoros (`ão/-am`, `nh/lh`, `x`, `-o/-e`, `r/rr`, `é/ó vs ê/ô`) com a Toada ativa e o Espelho comparativo Mestre → Eu.',
      },
      steps: {
        fr: [
          'Cliquez sur une carte sonore pour surligner tous les mots concernés dans les paroles de la Toada.',
          'Écoutez la phrase témoin à 100 % ou à 75 % (WSOLA sans déformation de timbre) depuis la fiche ou la diction.',
          'Activez le mode Miroir « Mestre → Moi » pour enchaîner l’écoute du guide et votre propre répétition.',
          'Consultez le bandeau de lexique actif pour relier chaque mot difficile à son contexte culturel.',
        ],
        pt: [
          'Clique em um cartão sonoro para destacar todas as palavras correspondentes na letra da Toada.',
          'Ouça a frase guia em 100 % ou 75 % (WSOLA sem distorção de timbre) direto na ficha ou na dicção.',
          'Ative o modo Espelho « Mestre → Eu » para alternar a escuta do guia com a sua repetição.',
          'Consulte a faixa de léxico ativo para ligar cada termo difícil ao seu contexto cultural.',
        ],
      },
      tip: {
        fr: 'Filtrez « Présents dans cette Toada » pour vous concentrer uniquement sur les sons rencontrés dans le chant du jour.',
        pt: 'Filtre por « Presentes nesta Toada » para focar apenas nos sons usados no canto do dia.',
      },
      media: buildCantadorGuideMedia(
        'ca-09',
        'video',
        'Onglet Diction avec 6 cartes phonétiques PT-BR et Miroir Audio Mestre → Moi',
        'Aba Dicção com 6 cartões fonéticos PT-BR e Espelho de Áudio Mestre → Eu'
      ),
    },
  ],
};
