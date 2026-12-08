/**
 * sequenciadorVocalPlacementHelper.ts
 * Protection du placement vocal lors de l'injection d'un pack Cantador dans Sequenciador :
 * préserve les placements vocaux déjà personnalisés et interdit le placage automatique sur `M1`
 * lorsque le tempo des mesures diverge de `> 30 %` du tempo physique du chant (< 95 lignes utiles).
 */

/** Écart relatif maximal (`30 %`) toléré pour un placage automatique du chant sur les mesures Sequenciador. */
export const MAX_SEQUENCIADOR_TEMPO_INCOMPATIBILITY_RATIO = 0.30;

function normalizeTitleKey(title?: string | null): string {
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
      (t?.instrumentIdx === 10 || t?.instrumentIdx === 11) &&
      Array.isArray(t.patterns) &&
      t.patterns.some((p: any) => Array.isArray(p?.measureAssignments) && p.measureAssignments.some(Boolean))
  );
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

function preserveExistingVocalPlacements(
  baseTracks: any[],
  rawPatterns: any[],
  nextTotal: number
): Map<string, boolean[]> {
  const result = new Map<string, boolean[]>();
  const existingByRole = new Map<'puxador' | 'coro', any[]>();
  existingByRole.set('puxador', []);
  existingByRole.set('coro', []);
  for (const t of baseTracks) {
    if (t?.instrumentIdx === 10) existingByRole.get('puxador')!.push(...(t.patterns || []));
    if (t?.instrumentIdx === 11) existingByRole.get('coro')!.push(...(t.patterns || []));
  }

  for (const role of ['puxador', 'coro'] as const) {
    const rolePats = rawPatterns.filter((p) => (p.role === 'coro' ? 'coro' : 'puxador') === role);
    const existingPats = existingByRole.get(role) || [];
    const usedExisting = new Set<number>();

    rolePats.forEach((p, idx) => {
      let matchIdx = existingPats.findIndex(
        (ep, ei) => !usedExisting.has(ei) && ep?.cantadorPatternId && ep.cantadorPatternId === p.id
      );
      if (matchIdx < 0) {
        const targetNorm = normalizeTitleKey(p.name);
        matchIdx = existingPats.findIndex(
          (ep, ei) => !usedExisting.has(ei) && targetNorm && normalizeTitleKey(ep?.name) === targetNorm
        );
      }
      if (matchIdx < 0 && rolePats.length === existingPats.length && !usedExisting.has(idx)) {
        matchIdx = idx;
      }
      const assign = Array(nextTotal).fill(false);
      if (matchIdx >= 0) {
        usedExisting.add(matchIdx);
        const prev = existingPats[matchIdx]?.measureAssignments;
        if (Array.isArray(prev)) {
          for (let m = 0; m < Math.min(nextTotal, prev.length); m++) {
            assign[m] = Boolean(prev[m]);
          }
        }
      }
      result.set(p.id, assign);
    });
  }
  return result;
}

/**
 * Calcule la table `measureAssignments` (par ID de pattern Cantador) en protégeant
 * les placements vocaux déjà personnalisés et les mesures de tempo incompatible (`> 30 %`).
 */
export function resolveVocalTrackAssignments(params: {
  baseTracks: any[];
  conductorSlots: any[];
  rawPatterns: any[];
  patIdMap: Map<string, number>;
  resolvedMeasureBpms: number[];
  existingMeasureBpmsCount: number;
  nextTotal: number;
  masterBpm: number;
  isEmptyTarget: boolean;
}): Map<string, boolean[]> {
  const {
    baseTracks, conductorSlots, rawPatterns, patIdMap,
    resolvedMeasureBpms, existingMeasureBpmsCount, nextTotal, masterBpm, isEmptyTarget,
  } = params;

  if (isEmptyTarget) {
    return buildAssignmentsAtOffset(conductorSlots, rawPatterns, patIdMap, nextTotal, 0);
  }
  if (hasExistingCustomVocalPlacement(baseTracks)) {
    return preserveExistingVocalPlacements(baseTracks, rawPatterns, nextTotal);
  }

  const cycleMeasures = conductorSlots.reduce((acc, s) => acc + s.advanceMeasures, 0);
  const patByNumId = new Map<number, any>();
  for (const p of rawPatterns) {
    const numId = patIdMap.get(p.id);
    if (numId !== undefined) patByNumId.set(numId, p);
  }

  const isOffsetCompatible = (offset: number): boolean => {
    let curM = offset;
    for (const slot of conductorSlots) {
      if (!slot.isSilenceSlot) {
        const slotPats = [
          slot.puxadorPatternId ? patByNumId.get(slot.puxadorPatternId) : undefined,
          slot.coroPatternId ? patByNumId.get(slot.coroPatternId) : undefined,
        ].filter(Boolean);
        for (const p of slotPats) {
          const recBpm = Number(p.recordedBpm || p.baseBpm || p.bpm || masterBpm);
          for (let m = curM; m < curM + slot.advanceMeasures; m++) {
            if (m >= resolvedMeasureBpms.length) return false;
            if (!isMeasureTempoCompatibleWithVocal(resolvedMeasureBpms[m], recBpm)) return false;
          }
        }
      }
      curM += slot.advanceMeasures;
    }
    return true;
  };

  if (isOffsetCompatible(0)) {
    return buildAssignmentsAtOffset(conductorSlots, rawPatterns, patIdMap, nextTotal, 0);
  }
  const maxExistingStart = Math.max(0, existingMeasureBpmsCount - Math.max(1, cycleMeasures));
  for (let offset = 1; offset <= maxExistingStart; offset++) {
    if (isOffsetCompatible(offset)) {
      return buildAssignmentsAtOffset(conductorSlots, rawPatterns, patIdMap, nextTotal, offset);
    }
  }
  const emptyMap = new Map<string, boolean[]>();
  for (const p of rawPatterns) {
    emptyMap.set(p.id, Array(nextTotal).fill(false));
  }
  return emptyMap;
}
