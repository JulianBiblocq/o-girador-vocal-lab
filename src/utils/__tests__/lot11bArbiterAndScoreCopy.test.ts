/**
 * lot11bArbiterAndScoreCopy.test.ts
 * Suite unitaire du Lot 11b :
 * 1) scoreSiblingCopier Modes A & B (0 mutation audio, conservation paroles du 2e couplet),
 * 2) slowReferenceStretchPlayer / WSOLA 0.50x & 0.65x (écart F0 < 15 cents sur La3 = 220 Hz + projection tSlow -> tOrig),
 * 3) noteSeekerPitchArbiter sur trait rapide Sol3 -> Fa#3 -> Fa3 (avec repliement -12 ST),
 * 4) Parité 1:1 FR/PT-BR, zéro terme interdit et zéro emoji décoratif (< 145 L utiles).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDefaultVocalPattern } from '../toadaProjectDefaults';
import type { VocalStepData } from '../../types/vocalPack.types';
import { applyScoreCopyToSiblings, rankSiblingScoreTargets } from '../scoreSiblingCopier';
import {
  buildSlowReferenceSegment,
  projectSlowTimeToOriginalSec,
  VOCAL_FOLLOW_REACTION_OFFSET_SEC,
} from '../../audio/slowReferenceStretchPlayer';
import { extractContinuousPitchCurve } from '../../audio/pitchExtractor';
import { arbitrateStepsFromSlowDubbing } from '../../audio/noteSeekerPitchArbiter';
import { translationsFr } from '../../i18n/translationsFr';
import { translationsBr } from '../../i18n/translationsBr';
import {
  buildScoreCopyTestFixtures,
  LOT11B_AUDIT_FILES,
  makeLot11bStep,
  synthNoteSegments,
  synthRichTone,
} from './lot11bTestFixtures';

test('1. scoreSiblingCopier : Mode A (paroles 2e couplet préservées) & Mode B (rythme propre), zéro mutation audio', () => {
  const { fullProj, tgtCoro, tgtVerse2, tgtModeB } = buildScoreCopyTestFixtures();
  const ranked = rankSiblingScoreTargets(fullProj, 'pat-src');
  assert.equal(ranked[0].isNaturalSibling, true);
  assert.equal(ranked[1].isNaturalSibling, true);
  assert.equal(ranked[2].isNaturalSibling, false);

  const modeARes = applyScoreCopyToSiblings(fullProj, 'pat-src', ['pat-coro', 'pat-v2'], 'copy_melody_rhythm');
  const outCoro = modeARes.updatedProject.patterns.find((p) => p.id === 'pat-coro')!;
  const outV2 = modeARes.updatedProject.patterns.find((p) => p.id === 'pat-v2')!;

  assert.equal(outCoro.recordingResult, tgtCoro.recordingResult);
  assert.equal(outCoro.rawAudioSamples, tgtCoro.rawAudioSamples);
  assert.equal(outCoro.variants, tgtCoro.variants);
  assert.equal(outCoro.t1OffsetSec, 0.22);
  assert.equal(outCoro.trimStartSec, 0.05);
  assert.equal(outCoro.trimEndSec, 0.95);
  assert.equal(outCoro.correctedAudioSamples, null);
  assert.equal(outCoro.mainSteps[0].isUncertain, false);
  assert.equal(outCoro.mainSteps[0].syllable, 'Ma-');
  assert.equal(outCoro.mainSteps[2].midiNumber, 60);

  assert.equal(outV2.recordingResult, tgtVerse2.recordingResult);
  assert.equal(outV2.rawAudioSamples, tgtVerse2.rawAudioSamples);
  assert.equal(outV2.correctedAudioSamples, null);
  assert.deepEqual(outV2.mainSteps.filter((s) => s.active && !s.isTie).map((s) => s.syllable?.trim()), ['O', 'sol', 'bri-', 'lha']);
  assert.deepEqual(outV2.mainSteps.filter((s) => s.active && !s.isTie).map((s) => s.midiNumber), [57, 60, 62, 64]);

  const modeBRes = applyScoreCopyToSiblings(fullProj, 'pat-src', ['pat-b'], 'guide_pitches_keep_rhythm');
  const outB = modeBRes.updatedProject.patterns.find((p) => p.id === 'pat-b')!;
  assert.equal(outB.recordingResult, tgtModeB.recordingResult);
  assert.equal(outB.rawAudioSamples, tgtModeB.rawAudioSamples);
  assert.deepEqual(outB.referenceMidiNotes, [57, 60, 62, 64]);
  assert.equal(outB.mainSteps[1].active, false, 'Mode B préserve strictement le placement rythmique propre');
  assert.deepEqual(outB.mainSteps.filter((s) => s.active).map((s) => s.midiNumber), [57, 60, 62, 64]);
});

test('2. slowReferenceStretchPlayer : conservation F0 < 15 cents sur La3=220Hz à 0.50x/0.65x & projection temporelle', () => {
  const sr = 44100;
  const pcm = synthRichTone(220, 1.0, sr);
  const pat = {
    ...createDefaultVocalPattern('puxador', '#1 Test WSOLA', 1),
    id: 'pat-wsola', hasAnacrusis: false, rawAudioSamples: pcm, trimStartSec: 0, trimEndSec: 1.0,
    pack: {
      schemaVersion: '1.0' as const,
      metadata: { bpm: 88, timeSignature: '4/4' as const, measuresCount: 1, beatResolutions: [4], referencePitch: 'C4', createdAt: '' },
      audio: { format: 'wav' as const, channels: 1, audioBase64: '', nudgeMs: 0, sampleRate: sr, durationSec: 1.0, trim: { startSec: 0, endSec: 1.0 } },
      alignment: { startOffsetSec: 0, nudgeMs: 0, anacrusis: { hasAnacrusis: false, beats: 0, durationSec: 0, startOffsetSec: 0, steps: [], preRollSteps: 0 } },
      grid: { steps: [], totalSteps: 0 }, pitchCurve: [],
    },
  };

  for (const speed of [0.5, 0.65] as const) {
    const seg = buildSlowReferenceSegment({ pattern: pat, projectBpm: 88, speedRatio: speed });
    assert.ok(seg !== null);
    const curve = extractContinuousPitchCurve(seg.stretchedPcm, { sampleRate: sr, hopSec: 0.01 });
    const voiced = curve.filter((pt) => pt.voiced !== false && pt.midiFloat > 0).map((pt) => pt.midiFloat).sort((a, b) => a - b);
    assert.ok(voiced.length >= 10, `Courbe F0 suffisamment peuplée à ${speed}x`);
    const medMidi = voiced[Math.floor(voiced.length / 2)];
    const centsErr = Math.abs((medMidi - 57) * 100);
    assert.ok(centsErr < 15, `Écart F0 à ${speed}x trop élevé : ${centsErr.toFixed(2)} cents`);
  }

  assert.ok(Math.abs(projectSlowTimeToOriginalSec(1.19, 0.40, 0.5, VOCAL_FOLLOW_REACTION_OFFSET_SEC) - 0.90) < 1e-6);
  assert.ok(Math.abs(projectSlowTimeToOriginalSec(1.0, 0.40, 0.5, 0.0) - 0.90) < 1e-6);
});

test('3. noteSeekerPitchArbiter : arbitrage trait rapide Sol3->Fa#3->Fa3 (y compris -12 ST) et immutabilité audio', () => {
  const sr = 44100;
  const origPcm = new Float32Array(44100);
  const pat = {
    ...createDefaultVocalPattern('puxador', '#1 Trait rapide', 1),
    id: 'pat-arb', hasAnacrusis: false,
    recordingResult: { pcm: origPcm, sampleRate: sr, t1OffsetSec: 0.15, recordedBpm: 100 },
    rawAudioSamples: origPcm,
  };
  const steps: VocalStepData[] = [
    makeLot11bStep(0, { active: true, midiNumber: 55, note: 'G3', syllable: 'ma-', audioStartSec: 0.0, audioEndSec: 0.25, velocity: 100 }),
    makeLot11bStep(1, { active: true, midiNumber: 55, note: 'G3', syllable: 'ra-', audioStartSec: 0.25, audioEndSec: 0.50, velocity: 100, isUncertain: true, alternativeNote: 'F#3', doubtReason: 'between_notes', originalVoiceMidi: 54.1 }),
    makeLot11bStep(2, { active: true, midiNumber: 53, note: 'F3', syllable: 'ca', audioStartSec: 0.50, audioEndSec: 0.75, velocity: 100 }),
  ];

  const r = VOCAL_FOLLOW_REACTION_OFFSET_SEC;
  const slowOctaveDownPcm = synthNoteSegments([
    { midi: 43, startSec: r + 0.0, endSec: r + 0.5 },
    { midi: 42, startSec: r + 0.5, endSec: r + 1.0 },
    { midi: 41, startSec: r + 1.0, endSec: r + 1.5 },
  ], 2.0, sr);

  const res = arbitrateStepsFromSlowDubbing({
    steps, slowPcm: slowOctaveDownPcm, sampleRate: sr,
    windowStartSec: 0, windowEndSec: 0.80, speedRatio: 0.5, reactionOffsetSec: r,
    tGridStart: 0, beatDurationSec: 0.6, filterMode: 'uncertain_only', alignOctaveToOriginal: true,
  });

  assert.equal(res.arbitratedBricks.length, 1);
  assert.equal(res.arbitratedBricks[0].foldedOctaveShift, 12);
  assert.equal(res.updatedSteps[1].midiNumber, 54);
  assert.equal(res.updatedSteps[1].note, 'F#3');
  assert.equal(res.updatedSteps[1].isUncertain, false);
  assert.equal(res.updatedSteps[1].alternativeNote, undefined);
  assert.equal(res.updatedSteps[0].midiNumber, 55);
  assert.equal(res.updatedSteps[2].midiNumber, 53);
  assert.equal(pat.recordingResult.pcm, origPcm);
  assert.equal(pat.rawAudioSamples, origPcm);
});

test('4. Parité 1:1 FR / PT-BR, zéro terme interdit et zéro emoji décoratif Lot 11b', () => {
  assert.deepEqual(Object.keys(translationsFr).sort(), Object.keys(translationsBr).sort());

  const forbiddenRe = /\bIA\b|\bAI\b|Intelligence\s+Artificielle|Intelig[êé]ncia\s+Artificial|Machine\s+Learning|\b\x42ateria\b/i;
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

  for (const rel of LOT11B_AUDIT_FILES) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.equal(forbiddenRe.test(content), false, `Terme interdit dans ${rel}`);
    assert.equal(emojiRe.test(content), false, `Emoji Unicode décoratif interdit dans ${rel}`);
  }
});
