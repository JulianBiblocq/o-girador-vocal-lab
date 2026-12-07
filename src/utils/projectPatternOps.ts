/**
 * projectPatternOps.ts
 * Opérations pures de création, miroir, injection, suppression et voisinage de patterns (< 95 lignes).
 */
import {
  type ToadaProject,
  type VocalPatternItem,
  type VocalRole,
  DEFAULT_TOADA_BPM,
} from '../types/toadaProject.types';
import { createMirroredPattern, injectSourceIntoTargetPattern, unlinkPattern } from './patternMirrorHelper';

export function appendNewPatternToProject(
  prev: ToadaProject,
  template: VocalPatternItem,
  role: VocalRole,
  explicitName?: string
): ToadaProject {
  const count = prev.patterns.filter((p) => p.role === role).length + 1;
  const resolvedName = explicitName?.trim() || (role === 'puxador' ? `Appel ${count}` : `Chœur ${count}`);
  const curActive = prev.patterns.find((p) => p.id === prev.activePatternId) ?? prev.patterns[0];
  const pat: VocalPatternItem = {
    ...template,
    name: resolvedName,
    bpm: prev.bpm ?? DEFAULT_TOADA_BPM,
    baseBpm: prev.bpm ?? DEFAULT_TOADA_BPM,
    hasAnacrusis: curActive?.hasAnacrusis ?? true,
  };
  return { ...prev, patterns: [...prev.patterns, pat], activePatternId: pat.id };
}

export function mirrorPatternInProject(
  prev: ToadaProject,
  sourcePatternId: string,
  targetRole: VocalRole
): { updatedProject: ToadaProject; newId: string } {
  const source = prev.patterns.find((p) => p.id === sourcePatternId);
  if (!source) return { updatedProject: prev, newId: '' };
  const mirrored = createMirroredPattern(source, targetRole);
  return {
    updatedProject: { ...prev, patterns: [...prev.patterns, mirrored], activePatternId: mirrored.id },
    newId: mirrored.id,
  };
}

export function injectPatternInProject(prev: ToadaProject, sourceId: string, targetId: string): ToadaProject {
  const source = prev.patterns.find((p) => p.id === sourceId);
  const target = prev.patterns.find((p) => p.id === targetId);
  if (!source || !target) return prev;
  return {
    ...prev,
    patterns: prev.patterns.map((p) => (p.id === targetId ? injectSourceIntoTargetPattern(source, target) : p)),
    activePatternId: targetId,
  };
}

export function removePatternFromProject(prev: ToadaProject, id: string): ToadaProject {
  if (prev.patterns.length <= 1) return prev;
  const filtered = prev.patterns
    .filter((p) => p.id !== id)
    .map((p) => (p.linkedSourcePatternId === id ? unlinkPattern(p) : p));
  const nextActiveId =
    prev.activePatternId === id || !filtered.some((p) => p.id === prev.activePatternId)
      ? filtered[0].id
      : prev.activePatternId;
  const clearedSlots = prev.slots.map((s) => ({
    ...s,
    puxadorPatternId: s.puxadorPatternId === id ? null : s.puxadorPatternId,
    coroPatternId: s.coroPatternId === id ? null : s.coroPatternId,
  }));
  const nonEmpty = clearedSlots.filter(
    (s) => s.puxadorPatternId !== null || s.coroPatternId !== null || (s.advanceMeasures && s.advanceMeasures >= 1)
  );
  return {
    ...prev,
    patterns: filtered,
    slots: nonEmpty.length > 0 ? nonEmpty : [clearedSlots[0]],
    activePatternId: nextActiveId,
  };
}

export function findPreviousConductorPattern(project: ToadaProject): VocalPatternItem | null {
  const hasAudio = (p?: VocalPatternItem) =>
    Boolean(p?.recordingResult?.pcm?.length || p?.variants?.[p.activeVariantKey]?.recordingResult?.pcm?.length);
  const slotIdx = project.slots.findIndex(
    (s) => s.puxadorPatternId === project.activePatternId || s.coroPatternId === project.activePatternId
  );
  if (slotIdx > 0) {
    const prevId = project.slots[slotIdx - 1].puxadorPatternId ?? project.slots[slotIdx - 1].coroPatternId;
    const found = prevId ? project.patterns.find((p) => p.id === prevId) : undefined;
    if (found && hasAudio(found)) return found;
  }
  return project.patterns.find((p) => p.id !== project.activePatternId && hasAudio(p)) ?? null;
}
