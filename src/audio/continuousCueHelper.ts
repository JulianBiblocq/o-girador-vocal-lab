/**
 * continuousCueHelper.ts
 * Planification audio en écouteur (Cue) du contre-rôle pendant la prise continue (WSOLA 0 cent) (< 90 lignes).
 */
import type { ToadaProject, VocalRole, VocalPatternItem } from '../types/toadaProject.types';
import { getBeatsPerMeasure } from '../utils/musicalMath';
import { resolvePatternPlaybackBuffer } from '../utils/patternAudioGeometry';
import { computeSlotsMeasureLayout } from '../components/conductor/toadaTimingScheduler';
import { stretchPcmWsola } from './wsolaTimeStretcher';

export const CONTINUOUS_LEAD_IN_MEASURES = 2;

export interface ContinuousCueHandle {
  stop: () => void;
}

export function scheduleContinuousCounterRole(
  ctx: AudioContext,
  project: ToadaProject,
  targetRole: VocalRole,
  audioCtxStart: number,
  marginBeforeM0Sec: number,
  takeBpm?: number
): ContinuousCueHandle {
  const counterRole: VocalRole = targetRole === 'puxador' ? 'coro' : 'puxador';
  const projectBpm =
    typeof takeBpm === 'number' && Number.isFinite(takeBpm) && takeBpm > 20
      ? takeBpm
      : (project.bpm || 88);
  const beatsPerMeasure = getBeatsPerMeasure(project.timeSignature);
  const beatDuration = 60 / projectBpm;
  const measureDurationSec = beatsPerMeasure * beatDuration;
  const sources: AudioBufferSourceNode[] = [];
  const layouts = computeSlotsMeasureLayout(project.slots, project.patterns);

  layouts.forEach((layout) => {
    const slot = project.slots[layout.slotIndex];
    const puxPat = project.patterns.find((p) => p.id === slot.puxadorPatternId);
    const coroPat = project.patterns.find((p) => p.id === slot.coroPatternId);

    const patToPlay: VocalPatternItem | undefined = counterRole === 'puxador' ? puxPat : coroPat;
    if (!patToPlay) return;

    const resolved = resolvePatternPlaybackBuffer(patToPlay, projectBpm, { beatsPerMeasure });
    if (!resolved) return;

    const { pcm, sampleRate, trimStartSec, trimEndSec, recordedBpm, offsetFromT1Sec, residualSemitones } = resolved;
    const sStart = Math.max(0, Math.floor(trimStartSec * sampleRate));
    const sEnd = Math.min(pcm.length, Math.floor(trimEndSec * sampleRate));
    if (sEnd <= sStart) return;

    const rawSeg = pcm.subarray(sStart, sEnd);
    const speedRatio = Math.max(0.5, Math.min(2.0, projectBpm / recordedBpm));
    const timeScaleRatio = 1.0 / speedRatio;
    const finalPcm = Math.abs(timeScaleRatio - 1.0) >= 0.002
      ? stretchPcmWsola(rawSeg, sampleRate, timeScaleRatio, 0.005)
      : rawSeg;

    const buffer = ctx.createBuffer(1, finalPcm.length, sampleRate);
    buffer.getChannelData(0).set(finalPcm);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 1.0;
    source.connect(ctx.destination);

    const slotMeasureFromM0 = (CONTINUOUS_LEAD_IN_MEASURES - 1) + layout.startMeasure;
    const blockT1Sec = marginBeforeM0Sec + slotMeasureFromM0 * measureDurationSec;
    const startTime = audioCtxStart + blockT1Sec + offsetFromT1Sec * timeScaleRatio;

    if (residualSemitones !== 0) {
      try { source.detune.setValueAtTime(residualSemitones * 100, Math.max(ctx.currentTime, startTime)); } catch {}
    }
    try {
      const now = ctx.currentTime;
      const bufDur = finalPcm.length / sampleRate;
      if (startTime >= now) {
        source.start(startTime, 0, bufDur);
        sources.push(source);
      } else if (now - startTime < bufDur) {
        source.start(now, now - startTime, bufDur - (now - startTime));
        sources.push(source);
      } else {
        source.disconnect();
      }
    } catch {}
  });

  return {
    stop: () => {
      sources.forEach((s) => {
        try { s.stop(); s.disconnect(); } catch {}
      });
    },
  };
}
