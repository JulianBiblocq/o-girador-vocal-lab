/**
 * projectBackupRestorerFixtures.ts
 * Fixtures déterministes pour tester la restauration `.json` Cantador (`De Norte a Sul`) et `ToadaPackExport` v2.
 */
import { audioBufferToWavBase64 } from '../wavEncoder';

export const SAMPLE_SR = 48000;

export function buildSineWavBase64(durationSec: number, sampleRate = SAMPLE_SR): string {
  const len = Math.round(durationSec * sampleRate);
  const pcm = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    pcm[i] = 0.25 * Math.sin((2 * Math.PI * 293.66 * i) / sampleRate);
  }
  return audioBufferToWavBase64(pcm, sampleRate);
}

export function buildDeNorteASulBackupObject(overridePackBase64?: string) {
  const validB64 = overridePackBase64 ?? buildSineWavBase64(9.113625, SAMPLE_SR);
  return {
    exportedAt: '2026-12-08T13:04:32.399Z',
    id: 'toada-JldyOUUlSWSN2Nth63wt',
    title: 'De Norte a Sul',
    bpm: 92,
    timeSignature: '4/4',
    toadaMeta: {
      id: 'JldyOUUlSWSN2Nth63wt',
      titre: 'De Norte a Sul',
      nacao: 'Estrela Brilhante',
      rythme: 'Martelo / Luanda',
      bpmDefaut: 92,
      tonaliteDefaut: 'Ré Mineur',
      tonaliteChanteeOrigine: 'Ré Mineur',
      sungScaleRoot: 'D',
      sungScaleMode: 'natural_minor',
      troupeScaleRoot: 'D',
      transpositionSemitones: 0,
      cantadorToadaId: 'toada-JldyOUUlSWSN2Nth63wt',
      referencePitchHz: 440,
    },
    slots: [
      { slotId: 'slot-1', puxadorPatternId: 'pat-mxelu56a-4ly5', coroPatternId: null },
      { slotId: 'slot-2', puxadorPatternId: null, coroPatternId: 'pat-mxelu56a-p9df' },
    ],
    patterns: [
      {
        id: 'pat-mxelu56a-4ly5',
        name: 'Negro',
        role: 'puxador',
        measuresCount: 2,
        baseBpm: 92,
        bpm: 92,
        recordedBpm: 88,
        referencePitch: 'D3',
        activeVariantKey: 'spd100_pit+0',
        hasAnacrusis: true,
        anacrusisBeats: 2,
        trimStartSec: 1.49,
        trimEndSec: 8.58,
        t1OffsetSec: 2.68,
        lowCutEnabled: true,
        enableTonePolish: true,
        anacrusisSteps: [
          { stepIndex: 9, active: true, note: 'C4', midiNumber: 60, velocity: 0, decay: 0.17, syllable: 'Ne', isTie: false },
          { stepIndex: 10, active: true, note: '───', midiNumber: 60, velocity: 100, decay: 0.17, syllable: '', isTie: true, isUncertain: true, alternativeNote: 'D4' },
        ],
        mainSteps: [
          { stepIndex: 0, active: true, note: 'A3', midiNumber: 57, velocity: 100, decay: 0.17, syllable: 'an', isTie: false },
          { stepIndex: 3, active: true, note: 'F3', midiNumber: 53, velocity: 100, decay: 0.17, syllable: 'da ', isTie: false },
        ],
        timeAnchors: [
          { beat: 3, measureOffset: 0, textSlice: 'Negro', syllables: ['Ne', 'gro'] },
          { beat: 1, measureOffset: 1, textSlice: 'anda', syllables: ['an', 'da'] },
        ],
        pitchCurve: [{ timeSec: 1.6, midi: 60, confidence: 0.9 }],
        melodyneRegions: [],
        pack: {
          schemaVersion: 1,
          metadata: { bpm: 88, timeSignature: '4/4', measuresCount: 2, beatResolutions: [4, 4, 4, 4], referencePitch: 'D3', referencePitchHz: 440 },
          alignment: { anacrusis: { steps: [] } },
          grid: { steps: [] },
          pitchCurve: [],
          audio: {
            format: 'wav',
            sampleRate: SAMPLE_SR,
            channels: 1,
            durationSec: 9.113625,
            audioBase64: validB64,
            nudgeMs: 0,
            trim: { startSec: 1.537272727272727, endSec: 8.627272727272727 },
          },
        },
        pcmSamplesCount: 438458,
        sampleRate: SAMPLE_SR,
      },
      {
        id: 'pat-mxelu56a-p9df',
        name: 'Negro',
        role: 'coro',
        measuresCount: 2,
        baseBpm: 92,
        bpm: 92,
        recordedBpm: 88,
        referencePitch: 'D3',
        activeVariantKey: 'spd100_pit+0',
        hasAnacrusis: true,
        anacrusisSteps: [{ stepIndex: 9, active: true, note: 'C4', midiNumber: 60, velocity: 100, decay: 0.17, syllable: 'Ne', isTie: false }],
        mainSteps: [{ stepIndex: 0, active: true, note: 'A3', midiNumber: 57, velocity: 100, decay: 0.17, syllable: 'an', isTie: false }],
        timeAnchors: [{ beat: 1, measureOffset: 1, textSlice: 'anda', syllables: ['an', 'da'] }],
        pitchCurve: [],
        pack: null,
        pcmSamplesCount: 438458,
        sampleRate: SAMPLE_SR,
      },
    ],
  };
}

export function buildV2ToadaPackFixture() {
  return {
    schemaVersion: '2.0',
    project: { id: 'toada-v2-test', title: 'Toada V2', bpm: 96, timeSignature: '4/4' },
    arrangementSlots: [{ slotId: 'slot-1', puxadorPatternId: 'pat-v2-1', coroPatternId: null }],
    patterns: [{
      id: 'pat-v2-1', name: 'Appel V2', role: 'puxador', measuresCount: 1, recordedBpm: 96,
      t1OffsetSec: 0.25, trimStartSec: 0, trimEndSec: 1.0,
      audioBase64: buildSineWavBase64(1.0, SAMPLE_SR),
      anacrusisSteps: [], mainSteps: [{ stepIndex: 0, active: true, note: 'D4', midiNumber: 62, velocity: 100, decay: 0.15 }],
    }],
  };
}
