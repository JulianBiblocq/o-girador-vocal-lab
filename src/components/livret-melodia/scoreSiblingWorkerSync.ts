/**
 * scoreSiblingWorkerSync.ts
 * Affinage asynchrone via Web Worker DSP pour les cibles calquées en Mode B (< 55 L utiles).
 */
import type { ToadaProject } from '../../types/toadaProject.types';
import { buildAllowedPitchClasses, type ScaleType } from '../../audio/scaleQuantizer';
import { getBeatsPerMeasure } from '../../utils/musicalMath';
import { resolveProjectDualScale } from '../../utils/scaleTranspositionHelper';
import { buildMelodiaReanalyzeItem } from './melodiaActionBuilders';
import { reanalyzeSyllablesInWorker, isVocalDspCancelled } from '../../workers/vocalDspWorkerClient';
import { buildUpdatedVocalPackExport } from '../../audio/livretResetHelper';

export function refineGuidedSiblingsInWorker(
  updatedProject: ToadaProject,
  sourcePatternId: string,
  updatedIds: string[],
  language: 'fr' | 'br',
  onRefinedProject: (proj: ToadaProject) => void
): void {
  if (updatedIds.length === 0) return;
  const dual = resolveProjectDualScale(updatedProject, language);
  const tonic = dual.sungScaleRoot;
  const scaleType = (updatedProject.scaleLockEnabled === false ? 'chromatic' : dual.sungScaleMode) as ScaleType;
  const allowed = scaleType !== 'chromatic'
    ? Array.from(buildAllowedPitchClasses(tonic, scaleType, updatedProject.customPitchClasses ?? null))
    : null;
  const beatsPerMeasure = getBeatsPerMeasure(updatedProject.timeSignature);

  const batch = updatedIds.flatMap((id) => {
    const pat = updatedProject.patterns.find((p) => p.id === id);
    if (!pat) return [];
    const steps = [...(pat.anacrusisSteps || []), ...(pat.mainSteps || [])];
    const curve = pat.rawPitchCurve?.length ? pat.rawPitchCurve : (pat.pitchCurve || []);
    const pcm = pat.rawAudioSamples ?? new Float32Array(0);
    if (steps.length === 0 || (pcm.length === 0 && curve.length === 0)) return [];
    return [buildMelodiaReanalyzeItem({
      project: updatedProject, pattern: pat, steps, pitchCurve: curve, cleanPcm: pcm,
      sampleRate: pat.recordingResult?.sampleRate ?? 44100, beatsPerMeasure, tonic, scaleType, allowedPitchClasses: allowed,
    }).item];
  });
  if (batch.length === 0) return;

  reanalyzeSyllablesInWorker(batch, { dedupeKey: `copy_score_guide_${sourcePatternId}` })
    .then((workerRes) => {
      const byId = new Map(workerRes.items.map((it) => [it.id, it]));
      const refinedPatterns = updatedProject.patterns.map((pat) => {
        const hit = byId.get(pat.id);
        if (!hit) return pat;
        const resPerBeat = pat.pack?.metadata.beatResolutions?.[0] || 4;
        const hasAnac = pat.hasAnacrusis !== false;
        const anacLen = hasAnac ? beatsPerMeasure * resPerBeat : 0;
        return {
          ...pat,
          anacrusisSteps: hasAnac ? hit.steps.slice(0, anacLen) : [],
          mainSteps: (hasAnac ? hit.steps.slice(anacLen) : hit.steps).map((s, idx) => ({ ...s, stepIndex: idx })),
          pack: pat.pack ? buildUpdatedVocalPackExport(pat.pack, hit.steps, hasAnac, beatsPerMeasure, pat.pitchCurve || []) : pat.pack,
        };
      });
      onRefinedProject({ ...updatedProject, patterns: refinedPatterns });
    })
    .catch((err) => { if (!isVocalDspCancelled(err)) console.warn('[scoreSiblingWorkerSync] Error:', err); });
}
