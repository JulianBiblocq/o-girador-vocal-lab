/**
 * sequenciadorVocalEngineV3Fixtures.ts
 * Gabarits de packs et presets Sequenciador pour la suite de tests Vocal Engine v3.
 */

export function makeBaseV3Pack(overrides: Record<string, any> = {}) {
  return {
    id: 'toada-pack-v3',
    documentId: 'doc-toada-v3',
    title: 'Estrela do Mar',
    bpm: 100,
    timeSignature: '4/4',
    sungKey: 'La mineur',
    troupeKey: 'Si mineur',
    sungScaleMode: 'natural_minor',
    transpositionSemitones: 2,
    ignoreMelodyPitch: false,
    patterns: [
      { id: 'p-appel', name: 'Appel Étoile', role: 'puxador', measuresCount: 1, recordedBpm: 100, mainSteps: [] },
      { id: 'p-coro', name: 'Réponse Choeur', role: 'coro', measuresCount: 1, recordedBpm: 100, mainSteps: [] },
    ],
    slots: [
      { slotId: 's1', puxadorPatternId: 'p-appel', coroPatternId: null, advanceMeasures: 1 },
      { slotId: 's2', puxadorPatternId: null, coroPatternId: null, isSilenceSlot: true, measuresCount: 1 },
      { slotId: 's3', puxadorPatternId: null, coroPatternId: 'p-coro', advanceMeasures: 1 },
    ],
    ...overrides,
  };
}

export function makePlacedVocalPresetFixture() {
  return {
    version: 3,
    bpm: 100,
    totalMeasures: 8,
    tracks: [
      { id: 1, instrumentIdx: 0, patterns: [{ id: 10, activeSteps: ['D'], measureAssignments: Array(8).fill(true) }] },
      { id: 9100, instrumentIdx: 12, isBusFolder: true, customName: 'Toada', patterns: [] },
      {
        id: 9101,
        instrumentIdx: 10,
        busId: '9100',
        patterns: [
          {
            id: 5001,
            cantadorPatternId: 'p-appel',
            name: 'Ancien Titre',
            measureAssignments: [false, false, false, false, true, true, false, false],
            vocalClip: { nudgeMs: -18 },
          },
        ],
      },
      {
        id: 9102,
        instrumentIdx: 11,
        busId: '9100',
        patterns: [
          {
            id: 5002,
            name: 'Reponse Choeur',
            measureAssignments: [false, false, false, false, false, false, true, true],
            vocalClip: { nudgeMs: 24 },
          },
        ],
      },
    ],
  };
}

export function makeReexportPackFixture() {
  return makeBaseV3Pack({
    patterns: [
      { id: 'p-appel', name: 'Appel Étoile', role: 'puxador', measuresCount: 1, audioUrl: 'https://cdn/appel.wav', recordedBpm: 100, mainSteps: [] },
      { id: 'p-nouveau', name: 'Pont Neuf', role: 'puxador', measuresCount: 1, audioUrl: 'https://cdn/pont.wav', recordedBpm: 100, mainSteps: [] },
      { id: 'p-coro', name: 'Réponse Choeur', role: 'coro', measuresCount: 1, audioUrl: 'https://cdn/coro.wav', recordedBpm: 100, mainSteps: [] },
    ],
    slots: [
      { slotId: 's1', puxadorPatternId: 'p-appel', advanceMeasures: 1 },
      { slotId: 's2', puxadorPatternId: 'p-nouveau', coroPatternId: 'p-coro', advanceMeasures: 1 },
    ],
  });
}
