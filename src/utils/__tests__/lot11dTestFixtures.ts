/**
 * lot11dTestFixtures.ts
 * Signaux synthétiques déterministes et projets legacy (sans `vocalSyllableAnchors`)
 * pour les tests unitaires du Lot 11d (< 90 L utiles).
 */
import { createDefaultToadaProject, createDefaultVocalPattern } from '../toadaProjectDefaults';
import { makeStep } from './puxadorVocalLearningFixtures';

/** Génère un signal vocal synthétique avec fricative haute fréquence puis voyelle harmonique. */
export function makeLegacyPhrasePcm(sampleRate = 48000): Float32Array {
  const totalSec = 2.6;
  const pcm = new Float32Array(Math.round(totalSec * sampleRate));
  let seed = 1337;
  const nextNoise = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  // Syllabe 1 ('cha') : fricative [0.335s .. 0.400s] puis voyelle harmonique 220 Hz [0.400s .. 0.720s]
  const fricStart = Math.round(0.335 * sampleRate);
  const v1Start = Math.round(0.400 * sampleRate);
  const v1End = Math.round(0.720 * sampleRate);
  let prev = 0;
  for (let i = fricStart; i < v1Start; i++) {
    const raw = nextNoise();
    const hp = raw - 0.88 * prev;
    prev = raw;
    pcm[i] = 0.08 * hp;
  }
  for (let i = v1Start; i < v1End; i++) {
    const t = (i - v1Start) / sampleRate;
    const env = Math.min(1, t / 0.015) * Math.min(1, (v1End - i) / (sampleRate * 0.02));
    pcm[i] = 0.28 * env * (
      0.55 * Math.sin(2 * Math.PI * 220 * t) +
      0.45 * Math.sin(2 * Math.PI * 440 * t) +
      0.35 * Math.sin(2 * Math.PI * 660 * t) +
      0.25 * Math.sin(2 * Math.PI * 880 * t)
    );
  }

  // Syllabe 2 ('mã') : voyelle harmonique 247 Hz autour du temps 2 (0.400 + 60/90 = 1.067s)
  const v2Start = Math.round(1.067 * sampleRate);
  const v2End = Math.round(1.360 * sampleRate);
  for (let i = v2Start; i < v2End; i++) {
    const t = (i - v2Start) / sampleRate;
    const env = Math.min(1, t / 0.015) * Math.min(1, (v2End - i) / (sampleRate * 0.02));
    pcm[i] = 0.28 * env * (
      0.55 * Math.sin(2 * Math.PI * 247 * t) +
      0.45 * Math.sin(2 * Math.PI * 494 * t) +
      0.35 * Math.sin(2 * Math.PI * 741 * t)
    );
  }
  return pcm;
}

/** Construit un projet Toada legacy : 1 motif avec PCM + pas actifs sans ancres, 1 motif sans audio. */
export function makeLegacyBackfillProjectFixture(sampleRate = 48000) {
  const base = createDefaultToadaProject();
  const pcm = makeLegacyPhrasePcm(sampleRate);
  const legacyPat = {
    ...createDefaultVocalPattern('puxador', '#1 De Norte a Sul', 1, 90, 'A3'),
    id: 'pat-legacy-1',
    hasAnacrusis: false,
    anacrusisSteps: [],
    recordedBpm: 90,
    t1OffsetSec: 0.4,
    trimStartSec: 0.25,
    trimEndSec: 2.2,
    recordingResult: { pcm, sampleRate, t1OffsetSec: 0.4, recordedBpm: 90 },
    vocalSyllableAnchors: undefined,
    mainSteps: Array.from({ length: 16 }, (_, idx) => {
      if (idx === 0) return makeStep(0, 57, 'cha');
      if (idx === 1) return makeStep(1, 57, '', { isTie: true, note: '───', syllableAttack: false });
      if (idx === 4) return makeStep(4, 59, 'mã');
      return makeStep(idx, 0, '');
    }),
  };

  const silentPat = {
    ...createDefaultVocalPattern('coro', '#2 Sans audio', 1, 90, 'A3'),
    id: 'pat-no-audio',
    hasAnacrusis: false,
    anacrusisSteps: [],
    recordingResult: null,
    rawAudioSamples: null,
    vocalSyllableAnchors: undefined,
    mainSteps: [makeStep(0, 57, 'ba')],
  };

  return {
    ...base,
    id: 'toada-legacy-backfill',
    bpm: 90,
    timeSignature: '4/4' as const,
    patterns: [legacyPat, silentPat],
    slots: [
      { slotId: 's1', puxadorPatternId: 'pat-legacy-1', coroPatternId: null, advanceMeasures: 1 },
      { slotId: 's2', puxadorPatternId: null, coroPatternId: 'pat-no-audio', advanceMeasures: 1 },
    ],
  };
}

/** HTML riche Organizador multi-vers simulant le champ `phonetique` complet d'une Toada. */
export const SAMPLE_ORGANIZADOR_PHONETIC_HTML = [
  '<p><strong>Négrou&nbsp;vein di Louanda</strong></p>',
  '<p>trazendou baqui viradou naçan</p>',
  '<p><em>Di Nortchi a Soul</em><br/>ou maracatou chegô</p>',
  '<p><span>Axé&#39;dji &amp; &quot;Xangô&quot;</span></p>',
].join('');

export const LOT11D_AUDITED_FILES = [
  'src/components/icons/CordelActionIcons.tsx',
  'src/components/livret-structure/TripleSyncSummaryPanel.tsx',
  'src/components/livret-structure/TripleSyncTargetBadge.tsx',
  'src/components/livret-structure/BlockMusicalSettingsCard.tsx',
  'src/components/livret-treino/StudentToadaSheetPanel.tsx',
  'src/components/livret-treino/PronunciationCardsPanel.tsx',
  'src/i18n/lot11aStudioTriageTranslations.types.ts',
  'src/i18n/lot11aStudioTriageTranslationsFr.ts',
  'src/i18n/lot11aStudioTriageTranslationsBr.ts',
  'src/utils/tripleSyncBadgeHelper.ts',
  'src/utils/tripleSyncStatusHelper.ts',
  'src/utils/phoneticLineExtractor.ts',
  'src/utils/phoneticTextScoring.ts',
  'src/utils/vocalSyllableAnchorsBackfill.ts',
  'src/hooks/useVocalSyllableAnchorsBackfill.ts',
];

/** Motif déjà horodaté sur les pas (voie directe sans recalcul acoustique). */
export function makeDirectTimestampedPatternFixture(sampleRate = 48000) {
  const pcm = new Float32Array(sampleRate * 3);
  const pattern = {
    ...createDefaultVocalPattern('puxador', '#1 Direct', 1, 88, 'A3'),
    id: 'pat-direct-1',
    hasAnacrusis: false,
    anacrusisSteps: [],
    recordedBpm: 88,
    t1OffsetSec: 0.25,
    trimStartSec: 0.2,
    trimEndSec: 2.8,
    recordingResult: { pcm, sampleRate, t1OffsetSec: 0.25, recordedBpm: 88 },
    vocalSyllableAnchors: undefined,
    mainSteps: Array.from({ length: 16 }, (_, idx) => {
      if (idx === 0) {
        return makeStep(0, 57, 'cha', {
          physicalOnsetSec: 0.22,
          pCenterSec: 0.29,
          audioStartSec: 0.29,
          audioEndSec: 0.56,
        });
      }
      if (idx === 4) {
        return makeStep(4, 60, 'mã', {
          physicalOnsetSec: 0.9,
          pCenterSec: 0.94,
          audioStartSec: 0.94,
          audioEndSec: 1.15,
        });
      }
      return makeStep(idx, 0, '');
    }),
  };
  return { pcm, sampleRate, pattern };
}

/** Couple Puxador ancré + Coro vierge pour valider la préservation des ancres à la copie. */
export function makePuxadorAndCoroAnchorFixtures() {
  const pux = {
    ...createDefaultVocalPattern('puxador', '#1 Puxador', 1, 90, 'A3'),
    id: 'pux-src',
    hasAnacrusis: false,
    anacrusisSteps: [],
    mainSteps: [makeStep(0, 57, 'cha'), makeStep(4, 60, 'mã')],
    vocalSyllableAnchors: [
      { stepIndex: 0, audioStartSec: 0.12, pCenterSec: 0.18, consonantHeadRatio: 0.21 },
      { stepIndex: 4, audioStartSec: 0.81, pCenterSec: 0.85, consonantHeadRatio: 0.14 },
    ],
  };
  const coro = {
    ...createDefaultVocalPattern('coro', '#2 Coro', 1, 90, 'A3'),
    id: 'coro-dst',
    vocalSyllableAnchors: undefined,
  };
  return { pux, coro };
}
