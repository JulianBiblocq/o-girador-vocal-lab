/**
 * tripletGridTemplates.ts
 * Catalogue des gabarits rythmiques binaires ({0, 0.25, 0.50, 0.75}) et ternaires ({0, 1/3, 2/3})
 * filtrés par les contraintes de bord de temps (`isDownbeatLocked`, `hasLeadingRest`).
 */

export interface RhythmGridTemplate {
  label: string;
  subdivs: number[];
  fracs: number[];
  isTriplet: boolean;
  priorCost: number;
}

const THIRD = 1 / 3;
const TWO_THIRDS = 2 / 3;

const TWO_ATTACK_LEAD_REST_BINARY: RhythmGridTemplate[] = [
  { label: '2-4', subdivs: [1, 3], fracs: [0.25, 0.75], isTriplet: false, priorCost: 0 },
  { label: '_ 3-4', subdivs: [2, 3], fracs: [0.5, 0.75], isTriplet: false, priorCost: 0.012 },
  { label: '_ 2-3', subdivs: [1, 2], fracs: [0.25, 0.5], isTriplet: false, priorCost: 0.015 },
];

const TWO_ATTACK_ONBEAT_BINARY: RhythmGridTemplate[] = [
  { label: '1-3', subdivs: [0, 2], fracs: [0, 0.5], isTriplet: false, priorCost: 0 },
  { label: '1-4', subdivs: [0, 3], fracs: [0, 0.75], isTriplet: false, priorCost: 0 },
  { label: '1-2', subdivs: [0, 1], fracs: [0, 0.25], isTriplet: false, priorCost: 0.025 },
];

const TWO_ATTACK_ONBEAT_TRIPLET: RhythmGridTemplate[] = [
  { label: '³(1-_-3)', subdivs: [0, 2], fracs: [0, TWO_THIRDS], isTriplet: true, priorCost: 0.058 },
  { label: '³(1-2-_)', subdivs: [0, 1], fracs: [0, THIRD], isTriplet: true, priorCost: 0.058 },
];

const TWO_ATTACK_OFFBEAT_FALLBACK: RhythmGridTemplate[] = [
  { label: '2-4', subdivs: [1, 3], fracs: [0.25, 0.75], isTriplet: false, priorCost: 0.015 },
  { label: '_ 3-4', subdivs: [2, 3], fracs: [0.5, 0.75], isTriplet: false, priorCost: 0.022 },
  { label: '_ 2-3', subdivs: [1, 2], fracs: [0.25, 0.5], isTriplet: false, priorCost: 0.025 },
];

const THREE_ATTACK_ONBEAT_BINARY: RhythmGridTemplate[] = [
  { label: '1-2-4', subdivs: [0, 1, 3], fracs: [0, 0.25, 0.75], isTriplet: false, priorCost: 0 },
  { label: '1-3-4', subdivs: [0, 2, 3], fracs: [0, 0.5, 0.75], isTriplet: false, priorCost: 0 },
  { label: '1-2-3-_', subdivs: [0, 1, 2], fracs: [0, 0.25, 0.5], isTriplet: false, priorCost: 0.020 },
];

const TRIPLET_LEAD_REST_TWO: RhythmGridTemplate = {
  label: '³(_-2-3)',
  subdivs: [1, 2],
  fracs: [THIRD, TWO_THIRDS],
  isTriplet: true,
  priorCost: 0.044,
};

const TRIPLET_FULL_THREE: RhythmGridTemplate = {
  label: '³(1-2-3)',
  subdivs: [0, 1, 2],
  fracs: [0, THIRD, TWO_THIRDS],
  isTriplet: true,
  priorCost: 0.036,
};

/**
 * Retourne les gabarits candidats binaires et ternaires autorisés pour un temps donné
 * en appliquant les filtres de bord `isDownbeatLocked` et `hasLeadingRest`.
 */
export function buildRhythmCandidatesForBeat(params: {
  attackCount: number;
  isDownbeatLocked: boolean;
  hasLeadingRest: boolean;
  hasTrailingPickup: boolean;
  resolution: number;
}): RhythmGridTemplate[] {
  const { attackCount, isDownbeatLocked, hasLeadingRest, hasTrailingPickup, resolution } = params;
  const allowTriplet = resolution === 4;
  if (attackCount <= 0) {
    return [];
  }

  if (attackCount === 1) {
    if (hasLeadingRest) {
      return [
        { label: '_ 3', subdivs: [2], fracs: [0.5], isTriplet: false, priorCost: 0 },
        { label: '_ 4', subdivs: [3], fracs: [0.75], isTriplet: false, priorCost: hasTrailingPickup ? -0.002 : 0 },
        { label: '_ 2', subdivs: [1], fracs: [0.25], isTriplet: false, priorCost: 0.022 },
      ];
    }
    if (isDownbeatLocked) {
      return [{ label: '1', subdivs: [0], fracs: [0], isTriplet: false, priorCost: 0 }];
    }
    return [
      { label: '1', subdivs: [0], fracs: [0], isTriplet: false, priorCost: 0 },
      { label: '_ 3', subdivs: [2], fracs: [0.5], isTriplet: false, priorCost: 0.012 },
      { label: '_ 4', subdivs: [3], fracs: [0.75], isTriplet: false, priorCost: 0.018 },
      { label: '_ 2', subdivs: [1], fracs: [0.25], isTriplet: false, priorCost: 0.024 },
    ];
  }

  if (attackCount === 2) {
    if (hasLeadingRest) {
      return allowTriplet ? [...TWO_ATTACK_LEAD_REST_BINARY, TRIPLET_LEAD_REST_TWO] : [...TWO_ATTACK_LEAD_REST_BINARY];
    }
    const list = allowTriplet
      ? [...TWO_ATTACK_ONBEAT_BINARY, ...TWO_ATTACK_ONBEAT_TRIPLET]
      : [...TWO_ATTACK_ONBEAT_BINARY];
    if (!isDownbeatLocked) {
      list.push(...TWO_ATTACK_OFFBEAT_FALLBACK);
      if (allowTriplet) {
        list.push({ ...TRIPLET_LEAD_REST_TWO, priorCost: 0.052 });
      }
    }
    return list;
  }

  if (attackCount === 3) {
    if (hasLeadingRest) {
      return [{ label: '_ 2-3-4', subdivs: [1, 2, 3], fracs: [0.25, 0.5, 0.75], isTriplet: false, priorCost: 0 }];
    }
    const list = allowTriplet
      ? [...THREE_ATTACK_ONBEAT_BINARY, TRIPLET_FULL_THREE]
      : [...THREE_ATTACK_ONBEAT_BINARY];
    if (!isDownbeatLocked) {
      list.push({ label: '_ 2-3-4', subdivs: [1, 2, 3], fracs: [0.25, 0.5, 0.75], isTriplet: false, priorCost: 0.018 });
    }
    return list;
  }

  const count = Math.min(resolution, attackCount);
  const subdivs = Array.from({ length: count }, (_, idx) => idx);
  const fracs = subdivs.map((s) => s / Math.max(1, resolution));
  return [{ label: '1-2-3-4', subdivs, fracs, isTriplet: false, priorCost: 0 }];
}
