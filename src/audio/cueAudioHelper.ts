/**
 * cueAudioHelper.ts
 * Pré-écoute contextuelle du pattern d'appel précédent (Mesure 0 = décompte, Mesures 1..M_cue = Cue).
 * Préserve 100 % de l'anacrouse du Cue et adapte au tempo cible via WSOLA à hauteur constante (0 cent).
 */
import type { VocalPatternItem } from '../types/toadaProject.types';
import { resolvePatternPlaybackBuffer } from '../utils/patternAudioGeometry';
import { stretchPcmWsola } from './wsolaTimeStretcher';

export interface CuePlaybackHandle {
  source: AudioBufferSourceNode;
  stop: () => void;
}

export function computeCueScheduleParams(
  cuePattern: VocalPatternItem,
  cycleStartTime: number,
  beatsPerMeasure = 4,
  beatDurationSec = 0.5,
  effectiveBpm?: number
): {
  trimStartSec: number;
  trimEndSec: number;
  cueT1OffsetSec: number;
  cueT1Time: number;
  speedRatio: number;
  whenToStartCue: number;
} | null {
  const currentBpm = effectiveBpm || Math.round(60 / beatDurationSec);
  const resolved = resolvePatternPlaybackBuffer(cuePattern, currentBpm, { beatsPerMeasure });
  if (!resolved) return null;

  const measureDurationSec = beatsPerMeasure * beatDurationSec;
  const speedRatio = Math.max(0.5, Math.min(2.0, currentBpm / resolved.recordedBpm));
  const timeScaleRatio = 1.0 / speedRatio;

  // Le Temps 1 du Cue démarre après 1 mesure franche de décompte (Mesure 0)
  const cueT1Time = cycleStartTime + measureDurationSec;
  const whenToStartCue = cueT1Time + resolved.offsetFromT1Sec * timeScaleRatio;

  return {
    trimStartSec: resolved.trimStartSec,
    trimEndSec: resolved.trimEndSec,
    cueT1OffsetSec: resolved.t1OffsetSec,
    cueT1Time,
    speedRatio,
    whenToStartCue,
  };
}

export function scheduleCuePatternAudio(
  ctx: AudioContext,
  cuePattern: VocalPatternItem,
  cycleStartTime: number,
  beatsPerMeasure = 4,
  beatDurationSec = 0.5,
  effectiveBpm?: number
): CuePlaybackHandle | null {
  const currentBpm = effectiveBpm || Math.round(60 / beatDurationSec);
  const resolved = resolvePatternPlaybackBuffer(cuePattern, currentBpm, { beatsPerMeasure });
  if (!resolved) return null;

  const sched = computeCueScheduleParams(cuePattern, cycleStartTime, beatsPerMeasure, beatDurationSec, effectiveBpm);
  if (!sched) return null;

  const { pcm, sampleRate } = resolved;
  const startOffset = Math.max(0, Math.floor(sched.trimStartSec * sampleRate));
  const endOffset = Math.min(pcm.length, Math.floor(sched.trimEndSec * sampleRate));
  const usefulLength = Math.max(0, endOffset - startOffset);
  if (usefulLength === 0) return null;

  const rawSegment = pcm.subarray(startOffset, endOffset);
  const timeScaleRatio = 1.0 / sched.speedRatio;
  const finalPcm = Math.abs(timeScaleRatio - 1.0) >= 0.002
    ? stretchPcmWsola(rawSegment, sampleRate, timeScaleRatio, 0.005)
    : rawSegment;

  const buffer = ctx.createBuffer(1, finalPcm.length, sampleRate);
  buffer.getChannelData(0).set(finalPcm);

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = 1.0;

  const gain = ctx.createGain();
  gain.gain.value = 0.85;

  source.connect(gain);
  gain.connect(ctx.destination);

  const bufferDurSec = finalPcm.length / sampleRate;
  const now = ctx.currentTime;
  try {
    if (sched.whenToStartCue >= now) {
      source.start(sched.whenToStartCue, 0, bufferDurSec);
    } else {
      const elapsedBuf = now - sched.whenToStartCue;
      if (elapsedBuf < bufferDurSec) {
        source.start(now, elapsedBuf, bufferDurSec - elapsedBuf);
      } else {
        source.disconnect();
        gain.disconnect();
        return null;
      }
    }
  } catch (err) {
    console.warn('Erreur au lancement du cue audio:', err);
    return null;
  }

  return {
    source,
    stop: () => {
      try {
        source.stop();
        source.disconnect();
        gain.disconnect();
      } catch { /* ignore */ }
    },
  };
}
