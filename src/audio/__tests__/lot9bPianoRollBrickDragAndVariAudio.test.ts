/**
 * lot9bPianoRollBrickDragAndVariAudio.test.ts
 * Suite de validation du Lot 9b :
 * 1) Géométrie des zones de clic sur `ROW_HEIGHT = 28` et protection `move_body` / `variaudio_top`
 * 2) Étanchéité Note MIDI vs Auto-Tune (0 région `variaudio_brk_*`, purge legacy, régions `mrg_*` intactes)
 * 3) Translation horizontale & glisser-déposer 2D (`shiftBrickHorizontally`, `stepMoveBrickDrag`, triolets).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { MelodyneRegion, PitchCurvePoint, VocalStepData } from '../../types/vocalPack.types';
import { ROW_HEIGHT } from '../../components/livret-melodia/PianoRollEditor';
import { PIANO_ROLL_ROW_HEIGHT_PRESETS } from '../../components/livret-melodia/pianoRollKeyboardMetrics';
import { getBrickVerticalBounds } from '../../components/livret-melodia/pianoRollCurveDrawer';
import { resolveSmartToolHoverZone } from '../../components/livret-melodia/pianoRollSmartTool';
import { isOnBrickRightResizeHandle } from '../../components/livret-melodia/pianoRollBrickInteractions';
import { moveBrick } from '../../components/livret-melodia/pianoRollInteractions';
import {
  createMoveBrickDragState,
  stepMoveBrickDrag,
  shouldToggleVariAudioOnDoubleClick,
} from '../../components/livret-melodia/pianoRollPointerDrag';
import {
  computeCorrectedPitchCurve,
  ensureRegionForMovedBrick,
  filterManualMelodyneRegions,
} from '../melodynePitchCorrector';
import { hasActiveMelodyneRenderWork, serializeMelodyneRegions } from '../../utils/melodyneRenderSignature';
import { shiftBrickHorizontally } from '../../utils/pianoRollBrickShift';
import { getStepHorizontalBoundsPx } from '../../utils/tripletBeatHelper';

function makeStep(
  stepIndex: number,
  overrides: Partial<VocalStepData> = {}
): VocalStepData {
  return {
    stepIndex,
    active: false,
    note: '',
    midiNumber: 0,
    syllable: '',
    isTie: false,
    velocity: 0,
    decay: 0.15,
    ...overrides,
  };
}

describe('Lot 9b — Briques 28px, zones Smart Tool assainies, étanchéité VariAudio et drag 2D', () => {
  it('1. Géométrie des zones sur ROW_HEIGHT = 28 : contrôle Y move_body, fine barre variaudio_top & pas de bascule corps', () => {
    assert.equal(ROW_HEIGHT, 28, 'Hauteur par défaut portée à 28 px');
    assert.deepEqual(PIANO_ROLL_ROW_HEIGHT_PRESETS, { S: 22, M: 28, L: 36 });

    const steps: VocalStepData[] = [
      makeStep(0, { active: true, midiNumber: 60, note: 'C4', syllable: 'Ma', velocity: 100 }),
      makeStep(1, { active: true, midiNumber: 60, note: '───', isTie: true, velocity: 90 }),
      makeStep(2, { active: false }),
      makeStep(3, { active: true, midiNumber: 60, note: 'C4', syllable: 'ra', velocity: 100 }),
    ];
    const width = 400, maxMidi = 72;
    const b0 = getStepHorizontalBoundsPx(steps, 0, width);
    const v0 = getBrickVerticalBounds(60, maxMidi, ROW_HEIGHT);
    assert.equal(v0.h, 25, 'Brique de 25 px de haut à ROW_HEIGHT = 28');

    // Clic dans la ligne MIDI vide au-dessus (MIDI 61) ou au-dessous (MIDI 59) dans la même colonne => jamais move_body
    const aboveHover = resolveSmartToolHoverZone({
      x: b0.xPx + b0.widthPx * 0.5, y: v0.y - 10, stepIdx: 0,
      allSteps: steps, width, maxMidi, rowHeight: ROW_HEIGHT,
    });
    assert.equal(aboveHover.zone, 'empty');
    assert.equal(aboveHover.rootIndex, null);

    const belowHover = resolveSmartToolHoverZone({
      x: b0.xPx + b0.widthPx * 0.5, y: v0.y + v0.h + 10, stepIdx: 0,
      allSteps: steps, width, maxMidi, rowHeight: ROW_HEIGHT,
    });
    assert.equal(belowHover.zone, 'empty');
    assert.equal(belowHover.rootIndex, null);

    // Échantillonnage vertical au centre horizontal de la brique : >= 70 % de la hauteur captée par move_body
    let moveBodyPx = 0;
    const totalSamples = Math.floor(v0.h) + 1;
    for (let dy = 0; dy <= Math.floor(v0.h); dy++) {
      const hz = resolveSmartToolHoverZone({
        x: b0.xPx + 25, y: v0.y + dy, stepIdx: 0,
        allSteps: steps, width, maxMidi, rowHeight: ROW_HEIGHT,
      });
      if (hz.zone === 'move_body') moveBodyPx++;
    }
    assert.ok(moveBodyPx / totalSamples >= 0.70, `Corps move_body doit couvrir >= 70% (mesuré ${(moveBodyPx / totalSamples * 100).toFixed(1)}%)`);

    // Barre supérieure VariAudio strictement sur [by - 5, by + 4] et double-clic uniquement dessus
    const topHover = resolveSmartToolHoverZone({
      x: b0.xPx + 25, y: v0.y + 1, stepIdx: 0,
      allSteps: steps, width, maxMidi, rowHeight: ROW_HEIGHT,
    });
    assert.equal(topHover.zone, 'variaudio_top');
    assert.equal(topHover.cursor, 'ns-resize');
    assert.equal(shouldToggleVariAudioOnDoubleClick(topHover), true);

    const bodyHover = resolveSmartToolHoverZone({
      x: b0.xPx + 25, y: v0.y + v0.h * 0.5, stepIdx: 0,
      allSteps: steps, width, maxMidi, rowHeight: ROW_HEIGHT,
    });
    assert.equal(bodyHover.zone, 'move_body');
    assert.equal(bodyHover.cursor, 'grab');
    assert.equal(shouldToggleVariAudioOnDoubleClick(bodyHover), false, 'Double-clic sur le corps ne déclenche jamais VariAudio');

    // Découpe basse strictement près de la frontière interne de pas (x ≈ 100) et dans les 4 px inférieurs
    const splitHit = resolveSmartToolHoverZone({
      x: 100, y: v0.y + v0.h - 2, stepIdx: 1,
      allSteps: steps, width, maxMidi, rowHeight: ROW_HEIGHT,
    });
    assert.equal(splitHit.zone, 'split_bottom');
    assert.equal(splitHit.splitStepIndex, 1);

    const splitFarFromBoundary = resolveSmartToolHoverZone({
      x: 130, y: v0.y + v0.h - 2, stepIdx: 1,
      allSteps: steps, width, maxMidi, rowHeight: ROW_HEIGHT,
    });
    assert.equal(splitFarFromBoundary.zone, 'move_body', 'Loin de la frontière de pas, le bas reste move_body');

    // Redimensionnement droit dédupliqué et actif en mode replié aussi
    assert.equal(isOnBrickRightResizeHandle(b0.xPx + b0.widthPx - 4, b0.xPx, b0.widthPx - 2, v0.y + v0.h * 0.5, v0.y, v0.h), true);
    const foldedBody = resolveSmartToolHoverZone({
      x: b0.xPx + 25, y: 40, stepIdx: 0,
      allSteps: steps, width, maxMidi, rowHeight: ROW_HEIGHT, foldNotesView: true,
    });
    assert.equal(foldedBody.zone, 'move_body');
    assert.equal(foldedBody.cursor, 'grab');
  });

  it('2. Étanchéité Note MIDI vs Auto-Tune : zéro variaudio_brk_* persistée, purge legacy & préservation mrg_*', () => {
    const steps: VocalStepData[] = [
      makeStep(0, { active: true, midiNumber: 60, note: 'C4', syllable: 'O', melodynePullPct: 0, velocity: 100 }),
      makeStep(1, { active: true, midiNumber: 60, note: '───', isTie: true, melodynePullPct: 0, velocity: 90 }),
      makeStep(2, { active: false }),
      makeStep(3, { active: false }),
    ];
    const movedPitch = moveBrick(steps, 0, 62);
    const shifted = shiftBrickHorizontally(movedPitch, 0, 1);
    assert.equal(shifted.moved, true);
    assert.equal(shifted.steps[1].melodynePullPct, 0);

    const legacyRegions: MelodyneRegion[] = [
      { id: 'variaudio_brk_0', startSec: 0, endSec: 0.3, pitchCenterPct: 100, flattenPct: 45, targetMidiOverride: 60 },
      { id: 'mrg_manual_1', startSec: 0.4, endSec: 0.8, pitchCenterPct: 50, flattenPct: 20 },
    ];
    assert.deepEqual(
      filterManualMelodyneRegions(legacyRegions).map((r) => r.id),
      ['mrg_manual_1'],
      'Seules les régions manuelles mrg_* sont conservées'
    );
    assert.deepEqual(
      ensureRegionForMovedBrick(legacyRegions, shifted.steps, shifted.newRootIndex, 1.2).map((r) => r.id),
      ['mrg_manual_1'],
      'ensureRegionForMovedBrick ne crée plus jamais variaudio_brk_* et purge le legacy'
    );

    const onlyLegacy: MelodyneRegion[] = [legacyRegions[0]];
    assert.equal(serializeMelodyneRegions(onlyLegacy), '');
    assert.equal(hasActiveMelodyneRenderWork(0, onlyLegacy, shifted.steps), false, 'Un résidu variaudio_brk_* seul ne déclenche aucun DSP');

    const rawCurve: PitchCurvePoint[] = [
      { timeSec: 0.05, midiFloat: 60.15, voiced: true, confidence: 0.95 },
      { timeSec: 0.10, midiFloat: 60.20, voiced: true, confidence: 0.95 },
      { timeSec: 0.15, midiFloat: 60.10, voiced: true, confidence: 0.95 },
    ];
    const outCurve = computeCorrectedPitchCurve(rawCurve, shifted.steps, 1.0, onlyLegacy, 0, 1.0);
    assert.deepEqual(outCurve, rawCurve, 'Courbe vocale verte 100 % intacte à Voix = 0 % malgré résidu legacy');
  });

  it('3. Translation horizontale & drag 2D : tenues, triolets unused, raccourcissement souple & anti-écrasement', () => {
    const steps: VocalStepData[] = [
      makeStep(0, { active: true, midiNumber: 60, note: 'C4', syllable: 'Ma', velocity: 100 }),
      makeStep(1, { active: true, midiNumber: 60, note: '───', isTie: true, velocity: 90 }),
      makeStep(2, { active: true, midiNumber: 60, note: '───', isTie: true, velocity: 90 }),
      makeStep(3, { active: false }),
      // Temps 2 en triolet : slots 1, 2, 3, 'unused' (step 7)
      makeStep(4, { tripletSlot: 1, active: false }),
      makeStep(5, {
        tripletSlot: 2, active: true, midiNumber: 64, note: 'E4', syllable: 'ra', velocity: 105,
        melodynePullPct: 35, waveEnvelopeBins: [0.2, 0.8, 0.6], originalVoiceMidi: 64.12,
        audioStartSec: 0.55, audioEndSec: 0.72, physicalOnsetSec: 0.52, pCenterSec: 0.56,
      }),
      makeStep(6, { tripletSlot: 3, active: true, midiNumber: 64, note: '───', isTie: true, velocity: 90 }),
      makeStep(7, { tripletSlot: 'unused', active: false, decay: 0.33 }),
      makeStep(8, { active: false }),
      makeStep(9, { active: true, midiNumber: 67, note: 'G4', syllable: 'ca', velocity: 100 }),
    ];

    // Déplacement vers la gauche à travers la frontière triolet et raccourcissement de la tenue de 'Ma'
    const leftRes = shiftBrickHorizontally(steps, 5, 2);
    assert.equal(leftRes.moved, true);
    assert.equal(leftRes.newRootIndex, 2);
    assert.equal(leftRes.newEndIndex, 3);
    assert.equal(leftRes.steps[0].syllable, 'Ma');
    assert.equal(leftRes.steps[1].note, '───', 'Tenue précédente raccourcie à 1 pas sans être supprimée');
    assert.equal(leftRes.steps[2].syllable, 'ra');
    assert.equal(leftRes.steps[2].melodynePullPct, 35);
    assert.deepEqual(leftRes.steps[2].waveEnvelopeBins, [0.2, 0.8, 0.6]);
    assert.equal(leftRes.steps[2].audioStartSec, undefined, 'Timestamps audio réinitialisés après déplacement horizontal');
    assert.equal(leftRes.steps[3].note, '───');
    assert.equal(leftRes.steps[7].tripletSlot, 'unused', 'Case tripletSlot unused strictement préservée');
    assert.equal(leftRes.steps[7].decay, 0.33);

    // Butée devant l'attaque de 'Ma' (index 0) : jamais d'écrasement
    const blockedLeft = shiftBrickHorizontally(leftRes.steps, 2, 0);
    assert.equal(blockedLeft.steps[0].syllable, 'Ma', 'Attaque précédente protégée');
    assert.equal(blockedLeft.newRootIndex, 1, 'Bloqué juste après l attaque précédente');

    // Déplacement vers la droite avec compression souple de la tenue devant 'ca' (usable index 8 -> raw 9)
    const rightRes = shiftBrickHorizontally(steps, 5, 7);
    assert.equal(rightRes.moved, true);
    assert.equal(rightRes.newRootIndex, 8);
    assert.equal(rightRes.newEndIndex, 8, 'Tenue comprimée à 1 pas devant l attaque suivante');
    assert.equal(rightRes.steps[8].syllable, 'ra');
    assert.equal(rightRes.steps[9].syllable, 'ca', 'Syllabe suivante jamais écrasée');
    assert.equal(rightRes.steps[7].tripletSlot, 'unused');

    // Drag 2D avec micro-seuils et réversibilité (mode déplié puis replié)
    const width = 300;
    const drag2D = createMoveBrickDragState({ allSteps: steps, rootIdx: 5, startX: 165, startY: 224, width, rootMidi: 64 });
    const subThreshold = stepMoveBrickDrag(drag2D, { x: 168, y: 226, midi: 64, width, resPerBeat: 4 });
    assert.equal(subThreshold.updated, false, 'Micro-mouvement < 6px X / < 4px Y bloqué');

    const moved2D = stepMoveBrickDrag(drag2D, { x: 75, y: 168, midi: 66, width, resPerBeat: 4 });
    assert.equal(moved2D.updated, true);
    assert.equal(moved2D.midiChanged, true);
    assert.equal(moved2D.newMidi, 66);
    assert.equal(moved2D.nextRootIdx, 2);
    assert.equal(moved2D.steps[2].midiNumber, 66);
    assert.equal(moved2D.steps[3].note, '───');

    // Mode Rythme replié : déplacement horizontal seul autorisé
    const dragFolded = createMoveBrickDragState({ allSteps: steps, rootIdx: 5, startX: 165, startY: 40, width, rootMidi: 64 });
    const foldedMove = stepMoveBrickDrag(dragFolded, { x: 75, y: 10, midi: 70, width, resPerBeat: 4, foldNotesView: true });
    assert.equal(foldedMove.updated, true);
    assert.equal(foldedMove.midiChanged, false);
    assert.equal(foldedMove.steps[2].midiNumber, 64, 'En mode replié la hauteur MIDI reste inchangée');
  });
});
