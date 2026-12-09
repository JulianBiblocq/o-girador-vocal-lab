/**
 * patternMirrorHelper.ts
 * Helper de synchronisation miroir Puxador <-> Coro sans perte :
 * clone profondément `pack`, `rawAudioSamples`, `recordingResult` (`t1OffsetSec` et `recordedBpm` intacts),
 * `variants` et `melodyneRegions`, et réinitialise `correctedAudioSamples` pour un rendu en 1 passe unique.
 */
import type { VocalPatternItem, VocalRole } from '../types/toadaProject.types';
import type { VocalSyllableAnchor } from '../types/vocalPack.types';
import { applyLyricsSyllablesToSteps } from './syllableAligner';
import { buildClonedPatternAudioPatch } from './patternAudioCloner';

function cloneVocalSyllableAnchors(anchors?: VocalSyllableAnchor[]): VocalSyllableAnchor[] | undefined {
  return anchors?.length ? anchors.map((a) => ({ ...a })) : undefined;
}

export function injectSourceIntoTargetPattern(
  source: VocalPatternItem,
  target: VocalPatternItem
): VocalPatternItem {
  const audioPatch = buildClonedPatternAudioPatch(source, source.bpm ?? source.baseBpm ?? 88);
  const targetLyrics = target.assignedLyricsText?.trim() || source.assignedLyricsText?.trim() || '';
  const sourceSteps = [...(source.anacrusisSteps || []), ...(source.mainSteps || [])];
  const combined = targetLyrics ? applyLyricsSyllablesToSteps(sourceSteps, targetLyrics) : sourceSteps;
  const anacLen = source.anacrusisSteps ? source.anacrusisSteps.length : 0;
  const hasAnac = source.hasAnacrusis !== false && anacLen > 0;

  const clonedAnchors = cloneVocalSyllableAnchors(source.vocalSyllableAnchors);
  const merged: VocalPatternItem = {
    ...target,
    ...audioPatch,
    anacrusisSteps: hasAnac ? combined.slice(0, anacLen).map((s, idx) => ({ ...s, stepIndex: idx })) : [],
    mainSteps: (hasAnac ? combined.slice(anacLen) : combined).map((s, idx) => ({ ...s, stepIndex: idx })),
    referencePitch: source.referencePitch,
    pitchCorrectionAmount: source.pitchCorrectionAmount,
    midiLocked: source.midiLocked,
    isMidiInitialized: source.isMidiInitialized ?? true,
    linkedSourcePatternId: source.id,
    ...(clonedAnchors ? { vocalSyllableAnchors: clonedAnchors } : {}),
  };
  if (!clonedAnchors) delete merged.vocalSyllableAnchors;
  delete merged.phraseTuningCents;
  return merged;
}

export function createMirroredPattern(
  sourcePattern: VocalPatternItem,
  targetRole: VocalRole
): VocalPatternItem {
  const newId = `pat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const audioPatch = buildClonedPatternAudioPatch(sourcePattern, sourcePattern.bpm ?? sourcePattern.baseBpm ?? 88);
  const clonedAnchors = cloneVocalSyllableAnchors(sourcePattern.vocalSyllableAnchors);
  const mirrored: VocalPatternItem = {
    ...sourcePattern,
    ...audioPatch,
    id: newId,
    role: targetRole,
    name: sourcePattern.name,
    linkedSourcePatternId: sourcePattern.id,
    anacrusisSteps: sourcePattern.anacrusisSteps ? sourcePattern.anacrusisSteps.map((s) => ({ ...s })) : [],
    mainSteps: sourcePattern.mainSteps ? sourcePattern.mainSteps.map((s) => ({ ...s })) : [],
    ...(clonedAnchors ? { vocalSyllableAnchors: clonedAnchors } : {}),
  };
  if (!clonedAnchors) delete mirrored.vocalSyllableAnchors;
  delete mirrored.phraseTuningCents;
  return mirrored;
}

export function propagateSourceUpdatesToLinkedPatterns(
  patterns: VocalPatternItem[],
  updatedSourceId: string
): VocalPatternItem[] {
  const source = patterns.find((p) => p.id === updatedSourceId);
  if (!source) return patterns;

  return patterns.map((pat) => {
    if (pat.linkedSourcePatternId !== updatedSourceId) return pat;
    const audioPatch = buildClonedPatternAudioPatch(source, source.bpm ?? source.baseBpm ?? 88);
    const clonedAnchors = cloneVocalSyllableAnchors(source.vocalSyllableAnchors);
    const updated: VocalPatternItem = {
      ...pat,
      ...audioPatch,
      anacrusisSteps: source.anacrusisSteps ? source.anacrusisSteps.map((s) => ({ ...s })) : [],
      mainSteps: source.mainSteps ? source.mainSteps.map((s) => ({ ...s })) : [],
      referencePitch: source.referencePitch,
      pitchCorrectionAmount: source.pitchCorrectionAmount,
      midiLocked: source.midiLocked,
      ...(clonedAnchors ? { vocalSyllableAnchors: clonedAnchors } : {}),
    };
    if (!clonedAnchors) delete updated.vocalSyllableAnchors;
    delete updated.phraseTuningCents;
    return updated;
  });
}

export function unlinkPattern(pattern: VocalPatternItem): VocalPatternItem {
  return { ...pattern, linkedSourcePatternId: null };
}
