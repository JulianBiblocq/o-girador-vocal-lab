/**
 * toadaVoiceScheduler.ts
 * Préparation et déclenchement d'une voix vocale Conducteur avec géométrie unifiée (`resolvePatternPlaybackBuffer`),
 * rendu en 1 passe unique sans double pitch-shift et cache WSOLA à hauteur constante (`0 cent`, zéro varispeed).
 */
import type { VocalPatternItem, VoiceTuningRenderMode } from '../../types/toadaProject.types';
import type { ToadaTimelineClock } from './toadaTimingScheduler';
import { resolvePatternPlaybackBuffer } from '../../utils/patternAudioGeometry';
import {
  doesPatternRequireSinglePassDsp,
  renderPatternSinglePassPcmSync,
} from '../../utils/patternSinglePassDsp';
import { applyMicroEdgeFade, stretchPcmWsola } from '../../audio/wsolaTimeStretcher';
import { sanitizePitchHz } from '../../utils/pitchHzContract';

export interface ScheduledVoiceResult {
  source: AudioBufferSourceNode;
  recordedBpm?: number;
  scheduledBpm: number;
  scheduledLiveBpm: number;
  usedWsola: boolean;
}

export interface SchedulePatternVoiceOptions {
  vocalTuningCents?: number;
  voiceTuningRenderMode?: VoiceTuningRenderMode;
  referencePitchHz?: number;
  beatsPerMeasure?: number;
  targetBpm?: number;
}

const MAX_WSOLA_CACHE_ENTRIES = 64;
const liveWsolaCache = new Map<string, Float32Array>();

function getOrComputeLiveWsolaSegment(
  cacheKey: string,
  segment: Float32Array,
  sampleRate: number,
  timeScaleRatio: number
): Float32Array {
  const hit = liveWsolaCache.get(cacheKey);
  if (hit) {
    return hit;
  }
  const stretched = stretchPcmWsola(segment, sampleRate, timeScaleRatio, 0.005);
  if (liveWsolaCache.size >= MAX_WSOLA_CACHE_ENTRIES) {
    const oldestKey = liveWsolaCache.keys().next().value;
    if (oldestKey !== undefined) {
      liveWsolaCache.delete(oldestKey);
    }
  }
  liveWsolaCache.set(cacheKey, stretched);
  return stretched;
}

export interface LiveWsolaCacheKeyParams {
  patternId: string;
  trimStartSec: number;
  trimEndSec: number;
  targetBpm: number;
  recordedBpm: number;
  transpositionSemitones: number;
  vocalTuningCents?: number;
  voiceTuningRenderMode?: VoiceTuningRenderMode;
  referencePitchHz?: number;
  sampleLength: number;
}

/**
 * Construit la clé de cache WSOLA en incluant le diapason actif afin d'invalider le segment
 * dès que `referencePitchHz` change (ex. 440 -> 444 Hz).
 */
export function buildLiveWsolaVoiceCacheKey(params: LiveWsolaCacheKeyParams): string {
  return [
    params.patternId,
    params.trimStartSec.toFixed(4),
    params.trimEndSec.toFixed(4),
    params.targetBpm.toFixed(2),
    params.recordedBpm.toFixed(2),
    Math.round(params.transpositionSemitones),
    Math.round(params.vocalTuningCents ?? 0),
    params.voiceTuningRenderMode ?? 'natural_synth_match',
    sanitizePitchHz(params.referencePitchHz).toFixed(2),
    params.sampleLength,
  ].join('|');
}

/**
 * Vide le cache mémoire WSOLA du lecteur Conducteur (utile en test ou lors d'un rechargement complet).
 */
export function clearLiveWsolaVoiceCache(): void {
  liveWsolaCache.clear();
}

export function schedulePatternVoice(
  ctx: AudioContext,
  pat: VocalPatternItem,
  slotT1Time: number,
  clock: ToadaTimelineClock,
  transpositionSemitones = 0,
  options: SchedulePatternVoiceOptions = {}
): ScheduledVoiceResult | null {
  const liveBpm = clock.getLiveBpm();
  const targetBpm = options.targetBpm && options.targetBpm > 20 ? options.targetBpm : liveBpm;
  const beatsPerMeasure = options.beatsPerMeasure ?? 4;
  const singlePassOpts = {
    transpositionSemitones,
    vocalTuningCents: options.vocalTuningCents,
    voiceTuningRenderMode: options.voiceTuningRenderMode,
    referencePitchHz: options.referencePitchHz,
    beatsPerMeasure,
  };
  const needsDsp = doesPatternRequireSinglePassDsp(pat, singlePassOpts);
  const resolved = resolvePatternPlaybackBuffer(pat, targetBpm, {
    beatsPerMeasure,
    preferRawForSinglePass: needsDsp,
    allowCorrected: false,
  });
  if (!resolved) {
    return null;
  }

  const fullPcm = renderPatternSinglePassPcmSync(pat, resolved, singlePassOpts);
  const { sampleRate, recordedBpm, trimStartSec, trimEndSec, offsetFromT1Sec } = resolved;
  const sStart = Math.max(0, Math.round(trimStartSec * sampleRate));
  const sEnd = Math.min(fullPcm.length, Math.round(trimEndSec * sampleRate));
  if (sEnd <= sStart) {
    return null;
  }

  const rawSlice = fullPcm.subarray(sStart, sEnd);
  const usedWsola = Math.abs(targetBpm - recordedBpm) >= 0.25;
  const timeScaleRatio = usedWsola ? recordedBpm / targetBpm : 1.0;

  let playPcm: Float32Array;
  if (usedWsola) {
    const cacheKey = buildLiveWsolaVoiceCacheKey({
      patternId: pat.id,
      trimStartSec,
      trimEndSec,
      targetBpm,
      recordedBpm,
      transpositionSemitones,
      vocalTuningCents: options.vocalTuningCents,
      voiceTuningRenderMode: options.voiceTuningRenderMode,
      referencePitchHz: options.referencePitchHz,
      sampleLength: rawSlice.length,
    });
    playPcm = getOrComputeLiveWsolaSegment(cacheKey, rawSlice, sampleRate, timeScaleRatio);
  } else {
    playPcm = applyMicroEdgeFade(rawSlice, sampleRate, 0.005);
  }

  if (playPcm.length === 0) {
    return null;
  }

  const buffer = ctx.createBuffer(1, playPcm.length, sampleRate);
  buffer.getChannelData(0).set(playPcm);

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = 1.0;
  source.connect(ctx.destination);

  const bufferDuration = playPcm.length / sampleRate;
  const when = slotT1Time + offsetFromT1Sec * timeScaleRatio;
  const now = ctx.currentTime;

  try {
    if (when >= now) {
      source.start(when, 0, bufferDuration);
    } else {
      const elapsedBuf = now - when;
      if (elapsedBuf < bufferDuration) {
        source.start(now, elapsedBuf, bufferDuration - elapsedBuf);
      } else {
        source.disconnect();
        return null;
      }
    }
    return { source, recordedBpm, scheduledBpm: targetBpm, scheduledLiveBpm: liveBpm, usedWsola };
  } catch {
    try {
      source.disconnect();
    } catch {
      /* déjà déconnecté */
    }
    return null;
  }
}
