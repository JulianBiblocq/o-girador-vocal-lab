/**
 * lot11aTestFixtures.ts
 * Jeux de données synthétiques et constructeurs de projet pour les tests du Lot 11a
 * (Sas de tri Slicer multi-blocs & Bilan Triple Sync) (< 120 L utiles).
 */
import { createDefaultToadaProject, createDefaultVocalPattern, type ToadaProject, type VocalPatternItem } from '../../types/toadaProject.types';
import type { SliceSegment } from '../../types/slicerSegments.types';

export function makeRepeatedTourProject(): ToadaProject {
  const base = createDefaultToadaProject();
  const patA: VocalPatternItem = {
    ...createDefaultVocalPattern('puxador', 'Refrain A', 2, 90, 'A3'),
    id: 'pat-A',
    assignedLyricsText: 'Salve o baque de Luanda',
    hasAnacrusis: false,
  };
  const patB: VocalPatternItem = {
    ...createDefaultVocalPattern('coro', 'Réponse B', 2, 90, 'A3'),
    id: 'pat-B',
    assignedLyricsText: 'Na força do maracatu',
    hasAnacrusis: false,
  };
  const patC: VocalPatternItem = {
    ...createDefaultVocalPattern('puxador', 'Couplet C', 2, 90, 'A3'),
    id: 'pat-C',
    assignedLyricsText: 'Estrela brilhante chegou',
    hasAnacrusis: false,
  };

  return {
    ...base,
    id: 'toada-lot11a-test',
    title: 'Estrela de Luanda',
    bpm: 90,
    timeSignature: '4/4',
    sungScaleRoot: 'A',
    sungScaleMode: 'natural_minor',
    troupeScaleRoot: 'A',
    activePatternId: patA.id,
    patterns: [patA, patB, patC],
    slots: [
      { slotId: 'slot-1', puxadorPatternId: 'pat-A', coroPatternId: null, advanceMeasures: 2 },
      { slotId: 'slot-2', puxadorPatternId: null, coroPatternId: 'pat-B', advanceMeasures: 2 },
      { slotId: 'slot-3', puxadorPatternId: 'pat-A', coroPatternId: null, advanceMeasures: 2 },
      { slotId: 'slot-4', puxadorPatternId: 'pat-C', coroPatternId: null, advanceMeasures: 2 },
      { slotId: 'slot-5', puxadorPatternId: null, coroPatternId: 'pat-B', advanceMeasures: 2 },
      { slotId: 'slot-6', puxadorPatternId: 'pat-A', coroPatternId: null, advanceMeasures: 2 },
    ],
  };
}

export function makeRepeatedTourMasterPcm(sampleRate = 44100): {
  pcm: Float32Array;
  slices: SliceSegment[];
} {
  // 6 tranches de ~5.33s (2 mesures à 90 BPM) espacées proprement sur 36 secondes
  const totalSec = 36;
  const pcm = new Float32Array(sampleRate * totalSec);
  const windows: Array<{ id: string; startSec: number; endSec: number; amp: number; freq: number }> = [
    // #0 -> A1 (propre, 220 Hz La3, -8 dBFS)
    { id: 'seg-0', startSec: 0.2, endSec: 5.5, amp: 0.4, freq: 220 },
    // #1 -> B1 (saturé >= -0.5 dBFS, 0.99 amp -> 0 dBFS!)
    { id: 'seg-1', startSec: 6.0, endSec: 11.3, amp: 0.99, freq: 246.94 },
    // #2 -> A2 (saturé >= -0.5 dBFS, 0.98 amp!)
    { id: 'seg-2', startSec: 12.0, endSec: 17.3, amp: 0.98, freq: 220 },
    // #3 -> C1 (propre, 293.66 Hz Ré4)
    { id: 'seg-3', startSec: 18.0, endSec: 23.3, amp: 0.35, freq: 293.66 },
    // #4 -> B2 (propre, 261.63 Hz Do4, -10 dBFS)
    { id: 'seg-4', startSec: 24.0, endSec: 29.3, amp: 0.32, freq: 261.63 },
    // #5 -> A3 (tronqué : 1.1s seulement)
    { id: 'seg-5', startSec: 30.0, endSec: 31.1, amp: 0.4, freq: 220 },
  ];

  for (const w of windows) {
    const i0 = Math.floor(w.startSec * sampleRate);
    const i1 = Math.min(pcm.length, Math.floor(w.endSec * sampleRate));
    for (let i = i0; i < i1; i++) {
      const t = i / sampleRate;
      pcm[i] = Math.max(-1, Math.min(1, w.amp * Math.sin(2 * Math.PI * w.freq * t)));
    }
  }

  const slices: SliceSegment[] = windows.map((w) => ({
    id: w.id,
    startSec: w.startSec,
    endSec: w.endSec,
    targetPatternId: 'ignored',
    measuresCount: 2,
    hasAnacrusis: false,
    anacrusisBeats: 0,
  }));

  return { pcm, slices };
}
