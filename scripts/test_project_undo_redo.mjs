/**
 * scripts/test_project_undo_redo.mjs
 * Validation automatisée complète de l'historique global Undo / Redo (12 pas) de Cantador :
 * 1. 10 mutations -> 10 undo() -> 10 redo() + plafond MAX_HISTORY_STEPS = 12
 * 2. Nouvelle action après 3 undo() vide intégralement future (redo)
 * 3. Références directes Float32Array (===) préservées après suppression/restauration de pattern
 * 4. Coalescence glissante < 450 ms sur un glissement continu de 1,8 s (projet + Slicer useArrayHistory)
 * 5. Protection de l'état initial S0 via pendingGestureSnapshot (commit: false -> commit: true)
 * 6. Mise à jour silencieuse DSP (applySilentProjectUpdate) après undo() préservant future (canRedo === true)
 * 7. Vérification des plafonds de lignes et suppression du code mort useStepsHistory.ts
 *
 * Exécution : node --import ./scripts/resolve-ts.mjs scripts/test_project_undo_redo.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDefaultToadaProject, createDefaultVocalPattern } from '../src/types/toadaProject.types.ts';
import { cloneProjectSnapshot } from '../src/utils/projectHistorySnapshot.ts';
import {
  MAX_HISTORY_STEPS,
  createProjectHistoryState,
  applyHistoryMutation,
  applySilentProjectUpdate,
  applyHistoryUndo,
  applyHistoryRedo,
} from '../src/utils/projectHistoryEngine.ts';
import { removePatternFromProject, appendNewPatternToProject } from '../src/utils/projectPatternOps.ts';
import { applyArrayMutation } from '../src/hooks/useArrayHistory.ts';

assert.equal(MAX_HISTORY_STEPS, 12, 'MAX_HISTORY_STEPS doit valoir exactement 12');

// -----------------------------------------------------------------------------
// TEST 1 : 10 modifications successives -> 10 undo() -> 10 redo() + plafond 12
// -----------------------------------------------------------------------------
console.log('=== TEST 1 : 10 modifications -> 10 undo() -> 10 redo() + plafond 12 pas ===');
{
  const base = createDefaultToadaProject();
  const baseSlotCount = base.slots.length;
  let state = createProjectHistoryState(base);
  const expectedTitles = [base.title];
  const expectedBpms = [base.bpm];

  for (let i = 1; i <= 10; i++) {
    const nextTitle = `Toada Étape ${i}`;
    const nextBpm = 88 + i * 2;
    state = applyHistoryMutation(
      state,
      (prev) => ({
        ...prev,
        title: nextTitle,
        bpm: nextBpm,
        slots: [...prev.slots, { slotId: `slot-extra-${i}`, puxadorPatternId: prev.patterns[0].id, coroPatternId: null }],
      }),
      { commit: true, now: i * 1000 }
    );
    expectedTitles.push(nextTitle);
    expectedBpms.push(nextBpm);
  }

  assert.equal(state.past.length, 10);
  assert.equal(state.future.length, 0);

  for (let step = 9; step >= 0; step--) {
    state = applyHistoryUndo(state);
    assert.equal(state.current.title, expectedTitles[step], `Undo #${10 - step} : titre incorrect`);
    assert.equal(state.current.bpm, expectedBpms[step], `Undo #${10 - step} : BPM incorrect`);
    assert.equal(state.current.slots.length, baseSlotCount + step, `Undo #${10 - step} : nombre de slots incorrect`);
  }
  assert.equal(state.past.length, 0);
  assert.equal(state.future.length, 10);

  for (let step = 1; step <= 10; step++) {
    state = applyHistoryRedo(state);
    assert.equal(state.current.title, expectedTitles[step], `Redo #${step} : titre incorrect`);
    assert.equal(state.current.bpm, expectedBpms[step], `Redo #${step} : BPM incorrect`);
    assert.equal(state.current.slots.length, baseSlotCount + step, `Redo #${step} : nombre de slots incorrect`);
  }
  assert.equal(state.past.length, 10);
  assert.equal(state.future.length, 0);

  // Vérification du plafond MAX_HISTORY_STEPS = 12
  for (let extra = 11; extra <= 16; extra++) {
    state = applyHistoryMutation(state, (prev) => ({ ...prev, bpm: 100 + extra }), { commit: true, now: extra * 1000 });
  }
  assert.equal(state.past.length, MAX_HISTORY_STEPS, 'La pile past doit être bornée à 12 pas');
  console.log('  OK : 10 undo / 10 redo exacts + plafond 12 pas respecté');
}

// -----------------------------------------------------------------------------
// TEST 2 : Nouvelle action après 3 undo() vide bien la pile redo (future)
// -----------------------------------------------------------------------------
console.log('=== TEST 2 : Nouvelle action après 3 undo() vide la pile redo ===');
{
  let state = createProjectHistoryState(createDefaultToadaProject());
  for (let i = 1; i <= 6; i++) {
    state = applyHistoryMutation(state, (prev) => ({ ...prev, bpm: 80 + i }), { commit: true, now: i * 1000 });
  }
  state = applyHistoryUndo(state);
  state = applyHistoryUndo(state);
  state = applyHistoryUndo(state);
  assert.equal(state.past.length, 3);
  assert.equal(state.future.length, 3);
  assert.equal(state.current.bpm, 83);

  state = applyHistoryMutation(state, (prev) => ({ ...prev, bpm: 112 }), { commit: true, now: 6100 });
  assert.equal(state.future.length, 0, 'La pile future doit être vidée sur toute nouvelle action');
  assert.equal(state.past.length, 4, 'Un nouveau cran doit être ajouté même juste après un undo');
  assert.equal(state.current.bpm, 112);
  console.log('  OK : future vidé et nouveau cran créé');
}

// -----------------------------------------------------------------------------
// TEST 3 : Préservation par référence directe (===) des Float32Array PCM
// -----------------------------------------------------------------------------
console.log('=== TEST 3 : Suppression de pattern puis restauration par undo() sans copie PCM ===');
{
  const proj = createDefaultToadaProject();
  const pat2Template = createDefaultVocalPattern('coro', 'Chœur Ref', 2, 92, 'C4');
  const recPcm = new Float32Array([0.12, -0.34, 0.56, -0.78]);
  const rawSamples = new Float32Array([0.11, 0.22, 0.33]);
  const corrSamples = new Float32Array([-0.11, -0.22, -0.33]);
  const troupePcm = new Float32Array([0.44, 0.55]);
  const varPcm = new Float32Array([0.9, -0.9, 0.45]);

  let withTwo = appendNewPatternToProject(proj, pat2Template, 'coro', 'Chœur Audio');
  const targetId = withTwo.activePatternId;
  withTwo = {
    ...withTwo,
    patterns: withTwo.patterns.map((p) =>
      p.id !== targetId
        ? p
        : {
            ...p,
            recordingResult: { pcm: recPcm, sampleRate: 48000, t1OffsetSec: 0.4 },
            rawAudioSamples: rawSamples,
            correctedAudioSamples: corrSamples,
            troupeTransposedPCM: troupePcm,
            variants: {
              ...p.variants,
              [p.activeVariantKey]: {
                ...p.variants[p.activeVariantKey],
                recordingResult: { pcm: varPcm, sampleRate: 48000 },
              },
            },
          }
    ),
  };

  let state = createProjectHistoryState(withTwo);
  // Vérifie d'abord l'isolation structurelle de cloneProjectSnapshot
  const snap = cloneProjectSnapshot(withTwo);
  assert.notEqual(snap.patterns, withTwo.patterns);
  assert.notEqual(snap.slots, withTwo.slots);

  // Supprime le pattern contenant les audios
  state = applyHistoryMutation(state, (prev) => removePatternFromProject(prev, targetId), { commit: true, now: 2000 });
  assert.equal(state.current.patterns.some((p) => p.id === targetId), false, 'Le pattern doit avoir été supprimé');

  // Restaure par undo()
  state = applyHistoryUndo(state);
  const restored = state.current.patterns.find((p) => p.id === targetId);
  assert.ok(restored, 'Le pattern supprimé doit être restauré par undo()');
  assert.strictEqual(restored.recordingResult?.pcm, recPcm, 'recordingResult.pcm doit conserver la même référence Float32Array');
  assert.strictEqual(restored.rawAudioSamples, rawSamples, 'rawAudioSamples doit conserver la même référence Float32Array');
  assert.strictEqual(restored.correctedAudioSamples, corrSamples, 'correctedAudioSamples doit conserver la même référence Float32Array');
  assert.strictEqual(restored.troupeTransposedPCM, troupePcm, 'troupeTransposedPCM doit conserver la même référence Float32Array');
  assert.strictEqual(
    restored.variants[restored.activeVariantKey].recordingResult?.pcm,
    varPcm,
    'variants[k].recordingResult.pcm doit conserver la même référence Float32Array'
  );
  console.log('  OK : 5 buffers Float32Array restaurés par référence stricte (===), zéro duplication RAM');
}

// -----------------------------------------------------------------------------
// TEST 4 : Coalescence glissante (< 450 ms) sur un drag continu de 1,8 seconde
// -----------------------------------------------------------------------------
console.log('=== TEST 4 : Coalescence glissante < 450 ms sur glissement continu (1,8 s) ===');
{
  const initial = createDefaultToadaProject();
  let state = createProjectHistoryState(initial);

  // 19 trames espacées de 100 ms (de t = 1000 ms à t = 2800 ms => durée totale 1800 ms)
  for (let frame = 0; frame <= 18; frame++) {
    const trimVal = Number((0.05 * (frame + 1)).toFixed(3));
    state = applyHistoryMutation(
      state,
      (prev) => ({
        ...prev,
        patterns: prev.patterns.map((p, idx) => (idx === 0 ? { ...p, trimStartSec: trimVal } : p)),
      }),
      { commit: true, now: 1000 + frame * 100 }
    );
  }

  assert.equal(state.past.length, 1, 'Un drag continu de 1,8 s à 100 ms/trame doit produire exactement 1 seul cran d’Undo');
  assert.equal(state.current.patterns[0].trimStartSec, 0.95);

  state = applyHistoryUndo(state);
  assert.equal(state.current.patterns[0].trimStartSec, 0, '1 seul undo() doit ramener au trimStartSec initial (0)');

  // Même vérification sur useArrayHistory(12) pour les segments du Slicer
  let arrState = { current: [{ id: 's1', startSec: 1.0, endSec: 3.0 }], past: [], future: [], lastMutationTime: -Infinity };
  for (let frame = 0; frame <= 15; frame++) {
    arrState = applyArrayMutation(arrState, [{ id: 's1', startSec: 1.0 + (frame + 1) * 0.05, endSec: 3.0 }], 12, 5000 + frame * 120);
  }
  assert.equal(arrState.past.length, 1, 'useArrayHistory doit coalescer un glissement continu de poignées Slicer en 1 cran');
  assert.equal(arrState.past[0][0].startSec, 1.0);
  console.log('  OK : Coalescence glissante validée sur useProjectHistory et useArrayHistory');
}

// -----------------------------------------------------------------------------
// TEST 5 : Protection de S0 via pendingGestureSnapshot (commit: false -> commit: true)
// -----------------------------------------------------------------------------
console.log('=== TEST 5 : Protection de S0 sur geste lent Piano Roll (commit: false -> true) ===');
{
  const initial = createDefaultToadaProject();
  const patId = initial.patterns[0].id;
  const s0Project = {
    ...initial,
    patterns: initial.patterns.map((p) => (p.id === patId ? { ...p, assignedLyricsText: 'S0-original' } : p)),
  };
  let state = createProjectHistoryState(s0Project);

  // Trame 1 (t = 1000 ms, commit: false)
  state = applyHistoryMutation(
    state,
    (prev) => ({ ...prev, patterns: prev.patterns.map((p) => (p.id === patId ? { ...p, assignedLyricsText: 'S1-drag' } : p)) }),
    { commit: false, now: 1000 }
  );
  // Trame 2 après 2,2 secondes de pause souris maintenue (t = 3200 ms, commit: false)
  state = applyHistoryMutation(
    state,
    (prev) => ({ ...prev, patterns: prev.patterns.map((p) => (p.id === patId ? { ...p, assignedLyricsText: 'S2-drag-final' } : p)) }),
    { commit: false, now: 3200 }
  );
  // Relâchement souris (t = 3400 ms, commit: true avec le même état final S2)
  state = applyHistoryMutation(state, (prev) => prev, { commit: true, now: 3400 });

  assert.equal(state.pendingGestureSnapshot, null, 'pendingGestureSnapshot doit être purgé au commit');
  assert.equal(state.past.length, 1, 'Tout le geste doit produire exactement 1 cran dans past');
  assert.equal(state.current.patterns[0].assignedLyricsText, 'S2-drag-final');

  state = applyHistoryUndo(state);
  assert.equal(state.current.patterns[0].assignedLyricsText, 'S0-original', 'Undo doit restaurer exactement S0');
  console.log('  OK : S0 intégralement protégé et restauré après commit: false -> commit: true');
}

// -----------------------------------------------------------------------------
// TEST 6 : setProjectSilent après undo() conserve future intact (canRedo === true)
// -----------------------------------------------------------------------------
console.log('=== TEST 6 : Retour asynchrone DSP (applySilentProjectUpdate) après undo() ===');
{
  let state = createProjectHistoryState(createDefaultToadaProject());
  state = applyHistoryMutation(state, (prev) => ({ ...prev, bpm: 96 }), { commit: true, now: 1000 });
  state = applyHistoryMutation(state, (prev) => ({ ...prev, bpm: 104 }), { commit: true, now: 2000 });

  state = applyHistoryUndo(state);
  assert.equal(state.current.bpm, 96);
  assert.equal(state.future.length, 1, 'canRedo doit être vrai après undo()');

  // Simulation du Worker TD-PSOLA livrant correctedAudioSamples 120 ms après l'undo
  const synthPcm = new Float32Array([0.25, -0.25]);
  state = applySilentProjectUpdate(state, (prev) => ({
    ...prev,
    patterns: prev.patterns.map((p, i) => (i === 0 ? { ...p, correctedAudioSamples: synthPcm } : p)),
  }));

  assert.strictEqual(state.current.patterns[0].correctedAudioSamples, synthPcm);
  assert.equal(state.future.length, 1, 'applySilentProjectUpdate ne doit jamais effacer la pile future');
  assert.equal(state.past.length, 1, 'applySilentProjectUpdate ne doit pas empiler de pas parasite');

  state = applyHistoryRedo(state);
  assert.equal(state.current.bpm, 104, 'Redo reste 100 % fonctionnel après une mise à jour silencieuse DSP');
  console.log('  OK : Pile future (canRedo) 100 % préservée face aux retours asynchrones DSP');
}

// -----------------------------------------------------------------------------
// TEST 7 : Contrôle des plafonds de lignes spécifiques & absence de code mort
// -----------------------------------------------------------------------------
console.log('=== TEST 7 : Plafonds de lignes spécifiques & suppression de useStepsHistory.ts ===');
{
  assert.equal(
    fs.existsSync(path.resolve('src/hooks/useStepsHistory.ts')),
    false,
    'src/hooks/useStepsHistory.ts ne doit plus exister (code mort supprimé)'
  );
  const budgets = [
    ['src/utils/projectHistorySnapshot.ts', 75],
    ['src/hooks/useProjectHistory.ts', 115],
    ['src/context/ToadaProjectContext.tsx', 140],
    ['src/hooks/useArrayHistory.ts', 60],
    ['src/hooks/useGlobalUndoShortcuts.ts', 65],
    ['src/components/header/HeaderUndoRedoButtons.tsx', 70],
    ['src/components/icons/CordelActionIcons.tsx', 70],
  ];
  for (const [relPath, maxLines] of budgets) {
    const content = fs.readFileSync(path.resolve(relPath), 'utf8').replace(/\r\n/g, '\n').replace(/\n$/, '');
    const count = content.split('\n').length;
    assert.ok(count < maxLines, `${relPath} fait ${count} lignes (attendu < ${maxLines})`);
    console.log(`  - ${relPath} : ${count} L (< ${maxLines} L)`);
  }
}

console.log('\n✅ test_project_undo_redo : TOUS LES TESTS PASSENT À 100 % !');
