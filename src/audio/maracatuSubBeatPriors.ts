/**
 * maracatuSubBeatPriors.ts
 * Gabarits binaires Maracatu équilibrés (égalité stricte des prieurs entre `1-3` et `1-4`,
 * entre `_ 3` et `_ 4`, entre `1-2-4` et `1-3-4`, et léger bonus Maracatu sur `2-4` vs `_ 2-3`)
 * ainsi que la sélection d'événements vocaux tolérant l'anticipation en mode autonome.
 */
import type { VocalAcousticEvent } from './vocalEventTypes';

export interface BinarySubBeatCandidate {
  pat: number[];
  bonus: number;
}

export const STANDALONE_ANTICIPATION_RATIO = 0.28;

/**
 * Sélectionne les événements vocaux d'un temps en mode autonome en autorisant une anticipation
 * de la tête de temps jusqu'à `-0.28 * beatDurationSec` pour le premier événement non consommé.
 */
export function collectBeatEventsWithAnticipation(params: {
  vocalEvents: VocalAcousticEvent[];
  beatStartSec: number;
  beatDurationSec: number;
  maxEndSec: number;
  audioToGrid: (audioSec: number) => number;
  hasLeadingRest?: boolean;
  consumedEvents?: ReadonlySet<VocalAcousticEvent>;
}): VocalAcousticEvent[] {
  const { vocalEvents, beatStartSec, beatDurationSec, maxEndSec, audioToGrid, hasLeadingRest, consumedEvents } = params;
  const standardEvents = vocalEvents.filter((ev) => {
    if (consumedEvents?.has(ev)) return false;
    const gP = audioToGrid(ev.pCenterSec);
    return gP >= beatStartSec - 0.025 && gP < maxEndSec;
  });

  if (hasLeadingRest) {
    return standardEvents;
  }
  const hasNearDownbeatAttack = standardEvents.some((ev) => {
    if (ev.onsetKind === 'legato_melisma') return false;
    const gP = audioToGrid(ev.pCenterSec);
    return gP >= beatStartSec - 0.025 && gP <= beatStartSec + 0.085;
  });
  if (hasNearDownbeatAttack) {
    return standardEvents;
  }

  const anticipationStart = beatStartSec - STANDALONE_ANTICIPATION_RATIO * beatDurationSec;
  let anticipatedHead: VocalAcousticEvent | null = null;
  for (const ev of vocalEvents) {
    if (consumedEvents?.has(ev) || ev.onsetKind === 'legato_melisma') continue;
    const gP = audioToGrid(ev.pCenterSec);
    if (gP >= anticipationStart && gP < beatStartSec - 0.025) {
      anticipatedHead = ev;
    }
  }
  return anticipatedHead ? [anticipatedHead, ...standardEvents] : standardEvents;
}

/**
 * Construit les gabarits binaires candidats pour un nombre d'impulsions `effCount ∈ {1, 2, 3}`
 * sans biais artificiel contre la 4e double-croche (`1-4`, `2-4`, `1-3-4`, `_ 4`).
 */
export function buildBalancedMaracatuBinaryCandidates(params: {
  effCount: number;
  hasLeadingRest: boolean;
  hasTrailingPickup: boolean;
  hasAudio: boolean;
  tailEnergyWeak: boolean;
}): BinarySubBeatCandidate[] {
  const { effCount, hasLeadingRest, hasTrailingPickup, hasAudio, tailEnergyWeak } = params;

  if (effCount === 1) {
    if (!hasLeadingRest) {
      return [
        { pat: [0], bonus: 0.20 },
        { pat: [2], bonus: 0.05 },
        { pat: [3], bonus: 0.05 },
        { pat: [1], bonus: 0.00 },
      ];
    }
    return [
      { pat: [2], bonus: 0.20 },
      { pat: [3], bonus: 0.20 + (hasTrailingPickup && !hasAudio ? 0.04 : 0) },
      { pat: [1], bonus: 0.10 },
    ];
  }

  if (effCount === 2) {
    if (!hasLeadingRest) {
      return [
        { pat: [0, 2], bonus: 0.20 },
        { pat: [0, 3], bonus: 0.20 + (hasTrailingPickup && !hasAudio ? 0.03 : 0) },
        { pat: [0, 1], bonus: 0.10 },
      ];
    }
    return [
      { pat: [1, 3], bonus: 0.21 + (hasTrailingPickup && !hasAudio ? 0.03 : 0) },
      { pat: [2, 3], bonus: 0.19 },
      { pat: [1, 2], bonus: 0.17 },
    ];
  }

  if (effCount === 3) {
    if (hasLeadingRest) {
      return [{ pat: [1, 2, 3], bonus: 0.24 }];
    }
    return [
      { pat: [0, 1, 3], bonus: 0.24 },
      { pat: [0, 2, 3], bonus: 0.24 },
      { pat: [0, 1, 2], bonus: hasAudio && tailEnergyWeak ? 0.14 : 0.08 },
    ];
  }

  return [{ pat: [0, 1, 2, 3], bonus: 0 }];
}
