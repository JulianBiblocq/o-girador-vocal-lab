/**
 * sequenciadorVocalPlacementHelper.ts
 * Appariement stable des motifs vocaux (`Pattern.id`, `nudgeMs`), génération synchronisée de
 * `toadaConductorSlots` et résolution de la politique de placement A/B/C dans Sequenciador.
 */

/** Écart relatif maximal (`30 %`) toléré avant avertissement de placage sur `M1`. */
export const MAX_SEQUENCIADOR_TEMPO_INCOMPATIBILITY_RATIO = 0.30;

export type VocalPlacementMode = 'auto' | 'bank_only' | 'deploy_m1' | 'preserve_existing';

export interface MatchedVocalPatternMeta {
  numId: number;
  existingPattern: Record<string, any> | null;
  nudgeMs: number;
}

/**
 * Normalise un titre de motif vocal pour le rapprochement sans accent ni ponctuation.
 */
export function normalizeTitleKey(title?: string | null): string {
  return (title || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

/**
 * Vérifie si le tempo d'une mesure Sequenciador est compatible (`<= 30 %`) avec le tempo physique de la prise vocale.
 */
export function isMeasureTempoCompatibleWithVocal(measureBpm: number, recordedBpm: number): boolean {
  if (!Number.isFinite(measureBpm) || measureBpm <= 0 || !Number.isFinite(recordedBpm) || recordedBpm <= 0) {
    return true;
  }
  return Math.abs(measureBpm - recordedBpm) / recordedBpm <= MAX_SEQUENCIADOR_TEMPO_INCOMPATIBILITY_RATIO;
}

/**
 * Indique si les pistes vocales existantes (`Puxador` 10 / `Coro` 11) comportent déjà au moins une mesure cochée.
 */
export function hasExistingCustomVocalPlacement(baseTracks: any[]): boolean {
  return baseTracks.some(
    (t: any) =>
      !t?.isBusFolder &&
      !t?.isLinkFolder &&
      (t?.instrumentIdx === 10 || t?.instrumentIdx === 11) &&
      Array.isArray(t.patterns) &&
      t.patterns.some((p: any) => Array.isArray(p?.measureAssignments) && p.measureAssignments.some(Boolean))
  );
}

/**
 * Apparie les motifs Cantador entrants avec les patterns existants (1: `cantadorPatternId`,
 * 2: titre normalisé, 3: même index si cardinalités égales) pour préserver `Pattern.id` et `nudgeMs`.
 */
export function matchExistingVocalPatterns(
  baseTracks: any[],
  rawPatterns: any[]
): { patIdMap: Map<string, number>; matchedByCantadorId: Map<string, MatchedVocalPatternMeta> } {
  const usedPatternIds = new Set<number>();
  for (const t of baseTracks) {
    for (const ep of t?.patterns || []) {
      if (typeof ep?.id === 'number' && Number.isFinite(ep.id)) {
        usedPatternIds.add(ep.id);
      }
    }
  }
  const assignedIds = new Set<number>();
  let nextAlloc = Date.now() + 10000;
  const allocNewPatternId = (): number => {
    while (usedPatternIds.has(nextAlloc) || assignedIds.has(nextAlloc)) {
      nextAlloc += 1;
    }
    assignedIds.add(nextAlloc);
    return nextAlloc;
  };

  const patIdMap = new Map<string, number>();
  const matchedByCantadorId = new Map<string, MatchedVocalPatternMeta>();

  for (const role of ['puxador', 'coro'] as const) {
    const instIdx = role === 'coro' ? 11 : 10;
    const existingPats: any[] = [];
    for (const t of baseTracks) {
      if (!t?.isBusFolder && !t?.isLinkFolder && t?.instrumentIdx === instIdx) {
        existingPats.push(...(t.patterns || []));
      }
    }
    const rolePats = rawPatterns.filter((p) => (p.role === 'coro' ? 'coro' : 'puxador') === role);
    const matchedIdx = new Array<number>(rolePats.length).fill(-1);
    const usedExisting = new Set<number>();

    rolePats.forEach((p, idx) => {
      const ei = existingPats.findIndex(
        (ep, k) => !usedExisting.has(k) && ep?.cantadorPatternId && ep.cantadorPatternId === p.id
      );
      if (ei >= 0) {
        matchedIdx[idx] = ei;
        usedExisting.add(ei);
      }
    });
    rolePats.forEach((p, idx) => {
      if (matchedIdx[idx] >= 0) return;
      const targetNorm = normalizeTitleKey(p.name);
      if (!targetNorm) return;
      const ei = existingPats.findIndex(
        (ep, k) => !usedExisting.has(k) && normalizeTitleKey(ep?.name) === targetNorm
      );
      if (ei >= 0) {
        matchedIdx[idx] = ei;
        usedExisting.add(ei);
      }
    });
    if (rolePats.length === existingPats.length) {
      rolePats.forEach((_, idx) => {
        if (matchedIdx[idx] < 0 && !usedExisting.has(idx)) {
          matchedIdx[idx] = idx;
          usedExisting.add(idx);
        }
      });
    }

    rolePats.forEach((p, idx) => {
      const ep = matchedIdx[idx] >= 0 ? existingPats[matchedIdx[idx]] : null;
      const canReuseId =
        ep && typeof ep.id === 'number' && Number.isFinite(ep.id) && ep.id > 0 && !assignedIds.has(ep.id);
      const numId = canReuseId ? Number(ep.id) : allocNewPatternId();
      assignedIds.add(numId);
      const nudgeMs = typeof ep?.vocalClip?.nudgeMs === 'number' && Number.isFinite(ep.vocalClip.nudgeMs)
        ? Number(ep.vocalClip.nudgeMs)
        : 0;
      patIdMap.set(p.id, numId);
      matchedByCantadorId.set(p.id, { numId, existingPattern: ep, nudgeMs });
    });
  }

  return { patIdMap, matchedByCantadorId };
}

/**
 * Construit `toadaConductorSlots` en parité exacte avec `buildToadaConductorSlots` de Sequenciador.
 */
export function buildToadaConductorSlotsForPreset(
  rawSlots: any[] = [],
  rawPatterns: any[] = [],
  patIdMap: Map<string, number>
): Array<{
  puxadorPatternId?: number;
  coroPatternId?: number;
  measuresCount: number;
  advanceMeasures: number;
  isSilenceSlot: boolean;
}> {
  return rawSlots.map((s) => {
    const pPat = rawPatterns.find((x) => x.id === s.puxadorPatternId);
    const cPat = rawPatterns.find((x) => x.id === s.coroPatternId);
    const puxadorPatternId = s.puxadorPatternId ? patIdMap.get(s.puxadorPatternId) : undefined;
    const coroPatternId = s.coroPatternId ? patIdMap.get(s.coroPatternId) : undefined;
    const patMeasures = Math.max(Number(pPat?.measuresCount) || 0, Number(cPat?.measuresCount) || 0);
    const baseMeasures = Math.min(8, Math.max(Number(s.measuresCount) || 0, patMeasures, 1));
    const explicitAdv = Number(s.advanceMeasures || 0);
    const measuresCount = explicitAdv > 0 ? Math.max(1, Math.min(8, explicitAdv)) : baseMeasures;
    return {
      puxadorPatternId,
      coroPatternId,
      measuresCount,
      advanceMeasures: measuresCount,
      isSilenceSlot: Boolean(s.isSilenceSlot) || (!puxadorPatternId && !coroPatternId),
    };
  });
}

function buildAssignmentsAtOffset(
  conductorSlots: any[],
  rawPatterns: any[],
  patIdMap: Map<string, number>,
  nextTotal: number,
  offset: number
): Map<string, boolean[]> {
  const result = new Map<string, boolean[]>();
  for (const p of rawPatterns) {
    result.set(p.id, Array(nextTotal).fill(false));
  }
  let curM = offset;
  for (const slot of conductorSlots) {
    if (!slot.isSilenceSlot) {
      for (const p of rawPatterns) {
        const numId = patIdMap.get(p.id);
        const matchesRole = p.role === 'coro'
          ? slot.coroPatternId === numId
          : slot.puxadorPatternId === numId;
        if (!matchesRole) continue;
        const arr = result.get(p.id)!;
        for (let m = curM; m < curM + slot.advanceMeasures && m < nextTotal; m++) {
          if (m >= 0) arr[m] = true;
        }
      }
    }
    curM += slot.advanceMeasures;
  }
  return result;
}

function buildEmptyAssignments(rawPatterns: any[], nextTotal: number): Map<string, boolean[]> {
  const emptyMap = new Map<string, boolean[]>();
  for (const p of rawPatterns) {
    emptyMap.set(p.id, Array(nextTotal).fill(false));
  }
  return emptyMap;
}

/**
 * Calcule la table `measureAssignments` selon la politique explicite ou automatique A / B / C.
 */
export function resolveVocalTrackAssignments(params: {
  baseTracks: any[];
  conductorSlots: any[];
  rawPatterns: any[];
  patIdMap: Map<string, number>;
  nextTotal: number;
  isEmptyTarget: boolean;
  placementMode?: VocalPlacementMode;
  matchedByCantadorId?: Map<string, MatchedVocalPatternMeta>;
}): Map<string, boolean[]> {
  const {
    baseTracks, conductorSlots, rawPatterns, patIdMap, nextTotal, isEmptyTarget,
    placementMode = 'auto', matchedByCantadorId,
  } = params;

  const effectiveMode: Exclude<VocalPlacementMode, 'auto'> =
    placementMode === 'auto'
      ? (isEmptyTarget ? 'deploy_m1' : (hasExistingCustomVocalPlacement(baseTracks) ? 'preserve_existing' : 'bank_only'))
      : placementMode;

  if (effectiveMode === 'bank_only') {
    return buildEmptyAssignments(rawPatterns, nextTotal);
  }
  if (effectiveMode === 'deploy_m1') {
    return buildAssignmentsAtOffset(conductorSlots, rawPatterns, patIdMap, nextTotal, 0);
  }
  const matched = matchedByCantadorId ?? matchExistingVocalPatterns(baseTracks, rawPatterns).matchedByCantadorId;
  const result = new Map<string, boolean[]>();
  for (const p of rawPatterns) {
    const prev = matched.get(p.id)?.existingPattern?.measureAssignments;
    result.set(
      p.id,
      Array.from({ length: nextTotal }, (_, m) => (Array.isArray(prev) && m < prev.length ? Boolean(prev[m]) : false))
    );
  }
  return result;
}
