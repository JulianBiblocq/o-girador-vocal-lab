/**
 * sequenciadorVocalBusBuilder.ts
 * Construction et préservation non destructive du dossier bus Toada (`instrumentIdx: 12`)
 * et des pistes vocales `Puxador` (`10`) / `Coro` (`11`) pour le preset Sequenciador v3.
 */

const AUTOMATION_VALUE_KEYS = ['measureVols', 'measurePans', 'measureReverbSends'] as const;
const AUTOMATION_TRANSITION_KEYS = [
  'measureVolTransitions',
  'measurePanTransitions',
  'measureReverbTransitions',
] as const;

export interface PreservedVocalTopologyResult {
  tracks: any[];
  toadaBus: any;
  puxTrack: any;
  coroTrack: any;
}

/**
 * Indique si une piste correspond au dossier bus vocal Toada (`instrumentIdx === 12`).
 */
export function isToadaBusTrack(track: any): boolean {
  if (!track || !track.isBusFolder) {
    return false;
  }
  return (
    track.instrumentIdx === 12 ||
    track.customName === 'Toada' ||
    String(track.id) === 'toada' ||
    Boolean(track.isToadaBus)
  );
}

/**
 * Indique si une piste feuille correspond au rôle vocal Puxador (`10`) ou Coro (`11`).
 */
export function isVocalLeafTrack(track: any, instIdx: 10 | 11): boolean {
  if (!track || track.isBusFolder || track.isLinkFolder) {
    return false;
  }
  return track.instrumentIdx === instIdx;
}

/**
 * Étend proprement les courbes d'automation de mesures existantes jusqu'à `nextTotal`
 * sans créer de tableaux inutiles lorsqu'ils sont absents.
 */
export function extendTrackMeasureAutomations<T extends Record<string, any>>(
  track: T,
  nextTotal: number
): T {
  const next: Record<string, any> = { ...track };
  for (const key of AUTOMATION_VALUE_KEYS) {
    const arr = track[key];
    if (Array.isArray(arr) && arr.length > 0 && arr.length < nextTotal) {
      const lastVal = arr[arr.length - 1];
      next[key] = Array.from({ length: nextTotal }, (_, i) => (i < arr.length ? arr[i] : lastVal));
    }
  }
  for (const key of AUTOMATION_TRANSITION_KEYS) {
    const arr = track[key];
    if (Array.isArray(arr) && arr.length > 0 && arr.length < nextTotal) {
      next[key] = Array.from({ length: nextTotal }, (_, i) => (i < arr.length ? arr[i] : 'immediate'));
    }
  }
  return next as T;
}

function allocSafeTrackId(preferredId: number, usedIds: Set<number>): number {
  let candidate = preferredId;
  while (usedIds.has(candidate)) {
    candidate += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

function resolveSelectedPatternId(existingSelected: unknown, patterns: any[]): number {
  if (typeof existingSelected === 'number' && patterns.some((p) => p.id === existingSelected)) {
    return existingSelected;
  }
  return patterns[0]?.id ?? 0;
}

function buildRoleTrack(params: {
  existing: any;
  instIdx: 10 | 11;
  preferredId: number;
  busIdStr: string;
  patterns: any[];
  nextTotal: number;
  usedIds: Set<number>;
}): any {
  const { existing, instIdx, preferredId, busIdStr, patterns, nextTotal, usedIds } = params;
  if (existing) {
    const extended = extendTrackMeasureAutomations(existing, nextTotal);
    return {
      ...extended,
      id: existing.id ?? allocSafeTrackId(preferredId, usedIds),
      instrumentIdx: instIdx,
      busId: busIdStr,
      patterns,
      selectedPatternId: resolveSelectedPatternId(existing.selectedPatternId, patterns),
    };
  }
  return {
    id: allocSafeTrackId(preferredId, usedIds),
    instrumentIdx: instIdx,
    busId: busIdStr,
    patterns,
    selectedPatternId: patterns[0]?.id ?? 0,
    isMute: false,
    isSolo: false,
    isHidden: false,
    muted: false,
    solo: false,
    volume: 100,
    volumeVal: 80,
    reverbVal: 0,
    panVal: 0,
    pan: 0,
    tuning: 0,
    fxSends: { reverb: 0, distortion: 0 },
  };
}

/**
 * Construit la topologie ordonnée `[...baqueTracks, toadaBus, puxTrack, coroTrack]`
 * en préservant le bus Toada (12) et les réglages de mix/automations des pistes 10/11 existantes.
 */
export function buildPreservedVocalTracksTopology(params: {
  baseTracks: any[];
  puxPatterns: any[];
  coroPatterns: any[];
  nextTotal: number;
}): PreservedVocalTopologyResult {
  const { baseTracks, puxPatterns, coroPatterns, nextTotal } = params;
  const usedIds = new Set<number>();
  for (const t of baseTracks) {
    if (typeof t?.id === 'number' && Number.isFinite(t.id)) {
      usedIds.add(t.id);
    }
  }

  const existingBus = baseTracks.find(isToadaBusTrack);
  const existingPux = baseTracks.find((t) => isVocalLeafTrack(t, 10));
  const existingCoro = baseTracks.find((t) => isVocalLeafTrack(t, 11));

  const toadaBus = existingBus
    ? {
        ...extendTrackMeasureAutomations(existingBus, nextTotal),
        id: existingBus.id ?? allocSafeTrackId(9100, usedIds),
        instrumentIdx: 12,
        customName: existingBus.customName || 'Toada',
        isBusFolder: true,
        patterns: [],
      }
    : {
        id: allocSafeTrackId(9100, usedIds),
        instrumentIdx: 12,
        customName: 'Toada',
        isBusFolder: true,
        isCollapsed: false,
        isFolded: false,
        isSequencerFolded: false,
        volume: 100,
        volumeVal: 75,
        muted: false,
        solo: false,
        isMute: false,
        isSolo: false,
        isHidden: false,
        selectedPatternId: 0,
        reverbVal: 0,
        panVal: 0,
        pan: 0,
        fxSends: { reverb: 0, distortion: 0 },
        patterns: [],
      };

  const busIdStr = String(toadaBus.id);
  const puxTrack = buildRoleTrack({
    existing: existingPux,
    instIdx: 10,
    preferredId: 9101,
    busIdStr,
    patterns: puxPatterns,
    nextTotal,
    usedIds,
  });
  const coroTrack = buildRoleTrack({
    existing: existingCoro,
    instIdx: 11,
    preferredId: 9102,
    busIdStr,
    patterns: coroPatterns,
    nextTotal,
    usedIds,
  });

  // Continuité du Baque : extension des automations et bouclage des measureAssignments jusqu'à nextTotal
  const baqueTracks = baseTracks
    .filter((t) => t && !isToadaBusTrack(t) && !isVocalLeafTrack(t, 10) && !isVocalLeafTrack(t, 11))
    .map((t) => {
      const extended = extendTrackMeasureAutomations(t, nextTotal);
      return {
        ...extended,
        patterns: (t.patterns || []).map((ptn: any) => {
          const prev: boolean[] = Array.isArray(ptn.measureAssignments) ? ptn.measureAssignments.map(Boolean) : [];
          const hasAny = prev.some(Boolean);
          return {
            ...ptn,
            measureAssignments: Array.from({ length: nextTotal }, (_, m) =>
              m < prev.length ? prev[m] : hasAny && prev.length > 0 ? prev[m % prev.length] : false
            ),
          };
        }),
      };
    });

  return {
    tracks: [...baqueTracks, toadaBus, puxTrack, coroTrack],
    toadaBus,
    puxTrack,
    coroTrack,
  };
}
