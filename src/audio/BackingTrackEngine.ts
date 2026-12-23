/**
 * BackingTrackEngine.ts
 * Moteur Web Audio de lecture synchrone du Bounce Rythmique (morceau complet ou boucle `/sections`).
 * Délègue la superposition de résonance (+3 s) à `scheduleOverlappingBackingLoop`.
 */
import type { BackingTrackData } from '../utils/backingTrackStorage';
import { scheduleOverlappingBackingLoop } from './backingOverlapScheduler';

export interface BackingTrackPlaybackHandle {
  setLiveBpm: (newBpm: number) => void;
  setVolume: (vol: number) => void;
  stop: () => void;
  pumpScheduler?: () => void;
}

export interface BackingScheduleOptions {
  lookaheadSec?: number;
}

/** Écart relatif maximal (`30 %`) toléré avant suspension automatique du bounce percussif en prise lente. */
export const MAX_BACKING_VARISPEED_DIVERGENCE_RATIO = 0.30;

export function shouldSuspendBackingTrackForTakeTempo(
  takeBpm: number,
  referenceBpm?: number | null
): boolean {
  if (!Number.isFinite(takeBpm) || takeBpm <= 20) return false;
  if (typeof referenceBpm !== 'number' || !Number.isFinite(referenceBpm) || referenceBpm <= 20) return false;
  return Math.abs(takeBpm - referenceBpm) / referenceBpm > MAX_BACKING_VARISPEED_DIVERGENCE_RATIO;
}

export function computeBackingVarispeedRate(currentBpm: number, referenceBpm: number): number {
  const ref = referenceBpm > 20 ? referenceBpm : currentBpm || 88;
  const cur = currentBpm > 20 ? currentBpm : ref;
  return Math.max(0.25, Math.min(4.0, cur / ref));
}

function parseTimeSignatureRatio(timeSignature?: string): { beats: number; beatUnit: number } {
  const parts = String(timeSignature || '4/4').trim().split('/');
  const beats = Number(parts[0]);
  const beatUnit = Number(parts[1]);
  if (Number.isFinite(beats) && beats > 0 && Number.isFinite(beatUnit) && beatUnit > 0) {
    return { beats, beatUnit };
  }
  return { beats: 4, beatUnit: 4 };
}

export function resolveSectionBaseLoopSec(
  track: Pick<BackingTrackData, 'musicalDurationSec' | 'measureCount' | 'timeSignature' | 'referenceBpm'>
): number {
  if (typeof track.musicalDurationSec === 'number' && Number.isFinite(track.musicalDurationSec) && track.musicalDurationSec > 0.05) {
    return track.musicalDurationSec;
  }
  if (
    typeof track.measureCount === 'number' &&
    Number.isFinite(track.measureCount) &&
    track.measureCount > 0 &&
    Number.isFinite(track.referenceBpm) &&
    track.referenceBpm > 20
  ) {
    const { beats, beatUnit } = parseTimeSignatureRatio(track.timeSignature);
    return track.measureCount * beats * (4 / beatUnit) * (60 / track.referenceBpm);
  }
  return 0;
}

function buildAudioBuffer(ctx: AudioContext, track: BackingTrackData): AudioBuffer | null {
  if (track.audioBuffer && track.audioBuffer.duration > 0) return track.audioBuffer;
  if (!track.pcm || track.pcm.length === 0) return null;
  const buffer = ctx.createBuffer(1, track.pcm.length, track.sampleRate);
  buffer.getChannelData(0).set(track.pcm);
  return buffer;
}

export function scheduleBackingTrackOnContext(
  ctx: AudioContext,
  track: BackingTrackData | null | undefined,
  targetT1Time: number,
  currentBpm: number,
  totalDurationSec?: number,
  options?: BackingScheduleOptions
): BackingTrackPlaybackHandle | null {
  if (!track || !track.enabled) return null;
  const buffer = buildAudioBuffer(ctx, track);
  if (!buffer) return null;

  const downbeatOffset = Math.max(0, Math.min(buffer.duration - 0.05, track.firstDownbeatOffsetSec || 0));
  const rate = computeBackingVarispeedRate(currentBpm, track.referenceBpm);

  if (track.isLoop === true) {
    const baseLoopSec = resolveSectionBaseLoopSec(track);
    if (baseLoopSec > 0.05 && baseLoopSec < buffer.duration - 0.05) {
      return scheduleOverlappingBackingLoop({
        ctx,
        track,
        buffer,
        baseLoopSec,
        downbeatOffset,
        targetT1Time,
        initialRate: rate,
        computeRate: (bpm) => computeBackingVarispeedRate(bpm, track.referenceBpm),
        totalDurationSec,
        lookaheadSec: options?.lookaheadSec,
      });
    }
  }

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = Boolean(track.loopTrack || track.isLoop);
  if (source.loop) {
    source.loopStart = downbeatOffset;
    source.loopEnd = buffer.duration;
  }
  source.playbackRate.setValueAtTime(rate, ctx.currentTime);

  const gainNode = ctx.createGain();
  gainNode.gain.setValueAtTime(Math.max(0, Math.min(1.5, track.volume ?? 0.65)), ctx.currentTime);
  source.connect(gainNode);
  gainNode.connect(ctx.destination);

  const now = ctx.currentTime;
  let startWhen = targetT1Time;
  let bufferOffset = downbeatOffset;
  if (targetT1Time < now) {
    const elapsedBufferSec = (now - targetT1Time) * rate;
    startWhen = now;
    const effectiveLoopLen = Math.max(0.1, buffer.duration - downbeatOffset);
    bufferOffset = source.loop
      ? downbeatOffset + (elapsedBufferSec % effectiveLoopLen)
      : Math.min(buffer.duration - 0.01, downbeatOffset + elapsedBufferSec);
  }

  try {
    if (typeof totalDurationSec === 'number' && totalDurationSec > 0 && !source.loop) {
      source.start(startWhen, bufferOffset, totalDurationSec * rate);
    } else {
      source.start(startWhen, bufferOffset);
      if (typeof totalDurationSec === 'number' && totalDurationSec > 0) {
        source.stop(Math.max(startWhen + 0.05, startWhen + totalDurationSec));
      }
    }
  } catch {
    return null;
  }

  return {
    setLiveBpm: (newBpm: number) => {
      try {
        source.playbackRate.setValueAtTime(computeBackingVarispeedRate(newBpm, track.referenceBpm), ctx.currentTime);
      } catch {}
    },
    setVolume: (vol: number) => {
      try {
        gainNode.gain.setTargetAtTime(Math.max(0, Math.min(1.5, vol)), ctx.currentTime, 0.015);
      } catch {}
    },
    stop: () => {
      try {
        source.stop();
      } catch {}
      try {
        source.disconnect();
        gainNode.disconnect();
      } catch {}
    },
  };
}
