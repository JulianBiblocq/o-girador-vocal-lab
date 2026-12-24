/**
 * index.ts
 * Point d'entrée consolidé du Guide Interactif de Cantador :
 * Panorama (Pôle 0) + Pôles 1 à 5 (16 fiches bilingues `ca-01` à `ca-16` et 4 ponts canoniques).
 */
import type { GuideActionCard, GuidePoleDef, GuidePoleId } from './guideTypes';
import { POLE_0_PANORAMA, CANTADOR_PANORAMA } from './pole0Panorama';
import { POLE_1_STRUCTURE_CABINE } from './pole1StructureCabine';
import { POLE_2_MELODIA_GRAMMAR } from './pole2MelodiaGrammar';
import { POLE_3_TREINO_PRACTICE } from './pole3TreinoPractice';
import { POLE_4_PARTITIONS_PACKS } from './pole4PartitionsPacks';
import { POLE_5_ECOSYSTEM_BRIDGES } from './pole5EcosystemBridges';

export * from './guideTypes';
export {
  CANTADOR_PANORAMA,
  POLE_0_PANORAMA,
  POLE_1_STRUCTURE_CABINE,
  POLE_2_MELODIA_GRAMMAR,
  POLE_3_TREINO_PRACTICE,
  POLE_4_PARTITIONS_PACKS,
  POLE_5_ECOSYSTEM_BRIDGES,
};

export const CANTADOR_GUIDE_POLES: readonly GuidePoleDef[] = [
  POLE_0_PANORAMA,
  POLE_1_STRUCTURE_CABINE,
  POLE_2_MELODIA_GRAMMAR,
  POLE_3_TREINO_PRACTICE,
  POLE_4_PARTITIONS_PACKS,
  POLE_5_ECOSYSTEM_BRIDGES,
];

export const CANTADOR_ALL_GUIDE_CARDS: readonly GuideActionCard[] = CANTADOR_GUIDE_POLES.flatMap(
  (pole) => pole.cards
);

/** Recherche une fiche-action par identifiant canonique (`ca-01`..`ca-16`) ou alias Orquestrador. */
export function findCantadorGuideCard(cardId?: string | null): GuideActionCard | null {
  if (!cardId) return null;
  const norm = cardId.trim().toLowerCase();
  return (
    CANTADOR_ALL_GUIDE_CARDS.find(
      (c) => c.id.toLowerCase() === norm || c.orquestradorId?.toLowerCase() === norm
    ) ?? null
  );
}

/** Résout le pôle contenant une fiche donnée (ou `panorama` par défaut). */
export function findPoleIdForGuideCard(cardId?: string | null): GuidePoleId {
  const found = findCantadorGuideCard(cardId);
  return found ? found.poleId : 'panorama';
}

function normalizeSearchToken(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Filtre plein texte insensible aux accents (FR & PT-BR) sur l'ensemble des 16 fiches du guide. */
export function searchCantadorGuideCards(query: string): GuideActionCard[] {
  const norm = normalizeSearchToken(query);
  if (!norm) return [];
  return CANTADOR_ALL_GUIDE_CARDS.filter((card) => {
    const haystack = [
      card.id,
      card.code,
      card.bridgeId || '',
      card.bridgeAlias || '',
      card.title.fr,
      card.title.pt,
      card.goal.fr,
      card.goal.pt,
      card.context.fr,
      card.context.pt,
      card.tip.fr,
      card.tip.pt,
      ...card.steps.fr,
      ...card.steps.pt,
    ].join(' ');
    return normalizeSearchToken(haystack).includes(norm);
  });
}
