/**
 * firestorePublishFixtures.ts
 * Fixture réaliste « De Norte a Sul » (`JldyOUUlSWSN2Nth63wt`, 92 BPM, Ré Mineur,
 * 12 patterns avec et sans anacrouse, ancres P-Center backfillées, lexique/QCM).
 */
import assert from 'node:assert/strict';
import { ensureProjectVocalSyllableAnchors } from '../vocalSyllableAnchorsBackfill';
import { normalizeToadaDoc } from '../toadaDocNormalizer';
import { createDefaultToadaProject, createDefaultVocalPattern } from '../toadaProjectDefaults';
import { makeStep } from './puxadorVocalLearningFixtures';
import { makeLegacyPhrasePcm } from './lot11dTestFixtures';

export function assertNoUndefinedDeep(value: unknown, pathLabel = 'root'): void {
  assert.notEqual(value, undefined, `Valeur undefined interdite à ${pathLabel}`);
  if (value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoUndefinedDeep(item, `${pathLabel}[${idx}]`));
    return;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return;
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    assert.notEqual(val, undefined, `Clé undefined interdite à ${pathLabel}.${key}`);
    assertNoUndefinedDeep(val, `${pathLabel}.${key}`);
  }
}

export function makeDeNorteASulTwelvePatternsProject() {
  const base = createDefaultToadaProject();
  const pcm = makeLegacyPhrasePcm(48000);
  const normalizedDoc = normalizeToadaDoc('JldyOUUlSWSN2Nth63wt', {
    titre: 'De Norte a Sul',
    type: 'song',
    groupId: 'Samambaia',
    bpmDefaut: 92,
    tonaliteDefaut: 'Ré Mineur',
    lienSequenceurId: 'preset-de-norte-a-sul',
    parolesOriginales: '<p>De Norte a Sul o Maracatu chegou</p>',
    notesLexique: [
      { mot: 'Maracatu', explication: 'Tradition du Pernambuco', traductionFr: 'Maracatu' },
      { mot: 'Axé', explication: 'Force vitale', traductionFr: 'Force vitale', phonetique: 'A-ché' },
    ],
    questionsQcm: [
      {
        question: 'Que signifie Maracatu ?',
        options: ['Tradition royale', 'Autre'],
        correctIndex: 0,
        termeBr: 'Maracatu',
      },
    ],
  });

  const patterns = Array.from({ length: 12 }, (_, idx) => {
    const hasAnacrusis = idx % 2 === 0;
    const role = idx % 2 === 0 ? 'puxador' : 'coro';
    const anacSteps = hasAnacrusis
      ? Array.from({ length: 16 }, (__, s) => (s === 12 ? makeStep(12, 62, 'de') : makeStep(s, 0, '')))
      : [];
    const mainSteps = Array.from({ length: 16 }, (__, s) => {
      if (s === 0) return makeStep(0, 62, 'nor-');
      if (s === 1) return makeStep(1, 62, '', { isTie: true, note: '───', syllableAttack: false });
      if (s === 4) return makeStep(4, 65, 'te');
      return makeStep(s, 0, '');
    });
    return {
      ...createDefaultVocalPattern(role, `#${idx + 1} De Norte a Sul`, 1, 92, 'D4'),
      id: `pat-dns-${idx + 1}`,
      cardIndex: idx,
      hasAnacrusis,
      anacrusisBeats: hasAnacrusis ? 1 : undefined,
      anacrusisSteps: anacSteps,
      mainSteps,
      recordedBpm: 92,
      t1OffsetSec: hasAnacrusis ? 0.85 : 0.4,
      trimStartSec: 0.25,
      trimEndSec: 2.2,
      assignedLyricsText: 'De Norte a Sul',
      assignedPhoneticText: idx % 3 === 0 ? 'Di Nortchi a Soul' : undefined,
      recordingResult: { pcm, sampleRate: 48000, t1OffsetSec: hasAnacrusis ? 0.85 : 0.4, recordedBpm: 92 },
      vocalSyllableAnchors: undefined,
    };
  });

  const slots = patterns.map((p, idx) => ({
    slotId: `slot-${idx + 1}`,
    puxadorPatternId: p.role === 'puxador' ? p.id : null,
    coroPatternId: p.role === 'coro' ? p.id : null,
    advanceMeasures: 1,
  }));

  const rawProject = {
    ...base,
    id: 'toada-JldyOUUlSWSN2Nth63wt',
    title: 'De Norte a Sul',
    bpm: 92,
    timeSignature: '4/4' as const,
    sungScaleRoot: 'D',
    sungScaleMode: 'natural_minor',
    troupeScaleRoot: 'D',
    transpositionSemitones: 0,
    toadaMeta: normalizedDoc,
    patterns,
    slots,
  };

  return ensureProjectVocalSyllableAnchors(rawProject);
}
