/**
 * puxadorVocalLearningAndAnchors.test.ts
 * Suite unitaire complète du Lot 10 : Empreinte vocale du Puxador (isolation, Voix neutre,
 * seuil 3 occurrences & EMA, 4 axes DSP, idempotence, logger, ancres fines & audit i18n).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PUXADOR_PROFILE_IDS } from '../../types/puxadorVocalProfile.types';
import { usePuxadorProfileStore } from '../../store/usePuxadorProfileStore';
import { extractPatternMelodicData } from '../../audio/melodicExtractionHelper';
import { computePhoneticPCenterProfile, locatePhoneticPCenterWindow } from '../../audio/pCenterPhoneticDetector';
import { prepareProsogramCurve, integrateProsogramNucleus } from '../../audio/prosogramPitchIntegrator';
import { computeSynalepha2To1Cost } from '../../audio/vocalHsmmCostHelpers';
import { resolvePuxadorDspOverrides } from '../../audio/puxadorProfileDspAdapter';
import { validatePatternAndLearnImprint } from '../vocalLearning/patternValidationHelper';
import { clearRecognitionDiffLog, getRecognitionDiffLog, appendRecognitionDiffLog } from '../vocalLearning/recognitionDiffLogger';
import { moveBrick } from '../../components/livret-melodia/pianoRollInteractions';
import { buildSequencerToadaPackDocument } from '../../services/cloudToadaPublisher';
import { sanitizePatternForFirestore } from '../../services/toadaPublishHelpers';
import { buildLightweightToadaScorePack } from '../../services/lightToadaPackPublisher';
import { buildSequenciadorVocalPattern } from '../sequenciadorVocalPatternBuilder';
import { injectToadaPackIntoSequenciadorPreset } from '../sequenciadorPresetBuilder';
import { translationsFr } from '../../i18n/translationsFr';
import { translationsBr } from '../../i18n/translationsBr';
import {
  makeFourAxisBatchPatterns,
  makePackProjectFixture,
  makePatternWithSnapshot,
  makeStep,
  makeSyntheticSungVowelPcm,
  makeTokenFixture,
} from './puxadorVocalLearningFixtures';

test('1. Isolation stricte, immuabilité Voix neutre & bit-exactness DSP', () => {
  const store = usePuxadorProfileStore.getState();
  store.resetStoreForTesting();
  clearRecognitionDiffLog();

  const pA = store.createProfile('Mestre João');
  const pB = store.createProfile('Mestra Ana');
  store.renameProfile(pB.id, 'Mestra Ana Clara');
  assert.equal(usePuxadorProfileStore.getState().profiles.find((p) => p.id === pB.id)?.name, 'Mestra Ana Clara');
  store.deleteProfile(PUXADOR_PROFILE_IDS.PERSONAL);
  store.deleteProfile(PUXADOR_PROFILE_IDS.NEUTRAL);
  assert.ok(usePuxadorProfileStore.getState().profiles.some((p) => p.id === PUXADOR_PROFILE_IDS.PERSONAL));
  assert.ok(usePuxadorProfileStore.getState().profiles.some((p) => p.id === PUXADOR_PROFILE_IDS.NEUTRAL));

  const neutral = usePuxadorProfileStore.getState().profiles.find((p) => p.id === PUXADOR_PROFILE_IDS.NEUTRAL)!;
  assert.ok(neutral && neutral.isNeutral);

  const patOctave = makePatternWithSnapshot({
    id: 'pat-iso-1',
    proposedSteps: [{ stepIndex: 0, isAnacrusis: false, subdivisionIndex: 0, midiNumber: 69, syllable: 'ão', isTie: false, isMelisma: false, sustainStepsCount: 0 }],
    descriptors: [{ stepIndex: 0, syllable: 'ão', consonantFamily: 'vowel', vowelClass: 'open_nasal', h23ToH1Ratio: 2.1, scoopCents70ms: 0, pCenterGridDeltaMs: 0, acousticSustainDurSec: 0.25, gridStepDurSec: 0.17, isShortOrFinal: false, originalVoiceMidi: 69 }],
    editedMainSteps: [makeStep(0, 57, 'ão')],
  });

  const resNeutral = validatePatternAndLearnImprint({ pattern: patOctave, activeProfile: neutral });
  assert.equal(resNeutral.learnResult.learned, false);
  assert.equal(resNeutral.learnResult.skippedReason, 'neutral');
  assert.equal(resolvePuxadorDspOverrides(neutral), null);
  assert.equal(resolvePuxadorDspOverrides(pA), null);

  const pcm = makeSyntheticSungVowelPcm({ freqHz: 220, durationSec: 0.35, preSilenceSec: 0.8 });
  const baseParams = {
    rawPCM: pcm, sampleRate: 48000, bpm: 88, timeSignature: '4/4' as const,
    measuresCount: 1, beatsPerMeasure: 4, beatResolutions: [4, 4, 4, 4],
    hasAnacrusis: false, t1OffsetSec: 0.8, referencePitch: 'A3', createdAt: '2026-01-01T00:00:00.000Z',
  };
  const rNoProf = extractPatternMelodicData(baseParams);
  const rNeutral = extractPatternMelodicData({ ...baseParams, puxadorProfile: neutral });
  const rFresh = extractPatternMelodicData({ ...baseParams, puxadorProfile: pA });
  assert.deepEqual(rNeutral.mainSteps, rNoProf.mainSteps);
  assert.deepEqual(rFresh.mainSteps, rNoProf.mainSteps);
  assert.deepEqual(rNeutral.pitchCurve, rNoProf.pitchCurve);

  for (let i = 0; i < 3; i++) {
    const patI = makePatternWithSnapshot({
      id: `pat-a-${i}`,
      proposedSteps: [{ stepIndex: 0, isAnacrusis: false, subdivisionIndex: 0, midiNumber: 69, syllable: 'ão', isTie: false, isMelisma: false, sustainStepsCount: 0 }],
      descriptors: [{ stepIndex: 0, syllable: 'ão', consonantFamily: 'vowel', vowelClass: 'open_nasal', h23ToH1Ratio: 2.2, scoopCents70ms: 0, pCenterGridDeltaMs: 0, acousticSustainDurSec: 0.25, gridStepDurSec: 0.17, isShortOrFinal: false, originalVoiceMidi: 69 }],
      editedMainSteps: [makeStep(0, 57, 'ão')],
      hash: `h_oct_${i}`,
    });
    const out = validatePatternAndLearnImprint({ pattern: patI, activeProfile: usePuxadorProfileStore.getState().profiles.find((p) => p.id === pA.id)! });
    store.commitLearnedProfile(out.learnResult.updatedProfile);
  }
  const pAAfter = usePuxadorProfileStore.getState().profiles.find((p) => p.id === pA.id)!;
  const pBAfter = usePuxadorProfileStore.getState().profiles.find((p) => p.id === pB.id)!;
  assert.ok(pAAfter.subharmonicWeightDelta.open_nasal > 0);
  assert.equal(pBAfter.subharmonicWeightDelta.open_nasal, 0);
  assert.equal(pBAfter.validatedBlocksCount, 0);
});

test('2. Seuil anti-bruit (1 erreur = 0), 3 occurrences concordantes sur 4 axes, plafonds & effet DSP actif', () => {
  const store = usePuxadorProfileStore.getState();
  store.resetStoreForTesting();
  let prof = store.createProfile('Chanteur Calibré');

  const singleErrPat = makePatternWithSnapshot({
    id: 'single-err',
    proposedSteps: [
      { stepIndex: 0, isAnacrusis: false, subdivisionIndex: 0, midiNumber: 69, syllable: 'ão', isTie: false, isMelisma: false, sustainStepsCount: 0 },
      { stepIndex: 4, isAnacrusis: false, subdivisionIndex: 0, midiNumber: 62, syllable: 'cha', isTie: false, isMelisma: false, sustainStepsCount: 0 },
    ],
    descriptors: [
      { stepIndex: 0, syllable: 'ão', consonantFamily: 'vowel', vowelClass: 'open_nasal', h23ToH1Ratio: 2.0, scoopCents70ms: 0, pCenterGridDeltaMs: 0, acousticSustainDurSec: 0.22, gridStepDurSec: 0.17, isShortOrFinal: false, originalVoiceMidi: 69 },
      { stepIndex: 4, syllable: 'cha', consonantFamily: 'sibilant', vowelClass: 'open_nasal', h23ToH1Ratio: 1.0, scoopCents70ms: 75, pCenterGridDeltaMs: 25, acousticSustainDurSec: 0.12, gridStepDurSec: 0.17, isShortOrFinal: true, originalVoiceMidi: 62 },
    ],
    editedMainSteps: [makeStep(0, 57, 'ão'), makeStep(5, 64, 'cha')],
  });
  prof = store.commitLearnedProfile(validatePatternAndLearnImprint({ pattern: singleErrPat, activeProfile: prof }).learnResult.updatedProfile);
  assert.equal(prof.subharmonicWeightDelta.open_nasal, 0);
  assert.equal(prof.consonantPCenterOffsetsMs.sibilant, 0);
  assert.equal(prof.attackScoopIgnoreMs, 45);

  for (let i = 0; i < 25; i++) {
    for (const pat of makeFourAxisBatchPatterns(i)) {
      prof = store.commitLearnedProfile(validatePatternAndLearnImprint({ pattern: pat, activeProfile: prof }).learnResult.updatedProfile);
    }
  }

  assert.ok(prof.subharmonicWeightDelta.open_nasal > 0 && prof.subharmonicWeightDelta.open_nasal <= 0.45);
  assert.equal(prof.subharmonicWeightDelta.closed, 0);
  assert.ok(prof.attackScoopIgnoreMs > 45 && prof.attackScoopIgnoreMs <= 110);
  assert.ok(prof.prosogramTargetRatio > 0.66 && prof.prosogramTargetRatio <= 0.82);
  assert.ok(prof.sustainReleaseFloorDbDelta < 0 && prof.sustainReleaseFloorDbDelta >= -6);
  assert.ok(prof.consonantPCenterOffsetsMs.sibilant > 0 && prof.consonantPCenterOffsetsMs.sibilant <= 45);
  assert.equal(prof.consonantPCenterOffsetsMs.plosive, 0);
  assert.ok(prof.elisionMergeSensitivity > 1.0 && prof.elisionMergeSensitivity <= 1.35);
  assert.ok(prof.grooveQuantizeBiasMs > 0 && prof.grooveQuantizeBiasMs <= 45);

  const pcm = makeSyntheticSungVowelPcm({ freqHz: 220, durationSec: 0.35, preSilenceSec: 0.3 });
  const extNeut = extractPatternMelodicData({ rawPCM: pcm, sampleRate: 48000, bpm: 88, timeSignature: '4/4', measuresCount: 1, beatsPerMeasure: 4, beatResolutions: [4, 4, 4, 4], hasAnacrusis: false, t1OffsetSec: 0.3, referencePitch: 'A3' });
  const extAdap = extractPatternMelodicData({ rawPCM: pcm, sampleRate: 48000, bpm: 88, timeSignature: '4/4', measuresCount: 1, beatsPerMeasure: 4, beatResolutions: [4, 4, 4, 4], hasAnacrusis: false, t1OffsetSec: 0.3, referencePitch: 'A3', puxadorProfile: prof });
  assert.equal(extAdap.canonicalT1Sec, extNeut.canonicalT1Sec);
  assert.deepEqual(extAdap.cleanPCM, extNeut.cleanPCM);
  const pProf = computePhoneticPCenterProfile(pcm, 48000);
  const locNeutral = locatePhoneticPCenterWindow({ profile: pProf, searchStartSec: 0.25, searchEndSec: 0.55, syllableText: 'cha' });
  const locAdapted = locatePhoneticPCenterWindow({ profile: pProf, searchStartSec: 0.25, searchEndSec: 0.55, syllableText: 'cha', puxadorProfile: prof });
  assert.ok(locAdapted.pCenterSec > locNeutral.pCenterSec);

  const curveScoop = [
    { timeSec: 0.01, audioTimeSec: 0.01, midiFloat: 62.0, voiced: true, confidence: 0.95, rms: 0.2 },
    { timeSec: 0.03, audioTimeSec: 0.03, midiFloat: 62.2, voiced: true, confidence: 0.95, rms: 0.2 },
    { timeSec: 0.06, audioTimeSec: 0.06, midiFloat: 63.0, voiced: true, confidence: 0.95, rms: 0.25 },
    { timeSec: 0.09, audioTimeSec: 0.09, midiFloat: 64.0, voiced: true, confidence: 0.95, rms: 0.28 },
    { timeSec: 0.12, audioTimeSec: 0.12, midiFloat: 64.0, voiced: true, confidence: 0.95, rms: 0.28 },
  ];
  const prepScoop = prepareProsogramCurve(curveScoop);
  const estBase = integrateProsogramNucleus(prepScoop, 0.01, 0.12, 0)!;
  const estAdap = integrateProsogramNucleus(prepScoop, 0.01, 0.12, 0, resolvePuxadorDspOverrides(prof)!.prosogramAdaptive)!;
  assert.ok(estAdap.calibratedMidiFloat >= estBase.calibratedMidiFloat);

  const evSyn = { eventIndex: 0, physicalOnsetSec: 0.48, pCenterSec: 0.5, vowelEndSec: 0.72, preliminaryMidiFloat: 60, meanConfidence: 0.9, peakVowelEnergy: 0.3, onsetKind: 'initial_attack' as const, syllableDipConfidence: 1, isSustainedPitchStep: false };
  const synBase = computeSynalepha2To1Cost({ tokA: makeTokenFixture(0, 'de', 0.5), tokB: makeTokenFixture(1, 'a', 0.5), ev: evSyn, audioToGrid: (t) => t, maxPeakE: 0.3, elisionMergeSensitivity: 1.0 })!;
  const synAdap = computeSynalepha2To1Cost({ tokA: makeTokenFixture(0, 'de', 0.5), tokB: makeTokenFixture(1, 'a', 0.5), ev: evSyn, audioToGrid: (t) => t, maxPeakE: 0.3, elisionMergeSensitivity: prof.elisionMergeSensitivity })!;
  assert.ok(synAdap < synBase);
});

test('3. Idempotence hash, réinitialisation complète et journal circulaire 200 entrées + figures Maracatu', () => {
  const store = usePuxadorProfileStore.getState();
  store.resetStoreForTesting();
  clearRecognitionDiffLog();
  let prof = store.createProfile('Puxador Idempotent');

  const pat = makePatternWithSnapshot({
    id: 'pat-idemp',
    proposedSteps: [{ stepIndex: 0, isAnacrusis: false, subdivisionIndex: 0, midiNumber: 57, syllable: 'ma', isTie: false, isMelisma: false, sustainStepsCount: 0 }],
    descriptors: [{ stepIndex: 0, syllable: 'ma', consonantFamily: 'sonorant', vowelClass: 'open_nasal', h23ToH1Ratio: 1.0, scoopCents70ms: 0, pCenterGridDeltaMs: 0, acousticSustainDurSec: 0.2, gridStepDurSec: 0.17, isShortOrFinal: false, originalVoiceMidi: 57 }],
    editedMainSteps: [
      makeStep(0, 57, 'ma'), makeStep(1, 59, 'ra'), makeStep(3, 60, 'ca'),
      makeStep(5, 62, 'tu'), makeStep(6, 62, 'ba'), makeStep(7, 64, 'que'),
      makeStep(32, 57, 'fim'),
    ],
    hash: 'fixed_commit_hash_1',
  });

  const editedSteps = moveBrick(pat.mainSteps, 0, 60);
  assert.equal(editedSteps[0].midiNumber, 60);
  assert.equal(usePuxadorProfileStore.getState().profiles.find((p) => p.id === prof.id)!.validatedBlocksCount, 0);

  const first = validatePatternAndLearnImprint({ pattern: pat, activeProfile: prof });
  assert.equal(first.learnResult.learned, true);
  prof = store.commitLearnedProfile(first.learnResult.updatedProfile);
  const second = validatePatternAndLearnImprint({ pattern: pat, activeProfile: prof });
  assert.equal(second.learnResult.learned, false);
  assert.equal(second.learnResult.skippedReason, 'already_learned');

  for (let i = 0; i < 205; i++) {
    appendRecognitionDiffLog({ timestamp: i, profileId: prof.id, patternId: `p_${i}`, learningCommitHash: `h_${i}`, appliedAxes: [], maracatuFigures: [], intervalTransitions: {}, correctedEventsCount: 0 });
  }
  const log = getRecognitionDiffLog();
  assert.equal(log.entries.length, 200);
  assert.ok(log.universalMaracatuFigures['1-2-4'] >= 1);
  assert.ok(log.universalMaracatuFigures['_2-3-4'] >= 1);
  assert.ok(log.universalMaracatuFigures['+1T'] >= 1);

  const resetted = store.resetProfileImprint(prof.id)!;
  assert.equal(resetted.name, 'Puxador Idempotent');
  assert.equal(resetted.validatedBlocksCount, 0);
  assert.equal(resetted.learnedCommitHashes.length, 0);
  assert.equal(resetted.grooveQuantizeBiasMs, 0);
});

test('4. Sérialisation exacte de vocalSyllableAnchors (/toada_packs & Sequenciador) et audit lexical i18n FR/PT-BR', () => {
  const proj = makePackProjectFixture();
  const pat = proj.patterns[0];

  const cloudDoc = buildSequencerToadaPackDocument(proj);
  const cloudAnchors = cloudDoc.patterns[0].vocalSyllableAnchors;
  assert.equal(cloudAnchors.length, 2);
  for (const a of cloudAnchors) {
    assert.ok(a.audioStartSec <= a.pCenterSec);
    assert.ok(a.consonantHeadRatio >= 0 && a.consonantHeadRatio <= 0.85);
  }

  const sanitized = sanitizePatternForFirestore(pat, pat.audioUrl, 2.95, 0.05, -0.05, 0, { rawT1OffsetSec: 0.25 });
  assert.equal(sanitized.initialAutoSnapshot, undefined);
  assert.equal(sanitized.vocalSyllableAnchors[0].audioStartSec, 0.02);
  assert.equal(sanitized.vocalSyllableAnchors[0].pCenterSec, 0.09);

  const lightPack = buildLightweightToadaScorePack(proj, { toadaId: proj.id });
  assert.equal(lightPack.patterns[0].vocalSyllableAnchors.length, 2);

  const seqPattern = buildSequenciadorVocalPattern({
    pattern: sanitized, role: 'puxador', numId: 101, masterBpm: 88, packIgnorePitch: false,
    shiftSt: 0, measureAssignments: Array(8).fill(true), preservedNudgeMs: 0,
  });
  assert.equal(seqPattern.vocalSyllableAnchors.length, 2);
  assert.equal(seqPattern.vocalClip.vocalSyllableAnchors.length, 2);

  const preset = injectToadaPackIntoSequenciadorPreset(null, cloudDoc, 88, 'preset-lot10');
  const puxTrack = preset.tracks.find((t: any) => t.instrumentIdx === 10);
  assert.equal(puxTrack.patterns[0].vocalSyllableAnchors.length, 2);

  const frKeys = Object.keys(translationsFr).sort();
  const brKeys = Object.keys(translationsBr).sort();
  assert.deepEqual(frKeys, brKeys);
  const forbiddenRe = /\bIA\b|\bAI\b|Intelligence\s+Artificielle|Intelig[êé]ncia\s+Artificial|Machine\s+Learning/;
  for (const dict of [translationsFr, translationsBr]) {
    for (const val of Object.values(dict)) {
      if (typeof val === 'string') {
        assert.equal(forbiddenRe.test(val), false, `Terme interdit détecté: ${val}`);
      }
    }
  }
});
