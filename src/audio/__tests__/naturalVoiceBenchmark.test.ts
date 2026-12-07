/**
 * naturalVoiceBenchmark.test.ts
 * Banc de Vérité « Voix Humaine Naturelle » (Lot 0 — Baseline avant DSP v3.0).
 * Mesure objectivement et affiche les erreurs de hauteur, de P-Center, de segmentation syllabique
 * et d'élision sur 8 cas réels de voix humaine non-virtuose sans bloquer la suite de tests.
 */
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { midiToFrequency } from '../../utils/noteUtils';
import { extractContinuousPitchCurve } from '../pitchExtractor';
import { isVoicedPitchPoint } from '../pitchCurveCleaner';
import { reanalyzeNotesOnAlignedSyllables } from '../syllableGuidedPitchReanalyzer';
import { extractPatternMelodicData } from '../melodicExtractionHelper';
import { autoSnapT1ToVocalOnset } from '../vocalOnsetDetector';
import { extractTimeAnchors } from '../../utils/timeAnchorParser';
import { mergeSyllablesToImpulseCount } from '../../utils/syllableImpulseMerger';
import {
  NATURAL_TEST_SR as SR,
  type BenchmarkEntry,
  createSeededRng,
  buildConsonantLeadBenchmarkSignals,
  extractAnchoredSingleSyllableTake,
  runIsoPitchVovoBenchmarkCase,
  synthHumanVowel,
  synthUnvoicedFricative,
  makeBenchmarkStep,
  medianOf,
  withEmptyLocalStorage,
} from './naturalVoiceFixtures';
import { measureWindowRmsPcm, runNoiteInteiraSynalephaCase } from './naturalVoiceLot5Helpers';

const baselineRows: BenchmarkEntry[] = [];

describe('Banc de Vérité Voix Humaine Naturelle (Baseline avant DSP v3.0)', () => {
  it('1. Vibrato naturel large (±0.80 ST à 5.5 Hz centré sur A3 = MIDI 57)', () => {
    const totalSec = 1.2;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    synthHumanVowel(pcm, {
      startSec: 0.15,
      endSec: 0.95,
      f0Hz: midiToFrequency(57),
      vibratoHz: 5.5,
      vibratoDepthSt: 0.80,
    });

    const curve = withEmptyLocalStorage(() => extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec }));
    const steps = [
      makeBenchmarkStep(0, true, 'La', 57, 'A3', 0.20),
      makeBenchmarkStep(1, true, '', 57, '───', 0.20),
      makeBenchmarkStep(2, true, '', 57, '───', 0.20),
      makeBenchmarkStep(3, true, '', 57, '───', 0.20),
    ];
    const out = withEmptyLocalStorage(() =>
      reanalyzeNotesOnAlignedSyllables({ steps, pitchCurve: curve, gridStartSec: 0.15, stepDurationSec: 0.20, beatDurationSec: 0.80, pcm, sampleRate: SR })
    );

    const estVoice = out[0].originalVoiceMidi ?? (out[0].midiNumber ?? 0);
    const errCents = Math.round((estVoice - 57) * 100);
    const errSt = (out[0].midiNumber ?? 0) - 57;
    assert.equal(out[0].note, 'A3', 'Lot 4 verrouillé : vibrato ±0.80 ST @ 5.5 Hz doit rendre A3');
    assert.equal(out[0].midiNumber, 57, 'Lot 4 verrouillé : vibrato ±0.80 ST @ 5.5 Hz doit rendre MIDI 57');
    assert.ok(Math.abs(estVoice - 57.0) <= 0.10, `Lot 4 verrouillé : |orig - 57.0| <= 0.10 ST, reçu ${estVoice}`);
    assert.equal(out[0].isUncertain, false, 'Lot 4 verrouillé : vibrato centré ne doit plus lever de faux doute');
    baselineRows.push({
      cas: '1. Vibrato ±0.80 ST @ 5.5 Hz',
      cible: 'A3 (57), 0 cts, doute=non',
      mesureActuelle: `note=${out[0].note} (${out[0].midiNumber}), orig=${estVoice.toFixed(2)} (${errCents >= 0 ? '+' : ''}${errCents} cts), doute=${Boolean(out[0].isUncertain)}`,
      verdictBaseline: errSt === 0 && !out[0].isUncertain ? 'OK' : `ÉCART ${errSt >= 0 ? '+' : ''}${errSt} ST`,
    });
  });

  it('2. Scoop d’attaque montant (-2.5 ST vers E4 = 64 sur 75 ms dans syllabe de 140 ms)', () => {
    const totalSec = 0.8;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    synthHumanVowel(pcm, {
      startSec: 0.15,
      endSec: 0.29,
      f0Hz: midiToFrequency(64),
      scoopFromSt: -2.5,
      scoopDurSec: 0.075,
      fadeInSec: 0.008,
      fadeOutSec: 0.010,
    });

    const curve = withEmptyLocalStorage(() => extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec }));
    const steps = [makeBenchmarkStep(0, true, 'Tra', 60, 'C4', 0.14)];
    const out = withEmptyLocalStorage(() =>
      reanalyzeNotesOnAlignedSyllables({ steps, pitchCurve: curve, gridStartSec: 0.15, stepDurationSec: 0.14, beatDurationSec: 0.56, pcm, sampleRate: SR })
    );

    const estVoice = out[0].originalVoiceMidi ?? (out[0].midiNumber ?? 0);
    const errCents = Math.round((estVoice - 64) * 100);
    const errSt = (out[0].midiNumber ?? 0) - 64;
    assert.equal(out[0].note, 'E4', 'Lot 4 verrouillé : scoop 75 ms / 140 ms doit rendre E4');
    assert.equal(out[0].midiNumber, 64, 'Lot 4 verrouillé : scoop 75 ms / 140 ms doit rendre MIDI 64');
    assert.ok(Math.abs(estVoice - 64.0) <= 0.12, `Lot 4 verrouillé : |orig - 64.0| <= 0.12 ST, reçu ${estVoice}`);
    assert.equal(out[0].isUncertain, false, 'Lot 4 verrouillé : scoop atteignant E4 doit avoir isUncertain === false');
    baselineRows.push({
      cas: '2. Scoop montant 75 ms / 140 ms',
      cible: 'E4 (64), 0 cts, doute=non',
      mesureActuelle: `note=${out[0].note} (${out[0].midiNumber}), orig=${estVoice.toFixed(2)} (${errCents >= 0 ? '+' : ''}${errCents} cts), doute=${Boolean(out[0].isUncertain)}`,
      verdictBaseline: errSt === 0 ? 'OK' : `ÉCART ${errSt >= 0 ? '+' : ''}${errSt} ST`,
    });
  });

  it('3. Voyelle nasale « ão » / micro téléphone (H1 à -36 dB, H2..H7 présentes sur A3 = 57)', () => {
    const totalSec = 1.0;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    const h1Linear = Math.pow(10, -36 / 20);
    synthHumanVowel(pcm, {
      startSec: 0.15,
      endSec: 0.85,
      f0Hz: midiToFrequency(57),
      harmonics: [h1Linear, 0.92, 0.45, 0.68, 0.52, 0.35, 0.20],
    });

    const curve = withEmptyLocalStorage(() => extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec }));
    const voiced = curve.filter((p) => isVoicedPitchPoint(p) && p.timeSec >= 0.20 && p.timeSec <= 0.80);
    const medMidi = medianOf(voiced.map((p) => p.midiFloat));
    const octaveUpPct = voiced.length ? Math.round((voiced.filter((p) => Math.round(p.midiFloat) >= 68).length / voiced.length) * 100) : 0;
    const errCents = Number.isFinite(medMidi) ? Math.round((medMidi - 57) * 100) : 9999;

    assert.ok(voiced.length >= 80, `Attendu >= 80 trames voisées sur « ão », obtenu ${voiced.length}`);
    assert.ok(Math.abs(medMidi - 57.0) <= 0.15, `Lot 1 verrouillé : médiane « ão » attendue 57.00 ± 0.15 ST, reçu ${medMidi.toFixed(3)}`);
    assert.equal(octaveUpPct, 0, `Lot 1 verrouillé : 0 % de saut +12 ST sur « ão » (H1 -36 dB), reçu ${octaveUpPct} %`);
    baselineRows.push({
      cas: '3. Nasale « ão » (H1 -36 dB)',
      cible: 'A3 (57.00), 0 % saut +12 ST',
      mesureActuelle: `médiane=${Number.isFinite(medMidi) ? medMidi.toFixed(2) : 'NaN'} (${errCents >= 0 ? '+' : ''}${errCents} cts), saut+12=${octaveUpPct}%`,
      verdictBaseline: Math.abs(errCents) <= 15 && octaveUpPct === 0 ? 'OK' : 'DÉCROCHAGE +12 ST / H1',
    });
  });

  it('4. Extrêmes de tessiture sans profil Ambitus (C5=72, D5=74 et F2=41)', () => {
    const measureSolo = (targetMidi: number, f0Harmonics?: number[]) => {
      const totalSec = 0.9;
      const pcm = new Float32Array(Math.ceil(totalSec * SR));
      synthHumanVowel(pcm, { startSec: 0.15, endSec: 0.75, f0Hz: midiToFrequency(targetMidi), harmonics: f0Harmonics });
      const curve = withEmptyLocalStorage(() => extractContinuousPitchCurve(pcm, { sampleRate: SR, totalDurationSec: totalSec }));
      const voiced = curve.filter((p) => isVoicedPitchPoint(p) && p.timeSec >= 0.20 && p.timeSec <= 0.70);
      const med = medianOf(voiced.map((p) => p.midiFloat));
      const centsErr = Number.isFinite(med) ? Math.round((med - targetMidi) * 100) : 9999;
      const stErr = Number.isFinite(med) ? Math.round(med) - targetMidi : 99;
      return { stErr, centsErr, med };
    };

    const resC5 = measureSolo(72);
    const resD5 = measureSolo(74);
    const resF2 = measureSolo(41, [0.55, 0.85, 0.65, 0.45, 0.30]);
    assert.equal(resC5.stErr, 0, `Lot 1 verrouillé : C5 (72) attendu 0 ST, reçu ${resC5.stErr} ST`);
    assert.equal(resD5.stErr, 0, `Lot 1 verrouillé : D5 (74) attendu 0 ST, reçu ${resD5.stErr} ST`);
    assert.equal(resF2.stErr, 0, `Lot 1 verrouillé : F2 (41) attendu 0 ST, reçu ${resF2.stErr} ST`);
    assert.ok(Math.abs(resC5.centsErr) < 15, `C5 attendu < 15 cts, reçu ${resC5.centsErr} cts`);
    assert.ok(Math.abs(resD5.centsErr) < 15, `D5 attendu < 15 cts, reçu ${resD5.centsErr} cts`);
    assert.ok(Math.abs(resF2.centsErr) < 15, `F2 attendu < 15 cts, reçu ${resF2.centsErr} cts`);
    baselineRows.push({
      cas: '4. Tessiture libre (C5, D5, F2)',
      cible: '0 ST (<15 cts) sur C5, D5, F2',
      mesureActuelle: `errC5=${resC5.stErr} ST (${resC5.centsErr} cts), errD5=${resD5.stErr} ST (${resD5.centsErr} cts), errF2=${resF2.stErr} ST (${resF2.centsErr} cts)`,
      verdictBaseline: resC5.stErr === 0 && resD5.stErr === 0 && resF2.stErr === 0 ? 'OK' : 'REPLI / BORNE AMBITUS',
    });
  });

  it('5. Consonnes longues d’attaque (ch- sourde 100 ms & v- voisée 70 ms) vs P-Center vocalique', () => {
    const { pcmCh, pcmV } = buildConsonantLeadBenchmarkSignals();
    const snapCh = autoSnapT1ToVocalOnset({
      pcm: pcmCh, sampleRate: SR, bpm: 100, hasAnacrusis: false, beatsPerMeasure: 4, expectedT1Sec: 0.35,
    });
    const errSnapChMs = Math.round((snapCh - 0.40) * 1000);

    const extCh = extractAnchoredSingleSyllableTake(pcmCh, 'cha', snapCh);
    const brickCh = extCh.mainSteps.find((s) => s.active && s.note !== '───');
    const extV = extractAnchoredSingleSyllableTake(pcmV, 'va', 0.37);
    const brickV = extV.mainSteps.find((s) => s.active && s.note !== '───');

    const audioStartErrMs = brickV?.audioStartSec !== undefined ? Math.round((brickV.audioStartSec - extV.canonicalT1Sec) * 1000) : 999;
    const chRatio = brickCh?.consonantHeadRatio ?? 0;

    assert.ok(Math.abs(errSnapChMs) <= 12, `Lot 2 verrouillé : snap(ch-) attendu ±12 ms, reçu ${errSnapChMs} ms`);
    assert.ok(Math.abs(audioStartErrMs) <= 15, `Lot 2 verrouillé : audioStart(v-) attendu ±15 ms, reçu ${audioStartErrMs} ms`);
    assert.ok(chRatio >= 0.18 && chRatio <= 0.28, `Lot 2 verrouillé : consonantHeadRatio(ch-) attendu [0.18..0.28], reçu ${chRatio}`);
    assert.equal(brickCh?.waveEnvelopeBins?.length, 24);
    assert.equal(brickV?.midiNumber, 64);
    assert.ok(((brickV?.pCenterSec ?? 0) - (brickV?.physicalOnsetSec ?? 0)) >= 0.045, 'Tête voisée v- tracée avant P-Center');
    baselineRows.push({
      cas: '5. Consonnes (ch- 100 ms, v- 70 ms)',
      cible: 'P-Center ±12 ms, ratio ch ~0.22',
      mesureActuelle: `snap(ch)=${errSnapChMs >= 0 ? '+' : ''}${errSnapChMs} ms, audioStart(v)=${audioStartErrMs >= 0 ? '+' : ''}${audioStartErrMs} ms, ratio(ch)=${chRatio.toFixed(2)}`,
      verdictBaseline: Math.abs(errSnapChMs) <= 12 && Math.abs(audioStartErrMs) <= 15 && chRatio >= 0.18 && chRatio <= 0.28 ? 'OK' : 'CALÉ SUR CONSONNE',
    });
  });

  it('6. Syllabes répétées iso-hauteur (Vo-vó à G3 = 55, /v/ doux & laid-back +40 ms) avec et sans ancres', () => {
    const nominal = runIsoPitchVovoBenchmarkCase(0);
    const laidBack = runIsoPitchVovoBenchmarkCase(0.040);

    const bricksAnch = nominal.withAnchors.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    const bricksFree = nominal.freeRun.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    const bricksAnchLB = laidBack.withAnchors.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    const bricksFreeLB = laidBack.freeRun.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');

    assert.equal(bricksAnch.length, 2, 'Lot 3 verrouillé : Vo-vó nominal ancré doit produire 2 briques');
    assert.deepEqual(bricksAnch.map((b) => b.syllable?.trim()), ['Vo', 'vó']);
    assert.deepEqual(bricksAnch.map((b) => b.midiNumber), [55, 55]);
    assert.equal(bricksFree.length, 2, 'Lot 3 verrouillé : Vo-vó nominal libre doit produire 2 briques');
    assert.deepEqual(bricksFree.map((b) => b.midiNumber), [55, 55]);

    assert.equal(bricksAnchLB.length, 2, 'Lot 3 verrouillé : Vo-vó laid-back +40 ms ancré doit produire 2 briques');
    assert.deepEqual(bricksAnchLB.map((b) => b.syllable?.trim()), ['Vo', 'vó']);
    assert.deepEqual(bricksAnchLB.map((b) => b.midiNumber), [55, 55]);
    assert.equal(bricksFreeLB.length, 2, 'Lot 3 verrouillé : Vo-vó laid-back +40 ms libre doit produire 2 briques');
    assert.deepEqual(bricksFreeLB.map((b) => b.midiNumber), [55, 55]);

    baselineRows.push({
      cas: '6. Iso-hauteur « Vo-vó » (G3)',
      cible: '2 briques (ancré & libre, +40 ms)',
      mesureActuelle: `nom=${bricksAnch.length}/${bricksFree.length}, +40ms=${bricksAnchLB.length}[${bricksAnchLB.map((b) => b.syllable?.trim()).join('|')}]/${bricksFreeLB.length}`,
      verdictBaseline: bricksAnch.length === 2 && bricksFree.length === 2 && bricksAnchLB.length === 2 && bricksFreeLB.length === 2 ? 'OK' : 'FUSION / SOUS-SEGMENTÉ',
    });
  });

  it('7. Chant laid-back (+40 ms au fond du temps sur 4 temps A3-C4-E4-A3)', () => {
    const bpm = 96;
    const beatDur = 60 / bpm;
    const nomT1 = 0.15;
    const totalSec = nomT1 + 4 * beatDur + 0.35;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    const targetMidis = [57, 60, 64, 57];
    const laidBackSec = 0.040;

    targetMidis.forEach((m, idx) => {
      const start = nomT1 + idx * beatDur + laidBackSec;
      synthHumanVowel(pcm, { startSec: start, endSec: start + 0.40, f0Hz: midiToFrequency(m), amp: 0.23 });
    });

    const { timeAnchors, cleanText } = extractTimeAnchors('*[1]la [2]le [3]li [4]lo*', 4, true);
    const ext = withEmptyLocalStorage(() =>
      extractPatternMelodicData({
        rawPCM: pcm, sampleRate: SR, bpm, timeSignature: '4/4', measuresCount: 1, beatsPerMeasure: 4,
        beatResolutions: [4, 4, 4, 4], hasAnacrusis: false, referencePitch: 'A3', t1OffsetSec: nomT1,
        assignedLyricsText: cleanText, timeAnchors, enablePhaseLock: true,
      })
    );

    const bricks = ext.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    const exactNotes = targetMidis.filter((m, idx) => bricks[idx]?.midiNumber === m).length;
    const grooveMs = Math.round((ext.grooveOffsetSec ?? ext.phaseDeltaSec) * 1000);
    const silenceBeforeAttackRms = measureWindowRmsPcm(ext.cleanPCM, SR, nomT1, nomT1 + 0.025);
    const vowelBodyRms = measureWindowRmsPcm(ext.cleanPCM, SR, nomT1 + 0.055, nomT1 + 0.140);
    assert.ok(Math.abs(grooveMs - 40) <= 12, `Lot 5 : grooveOffsetSec attendu +40 ms ± 12 ms, reçu ${grooveMs} ms`);
    assert.ok(silenceBeforeAttackRms < 0.015, `Lot 5 : cleanPCM ne doit pas être décalé (RMS avant attaque=${silenceBeforeAttackRms})`);
    assert.ok(vowelBodyRms > 0.04, `Lot 5 : attaque réelle conservée à +40 ms dans cleanPCM (RMS=${vowelBodyRms})`);
    assert.ok((bricks[0]?.pCenterSec ?? 0) >= nomT1 + 0.028 && (bricks[0]?.pCenterSec ?? 0) <= nomT1 + 0.058);
    assert.equal(bricks.length, 4);
    assert.deepEqual(bricks.map((b) => b.stepIndex), [0, 4, 8, 12]);
    assert.deepEqual(bricks.map((b) => b.midiNumber), targetMidis);
    baselineRows.push({
      cas: '7. Chant laid-back (+40 ms)',
      cible: 'groove=+40 ms, 4/4 notes justes',
      mesureActuelle: `groove=${grooveMs >= 0 ? '+' : ''}${grooveMs} ms, notes=${exactNotes}/4`,
      verdictBaseline: exactNotes === 4 && Math.abs(grooveMs - 40) <= 12 ? 'OK' : 'PHASE / GROOVE DÉCALÉ',
    });
  });

  it('8. Synalèphe CV+V (« noite inteira ») & finale atone courte (-as)', () => {
    const merged = mergeSyllablesToImpulseCount(['noi', 'te ', 'in', 'tei', 'ra '], 4);
    assert.deepEqual(merged.map((s) => s.trim()), ['noi', "te'in", 'tei', 'ra']);
    const noiteExt = runNoiteInteiraSynalephaCase(false);
    const noiteBricks = noiteExt.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    assert.deepEqual(noiteBricks.map((b) => b.syllable?.trim()), ['noi', "te'in", 'tei', 'ra']);
    assert.equal(noiteBricks[3]?.midiNumber, 55);
    assert.equal(noiteBricks[3]?.isUncertain, false);

    const rng = createSeededRng(99);
    const bpm = 100;
    const totalSec = 1.6;
    const pcm = new Float32Array(Math.ceil(totalSec * SR));
    synthHumanVowel(pcm, { startSec: 0.15, endSec: 0.44, f0Hz: midiToFrequency(57), amp: 0.24 });
    synthHumanVowel(pcm, { startSec: 0.46, endSec: 0.525, f0Hz: midiToFrequency(55), amp: 0.055, scoopFromSt: 0.8, scoopDurSec: 0.055, fadeInSec: 0.008, fadeOutSec: 0.008 });
    synthUnvoicedFricative(pcm, 0.525, 0.605, 3200, 6800, 0.07, rng);

    const { timeAnchors, cleanText } = extractTimeAnchors('*[1]co [2]sas*', 4, true);
    const ext = withEmptyLocalStorage(() =>
      extractPatternMelodicData({
        rawPCM: pcm, sampleRate: SR, bpm, timeSignature: '4/4', measuresCount: 1, beatsPerMeasure: 4,
        beatResolutions: [4, 4, 4, 4], hasAnacrusis: false, referencePitch: 'A3', t1OffsetSec: 0.15,
        assignedLyricsText: cleanText, timeAnchors, enablePhaseLock: false,
      })
    );
    const bricks = ext.mainSteps.filter((s) => s.active && !s.isTie && s.note !== '───');
    const atone = bricks[1];
    const atoneErr = atone?.midiNumber ? atone.midiNumber - 55 : 99;
    assert.equal(atone?.midiNumber, 55);
    assert.equal(atone?.note, 'G3');
    assert.equal(atone?.isUncertain, false);
    baselineRows.push({
      cas: '8. Synalèphe CV+V & finale atone',
      cible: "te'in + finale G3(55)",
      mesureActuelle: `synalèphe=[${noiteBricks.map((b) => b.syllable?.trim()).join('|')}], finale=${atone?.note || 'ABS'} (err=${atoneErr} ST, doute=${Boolean(atone?.isUncertain)})`,
      verdictBaseline: atoneErr === 0 && !atone?.isUncertain ? 'OK' : 'SYNALÈPHE / ATONE KO',
    });
  });

  after(() => {
    console.log('\n=== TABLEAU BANC VOIX HUMAINE NATURELLE (8 / 8 PASS — LOT 5) ===');
    console.table(baselineRows);
  });
});
