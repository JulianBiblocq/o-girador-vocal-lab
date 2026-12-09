/**
 * scoreSiblingCopier.ts
 * Helper pur de calque non destructif de la partition (Mélodie + Rythme) vers des phrases sœurs :
 * - Mode A : copie la structure rythmique et mélodique en préservant les paroles propres de la cible ;
 * - Mode B : injecte `referenceMidiNotes` pour guider les hauteurs tout en conservant le rythme propre de la cible ;
 * - Garantie stricte : 0 mutation sur `recordingResult`, `rawAudioSamples`, `variants`, `t1OffsetSec`, `trimStartSec`, `trimEndSec` (< 130 L utiles).
 */
import type { ToadaProject, VocalPatternItem } from '../types/toadaProject.types';
import type { VocalStepData } from '../types/vocalPack.types';
import { applyLyricsSyllablesToSteps } from './syllableAligner';
import { sanitizeVocalStepsInvariants } from './vocalStepInvariants';
import { buildUpdatedVocalPackExport } from '../audio/livretResetHelper';
import { alignStepsWithReferenceMidiNotes } from '../audio/forcedMelodyAligner';
import { resolvePatternRecordedBpm } from './patternAudioGeometry';
import { getBeatsPerMeasure } from './musicalMath';
import {
  cloneSourceStepStructure,
  extractActiveMidiSequence,
  normalizeLyricsForCompare,
  rankSiblingScoreTargets,
  resolvePatternLyricsText,
  type ScoreSiblingCopyMode,
  type SiblingScoreTarget,
} from './scoreSiblingRanking';

export {
  extractActiveMidiSequence,
  rankSiblingScoreTargets,
  type ScoreSiblingCopyMode,
  type SiblingScoreTarget,
};

function splitStepsAndUpdatePack(
  target: VocalPatternItem,
  combined: VocalStepData[],
  hasAnac: boolean,
  anacCount: number,
  beatsPerMeasure: number
): Pick<VocalPatternItem, 'anacrusisSteps' | 'mainSteps' | 'pack'> {
  const clean = sanitizeVocalStepsInvariants(combined);
  const nextAnac = hasAnac && anacCount > 0 ? clean.slice(0, anacCount).map((s, i) => ({ ...s, stepIndex: i })) : [];
  const nextMain = clean.slice(hasAnac ? anacCount : 0).map((s, i) => ({ ...s, stepIndex: i }));
  const nextPack = target.pack
    ? buildUpdatedVocalPackExport(target.pack, clean, hasAnac, beatsPerMeasure, target.pitchCurve || [])
    : target.pack;
  return { anacrusisSteps: nextAnac, mainSteps: nextMain, pack: nextPack };
}

/**
 * Mode A : copie mélodie + rythme de `source` vers `target` en gardant l'audio de `target` 100 % intact
 * et en ré-alignant les paroles propres de `target` sur les attaques copiées si elles diffèrent.
 */
export function copyScoreToSiblingPatternModeA(
  source: VocalPatternItem,
  target: VocalPatternItem,
  beatsPerMeasure = 4
): VocalPatternItem {
  const resPerBeat = source.pack?.metadata.beatResolutions?.[0] ?? target.pack?.metadata.beatResolutions?.[0] ?? 4;
  const hasAnac = source.hasAnacrusis !== false;
  const srcAnac = source.anacrusisSteps || [];
  const copiedCombined = [...srcAnac, ...(source.mainSteps || [])].map(cloneSourceStepStructure);

  const srcLyricsNorm = normalizeLyricsForCompare(resolvePatternLyricsText(source));
  const tgtLyricsRaw = resolvePatternLyricsText(target);
  const tgtLyricsNorm = normalizeLyricsForCompare(tgtLyricsRaw);
  const shouldRealignTargetLyrics = Boolean(tgtLyricsNorm && tgtLyricsNorm !== srcLyricsNorm);
  const alignedCombined = shouldRealignTargetLyrics
    ? applyLyricsSyllablesToSteps(copiedCombined, tgtLyricsRaw, undefined, beatsPerMeasure, resPerBeat)
    : copiedCombined;

  const patchedSteps = splitStepsAndUpdatePack(target, alignedCombined, hasAnac, srcAnac.length, beatsPerMeasure);

  return {
    ...target,
    hasAnacrusis: source.hasAnacrusis,
    anacrusisBeats: source.anacrusisBeats,
    hasTailBeat: source.hasTailBeat,
    exitBeat: source.exitBeat,
    measuresCount: source.measuresCount,
    ...patchedSteps,
    correctedAudioSamples: null,
    isMidiInitialized: true,
    midiLocked: true,
    referenceMidiNotes: extractActiveMidiSequence(source),
  };
}

/**
 * Mode B : guide uniquement les hauteurs MIDI de `target` via `referenceMidiNotes`
 * tout en préservant strictement son rythme et son audio d'origine.
 */
export function copyScoreToSiblingPatternModeB(
  source: VocalPatternItem,
  target: VocalPatternItem,
  projectBpm: number,
  beatsPerMeasure = 4
): { updatedTarget: VocalPatternItem; referenceMidiNotes: number[] } {
  const referenceMidiNotes = extractActiveMidiSequence(source);
  const combined = [...(target.anacrusisSteps || []), ...(target.mainSteps || [])];
  if (referenceMidiNotes.length === 0 || combined.length === 0) {
    return { updatedTarget: { ...target, referenceMidiNotes, correctedAudioSamples: null }, referenceMidiNotes };
  }

  const targetBpm = resolvePatternRecordedBpm(target, projectBpm);
  const beatDurationSec = 60 / Math.max(30, targetBpm);
  const gridStartSec = target.hasAnacrusis !== false ? 0 : (target.t1OffsetSec ?? 0.15);
  const aligned = alignStepsWithReferenceMidiNotes({
    steps: combined,
    referenceMidiNotes,
    pitchCurve: target.rawPitchCurve || target.pitchCurve || [],
    gridStartSec,
    beatDurationSec,
    pcm: target.rawAudioSamples ?? target.recordingResult?.pcm ?? null,
    sampleRate: target.recordingResult?.sampleRate ?? 44100,
  });

  const hasAnac = target.hasAnacrusis !== false;
  const patchedSteps = splitStepsAndUpdatePack(target, aligned, hasAnac, (target.anacrusisSteps || []).length, beatsPerMeasure);

  return {
    referenceMidiNotes,
    updatedTarget: {
      ...target,
      referenceMidiNotes,
      ...patchedSteps,
      correctedAudioSamples: null,
      isMidiInitialized: true,
    },
  };
}

/**
 * Applique le calque de partition sur un ensemble de phrases cibles dans un `ToadaProject`
 * sans jamais muter l'audio (`recordingResult`, `rawAudioSamples`, `variants`, trims) des cibles.
 */
export function applyScoreCopyToSiblings(
  project: ToadaProject,
  sourcePatternId: string,
  targetPatternIds: string[],
  mode: ScoreSiblingCopyMode
): { updatedProject: ToadaProject; updatedIds: string[]; referenceMidiNotes: number[] } {
  const source = project.patterns.find((p) => p.id === sourcePatternId);
  if (!source || targetPatternIds.length === 0) {
    return { updatedProject: project, updatedIds: [], referenceMidiNotes: [] };
  }
  const beatsPerMeasure = getBeatsPerMeasure(project.timeSignature);
  const targetSet = new Set(targetPatternIds.filter((id) => id !== sourcePatternId));
  const updatedIds: string[] = [];
  const referenceMidiNotes = extractActiveMidiSequence(source);

  const nextPatterns = project.patterns.map((pat) => {
    if (!targetSet.has(pat.id)) return pat;
    updatedIds.push(pat.id);
    return mode === 'guide_pitches_keep_rhythm'
      ? copyScoreToSiblingPatternModeB(source, pat, project.bpm, beatsPerMeasure).updatedTarget
      : copyScoreToSiblingPatternModeA(source, pat, beatsPerMeasure);
  });

  return { updatedProject: { ...project, patterns: nextPatterns }, updatedIds, referenceMidiNotes };
}
