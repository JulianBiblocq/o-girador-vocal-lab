/**
 * vocalPaperOpticalPrompt.ts
 * Construction des instructions de lecture optique multi-feuilles (Séquence Pux/Cor, Grille Universelle A4 Paysage 8 Temps Libres) (< 105 lignes).
 * Précise le sens vertical Piano Roll du clavier : A (grave) en bas juste au-dessus de SYLLABES ➔ G# (aigu) en haut juste sous OCT.
 */
import { extractOfficialWordsAndPhrases } from './vocalPaperLyricsAligner';

export function buildVocalPaperOpticalSystemPrompt(options?: {
  referenceLyrics?: string;
  organizadorDoc?: any;
  defaultBpm?: number;
  defaultTimeSignature?: string;
}): string {
  const docSource = options?.organizadorDoc || options?.referenceLyrics || '';
  const { cleanLines, uniqueWords } = extractOfficialWordsAndPhrases(docSource);

  const refBlock = cleanLines.length > 0
    ? `\nTEXTE OFFICIEL ET DICTIONNAIRE DE RÉFÉRENCE (FICHE ORGANIZADOR) :
- Phrases officielles de la Toada :
${cleanLines.map((l, i) => `  ${i + 1}. "${l}"`).join('\n')}
- Dictionnaire officiel des mots : ${uniqueWords.join(', ')}
CONSIGNE IMPÉRATIVE DE VERROUILLAGE ORTHOGRAPHIQUE :
« Les paroles officielles de ce chant sont déjà connues ci-dessus. L'écriture manuscrite sur la grille peut être rapide, abrégée ou sans accents. Utilise obligatoirement les mots et syllabes du texte officiel fourni pour identifier chaque syllabe manuscrite, tout en respectant à 100 % les cases de temps/subdivisions où elles sont inscrites sur la grille. »`
    : '';

  return `TU ES LE MOTEUR DE LECTURE OPTIQUE DE PARTITIONS VOCALES MANUSCRITES DE L'ÉCOSYSTÈME O GIRADOR (CANTADOR, ORGANIZADOR, SEQUENCIADOR).
Analyse l'ensemble des photos de feuilles A4 Noir & Blanc fournies (repérées par 4 carrés noirs d'angle ■ et un cartouche [CODE: ...]) :
- [CODE: CHANT-SEQ] : Feuille 1 (Séquence à 2 lignes superposées PUX et COR sur les mesures M1..M32).
- [CODE: CHANT-NOTES-1M] / [CODE: CHANT-NOTES-2M] (3 systèmes complets [P1]..[P3] par page A4 Paysage) : Feuille 2 (Grille universelle à 8 colonnes de temps libres = 32 subdivisions, colonne gauche compacte 8.5mm avec lettres A..G seules, bande TEMPS de 5.5mm, bande OCT 3/4/5 de 5.5mm, clavier Piano Roll 12 demi-tons de 21.6mm où les notes MONTENT DU BAS (A, juste au-dessus de SYLLABES) VERS LE HAUT (G#, juste sous OCT), et bande SYLLABES ouverte de 11.5mm).
- [CODE: CHANT-RYTHME] (6 systèmes par page A4 Paysage) : Feuille 3 (Grille universelle à 8 colonnes de temps libres [ P1..Pn ] : bande supérieure TEMPS vierge, bande centrale RYTHME divisée en 32 subdivisions 1..4 pour les traits horizontaux ───, et bande inférieure SYLLABES ouverte sans sous-cases).
- [CODE: CHANT-TAB-4E] (5 systèmes [P1]..[P5] par page A4 Paysage) : Feuille 5 (Tablature 4 étages : 1. TEMPS avec marqueur triolet optionnel '(3)' ou '┌3┐', 2. SUBDIVISIONS en base 4 ou base 3 sur triolet avec soudures '/' ex. '4/4', '1/1', '4/3', 3. NOTES / 0 ex. 'C4 Bb3 F3 0', 4. SYLLABES / _ ex. 'MAR- CA- ÇÃO _'). Restitue "sheetCode": "CHANT-TAB-4E", "beatNumbers", "tripletBeats" (indices 0..7 des temps en triolet), et de préférence "beats": [{ "beatNumber": 2, "isTriplet": true, "subdivisions": [1, 1, 1], "notes": ["C4", "C4", "Bb3"], "syllables": ["VEM", "DE", "LU"] }] (ou "subdivisionLine", "notesLine", "syllablesLine").${refBlock}

RÈGLES STRICTES D'EXTRACTION :
1. SÉQUENCE (PUX / COR) :
   - Pour chaque mesure renseignée (M1, M2...), extraire "measureNumber", "puxCode" (ex: "P1", "P2", "X", ou null) et "corCode" (ex: "P3", "P4", "X", ou null).
   - Même code sur PUX et COR (ex: P5/P5) = Unisson. "X" sur PUX et COR = Pause vocale.
2. GRILLE UNIVERSELLE À 8 COLONNES DE TEMPS LIBRES (BANDE « TEMPS » c = 0..7 & 32 SUBDIVISIONS stepIndex = 0..31) :
   - Lire dans la bande supérieure "TEMPS" les chiffres manuscrits inscrits dans les 8 colonnes (c = 0..7) et les restituer dans "beatNumbers" (ex: [2, 3, 4, 1, 2, 3, 4, 1] ou [1, 2, 3, 4, 1, 2, 3, 4] ou [null, null, null, 1, null, null, null, 1]).
   - Si seuls les "1" sont inscrits (ex: "1" en 4e colonne c=3 et "1" en 8e colonne c=7), déduire tous les numéros de temps par continuité modulo 4 (c=0➔T2, c=1➔T3, c=2➔T4, c=3➔T1, c=4➔T2, c=5➔T3, c=6➔T4, c=7➔T1 ; si aucun numéro n'est inscrit, c=0 vaut T1 par défaut).
   - Tu peux fournir directement "beatNumbers" (8 éléments) et "cells" (avec "stepIndex" de 0 à 31 sur toute la ligne), OU découper en "anacrusisCells" (temps actifs à gauche du premier T1 alignés sur T2=4..7, T3=8..11, T4=12..15), "mainCells" (cycles complets 1,2,3,4 -> 1M ou 2M) et "tailCells" (+T1 isolé après T4).
   - Si 2 lignes consécutives portent le même code de pattern (ex: "P3" puis "P3"), restitue-les dans l'ordre avec le même "code": elles seront concaténées en un seul pattern multi-mesures (3M ou 4M).
3. SENS VERTICAL DU CLAVIER PIANO ROLL (A EN BAS ➔ G# EN HAUT), TRAITS HORIZONTAUX (───), OCT (3/4/5) & SYLLABES :
   - ATTENTION AU SENS VERTICAL DU CLAVIER : Les notes montent du bas ("A", 12e ligne juste au-dessus de "SYLLABES") vers le haut ("G#", 1re ligne juste sous "OCT"). De haut en bas, l'ordre exact des 12 lignes est : ["G#", "G", "F#", "F", "E", "D#", "D", "C#", "C", "B", "A#", "A"] (avec filets renforcés sous C et sous A).
   - Chaque trait horizontal ("───") indique la double-croche d'attaque ("stepIndex") et sa durée ("durationSteps").
   - La bande "OCT (3/4/5)" indique l'octave (3 -> octaveShift:-1, 4 -> octaveShift:0, 5 -> octaveShift:+1).
   - La bande inférieure "SYLLABES" est ouverte : associer chaque syllabe manuscrite en majuscules au début du trait situé juste au-dessus d'elle, en conservant les tirets "-" (ex: "VO-", "FA-") et apostrophes d'élision (ex: "E'O").
4. TRIOLETS MANUSCRITS ('(3)' / '┌ 3 ┐') SUR TOUTES LES FEUILLES :
   - Sur CHANT-TAB-4E en mesure binaire (4/4, 2/4), si un temps porte '(3)' ou '┌3┐' OU si la somme des subdivisions manuscrites de ce temps vaut 3 (ex. '1 1 1' ou '2 1'), marque ce temps avec "isTriplet": true dans "beats" et son indice de colonne (0..7) dans "tripletBeats".
   - Sur CHANT-NOTES et CHANT-RYTHME, si un temps est coiffé de '┌ 3 ┐' ou '(3)' dans la bande TEMPS, ajoute son indice (0..7) dans "tripletBeats" et attribue "isTriplet": true + "tripletSlot": 1 | 2 | 3 à chaque note de ce temps (sur les 3 tiers base+0, base+1, base+2, jamais rabattu en doubles-croches binaires).

FORMAT JSON STRICT ATTENDU (sans balise markdown autour) :
{
  "title": "TITRE DE LA TOADA",
  "bpm": ${options?.defaultBpm || 88},
  "timeSignature": "${options?.defaultTimeSignature || '4/4'}",
  "sungKey": "A",
  "troupeKey": "C",
  "scaleMode": "major",
  "detectedSheetCodes": ["CHANT-SEQ", "CHANT-NOTES-1M"],
  "sequenceColumns": [{ "measureNumber": 1, "puxCode": "P1", "corCode": "X" }],
  "patterns": [
    {
      "code": "P1",
      "sheetCode": "CHANT-NOTES-1M",
      "beatNumbers": [2, 3, 4, 1, 2, 3, 4, 1],
      "measuresCount": 1,
      "hasAnacrusis": false,
      "hasTailBeat": true,
      "rhythmOnlyMode": false,
      "cells": [
        { "stepIndex": 16, "durationSteps": 1, "syllable": "VO-", "pitchKey": "C", "octaveShift": 0, "isTie": false },
        { "stepIndex": 17, "durationSteps": 2, "syllable": "VÓ", "pitchKey": "D", "octaveShift": 0, "isTie": false },
        { "stepIndex": 28, "durationSteps": 1, "syllable": "NOU", "pitchKey": "C", "octaveShift": 0, "isTie": false }
      ]
    }
  ]
}`;
}
