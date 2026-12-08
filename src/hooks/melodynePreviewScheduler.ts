/**
 * melodynePreviewScheduler.ts
 * Contrôleur de planification Web Worker DSP avec déduplication par valeur (`renderSignature`),
 * anti-boucle StrictMode et annulation Latest-Wins.
 */
import type { MelodyneRegion, PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import type { VoiceTuningRenderMode } from '../types/toadaProject.types';
import {
  buildMelodyneRenderSignature,
  hasActiveMelodyneRenderWork,
} from '../utils/melodyneRenderSignature';
import { isVocalDspCancelled, renderVoiceDspInWorker } from '../workers/vocalDspWorkerClient';

export interface MelodyneRenderSnapshot {
  patternId: string;
  rawAudio: Float32Array;
  sampleRate: number;
  totalDurationSec: number;
  rawPitchCurve: PitchCurvePoint[];
  allSteps: VocalStepData[];
  regions: MelodyneRegion[];
  tGridStart?: number;
  gridDur?: number;
  effTuningCents: number;
  voiceTuningRenderMode: VoiceTuningRenderMode;
  referencePitchHz?: number;
  hasExistingCorrectedAudio: boolean;
  onAudioUpdated: (pcm: Float32Array | null, regions: MelodyneRegion[]) => void;
  onBusyChange: (busy: boolean) => void;
}

export class MelodynePreviewScheduler {
  private debounceTimer: number | null = null;
  private jobToken = 0;
  private lastRenderedSig: string | null = null;
  private inFlightSig: string | null = null;
  private prevPatternId: string | null = null;

  private clearTimer(): void {
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  cancel(onBusyChange?: (busy: boolean) => void): void {
    this.clearTimer();
    this.jobToken += 1;
    this.inFlightSig = null;
    onBusyChange?.(false);
  }

  resetDeliveredSig(): void {
    this.lastRenderedSig = null;
  }

  syncAndMaybeRun(snap: MelodyneRenderSnapshot, sig: string): void {
    if (this.prevPatternId !== snap.patternId) {
      this.prevPatternId = snap.patternId;
      this.lastRenderedSig = snap.hasExistingCorrectedAudio ? sig : null;
      this.inFlightSig = null;
    } else if (this.lastRenderedSig === null && snap.hasExistingCorrectedAudio) {
      this.lastRenderedSig = sig;
      return;
    }

    const needsWork =
      hasActiveMelodyneRenderWork(
        snap.effTuningCents,
        snap.regions,
        snap.allSteps,
        snap.voiceTuningRenderMode
      ) && snap.rawAudio.length > 0;
    if (!needsWork) {
      this.lastRenderedSig = sig;
      if (snap.hasExistingCorrectedAudio) {
        this.run(snap);
      }
      return;
    }

    if (this.lastRenderedSig === sig && snap.hasExistingCorrectedAudio) return;
    if (this.inFlightSig === sig) return;
    this.run(snap);
  }

  run(snap: MelodyneRenderSnapshot): void {
    const targetSig = buildMelodyneRenderSignature({
      patternId: snap.patternId,
      rawPcmLength: snap.rawAudio.length,
      sampleRate: snap.sampleRate,
      vocalTuningCents: snap.effTuningCents,
      voiceTuningRenderMode: snap.voiceTuningRenderMode,
      referencePitchHz: snap.referencePitchHz,
      tGridStart: snap.tGridStart,
      gridDur: snap.gridDur,
      totalDurationSec: snap.totalDurationSec,
      regions: snap.regions,
      allSteps: snap.allSteps,
    });

    const hasWork =
      hasActiveMelodyneRenderWork(
        snap.effTuningCents,
        snap.regions,
        snap.allSteps,
        snap.voiceTuningRenderMode
      ) && snap.rawAudio.length > 0;
    if (!hasWork) {
      this.clearTimer();
      this.jobToken += 1;
      this.inFlightSig = null;
      this.lastRenderedSig = targetSig;
      snap.onBusyChange(false);
      if (snap.hasExistingCorrectedAudio) {
        snap.onAudioUpdated(null, snap.regions);
      }
      return;
    }

    if (
      this.inFlightSig === targetSig ||
      (this.lastRenderedSig === targetSig && snap.hasExistingCorrectedAudio)
    ) {
      return;
    }

    this.clearTimer();
    const token = ++this.jobToken;
    this.inFlightSig = targetSig;
    snap.onBusyChange(true);

    this.debounceTimer = window.setTimeout(() => {
      this.debounceTimer = null;
      renderVoiceDspInWorker(
        {
          mode: 'melodyne',
          pcm: snap.rawAudio,
          sampleRate: snap.sampleRate,
          totalDurationSec: snap.totalDurationSec,
          rawPitchCurve: snap.rawPitchCurve,
          allSteps: snap.allSteps,
          regions: snap.regions,
          tGridStart: snap.tGridStart,
          gridDur: snap.gridDur,
          vocalTuningCents: snap.effTuningCents,
          voiceTuningRenderMode: snap.voiceTuningRenderMode,
          referencePitchHz: snap.referencePitchHz,
        },
        { dedupeKey: `melodyne_preview_${snap.patternId}` }
      )
        .then((res) => {
          if (this.jobToken !== token) return;
          this.lastRenderedSig = targetSig;
          this.inFlightSig = null;
          snap.onAudioUpdated(res.processedPCM, snap.regions);
          snap.onBusyChange(false);
        })
        .catch((err) => {
          if (this.jobToken !== token) return;
          this.inFlightSig = null;
          if (!isVocalDspCancelled(err)) snap.onBusyChange(false);
        });
    }, 60);
  }
}
