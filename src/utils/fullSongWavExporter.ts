/**
 * fullSongWavExporter.ts
 * Export WAV 16-bit PCM du chant complet Conducteur à partir du moteur pur `renderFullSongPcm`
 * (zéro `playbackRate` varispeed, WSOLA 0 cent, mixage harmonique/synthé optionnel en OfflineAudioContext
 * aligné sur `referencePitchHz`, `transpositionSemitones` et `vocalTuningCents`).
 */
import type { ToadaProject } from '../types/toadaProject.types';
import { getPatternT1OffsetSec } from './anacrusisTimingHelper';
import { scheduleMelodySteps } from '../audio/synthVoiceHelper';
import { computeSlotsMeasureLayout } from '../components/conductor/toadaTimingScheduler';
import { HarmonyPlayerEngine } from '../audio/harmony/HarmonyPlayerEngine';
import { encodeWavInWorker } from '../workers/vocalDspWorkerClient';
import { resolvePatternPlaybackBuffer } from './patternAudioGeometry';
import { transposeVocalSteps } from './scaleTranspositionHelper';
import { sanitizePitchHz } from './pitchHzContract';
import {
  resolveEffectivePatternTuningCents,
  resolveSynthDetuneCents,
  resolveVoiceTuningRenderMode,
} from './projectExtractionOptions';
import {
  renderFullSongPcm,
  type FullSongSlotPlacement,
  type RenderedFullSongPcm,
} from '../audio/fullSongPcmRenderer';

export { renderFullSongPcm, type FullSongSlotPlacement, type RenderedFullSongPcm };

/**
 * Ordonnance les pistes synthétiques (motifs sans audio enregistré) et l'accompagnement harmonique
 * sur un contexte audio cible en propageant fidèlement le diapason, la transposition troupe et l'accordage.
 */
export function scheduleFullSongOfflineOverlay(
  ctx: AudioContext,
  destination: AudioNode,
  project: ToadaProject,
  renderedVocals: Pick<RenderedFullSongPcm, 'bpm' | 'beatsPerMeasure' | 'measureDurationSec' | 'leadInMeasures'>,
  deps?: {
    harmonyEngine?: Pick<HarmonyPlayerEngine, 'schedule'>;
    scheduleStepsFn?: typeof scheduleMelodySteps;
  }
): void {
  const layouts = computeSlotsMeasureLayout(project.slots, project.patterns);
  const harmonyEngine = deps?.harmonyEngine ?? new HarmonyPlayerEngine();
  const scheduleStepsFn = deps?.scheduleStepsFn ?? scheduleMelodySteps;
  const { bpm, beatsPerMeasure, measureDurationSec, leadInMeasures } = renderedVocals;
  const referencePitchHz = sanitizePitchHz(project.referencePitchHz ?? project.toadaMeta?.referencePitchHz);
  const shiftSt =
    project.previewListenTarget === 'sung'
      ? 0
      : (project.transpositionSemitones ?? project.toadaMeta?.transpositionSemitones ?? 0);
  const renderMode = resolveVoiceTuningRenderMode(project);

  for (const layout of layouts) {
    const slot = project.slots[layout.slotIndex];
    const puxPat = project.patterns.find((p) => p.id === slot.puxadorPatternId);
    const coroPat = project.patterns.find((p) => p.id === slot.coroPatternId);
    const slotT1Sec = (leadInMeasures + (layout.startMeasure - 1)) * measureDurationSec;

    for (const pat of [puxPat, coroPat]) {
      if (!pat) continue;
      const hasAudio = Boolean(
        resolvePatternPlaybackBuffer(pat, bpm, { beatsPerMeasure, allowCorrected: false })
      );
      if (!hasAudio && pat.mainSteps?.length) {
        const t1Off = getPatternT1OffsetSec(pat.hasAnacrusis, measureDurationSec, pat.t1OffsetSec);
        const stepDur = measureDurationSec / 16;
        const patTuningCents = resolveEffectivePatternTuningCents(project, pat);
        const detuneCents = resolveSynthDetuneCents(patTuningCents, renderMode);
        if (pat.hasAnacrusis && pat.anacrusisSteps?.length) {
          const effAnac = shiftSt !== 0 ? transposeVocalSteps(pat.anacrusisSteps, shiftSt) : pat.anacrusisSteps;
          scheduleStepsFn(
            ctx,
            destination,
            effAnac,
            stepDur,
            Math.max(0, slotT1Sec - t1Off),
            0,
            0,
            referencePitchHz,
            detuneCents
          );
        }
        const effMain = shiftSt !== 0 ? transposeVocalSteps(pat.mainSteps, shiftSt) : pat.mainSteps;
        scheduleStepsFn(
          ctx,
          destination,
          effMain,
          stepDur,
          slotT1Sec,
          0,
          0,
          referencePitchHz,
          detuneCents
        );
      }
    }

    const patHarmony = puxPat?.harmonyGrid || coroPat?.harmonyGrid || project.globalHarmonyGrid;
    if (project.harmonyConfig?.enabled && patHarmony) {
      harmonyEngine.schedule(ctx, destination, {
        grid: patHarmony,
        bpm,
        beatsPerMeasure,
        measuresCount: layout.measuresInSlot,
        startTime: slotT1Sec,
        totalDurationSec: layout.measuresInSlot * measureDurationSec,
        hasAnacrusis: false,
        t1OffsetSec: 0,
        append: true,
        pitchShiftSemitones: shiftSt,
        referencePitchHz,
        vocalTuningCents: project.vocalTuningCents,
        voiceTuningRenderMode: renderMode,
        profile: project.harmonyConfig.profile,
        volume: project.harmonyConfig.volume,
        muteBass: project.harmonyConfig.muteBass,
      });
    }
  }
}

/**
 * Exporte le chant complet en fichier `.wav` 16-bit PCM mono téléchargeable dans le navigateur.
 */
export async function exportFullSongWav(project: ToadaProject): Promise<void> {
  const renderedVocals = renderFullSongPcm(project);
  let finalPcm = renderedVocals.pcm;
  const sampleRate = renderedVocals.sampleRate;
  const needsOfflineMix =
    Boolean(project.harmonyConfig?.enabled || renderedVocals.hasSynthOnlyPatterns) &&
    typeof OfflineAudioContext !== 'undefined';

  if (needsOfflineMix) {
    const offlineCtx = new OfflineAudioContext(1, renderedVocals.pcm.length, sampleRate);
    const vocalBuf = offlineCtx.createBuffer(1, renderedVocals.pcm.length, sampleRate);
    vocalBuf.getChannelData(0).set(renderedVocals.pcm);
    const vocalSrc = offlineCtx.createBufferSource();
    vocalSrc.buffer = vocalBuf;
    vocalSrc.playbackRate.value = 1.0;
    vocalSrc.connect(offlineCtx.destination);
    vocalSrc.start(0);

    scheduleFullSongOfflineOverlay(
      offlineCtx as unknown as AudioContext,
      offlineCtx.destination,
      project,
      renderedVocals
    );

    const mixed = await offlineCtx.startRendering();
    finalPcm = mixed.getChannelData(0);
  }

  const { wavArrayBuffer } = await encodeWavInWorker({ pcm: finalPcm, sampleRate });
  const blob = new Blob([wavArrayBuffer], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(project.title || 'toada').toLowerCase().replace(/\s+/g, '_')}_complet.wav`;
  a.click();
  URL.revokeObjectURL(url);
}
