/**
 * slowReferenceStretchPlayer.ts
 * Lecteur de référence ralenti à hauteur constante (0 cent via WSOLA) pour le Cherche-Notes Arbitre
 * et l'écoute lente Élève : s'appuie sur `resolvePatternPlaybackBuffer` pour préserver exactement
 * le repère temporel `(pcm, t1OffsetSec, trimStartSec, trimEndSec)` sans jamais mélanger A et B (< 170 L utiles).
 */
import type { VocalPatternItem } from '../types/toadaProject.types';
import { getCanonicalCleanT1Sec, resolvePatternPlaybackBuffer } from '../utils/patternAudioGeometry';
import { stretchPcmWsola } from './wsolaTimeStretcher';
import { getSharedAudioContext, registerAudioKillSwitch, setSharedSinkId, stopAllActiveAudioEngines } from './sharedAudioContext';
import { scheduleWoodClick } from './metronomeAudioNodes';
import { sharedTonicDrone } from './tonicDroneSynth';

export const SLOW_REFERENCE_SPEEDS = [0.5, 0.65, 0.75, 1.0] as const;
export type SlowReferenceSpeed = (typeof SLOW_REFERENCE_SPEEDS)[number];

export const VOCAL_FOLLOW_REACTION_OFFSET_SEC = 0.19;
export const METRONOME_CLICK_REACTION_OFFSET_SEC = 0.0;

export interface SlowReferenceSegment {
  stretchedPcm: Float32Array;
  sampleRate: number;
  speedRatio: SlowReferenceSpeed;
  windowStartSec: number;
  windowEndSec: number;
  pianoRollStartSec: number;
  pianoRollEndSec: number;
  t1OffsetSec: number;
  recordedBpm: number;
  originalDurationSec: number;
  stretchedDurationSec: number;
}

export interface SlowReferencePlayOptions {
  pattern: VocalPatternItem;
  projectBpm: number;
  speedRatio: SlowReferenceSpeed;
  beatsPerMeasure?: number;
  rangeStartSec?: number;
  rangeEndSec?: number;
  clickEnabled?: boolean;
  droneEnabled?: boolean;
  tonicRoot?: string;
  referencePitchHz?: number;
  muteVoice?: boolean;
  outputDeviceId?: string;
  onEnded?: () => void;
}

/**
 * Reprojette un instant `tSlowSec` de la prise doublée ralentie vers l'instant `tOrigSec`
 * sur la phrase originale : `windowStartSec + max(0, tSlowSec - reactionOffsetSec) * speedRatio`.
 */
export function projectSlowTimeToOriginalSec(
  tSlowSec: number,
  windowStartSec: number,
  speedRatio: number,
  reactionOffsetSec = 0
): number {
  const safeSpeed = Math.max(0.25, Math.min(2.0, Number.isFinite(speedRatio) ? speedRatio : 1.0));
  return windowStartSec + Math.max(0, tSlowSec - Math.max(0, reactionOffsetSec)) * safeSpeed;
}

/**
 * Projette un instant `tOrigSec` de la phrase originale vers sa position attendue `tSlowSec`
 * dans le flux ralenti (avec compensation du temps de réaction humain).
 */
export function projectOriginalTimeToSlowSec(
  tOrigSec: number,
  windowStartSec: number,
  speedRatio: number,
  reactionOffsetSec = 0
): number {
  const safeSpeed = Math.max(0.25, Math.min(2.0, Number.isFinite(speedRatio) ? speedRatio : 1.0));
  return Math.max(0, (tOrigSec - windowStartSec) / safeSpeed) + Math.max(0, reactionOffsetSec);
}

/**
 * Construit le segment PCM étiré à hauteur constante (0 cent) sur toute la phrase ou une plage ciblée,
 * en respectant strictement la géométrie `(pcm, t1OffsetSec, trimStartSec, trimEndSec)` de `resolvePatternPlaybackBuffer`.
 */
export function buildSlowReferenceSegment(params: {
  pattern: VocalPatternItem;
  projectBpm: number;
  speedRatio: SlowReferenceSpeed;
  beatsPerMeasure?: number;
  rangeStartSec?: number;
  rangeEndSec?: number;
}): SlowReferenceSegment | null {
  const { pattern, projectBpm, speedRatio, beatsPerMeasure = 4, rangeStartSec, rangeEndSec } = params;
  const resolved = resolvePatternPlaybackBuffer(pattern, projectBpm, { beatsPerMeasure });
  if (!resolved || resolved.pcm.length === 0) return null;

  const canonicalT1 = getCanonicalCleanT1Sec(resolved.recordedBpm, pattern.hasAnacrusis, beatsPerMeasure);
  const frameDeltaSec = resolved.coordSystem === 'clean_pack' ? 0 : resolved.t1OffsetSec - canonicalT1;
  const pianoRollStart = rangeStartSec !== undefined
    ? Math.max(0, rangeStartSec)
    : Math.max(0, resolved.trimStartSec - frameDeltaSec);
  const pianoRollEnd = rangeEndSec !== undefined
    ? Math.max(pianoRollStart + 0.08, rangeEndSec)
    : Math.max(pianoRollStart + 0.08, resolved.trimEndSec - frameDeltaSec);

  const bufStartSec = Math.max(0, Math.min(resolved.bufferDurationSec - 0.05, pianoRollStart + frameDeltaSec));
  const bufEndSec = Math.max(bufStartSec + 0.05, Math.min(resolved.bufferDurationSec, pianoRollEnd + frameDeltaSec));
  const s0 = Math.max(0, Math.floor(bufStartSec * resolved.sampleRate));
  const s1 = Math.min(resolved.pcm.length, Math.ceil(bufEndSec * resolved.sampleRate));
  const slice = s1 > s0 ? resolved.pcm.subarray(s0, s1) : resolved.pcm;
  const stretchedPcm = stretchPcmWsola(slice, resolved.sampleRate, 1 / speedRatio, 0.006);

  return {
    stretchedPcm,
    sampleRate: resolved.sampleRate,
    speedRatio,
    windowStartSec: pianoRollStart,
    windowEndSec: pianoRollEnd,
    pianoRollStartSec: pianoRollStart,
    pianoRollEndSec: pianoRollEnd,
    t1OffsetSec: resolved.t1OffsetSec,
    recordedBpm: resolved.recordedBpm,
    originalDurationSec: Math.max(0.05, bufEndSec - bufStartSec),
    stretchedDurationSec: stretchedPcm.length / resolved.sampleRate,
  };
}

export class SlowReferenceStretchPlayer {
  private ctx: AudioContext | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private voiceGainNode: GainNode | null = null;
  private activeClickNodes: (AudioNode | AudioScheduledSourceNode)[] = [];
  private stopTimerId: number | null = null;
  private unregisterKill: (() => void) | null = null;
  private isPlaying = false;
  private startedAtCtxSec = 0;
  private activeSegment: SlowReferenceSegment | null = null;
  private ownsDrone = false;

  public getIsPlaying(): boolean { return this.isPlaying; }

  public getCurrentOriginalPlayheadSec(): number {
    if (!this.isPlaying || !this.ctx || !this.activeSegment) return this.activeSegment?.windowStartSec ?? 0;
    const elapsedSlow = Math.max(0, this.ctx.currentTime - this.startedAtCtxSec);
    const tOrig = projectSlowTimeToOriginalSec(elapsedSlow, this.activeSegment.windowStartSec, this.activeSegment.speedRatio, 0);
    return Math.min(this.activeSegment.windowEndSec, tOrig);
  }

  public async play(options: SlowReferencePlayOptions): Promise<{ startCtxTime: number; segment: SlowReferenceSegment } | null> {
    this.stop();
    const segment = buildSlowReferenceSegment({
      pattern: options.pattern, projectBpm: options.projectBpm, speedRatio: options.speedRatio,
      beatsPerMeasure: options.beatsPerMeasure, rangeStartSec: options.rangeStartSec, rangeEndSec: options.rangeEndSec,
    });
    if (!segment || segment.stretchedPcm.length === 0) return null;

    stopAllActiveAudioEngines('slow-reference-stretch');
    this.unregisterKill = registerAudioKillSwitch('slow-reference-stretch', () => { this.stop(); options.onEnded?.(); });
    this.ctx = await getSharedAudioContext();
    if (options.outputDeviceId) await setSharedSinkId(options.outputDeviceId);

    const startTime = this.ctx.currentTime + 0.04;
    this.startedAtCtxSec = startTime;
    this.activeSegment = segment;
    this.isPlaying = true;

    if (!options.muteVoice) {
      this.voiceGainNode = this.ctx.createGain();
      this.voiceGainNode.gain.setValueAtTime(1.0, this.ctx.currentTime);
      this.voiceGainNode.connect(this.ctx.destination);
      const buf = this.ctx.createBuffer(1, segment.stretchedPcm.length, segment.sampleRate);
      buf.getChannelData(0).set(segment.stretchedPcm);
      this.sourceNode = this.ctx.createBufferSource();
      this.sourceNode.buffer = buf;
      this.sourceNode.connect(this.voiceGainNode);
      this.sourceNode.start(startTime);
    }

    if (options.clickEnabled) {
      const beatsPerMeasure = options.beatsPerMeasure ?? 4;
      const origBeatDur = 60 / Math.max(30, segment.recordedBpm);
      const canonicalT1 = getCanonicalCleanT1Sec(segment.recordedBpm, options.pattern.hasAnacrusis, beatsPerMeasure);
      const firstK = Math.ceil((segment.windowStartSec - canonicalT1 - 1e-4) / origBeatDur);
      for (let k = firstK; ; k++) {
        const beatOrig = canonicalT1 + k * origBeatDur;
        if (beatOrig > segment.windowEndSec + 0.01) break;
        const slowOffset = projectOriginalTimeToSlowSec(beatOrig, segment.windowStartSec, segment.speedRatio, 0);
        scheduleWoodClick(this.ctx, startTime + slowOffset, ((k % beatsPerMeasure) + beatsPerMeasure) % beatsPerMeasure === 0, this.activeClickNodes, 0.75, true);
      }
    }

    if (options.droneEnabled && options.tonicRoot) {
      this.ownsDrone = true;
      void sharedTonicDrone.start(options.tonicRoot, options.referencePitchHz ?? 440, 0.13);
    }

    this.stopTimerId = window.setTimeout(() => { this.stop(); options.onEnded?.(); }, (segment.stretchedDurationSec + 0.08) * 1000);
    return { startCtxTime: startTime, segment };
  }

  public stop(): void {
    if (this.stopTimerId !== null) { window.clearTimeout(this.stopTimerId); this.stopTimerId = null; }
    if (this.unregisterKill) { this.unregisterKill(); this.unregisterKill = null; }
    if (this.sourceNode) { try { this.sourceNode.stop(); this.sourceNode.disconnect(); } catch {} this.sourceNode = null; }
    if (this.voiceGainNode) { try { this.voiceGainNode.disconnect(); } catch {} this.voiceGainNode = null; }
    for (const node of this.activeClickNodes) { try { (node as AudioScheduledSourceNode).stop?.(); node.disconnect(); } catch {} }
    this.activeClickNodes = [];
    if (this.ownsDrone) { sharedTonicDrone.stopImmediate(); this.ownsDrone = false; }
    this.isPlaying = false;
  }
}
