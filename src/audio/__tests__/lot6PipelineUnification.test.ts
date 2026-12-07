/**
 * lot6PipelineUnification.test.ts
 * Suite de validation de bout en bout du Lot 6 (Unification des 4 flux & Livret 4 sur Worker v3.0) :
 * 1. Cohérence inter-flux 100 % identique (Cabine / Slicer multi / Slicer mono-tranche / Ré-extraction / Worker)
 * 2. `applyDetectedScaleToProject` sur bloc thétique `!hasAnacrusis` en `3/4` + préservation `referenceMidiNotes`
 * 3. Non-régression aval : Melodyne TD-PSOLA (consonne 1:1 + groove) & `buildLightweightToadaScorePack` (zéro `undefined`).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ToadaProject, VocalPatternItem } from '../../types/toadaProject.types';
import { createDefaultToadaProject, createDefaultVocalPattern } from '../../types/toadaProject.types';
import type { PitchCurvePoint, VocalStepData } from '../../types/vocalPack.types';
import { midiToFrequency } from '../../utils/noteUtils';
import { extractTimeAnchors } from '../../utils/timeAnchorParser';
import { extractPatternMelodicData } from '../melodicExtractionHelper';
import { resetLivret1MelodicData } from '../livretResetHelper';
import { extractPatternFromMaster } from '../../utils/masterTakeExtractor';
import { runVocalDspTask } from '../../workers/vocalDspTaskRunner';
import { applyDetectedScaleToProject } from '../projectScaleAnalyzer';
import { correctAudioPitchWithMelodyne } from '../melodynePitchCorrector';
import { buildLightweightToadaScorePack } from '../../services/lightToadaPackPublisher';
import {
  NATURAL_TEST_SR as SR,
  createSeededRng,
  makeBenchmarkStep,
  synthHumanVowel,
  synthUnvoicedFricative,
  withEmptyLocalStorage,
} from './naturalVoiceFixtures';

function synthTheticChamaReiTake(bpm: number, grooveSec: number): {
  rawPCM: Float32Array;
  timeAnchors: ReturnType<typeof extractTimeAnchors>['timeAnchors'];
  cleanText: string;
} {
  const beatDur = 60 / bpm;
  const totalSec = 0.15 + 5 * beatDur + 0.25;
  const rawPCM = new Float32Array(Math.ceil(totalSec * SR));
  const rng = createSeededRng(601);
  const parsed = extractTimeAnchors('[1]cha-ma [2]re-i', 4, true);

  const b1 = 0.15 + grooveSec;
  const b2 = 0.15 + beatDur + grooveSec;
  // Syllabe 1 : "cha" (ch- 75 ms sourde + voyelle A3 = 57 avec vibrato +-0.75 ST)
  synthUnvoicedFricative(rawPCM, b1, b1 + 0.075, 2900, 6200, 0.16, rng);
  synthHumanVowel(rawPCM, {
    startSec: b1 + 0.075, endSec: b1 + 0.28, f0Hz: midiToFrequency(57), amp: 0.24, vibratoHz: 5.5, vibratoDepthSt: 0.75,
  });
  // Syllabe 2 : "ma " (C4 = 60)
  synthHumanVowel(rawPCM, {
    startSec: b1 + 0.34, endSec: b1 + 0.56, f0Hz: midiToFrequency(60), amp: 0.23, vibratoHz: 5.4, vibratoDepthSt: 0.65,
  });
  // Syllabe 3 : "re" (D4 = 62)
  synthHumanVowel(rawPCM, {
    startSec: b2, endSec: b2 + 0.22, f0Hz: midiToFrequency(62), amp: 0.23, vibratoHz: 5.2, vibratoDepthSt: 0.60,
  });
  // Syllabe 4 : "i " (E4 = 64)
  synthHumanVowel(rawPCM, {
    startSec: b2 + 0.32, endSec: b2 + 0.56, f0Hz: midiToFrequency(64), amp: 0.22, vibratoHz: 5.3, vibratoDepthSt: 0.65,
  });

  return { rawPCM, timeAnchors: parsed.timeAnchors, cleanText: parsed.cleanText };
}

function summarizeActiveBricks(steps: VocalStepData[]): Array<{ idx: number; midi: number | null; syl: string }> {
  return steps
    .filter((s) => s.active && !s.isTie && s.note !== '───')
    .map((s) => ({ idx: s.stepIndex, midi: s.midiNumber, syl: (s.syllable || '').trim() }));
}

function assertNoUndefinedDeep(val: unknown, path = 'root'): void {
  assert.notEqual(val, undefined, `Valeur undefined détectée à ${path}`);
  if (Array.isArray(val)) {
    val.forEach((item, idx) => assertNoUndefinedDeep(item, `${path}[${idx}]`));
    return;
  }
  if (val && typeof val === 'object') {
    for (const [k, v] of Object.entries(val)) {
      assertNoUndefinedDeep(v, `${path}.${k}`);
    }
  }
}

describe('Lot 6 — Unification Complète des 4 Flux & Livret 4 sur Worker v3.0', () => {
  it('1. Cohérence inter-flux 100 % identique (Cabine, Slicer mono-tranche, Ré-extraire, Worker EXTRACT & REANALYZE)', () => {
    const bpm = 88;
    const beatDur = 60 / bpm;
    const { rawPCM, timeAnchors, cleanText } = synthTheticChamaReiTake(bpm, 0.035);

    const outCabine = withEmptyLocalStorage(() =>
      extractPatternMelodicData({
        rawPCM, sampleRate: SR, bpm, timeSignature: '4/4', measuresCount: 1, beatsPerMeasure: 4,
        beatResolutions: [4, 4, 4, 4], hasAnacrusis: false, trimStartSec: 0, trimEndSec: rawPCM.length / SR,
        t1OffsetSec: 0.15, referencePitch: 'A3', assignedLyricsText: cleanText, timeAnchors,
      })
    );

    const outSlicerSingle = withEmptyLocalStorage(() =>
      extractPatternFromMaster({
        rawAudio: rawPCM, sampleRate: SR, trimInSec: 0, trimOutSec: rawPCM.length / SR,
        beatPegs: [0.15, 0.15 + beatDur], warpPct: 0, phraseBpm: bpm, role: 'puxador',
        patternName: 'chama', measuresCount: 1, hasAnacrusis: false, beatsPerMeasure: 4,
        beatResolutions: [4, 4, 4, 4], referencePitch: 'A3', timeSignature: '4/4',
        lyricsText: cleanText, timeAnchors,
      })
    );

    const fakePat = {
      id: 'pat_chama', name: 'chama', role: 'puxador', measuresCount: 1, hasAnacrusis: false,
      bpm, referencePitch: 'A3', trimStartSec: 0, trimEndSec: rawPCM.length / SR, t1OffsetSec: 0.15,
      assignedLyricsText: cleanText, timeAnchors, lowCutEnabled: true, enableTonePolish: true,
      recordingResult: { pcm: rawPCM, sampleRate: SR, recordedBpm: bpm, t1OffsetSec: 0.15 },
      activeVariantKey: 'spd100_pit0', variants: {},
    } as unknown as VocalPatternItem;

    const outReset = withEmptyLocalStorage(() =>
      resetLivret1MelodicData({
        rawAudio: outCabine.cleanPCM, sampleRate: SR, totalDurationSec: outCabine.totalDurationSec,
        activePattern: fakePat, initialPack: outCabine.pack, beatsPerMeasure: 4, measuresCount: 1,
        hasAnacrusis: false, t1OffsetSec: 0.15, smoothingLevel: 0, tonic: 'A', scaleType: 'chromatic',
      })
    );

    const outWorkerExtract = withEmptyLocalStorage(() =>
      runVocalDspTask('EXTRACT_MELODIC_DATA', {
        rawPCM: new Float32Array(rawPCM), sampleRate: SR, bpm, timeSignature: '4/4', measuresCount: 1,
        beatsPerMeasure: 4, beatResolutions: [4, 4, 4, 4], hasAnacrusis: false, trimStartSec: 0,
        trimEndSec: rawPCM.length / SR, t1OffsetSec: 0.15, referencePitch: 'A3',
        assignedLyricsText: cleanText, timeAnchors,
      })
    );

    const blankedSteps = outCabine.allSteps.map((s) => ({ ...s, midiNumber: s.active ? 60 : s.midiNumber }));
    const outWorkerReanalyze = withEmptyLocalStorage(() =>
      runVocalDspTask('REANALYZE_ALIGNED_SYLLABLES', {
        items: [{
          id: 'pat_chama', steps: blankedSteps, extractCurveFromPcm: true, pcm: outCabine.cleanPCM,
          rawRecordingPcm: rawPCM, recordingSampleRate: SR, recordingT1OffsetSec: 0.15,
          trimStartSec: 0, trimEndSec: rawPCM.length / SR, sampleRate: SR,
          totalDurationSec: outCabine.totalDurationSec, bpm, beatsPerMeasure: 4, measuresCount: 1,
          hasAnacrusis: false, subdivPerBeat: 4, gridStartSec: 0.15, stepDurationSec: beatDur / 4,
          beatDurationSec: beatDur, tonic: 'A', scaleType: 'chromatic', timeAnchors,
          t1Sec: 0.15, estimateGrooveInWorker: true,
        }],
      })
    );

    const refBricks = summarizeActiveBricks(outCabine.mainSteps);
    const refSyllableAttacks = refBricks.filter((b) => b.syl && b.syl !== '_');
    assert.deepEqual(refSyllableAttacks.map((b) => b.midi), [57, 60, 62, 64], 'Notes exactes [A3, C4, D4, E4]');
    assert.deepEqual(refSyllableAttacks.map((b) => b.syl), ['cha-', 'ma', 're-', 'i'], 'Syllabes exactes');
    assert.deepEqual(summarizeActiveBricks(outSlicerSingle.mainSteps), refBricks, 'Slicer mono-tranche identique à Cabine');
    assert.deepEqual(summarizeActiveBricks(outReset.mainSteps), refBricks, 'Ré-extraire identique à Cabine');
    assert.deepEqual(summarizeActiveBricks(outWorkerExtract.mainSteps), refBricks, 'Worker EXTRACT identique à Cabine');
    assert.deepEqual(summarizeActiveBricks(outWorkerReanalyze.items[0].steps), refBricks, 'Worker REANALYZE identique à Cabine');

    assert.ok((outCabine.grooveOffsetSec ?? 0) > 0.015, `Groove laid-back détecté (${outCabine.grooveOffsetSec})`);
    let maxPcmDiff = 0;
    for (let i = 0; i < outCabine.cleanPCM.length; i++) {
      maxPcmDiff = Math.max(maxPcmDiff, Math.abs(outCabine.cleanPCM[i] - outSlicerSingle.cleanPCM[i]));
    }
    assert.equal(maxPcmDiff, 0, 'cleanPCM rigoureusement identique et non décalé entre flux');
  });

  it('2. applyDetectedScaleToProject sur bloc !hasAnacrusis en 3/4 + préservation referenceMidiNotes', () => {
    const bpm = 90;
    const beatDur = 60 / bpm;
    const project: ToadaProject = createDefaultToadaProject();
    project.timeSignature = '3/4';
    project.bpm = bpm;
    const pat1 = createDefaultVocalPattern('puxador', 'Thétique 3/4', 1, bpm, 'A3');
    pat1.hasAnacrusis = false;
    pat1.t1OffsetSec = 0.15;
    pat1.anacrusisSteps = [];
    pat1.mainSteps = Array.from({ length: 16 }, (_, idx) => {
      if (idx === 0) return makeBenchmarkStep(idx, true, 'cha', 57, 'A3');
      if (idx === 4) return makeBenchmarkStep(idx, true, 'ma ', 60, 'C4');
      if (idx === 8) return makeBenchmarkStep(idx, true, 're ', 64, 'E4');
      return makeBenchmarkStep(idx, false);
    });
    pat1.rawPitchCurve = [
      ...Array.from({ length: 12 }, (_, k) => ({ timeSec: 0.18 + k * 0.02, audioTimeSec: 0.18 + k * 0.02, midiFloat: 57.05, midi: 57, voiced: true, confidence: 0.95 })),
      ...Array.from({ length: 12 }, (_, k) => ({ timeSec: 0.18 + beatDur + k * 0.02, audioTimeSec: 0.18 + beatDur + k * 0.02, midiFloat: 60.02, midi: 60, voiced: true, confidence: 0.95 })),
      ...Array.from({ length: 12 }, (_, k) => ({ timeSec: 0.18 + 2 * beatDur + k * 0.02, audioTimeSec: 0.18 + 2 * beatDur + k * 0.02, midiFloat: 63.98, midi: 64, voiced: true, confidence: 0.95 })),
    ];

    const pat2 = createDefaultVocalPattern('coro', 'Cherche-Notes', 1, bpm, 'A3');
    pat2.hasAnacrusis = false;
    pat2.t1OffsetSec = 0.15;
    pat2.referenceMidiNotes = [57, 60, 64];
    pat2.anacrusisSteps = [];
    pat2.mainSteps = pat1.mainSteps.map((s) => ({ ...s, midiNumber: s.active ? 55 : 0 }));
    pat2.rawPitchCurve = pat1.rawPitchCurve;

    project.patterns = [pat1, pat2];
    const scaled = withEmptyLocalStorage(() => applyDetectedScaleToProject(project, 'A', 'natural_minor', 'A3', 'fr'));

    assert.equal(scaled.patterns[0].mainSteps[0].midiNumber, 57, 'Temps 1 du bloc thétique 3/4 reste A3 (57)');
    assert.equal(scaled.patterns[0].mainSteps[4].midiNumber, 60, 'Temps 2 du bloc thétique 3/4 reste C4 (60)');
    assert.equal(scaled.patterns[0].mainSteps[8].midiNumber, 64, 'Temps 3 du bloc thétique 3/4 reste E4 (64)');
    assert.deepEqual(scaled.patterns[1].referenceMidiNotes, [57, 60, 64], 'referenceMidiNotes conservées');
    assert.equal(scaled.patterns[1].mainSteps[0].midiNumber, 57);
    assert.equal(scaled.patterns[1].mainSteps[4].midiNumber, 60);
    assert.equal(scaled.patterns[1].mainSteps[8].midiNumber, 64);
  });

  it('3. Contrats aval : Melodyne TD-PSOLA (consonne 1:1 + groove +40 ms) & lightToadaPackPublisher (0 undefined)', () => {
    const bpm = 88;
    const totalSec = 1.6;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    const rng = createSeededRng(602);
    const consStart = 0.19;
    const vowelStart = 0.27;
    const vowelEnd = 0.85;
    synthUnvoicedFricative(pcm, consStart, vowelStart, 3000, 6500, 0.16, rng);
    synthHumanVowel(pcm, { startSec: vowelStart, endSec: vowelEnd, f0Hz: midiToFrequency(57.45), amp: 0.24 });

    const curve: PitchCurvePoint[] = Array.from({ length: Math.floor(totalSec / 0.005) }, (_, idx) => {
      const aT = idx * 0.005;
      const gT = aT - 0.04;
      if (aT >= consStart && aT < vowelStart) {
        return { timeSec: gT, audioTimeSec: aT, midiFloat: 0, midi: null, voiced: false, vocalState: 'unvoiced_consonant', confidence: 0, rms: 0.08, zcr: 0.42, hfDominant: true };
      }
      if (aT >= vowelStart && aT <= vowelEnd) {
        return { timeSec: gT, audioTimeSec: aT, midiFloat: 57.45, midi: 57.45, voiced: true, vocalState: 'voiced_vowel', confidence: 0.96, rms: 0.18, zcr: 0.06, hfDominant: false };
      }
      return { timeSec: gT, audioTimeSec: aT, midiFloat: 0, midi: null, voiced: false, vocalState: 'silence', confidence: 0, rms: 0.001, zcr: 0.02, hfDominant: false };
    });

    const step = makeBenchmarkStep(0, true, 'cha ', 57, 'A3');
    step.audioStartSec = vowelStart;
    step.audioEndSec = vowelEnd;
    step.physicalOnsetSec = consStart;
    step.pCenterSec = vowelStart;
    step.consonantHeadRatio = 0.25;
    step.waveEnvelopeBins = Array.from({ length: 24 }, () => 0.5);
    step.melodynePullPct = 100;

    const corrected = correctAudioPitchWithMelodyne(pcm, SR, totalSec, curve, [step], [], 0.15, 1.0);
    const c0 = Math.floor(consStart * SR);
    const c1 = Math.floor((consStart + 0.05) * SR);
    let maxConsDiff = 0;
    for (let i = c0; i < c1; i++) maxConsDiff = Math.max(maxConsDiff, Math.abs(corrected[i] - pcm[i]));
    assert.ok(maxConsDiff < 1e-5, `Consonne ch- préservée 1:1 sous TD-PSOLA (maxDiff=${maxConsDiff})`);

    const proj = createDefaultToadaProject();
    proj.timeSignature = '4/4';
    proj.bpm = bpm;
    const pat = createDefaultVocalPattern('puxador', 'Pack V3', 1, bpm, 'A3');
    pat.grooveOffsetSec = 0.04;
    pat.alphaRubato = 1.0;
    pat.analysisFingerprint = '1000:150:0:1000:36-84:4400';
    pat.mainSteps = [step];
    proj.patterns = [pat];
    proj.slots = [{ slotId: 'slot_1', puxadorPatternId: pat.id, coroPatternId: null }];
    const pack = buildLightweightToadaScorePack(proj, { toadaId: 'toada_test_v3', documentId: 'doc_1', groupId: 'maracatu_test' });
    assertNoUndefinedDeep(pack);
    const serializedStep = pack.patterns[0].mainSteps[0];
    assert.equal('waveEnvelopeBins' in serializedStep, false);
    assert.equal('physicalOnsetSec' in serializedStep, false);
    assert.equal('pCenterSec' in serializedStep, false);
  });
});
