/**
 * backingOverlapScheduler.ts
 * Ordonnanceur lookahead (Option A) pour boucles `/sections` avec queue de résonance (+3 s).
 * Chaque itération joue jusqu'à `buffer.duration` afin de laisser sonner les peaux et cloches
 * naturellement par-dessus le Temps 1 suivant.
 */
import type { BackingTrackData } from '../utils/backingTrackStorage';

export interface OverlappingLoopParams {
  ctx: AudioContext;
  track: BackingTrackData;
  buffer: AudioBuffer;
  baseLoopSec: number;
  downbeatOffset: number;
  targetT1Time: number;
  initialRate: number;
  computeRate: (bpm: number) => number;
  totalDurationSec?: number;
  lookaheadSec?: number;
}

export interface OverlappingLoopHandle {
  setLiveBpm: (newBpm: number) => void;
  setVolume: (vol: number) => void;
  stop: () => void;
  pumpScheduler: () => void;
}

const DEFAULT_LOOKAHEAD_SEC = 1.5;
const POLL_INTERVAL_MS = 80;

export function scheduleOverlappingBackingLoop(
  params: OverlappingLoopParams
): OverlappingLoopHandle {
  const {
    ctx,
    track,
    buffer,
    baseLoopSec,
    downbeatOffset,
    targetT1Time,
    computeRate,
    totalDurationSec,
  } = params;

  const gainNode = ctx.createGain();
  gainNode.gain.setValueAtTime(Math.max(0, Math.min(1.5, track.volume ?? 0.65)), ctx.currentTime);
  gainNode.connect(ctx.destination);

  const activeSources = new Set<AudioBufferSourceNode>();
  const lookaheadSec = Math.max(0.25, params.lookaheadSec ?? DEFAULT_LOOKAHEAD_SEC);
  const stopLimitTime =
    typeof totalDurationSec === 'number' && totalDurationSec > 0
      ? targetT1Time + totalDurationSec
      : Infinity;

  let currentRate = params.initialRate;
  let stopped = false;
  let lastScheduledStartTime: number | null = null;
  let nextIterationTime = targetT1Time;

  const attachAndTrack = (src: AudioBufferSourceNode, startAt: number, offsetSec: number): void => {
    src.buffer = buffer;
    src.loop = false;
    src.playbackRate.setValueAtTime(currentRate, Math.max(ctx.currentTime, startAt));
    src.connect(gainNode);
    src.onended = () => {
      activeSources.delete(src);
      try {
        src.disconnect();
      } catch {}
    };
    activeSources.add(src);
    src.start(startAt, offsetSec);

    if (Number.isFinite(stopLimitTime)) {
      const remainingBufferSec = Math.max(0, buffer.duration - offsetSec);
      const naturalEndAt = startAt + remainingBufferSec / currentRate;
      if (naturalEndAt > stopLimitTime + 0.005) {
        src.stop(Math.max(startAt + 0.01, stopLimitTime));
      }
    }
  };

  if (targetT1Time < ctx.currentTime) {
    const now = ctx.currentTime;
    const stepSec = baseLoopSec / currentRate;
    const k = Math.floor((now - targetT1Time) / stepSec);
    const iterStart = targetT1Time + k * stepSec;
    const bufferOffset = downbeatOffset + (now - iterStart) * currentRate;
    if (bufferOffset < buffer.duration - 0.01 && now < stopLimitTime - 0.005) {
      try {
        attachAndTrack(ctx.createBufferSource(), now, bufferOffset);
      } catch {}
    }
    lastScheduledStartTime = iterStart;
    nextIterationTime = iterStart + stepSec;
  }

  const scheduleAhead = (): void => {
    if (stopped) return;
    const horizon = Math.max(ctx.currentTime, targetT1Time) + lookaheadSec;
    while (!stopped && nextIterationTime <= horizon && nextIterationTime < stopLimitTime - 0.005) {
      try {
        const src = ctx.createBufferSource();
        attachAndTrack(src, nextIterationTime, downbeatOffset);
        lastScheduledStartTime = nextIterationTime;
      } catch {
        break;
      }
      nextIterationTime += baseLoopSec / currentRate;
    }
  };

  scheduleAhead();
  const timerId = globalThis.setInterval(scheduleAhead, POLL_INTERVAL_MS);

  return {
    pumpScheduler: scheduleAhead,
    setLiveBpm: (newBpm: number) => {
      if (stopped) return;
      const nextRate = computeRate(newBpm);
      currentRate = nextRate;
      const now = ctx.currentTime;
      activeSources.forEach((src) => {
        try {
          src.playbackRate.setValueAtTime(nextRate, now);
        } catch {}
      });
      if (lastScheduledStartTime !== null && nextIterationTime > now) {
        nextIterationTime = Math.max(now + 0.01, lastScheduledStartTime + baseLoopSec / nextRate);
      }
    },
    setVolume: (vol: number) => {
      if (stopped) return;
      try {
        gainNode.gain.setTargetAtTime(Math.max(0, Math.min(1.5, vol)), ctx.currentTime, 0.015);
      } catch {}
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      globalThis.clearInterval(timerId);
      activeSources.forEach((src) => {
        src.onended = null;
        try {
          src.stop();
        } catch {}
        try {
          src.disconnect();
        } catch {}
      });
      activeSources.clear();
      try {
        gainNode.disconnect();
      } catch {}
    },
  };
}
