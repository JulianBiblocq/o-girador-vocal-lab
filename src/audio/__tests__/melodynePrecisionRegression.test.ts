/**
 * melodynePrecisionRegression.test.ts
 * Tests unitaires de non-régression pour les Volets 1 à 5 du Piano Roll / Melodyne (< 140 lignes).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PitchCurvePoint, VocalStepData } from '../../types/vocalPack.types';
import { frequencyToMidiFloat } from '../../utils/noteUtils';
import { cleanPitchCurve, shouldConnectPitchPoints } from '../pitchCurveCleaner';
import { estimateVocalTuningOffsetSemitones } from '../vowelCorePitchEstimator';
import { reanalyzeNotesOnAlignedSyllables } from '../syllableGuidedPitchReanalyzer';
import { midiToY, getBrickVerticalBounds } from '../../components/livret-melodia/pianoRollDrawer';
import {
  toggleBrickMelodynePullOnDoubleClick,
  snapBrickToOriginalVoiceMidi,
  isOnBrickVariAudioHandle,
} from '../../components/livret-melodia/pianoRollBrickHitTester';
import { moveBrick } from '../../components/livret-melodia/pianoRollInteractions';

function makeStep(stepIndex: number, active = false, syllable = '', midiNumber = 60, note = 'C4'): VocalStepData {
  return { stepIndex, active, isTie: note === '───', note, midiNumber, syllable, velocity: active ? 100 : 0, decay: 0.15 };
}

describe('Melodyne & Piano Roll Precision Regression (Livret 4)', () => {
  it('1. Plateau E4 (329.6 Hz) précédé d’un glissando montant depuis A3 -> midi = 64 (E4, isUncertain = false), jamais F4 ni altMidi à 9 st', () => {
    const curve: PitchCurvePoint[] = [];
    // Brique précédente "da" sur G#3 (56) à 0.00..0.30s
    for (let tMs = 0; tMs < 300; tMs += 10) {
      curve.push({ timeSec: tMs / 1000, midiFloat: 56.0, confidence: 0.94, rms: 0.22 });
    }
    // Brique "Tra" (0.30..0.60s) : glissando montant de A3 (57.0) pendant 80 ms, puis plateau stationnaire à E4 (329.6 Hz)
    const e4Midi = frequencyToMidiFloat(329.6);
    for (let dt = 0; dt <= 300; dt += 10) {
      const m = dt < 80 ? 57.0 + (dt / 80) * (e4Midi - 57.0) : e4Midi;
      curve.push({ timeSec: (300 + dt) / 1000, midiFloat: m, confidence: dt < 80 ? 0.65 : 0.96, rms: dt < 80 ? 0.08 : 0.28 });
    }
    // Brique en vrai doute entre E4 et F4 (64.42) à 0.60..0.90s pour vérifier altMidi strictement voisin (±1 st)
    for (let dt = 10; dt <= 300; dt += 10) {
      curve.push({ timeSec: (600 + dt) / 1000, midiFloat: 64.42, confidence: 0.92, rms: 0.24 });
    }

    assert.ok(Math.abs(estimateVocalTuningOffsetSemitones(curve)) <= 0.15, 'globalTuningOffset strictement bridé à ±0.15 st');

    const steps: VocalStepData[] = [
      makeStep(0, true, 'da', 60, 'C4'), makeStep(1, true, '', 60, '───'),
      makeStep(2, true, 'Tra', 60, 'C4'), makeStep(3, true, '', 60, '───'),
      makeStep(4, true, 'zen', 60, 'C4'), makeStep(5, true, '', 60, '───'),
    ];

    const out = reanalyzeNotesOnAlignedSyllables({ steps, pitchCurve: curve, gridStartSec: 0, stepDurationSec: 0.15, scaleType: 'chromatic' });
    assert.equal(out[2].midiNumber, 64, 'Tra doit être posé sur E4 (MIDI 64), jamais F4 (65)');
    assert.equal(out[2].note, 'E4');
    assert.equal(out[2].isUncertain, false, 'Plateau E4 franc ne doit déclencher aucun faux doute');

    assert.equal(out[4].isUncertain, true, 'Note à 64.42 st (écart 0.42 ∈ [0.34, 0.50]) marquée en doute');
    assert.equal(out[4].alternativeNote, 'F4', 'altMidi doit être exclusivement le demi-ton voisin F4 (+1 st), jamais Sol#3');
  });

  it('2. Alignement géométrique Y exact entre midiToY(60) sur pitchCurve et le centre vertical de la brique C4', () => {
    for (const [maxMidi, rowHeight] of [[72, 22], [76, 24], [68, 18]]) {
      const curveY = midiToY(60.0, maxMidi, rowHeight);
      const brick = getBrickVerticalBounds(60, maxMidi, rowHeight);
      const rowCenterY = (maxMidi - 60) * rowHeight + rowHeight * 0.5;
      assert.equal(curveY, rowCenterY, 'midiToY(60) doit tomber au centre exact de la rangée C4');
      assert.equal(curveY, brick.centerY, 'midiToY(60) === brick.centerY');
      assert.equal(curveY, brick.y + brick.h * 0.5, 'Zéro décalage vertical entre pitchCurve et la brique C4');
    }
    assert.equal(midiToY(60), getBrickVerticalBounds(60).centerY);
  });

  it('3. Coupure voiced = false (midi = null) sur les plongeons consonantiques > 40 st/s et micro-îlots < 35 ms', () => {
    const raw: PitchCurvePoint[] = [
      // Plateau C4 (0.00..0.06s)
      { timeSec: 0.00, midiFloat: 60.0 }, { timeSec: 0.01, midiFloat: 60.0 }, { timeSec: 0.02, midiFloat: 60.0 },
      { timeSec: 0.03, midiFloat: 60.0 }, { timeSec: 0.04, midiFloat: 60.0 }, { timeSec: 0.05, midiFloat: 60.0 },
      // Plongeon consonantique d'occlusive sous F3 (53) : -180 st/s puis -450 st/s
      { timeSec: 0.06, midiFloat: 58.2 }, { timeSec: 0.07, midiFloat: 53.7 }, { timeSec: 0.08, midiFloat: 47.5 },
      // Remontée consonantique > 40 st/s vers plateau E4 (0.09..0.16s)
      { timeSec: 0.09, midiFloat: 54.0 }, { timeSec: 0.10, midiFloat: 63.9 }, { timeSec: 0.11, midiFloat: 64.0 },
      { timeSec: 0.12, midiFloat: 64.0 }, { timeSec: 0.13, midiFloat: 64.0 }, { timeSec: 0.14, midiFloat: 64.0 },
      // Micro-îlot parasite isolé de 20 ms (< 35 ms) à 0.25..0.26s
      { timeSec: 0.25, midiFloat: 50.0 }, { timeSec: 0.26, midiFloat: 50.0 },
    ];

    const cleaned = cleanPitchCurve(raw);
    for (const plungeIdx of [6, 7, 8, 9]) {
      assert.equal(cleaned[plungeIdx].voiced, false, `Trame consonantique ${plungeIdx} (> 40 st/s) doit avoir voiced = false`);
      assert.equal(cleaned[plungeIdx].midi, null, `Trame consonantique ${plungeIdx} doit avoir midi = null`);
    }
    assert.equal(cleaned[15].voiced, false, 'Micro-îlot < 35 ms coupé');
    assert.equal(cleaned[16].voiced, false, 'Micro-îlot < 35 ms coupé');
    assert.equal(cleaned[2].voiced, true, 'Plateau C4 intact');
    assert.equal(cleaned[12].voiced, true, 'Plateau E4 intact');
    assert.equal(shouldConnectPitchPoints(cleaned[5], cleaned[6]), false, 'Aucun trait vers trame !voiced');
    assert.equal(shouldConnectPitchPoints({ timeSec: 0.10, midiFloat: 60, voiced: true }, { timeSec: 0.11, midiFloat: 55, voiced: true }), false, 'Aucun trait sur saut > 3.5 st en 10 ms');
  });

  it('4. Bascule 0 % ⇄ 100 % sur barre supérieure VariAudio, Alt+Clic (originalVoiceMidi) & fenêtre élastique syllabique', () => {
    const baseSteps: VocalStepData[] = [
      { ...makeStep(0, true, 'Ne', 60, 'C4'), originalVoiceMidi: 59.96 },
      makeStep(1, true, '', 60, '───'),
    ];
    const pulled100 = toggleBrickMelodynePullOnDoubleClick(baseSteps, 1);
    assert.equal(pulled100[0].melodynePullPct, 100, 'Double-clic sur la barre VariAudio passe melodynePullPct à 100 %');
    const backTo0 = toggleBrickMelodynePullOnDoubleClick(pulled100, 0);
    assert.equal(backTo0[0].melodynePullPct, 0, '2e double-clic sur la barre VariAudio repasse melodynePullPct à 0 %');

    const brickBounds = getBrickVerticalBounds(60, 72, 28);
    assert.equal(isOnBrickVariAudioHandle(20, brickBounds.y + 2, 0, 1, 60, 40, 72, 28, baseSteps), true, 'Fine barre supérieure VariAudio active sur [by - 5, by + 4]');
    assert.equal(isOnBrickVariAudioHandle(20, brickBounds.y + 6, 0, 1, 60, 40, 72, 28, baseSteps), false, 'Corps central cédé à move_body au-delà de by + 4');

    const manuallyShifted = moveBrick(baseSteps, 0, 65);
    const { steps: altSnapped, targetMidi } = snapBrickToOriginalVoiceMidi(manuallyShifted, 0);
    assert.equal(targetMidi, 60);
    assert.equal(altSnapped[0].midiNumber, 60, 'Alt+Clic aimante sur Math.round(originalVoiceMidi)');
    assert.equal(altSnapped[0].manualPitchMoved, false);

    // Fenêtre élastique [-35 ms, +65 ms] : "Ne" attaqué avec +40 ms de retard après silence
    const lateCurve: PitchCurvePoint[] = [];
    for (let ms = 190; ms <= 345; ms += 10) lateCurve.push({ timeSec: ms / 1000, midiFloat: 59.0, confidence: 0.95, rms: 0.25 });
    const neSteps = [makeStep(0, false), makeStep(1, true, 'Ne', 60, 'C4')]; // pas 1 nominal = [0.15, 0.30]
    const alignedNe = reanalyzeNotesOnAlignedSyllables({ steps: neSteps, pitchCurve: lateCurve, gridStartSec: 0, stepDurationSec: 0.15 });
    assert.equal(alignedNe[1].midiNumber, 59, 'Ne mesuré sur le vrai noyau vocalique B3 (59) malgré le silence initial');
    assert.ok((alignedNe[1].audioStartSec ?? 0) >= 0.185 && (alignedNe[1].audioEndSec ?? 0) >= 0.33, 'Bornes audioStartSec/audioEndSec calées sur l’îlot vocal réel');
  });
});
