/**
 * fullSongWavExporter.ts
 * Export WAV 16-bit PCM du chant complet Conducteur à partir du moteur pur `renderFullSongPcm`
 * (zéro `playbackRate` varispeed, WSOLA 0 cent, mixage harmonique/synthé optionnel en OfflineAudioContext).
 */
import type { ToadaProject } from '../types/toadaProject.types';
import { getPatternT1OffsetSec } from './anacrusisTimingHelper';
import { scheduleMelodySteps } from '../audio/synthVoiceHelper';
import { computeSlotsMeasureLayout } from '../components/conductor/toadaTimingScheduler';
import { HarmonyPlayerEngine } from '../audio/harmony/HarmonyPlayerEngine';
import { encodeWavInWorker } from '../workers/vocalDspWorkerClient';
import { resolvePatternPlaybackBuffer } from './patternAudioGeometry';
import {
  renderFullSongPcm,
  type FullSongSlotPlacement,
  type RenderedFullSongPcm,
} from '../audio/fullSongPcmRenderer';

export { renderFullSongPcm, type FullSongSlotPlacement, type RenderedFullSongPcm };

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

    const layouts = computeSlotsMeasureLayout(project.slots, project.patterns);
    const harmonyEngine = new HarmonyPlayerEngine();
    const { bpm, beatsPerMeasure, measureDurationSec, leadInMeasures } = renderedVocals;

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
          if (pat.hasAnacrusis && pat.anacrusisSteps?.length) {
            scheduleMelodySteps(
              offlineCtx as any,
              offlineCtx.destination,
              pat.anacrusisSteps,
              stepDur,
              Math.max(0, slotT1Sec - t1Off)
            );
          }
          scheduleMelodySteps(offlineCtx as any, offlineCtx.destination, pat.mainSteps, stepDur, slotT1Sec);
        }
      }

      const patHarmony = puxPat?.harmonyGrid || coroPat?.harmonyGrid || project.globalHarmonyGrid;
      if (project.harmonyConfig?.enabled && patHarmony) {
        harmonyEngine.schedule(offlineCtx as unknown as AudioContext, offlineCtx.destination, {
          grid: patHarmony,
          bpm,
          beatsPerMeasure,
          measuresCount: layout.measuresInSlot,
          startTime: slotT1Sec,
          totalDurationSec: layout.measuresInSlot * measureDurationSec,
          hasAnacrusis: false,
          t1OffsetSec: 0,
          append: true,
          profile: project.harmonyConfig.profile,
          volume: project.harmonyConfig.volume,
          muteBass: project.harmonyConfig.muteBass,
        });
      }
    }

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
