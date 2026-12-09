/**
 * lot11cVisualCleanliness.test.ts
 * Suite unitaire du Lot 11c :
 * 1) Métadonnées structurelles enrichies dans `computePhraseProgressRows` (frise, mesures, +Ana, +1T, durée audio).
 * 2) Condition stricte d'affichage & fermeture du bandeau d'arbitrage des prises jumelles.
 * 3) Contrats d'épuration UI, parité FR/PT-BR, zéro terme interdit et zéro emoji décoratif (< 180 L utiles).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDefaultToadaProject, createDefaultVocalPattern } from '../toadaProjectDefaults';
import { computePhraseProgressRows } from '../phraseProgressHelper';
import { assignSingleBestTwinToAll } from '../twinPatternsHelper';
import {
  clearTwinBannerDismissalsForTest,
  countDistinctRecordedTwinTakes,
  dismissedRepeatBannerPatternIds,
  setTwinBannerDismissed,
  shouldShowTwinArbitrationBanner,
} from '../twinBannerVisibility';
import { translationsFr } from '../../i18n/translationsFr';
import { translationsBr } from '../../i18n/translationsBr';

test('1. computePhraseProgressRows expose les métadonnées structurelles pour PhraseProgressDashboard', () => {
  const base = createDefaultToadaProject();
  const pcm54 = new Float32Array(Math.round(44100 * 5.4));
  const pcmTrim = new Float32Array(44100 * 6);

  const pat1 = {
    ...createDefaultVocalPattern('puxador', '#1 Negro', 2, 90),
    id: 'pat-1',
    hasAnacrusis: true,
    timeAnchors: [{ beat: 3, measureOffset: 0, isRest: false }],
    exitBeat: 1,
    recordingResult: { pcm: pcm54, sampleRate: 44100 },
  };
  const pat2 = {
    ...createDefaultVocalPattern('coro', '#2 Baque', 1, 90),
    id: 'pat-2',
    hasAnacrusis: false,
    hasTailBeat: false,
    exitBeat: undefined,
    trimStartSec: 1.0,
    trimEndSec: 3.5,
    recordingResult: { pcm: pcmTrim, sampleRate: 44100 },
  };
  const pat3Unused = {
    ...createDefaultVocalPattern('coro', '#3 Orphelin', 2, 90),
    id: 'pat-3',
    hasAnacrusis: true,
    anacrusisBeats: 2,
  };

  const project = {
    ...base,
    patterns: [pat1, pat2, pat3Unused],
    slots: [
      { slotId: 's1', puxadorPatternId: 'pat-1', coroPatternId: null, advanceMeasures: 2 },
      { slotId: 's2', puxadorPatternId: null, coroPatternId: 'pat-2', advanceMeasures: 1 },
      { slotId: 's3', puxadorPatternId: 'pat-1', coroPatternId: null, advanceMeasures: 2 },
      { slotId: 's4', puxadorPatternId: 'pat-1', coroPatternId: 'pat-2', advanceMeasures: 2 },
    ],
  };

  const rows = computePhraseProgressRows(project);
  assert.equal(rows.length, 3);

  assert.equal(rows[0].usageCount, 3);
  assert.equal(rows[0].measuresCount, 2);
  assert.equal(rows[0].anacrusisBadge, '+Ana T3');
  assert.equal(rows[0].hasTailBeat, true);
  assert.ok(Math.abs(rows[0].recordedDurationSec - 5.4) < 0.05);

  assert.equal(rows[1].usageCount, 2);
  assert.equal(rows[1].measuresCount, 1);
  assert.equal(rows[1].anacrusisBadge, null);
  assert.equal(rows[1].hasTailBeat, false);
  assert.ok(Math.abs(rows[1].recordedDurationSec - 2.5) < 0.05);

  assert.equal(rows[2].usageCount, 0);
  assert.equal(rows[2].measuresCount, 2);
  assert.equal(rows[2].anacrusisBadge, '+Ana T3');
  assert.equal(rows[2].recordedDurationSec, 0);
});

test('2. Bandeau jumeaux : masqué si 0 ou 1 seule prise distincte, et mémorisation de fermeture [x]', () => {
  clearTwinBannerDismissalsForTest();
  const base = createDefaultToadaProject();
  const pcmA = new Float32Array(44100);
  const pcmB = new Float32Array(44100);

  const patA0 = { ...createDefaultVocalPattern('puxador', '#1 Vovó falou', 1), id: 'tw-a', assignedLyricsText: 'Vovó falou' };
  const patB0 = { ...createDefaultVocalPattern('puxador', '#2 Vovó falou', 1), id: 'tw-b', assignedLyricsText: 'Vovó falou' };
  const slots = [
    { slotId: 's1', puxadorPatternId: 'tw-a', coroPatternId: null, advanceMeasures: 1 },
    { slotId: 's2', puxadorPatternId: 'tw-b', coroPatternId: null, advanceMeasures: 1 },
    { slotId: 's3', puxadorPatternId: 'tw-a', coroPatternId: null, advanceMeasures: 1 },
  ];

  // Cas 1 : 0 prise audio
  const proj0 = { ...base, id: 'proj-tw', patterns: [patA0, patB0], slots };
  assert.equal(countDistinctRecordedTwinTakes(proj0, 'tw-a'), 0);
  assert.equal(shouldShowTwinArbitrationBanner({ project: proj0, pattern: patA0, dismissedKeys: dismissedRepeatBannerPatternIds }), false);

  // Cas 2 : 1 seule prise audio (tw-a)
  const patA1 = { ...patA0, recordingResult: { pcm: pcmA, sampleRate: 44100 } };
  const proj1 = { ...proj0, patterns: [patA1, patB0] };
  assert.equal(countDistinctRecordedTwinTakes(proj1, 'tw-a'), 1);
  assert.equal(shouldShowTwinArbitrationBanner({ project: proj1, pattern: patA1, dismissedKeys: dismissedRepeatBannerPatternIds }), false);

  // Cas 3 : 2 patterns pointant vers la même référence PCM (pas 2 prises distinctes)
  const patBShared = { ...patB0, recordingResult: { pcm: pcmA, sampleRate: 44100 } };
  const projShared = { ...proj0, patterns: [patA1, patBShared] };
  assert.equal(countDistinctRecordedTwinTakes(projShared, 'tw-a'), 1);
  assert.equal(shouldShowTwinArbitrationBanner({ project: projShared, pattern: patA1, dismissedKeys: dismissedRepeatBannerPatternIds }), false);

  // Cas 4 : 2 prises audio distinctes -> affiché
  const patB2 = { ...patB0, recordingResult: { pcm: pcmB, sampleRate: 44100 } };
  const proj2 = { ...proj0, patterns: [patA1, patB2] };
  assert.equal(countDistinctRecordedTwinTakes(proj2, 'tw-a'), 2);
  assert.equal(shouldShowTwinArbitrationBanner({ project: proj2, pattern: patA1, dismissedKeys: dismissedRepeatBannerPatternIds }), true);

  // Cas 5 : fermeture explicite [x] -> masqué sur tout le groupe jumeau
  setTwinBannerDismissed(proj2, patA1, true);
  assert.equal(shouldShowTwinArbitrationBanner({ project: proj2, pattern: patA1, dismissedKeys: dismissedRepeatBannerPatternIds }), false);
  assert.equal(shouldShowTwinArbitrationBanner({ project: proj2, pattern: patB2, dismissedKeys: dismissedRepeatBannerPatternIds }), false);

  // Cas 6 : réouverture via bouton Jumeaux puis conservation d'une seule prise -> masqué définitivement
  setTwinBannerDismissed(proj2, patA1, false);
  assert.equal(shouldShowTwinArbitrationBanner({ project: proj2, pattern: patA1, dismissedKeys: dismissedRepeatBannerPatternIds }), true);
  const consolidated = assignSingleBestTwinToAll(proj2, 'tw-a');
  setTwinBannerDismissed(proj2, patA1, true);
  assert.equal(shouldShowTwinArbitrationBanner({ project: consolidated, pattern: consolidated.patterns[0], dismissedKeys: dismissedRepeatBannerPatternIds }), false);
  clearTwinBannerDismissalsForTest();
});

test('3. Contrats UI Lot 11c, parité FR/PT-BR, zéro terme interdit et zéro emoji décoratif', () => {
  assert.deepEqual(Object.keys(translationsFr).sort(), Object.keys(translationsBr).sort());
  assert.equal(translationsFr.modeSynthesizer, 'Guide MIDI seul');
  assert.equal(translationsFr.modeIsolatedVoice, 'Voix seule');
  assert.equal(translationsFr.modeDuo, 'Voix + Guide MIDI');
  assert.equal(translationsBr.modeSynthesizer, 'Só Guia MIDI');
  assert.equal(translationsBr.modeIsolatedVoice, 'Só Voz');
  assert.equal(translationsBr.modeDuo, 'Voz + Guia MIDI');

  const headerSrc = fs.readFileSync(path.resolve('src/components/header/CompactStudioHeader.tsx'), 'utf8');
  assert.equal(headerSrc.includes('setDictationModalOpen'), false, 'Plus de Cherche-Notes dans CompactStudioHeader');

  const voiceScoreSrc = fs.readFileSync(path.resolve('src/components/livret-melodia/VoiceVsScoreControlBar.tsx'), 'utf8');
  assert.equal(voiceScoreSrc.includes('quickListenVoiceBtn'), false, 'Plus de sélecteur écoute en doublon dans VoiceVsScoreControlBar');

  const toolbarSrc = fs.readFileSync(path.resolve('src/components/livret-melodia/PianoRollToolbar.tsx'), 'utf8');
  assert.equal(toolbarSrc.includes('onChangeRowHeightPreset'), false, 'Hauteur S/M/L et zoom déplacés hors de PianoRollToolbar');

  const footerSrc = fs.readFileSync(path.resolve('src/components/livret-melodia/MelodiaNextStepFooter.tsx'), 'utf8');
  assert.equal(footerSrc.includes('btnStudentPreview'), false, 'Plus de doublon Vue Élève dans MelodiaNextStepFooter');

  const forbiddenRe = /\bIA\b|\bAI\b|Intelligence\s+Artificielle|Intelig[êé]ncia\s+Artificial|Machine\s+Learning|\b\x42ateria\b/i;
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  const audited = [
    'src/components/header/CompactStudioHeader.tsx',
    'src/components/header/PwaInstallButton.tsx',
    'src/components/livret-melodia/VoiceVsScoreControlBar.tsx',
    'src/components/livret-melodia/UncertainNotesResolverBar.tsx',
    'src/components/livret-melodia/PianoRollToolbar.tsx',
    'src/components/livret-melodia/PianoRollViewportHeaderBar.tsx',
    'src/components/livret-melodia/MelodiaNextStepFooter.tsx',
    'src/components/livret-structure/LivretStructure.tsx',
    'src/components/livret-structure/PhraseProgressDashboard.tsx',
    'src/components/livret-structure/PhraseProgressCard.tsx',
    'src/components/livret-structure/BlockMusicalSettingsCard.tsx',
    'src/components/common/TwinPatternsManagerBar.tsx',
    'src/utils/phraseProgressHelper.ts',
    'src/utils/twinBannerVisibility.ts',
  ];

  for (const rel of audited) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.equal(forbiddenRe.test(content), false, `Terme interdit dans ${rel}`);
    assert.equal(emojiRe.test(content), false, `Emoji Unicode décoratif interdit dans ${rel}`);
  }
});
