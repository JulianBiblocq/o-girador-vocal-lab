/**
 * projectHistorySnapshot.ts
 * Clonage structurel léger d'un ToadaProject pour l'historique Undo / Redo (12 pas) (< 75 lignes).
 * Conserve par référence directe tous les buffers PCM Float32Array et payloads audio binaires.
 */
import type { ToadaProject, VocalPatternItem, VocalAudioVariant } from '../types/toadaProject.types';
import type { VocalStepData, VocalPackExport } from '../types/vocalPack.types';
import type { PatternHarmonyGrid } from '../types/harmony.types';

function cloneStep(step: VocalStepData): VocalStepData {
  return step.waveEnvelopeBins ? { ...step, waveEnvelopeBins: [...step.waveEnvelopeBins] } : { ...step };
}

function cloneHarmonyGrid(grid: PatternHarmonyGrid): PatternHarmonyGrid {
  return { measures: grid.measures.map((m) => ({ measureIndex: m.measureIndex, chordsByBeat: { ...m.chordsByBeat } })) };
}

function cloneVocalPack(pack: VocalPackExport): VocalPackExport {
  const anac = pack.alignment.anacrusis;
  return {
    ...pack,
    metadata: { ...pack.metadata, beatResolutions: [...pack.metadata.beatResolutions] },
    alignment: { ...pack.alignment, anacrusis: anac.steps ? { ...anac, steps: anac.steps.map(cloneStep) } : { ...anac } },
    grid: { ...pack.grid, steps: pack.grid.steps.map(cloneStep) },
    ...(pack.pitchCurve ? { pitchCurve: pack.pitchCurve.map((pt) => ({ ...pt })) } : {}),
    audio: pack.audio,
  };
}

function clonePatternSnapshot(pat: VocalPatternItem): VocalPatternItem {
  const clonedVariants: Record<string, VocalAudioVariant> = {};
  for (const [key, v] of Object.entries(pat.variants || {})) {
    clonedVariants[key] = { ...v, coverage: { ...v.coverage }, recordingResult: v.recordingResult };
  }
  return {
    ...pat,
    variants: clonedVariants,
    recordingResult: pat.recordingResult,
    rawAudioSamples: pat.rawAudioSamples,
    correctedAudioSamples: pat.correctedAudioSamples,
    troupeTransposedPCM: pat.troupeTransposedPCM,
    anacrusisSteps: (pat.anacrusisSteps || []).map(cloneStep),
    mainSteps: (pat.mainSteps || []).map(cloneStep),
    pitchCurve: (pat.pitchCurve || []).map((pt) => ({ ...pt })),
    ...(pat.rawPitchCurve ? { rawPitchCurve: pat.rawPitchCurve.map((pt) => ({ ...pt })) } : {}),
    ...(pat.melodyneRegions ? { melodyneRegions: pat.melodyneRegions.map((r) => ({ ...r })) } : {}),
    ...(pat.timeAnchors ? { timeAnchors: structuredClone(pat.timeAnchors) } : {}),
    ...(pat.harmonyGrid ? { harmonyGrid: cloneHarmonyGrid(pat.harmonyGrid) } : {}),
    ...(pat.tessitura ? { tessitura: { ...pat.tessitura } } : {}),
    ...(pat.variantPitchesConfig ? { variantPitchesConfig: { ...pat.variantPitchesConfig } } : {}),
    ...(pat.variantSpeedsConfig ? { variantSpeedsConfig: { ...pat.variantSpeedsConfig } } : {}),
    ...(pat.referenceMidiNotes ? { referenceMidiNotes: [...pat.referenceMidiNotes] } : {}),
    ...(pat.stepStatus ? { stepStatus: { ...pat.stepStatus } } : {}),
    ...(pat.vocalSyllableAnchors ? { vocalSyllableAnchors: pat.vocalSyllableAnchors.map((a) => ({ ...a })) } : {}),
    ...(pat.initialAutoSnapshot ? { initialAutoSnapshot: pat.initialAutoSnapshot } : {}),
    ...(pat.pack ? { pack: cloneVocalPack(pat.pack) } : {}),
  };
}

export function cloneProjectSnapshot(project: ToadaProject): ToadaProject {
  return {
    ...project,
    patterns: (project.patterns || []).map(clonePatternSnapshot),
    slots: (project.slots || []).map((slot) => ({ ...slot })),
    ...(project.toadaMeta ? { toadaMeta: structuredClone(project.toadaMeta) } : {}),
    ...(project.sheetLines ? { sheetLines: project.sheetLines.map((line) => ({ ...line })) } : {}),
    ...(project.harmonyConfig ? { harmonyConfig: { ...project.harmonyConfig } } : {}),
    ...(project.globalHarmonyGrid ? { globalHarmonyGrid: cloneHarmonyGrid(project.globalHarmonyGrid) } : {}),
    ...(project.customPitchClasses ? { customPitchClasses: [...project.customPitchClasses] } : {}),
  };
}
