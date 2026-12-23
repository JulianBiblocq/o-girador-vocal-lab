/**
 * lot3bTestFixtures.ts
 * Doublures Web Audio et jeux d'essai pour le Lot 3B (boucles overlap et isolation multi-tenant).
 */
import type { BackingTrackData } from '../utils/backingTrackStorage';
import type { CloudBackingRawEntry } from '../services/cloudCabineBackingsFetcher';

export interface MockAudioBufferSource {
  buffer: { length: number; sampleRate: number; duration: number } | null;
  loop: boolean;
  loopStart: number;
  loopEnd: number;
  playbackRate: { setValueAtTime: (val: number, when: number) => void; value: number };
  onended: (() => void) | null;
  startedAt: number | null;
  offsetArg: number | null;
  durationArg: number | null;
  stoppedAt: number | null;
  stopCalls: number;
  disconnected: boolean;
  connect: (dest: unknown) => void;
  disconnect: () => void;
  start: (when?: number, offset?: number, duration?: number) => void;
  stop: (when?: number) => void;
}

export function buildSampleLoopTrack(sampleRate = 100): BackingTrackData {
  return {
    projectId: 'proj-loop',
    fileName: 'Loop Luanda',
    pcm: new Float32Array(Math.round(5.4 * sampleRate)),
    sampleRate,
    referenceBpm: 100,
    firstDownbeatOffsetSec: 0,
    volume: 0.8,
    enabled: true,
    loopTrack: true,
    sourceKind: 'cloud_section',
    isLoop: true,
    musicalDurationSec: 2.4,
    tailDurationSec: 3.0,
    measureCount: 1,
    timeSignature: '4/4',
  };
}

export function buildSectionFixtures(): CloudBackingRawEntry[] {
  return [
    { id: 'sec-ok', data: { name: 'Luanda', groupId: 'BANTU', audioUrl: 'https://x/ok.wav', bpm: 100, measureCount: 1, musicalDurationSec: 2.4 } },
    { id: 'sec-other-grp', data: { name: 'Secret', groupId: 'other-group', ownerId: 'u9', visibility: 'private', audioUrl: 'https://x/no.wav' } },
    { id: 'sec-no-grp', data: { name: 'Orphelin', ownerId: 'u9', visibility: 'private', audioUrl: 'https://x/no2.wav' } },
    { id: 'sec-public', data: { name: 'Publique', visibility: 'admin_global', audioUrl: 'https://x/pub.wav', bpm: 92, measureCount: 2 } },
    { id: 'sec-no-audio', data: { name: 'Sans audio', groupId: 'bantu', bpm: 90 } },
  ];
}

export function createMockOverlapAudioContext(initialTime = 0): {
  ctx: AudioContext;
  sources: MockAudioBufferSource[];
  setTime: (t: number) => void;
} {
  let currentTime = initialTime;
  const sources: MockAudioBufferSource[] = [];

  const mockCtx = {
    get currentTime() { return currentTime; },
    destination: {},
    createGain: () => ({
      gain: { setValueAtTime: () => {}, setTargetAtTime: () => {}, linearRampToValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
      connect: () => {},
      disconnect: () => {},
    }),
    createOscillator: () => ({
      type: 'sine',
      frequency: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
      connect: () => {},
      disconnect: () => {},
      start: () => {},
      stop: () => {},
    }),
    createBuffer: (_channels: number, length: number, sampleRate: number) => ({
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: () => new Float32Array(length),
    }),
    createBufferSource: (): MockAudioBufferSource => {
      const src: MockAudioBufferSource = {
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        playbackRate: { value: 1, setValueAtTime(val: number) { this.value = val; } },
        onended: null,
        startedAt: null,
        offsetArg: null,
        durationArg: null,
        stoppedAt: null,
        stopCalls: 0,
        disconnected: false,
        connect: () => {},
        disconnect() { src.disconnected = true; },
        start(when = 0, offset = 0, duration?: number) {
          src.startedAt = when;
          src.offsetArg = offset;
          src.durationArg = duration ?? null;
        },
        stop(when?: number) {
          src.stopCalls += 1;
          src.stoppedAt = when ?? currentTime;
        },
      };
      sources.push(src);
      return src;
    },
  };

  return {
    ctx: mockCtx as unknown as AudioContext,
    sources,
    setTime: (t: number) => { currentTime = t; },
  };
}

export async function withMockWindowTimers(run: () => Promise<void>): Promise<void> {
  const g = globalThis as unknown as { window?: unknown };
  const hadWindow = 'window' in g;
  const previousWindow = g.window;
  let nextId = 1;
  g.window = {
    setTimeout: () => nextId++,
    clearTimeout: () => {},
    setInterval: () => nextId++,
    clearInterval: () => {},
  };
  try {
    await run();
  } finally {
    if (hadWindow) g.window = previousWindow;
    else delete g.window;
  }
}
