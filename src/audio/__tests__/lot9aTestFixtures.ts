/**
 * lot9aTestFixtures.ts
 * Gabarits et données synthétiques pour la suite de tests Lot 9a (< 110 L utiles).
 */
import { createDefaultToadaProject, createDefaultVocalPattern } from '../../types/toadaProject.types';
import { closeSharedAudioContext } from '../sharedAudioContext';
import { buildRecordedPattern } from './lot8eTestFixtures';

export interface RecordedClickOscillator {
  startTime: number;
  durationSec: number;
  startFreqHz: number;
  peakGain: number;
}

export function createMetronomeClickHarness() {
  const allOscs: Array<{
    startTime: number;
    stopTime: number;
    startFreqHz: number;
    connectedGain: { peakGain: number } | null;
  }> = [];

  class MockAudioContext {
    public state = 'running';
    public currentTime = 0;
    public sampleRate = 48000;
    public destination = {};
    public async resume() {}
    public async close() { this.state = 'closed'; }
    public createGain() {
      const node = {
        peakGain: 0,
        gain: {
          setValueAtTime: () => {},
          linearRampToValueAtTime: (val: number) => {
            if (val > node.peakGain) node.peakGain = val;
          },
          exponentialRampToValueAtTime: () => {},
        },
        connect: () => {},
        disconnect: () => {},
      };
      return node;
    }
    public createBiquadFilter() {
      return {
        type: 'lowpass',
        frequency: { setValueAtTime: () => {} },
        connect: () => {},
        disconnect: () => {},
      };
    }
    public createOscillator() {
      const rec = {
        startTime: 0,
        stopTime: 0,
        startFreqHz: 0,
        connectedGain: null as { peakGain: number } | null,
      };
      allOscs.push(rec);
      return {
        type: 'triangle',
        frequency: {
          setValueAtTime: (v: number) => { if (rec.startFreqHz === 0) rec.startFreqHz = v; },
          exponentialRampToValueAtTime: () => {},
        },
        connect: (dest: unknown) => {
          if (dest && typeof dest === 'object' && 'peakGain' in dest) {
            rec.connectedGain = dest as { peakGain: number };
          }
        },
        disconnect: () => {},
        start: (t = 0) => { rec.startTime = t; },
        stop: (t?: number) => { if (typeof t === 'number') rec.stopTime = t; },
        onended: null as (() => void) | null,
      };
    }
  }

  return {
    AudioContextClass: MockAudioContext,
    getClickOscillators: (): RecordedClickOscillator[] =>
      allOscs
        .filter((o) => o.stopTime - o.startTime > 0 && o.stopTime - o.startTime < 0.05)
        .map((o) => ({
          startTime: o.startTime,
          durationSec: o.stopTime - o.startTime,
          startFreqHz: o.startFreqHz,
          peakGain: o.connectedGain?.peakGain ?? 0,
        })),
  };
}

export async function withMockBrowserAudioWindow(
  AudioContextClass: unknown,
  fn: () => Promise<void>
): Promise<void> {
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window: unknown }).window = {
    AudioContext: AudioContextClass,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  };
  await closeSharedAudioContext();
  try {
    await fn();
  } finally {
    await closeSharedAudioContext();
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window: unknown }).window = prevWindow;
    }
  }
}

export function buildOpanije58In110Project() {
  const proj = createDefaultToadaProject();
  proj.bpm = 110;
  proj.toadaMeta = {
    id: 'doc-opanije',
    titre: 'Opanijé',
    bpmDefaut: 110,
    lienSequenceurId: 'preset-opanije',
  };
  const pat58 = buildRecordedPattern({
    id: 'pat-opanije-1',
    name: 'Opanijé 1',
    role: 'puxador',
    bpm: 58,
    hasAnacrusis: false,
    measuresCount: 1,
    f0Hz: 220,
    frameAT1: 0.15,
    frameATrimStart: 0.15,
    frameATrimEnd: 4.288,
  });
  proj.patterns = [pat58, createDefaultVocalPattern('coro', 'Opanijé Coro', 1, 110, 'A3')];
  proj.slots = [{ slotId: 's1', puxadorPatternId: pat58.id, coroPatternId: null }];
  return { proj, pat58 };
}

export function buildOpanije58Pack() {
  return {
    id: 'toada-opanije',
    title: 'Opanijé',
    timeSignature: '4/4',
    patterns: [
      { id: 'p1', name: 'Appel 58', role: 'puxador', measuresCount: 2, recordedBpm: 58, baseBpm: 58, bpm: 58, mainSteps: [] },
      { id: 'c1', name: 'Coro 58', role: 'coro', measuresCount: 2, recordedBpm: 58, baseBpm: 58, bpm: 58, mainSteps: [] },
    ],
    slots: [
      { slotId: 's1', puxadorPatternId: 'p1', coroPatternId: null, advanceMeasures: 2 },
      { slotId: 's2', puxadorPatternId: null, coroPatternId: 'c1', advanceMeasures: 2 },
    ],
  };
}

export function buildEmptySequenciadorFixtures() {
  const emptyRoda83 = {
    bpm: 83,
    totalMeasures: 8,
    measureBpms: Array(8).fill(83),
    measureSignals: Array(8).fill(null),
    songSections: [],
    tracks: [
      {
        instrumentIdx: 0,
        patterns: [{ activeSteps: Array(16).fill(0), notes: Array(16).fill(''), lyrics: Array(16).fill('') }],
      },
    ],
    circles: [{ activeSteps: Array(16).fill(0) }],
  };
  const emptyTemplateBatuque83 = {
    bpm: 83,
    totalMeasures: 8,
    measureBpms: Array(8).fill(83),
    measureSignals: Array(8).fill(null),
    songSections: [],
    tracks: [
      {
        instrumentIdx: 1,
        patterns: [
          {
            measureAssignments: Array(8).fill(true),
            activeSteps: ['0', 0, '𝄽', '', 0, '0'],
            notes: ['0', '𝄽', '───', ''],
            lyrics: ['', '0'],
          },
        ],
      },
    ],
  };
  return { emptyRoda83, emptyTemplateBatuque83 };
}
