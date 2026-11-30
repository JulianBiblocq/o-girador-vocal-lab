/**
 * scripts/test_desktop_melodia_rhythm_syllables.mjs
 * Suite de vérification des 3 améliorations ergonomiques Desktop (Livrets 3 & 4) :
 * 1. Pleine largeur Studio (max-w-[96vw] 2xl:max-w-[1860px]) + hauteur utile PianoRollEditor (min-h-[380px] lg:h-[460px]).
 * 2. Cellule rythmique 1-clic (BeatRhythmPresetBar + BeatRhythmPopover + beatRhythmHelpers < 125 lignes chacun).
 * 3. Dégagement total des syllabes (PianoRollSyllablesRow : couture <-> au survol uniquement, px-1 font-semibold tracking-tight).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import './resolve-ts.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'src');

function countLines(relPath) {
  const txt = fs.readFileSync(path.join(SRC, relPath), 'utf8');
  return txt.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n').length;
}

const {
  MARACATU_BEAT_PRESETS,
  applyBeatRhythmPreset,
  clearBeatToSilence,
  toggleBeatSubdivision,
  analyzeBeatRhythmCell,
} = await import('../src/components/livret-melodia/BeatRhythmPresetBar.tsx');

console.log('=== TEST 1 : EXPANSION PLEINE LARGEUR STUDIO & HAUTEUR PIANO ROLL ===');
{
  const appSrc = fs.readFileSync(path.join(SRC, 'App.tsx'), 'utf8');
  const melodiaSrc = fs.readFileSync(path.join(SRC, 'components/livret-melodia/LivretMelodia.tsx'), 'utf8');
  const calageSrc = fs.readFileSync(path.join(SRC, 'components/livret-calage/LivretCalage.tsx'), 'utf8');
  const editorSrc = fs.readFileSync(path.join(SRC, 'components/livret-melodia/PianoRollEditor.tsx'), 'utf8');

  assert.ok(appSrc.includes('max-w-[96vw] 2xl:max-w-[1860px] mx-auto px-2 sm:px-4 lg:px-6'), 'App.tsx élargit Livrets 3 & 4 en max-w-[96vw] 2xl:max-w-[1860px]');
  assert.ok(!melodiaSrc.includes('max-w-6xl') && melodiaSrc.includes('max-w-[96vw] 2xl:max-w-[1860px]'), 'LivretMelodia.tsx ne bride plus à max-w-6xl');
  assert.ok(!calageSrc.includes('max-w-5xl') && calageSrc.includes('max-w-[96vw] 2xl:max-w-[1860px]'), 'LivretCalage.tsx ne bride plus à max-w-5xl');
  assert.ok(editorSrc.includes('min-h-[380px]') && editorSrc.includes('lg:h-[460px]'), 'PianoRollEditor augmente sa hauteur utile à min-h-[380px] lg:h-[460px]');
  assert.ok(editorSrc.includes('ResizeObserver') && editorSrc.includes('KEYBOARD_WIDTH'), 'PianoRollEditor aligne dynamiquement KEYBOARD_WIDTH + gridWidth');
  console.log('  ✅ Test 1 OK');
}

console.log('=== TEST 2 : CELLULE RYTHMIQUE 1-CLIC & POP-OVER CORDEL (< 125 LIGNES) ===');
{
  for (const rel of [
    'components/livret-melodia/BeatRhythmPresetBar.tsx',
    'components/livret-melodia/BeatRhythmPopover.tsx',
    'components/livret-melodia/beatRhythmHelpers.ts',
  ]) {
    const n = countLines(rel);
    assert.ok(n < 125, `${rel} doit faire < 125 lignes (observé : ${n})`);
  }

  // Temps 100 % silencieux vs tenue traversante
  const emptySteps = Array.from({ length: 8 }, (_, idx) => ({
    stepIndex: idx, active: false, isTie: false, note: 'C4', midiNumber: 0, syllable: '',
  }));
  const silentCell = analyzeBeatRhythmCell(emptySteps, 0, 4);
  assert.equal(silentCell.isSilent, true);
  assert.equal(silentCell.matchedPresetId, 'silence');
  assert.equal(silentCell.badgeLabel, '');

  // Mini-pavés 1-clic : activer 1re et 3e subdivisions -> "1 - 3", puis désactiver -> silence
  const afterPad1 = toggleBeatSubdivision(emptySteps, 0, 0, 4);
  assert.equal(analyzeBeatRhythmCell(afterPad1, 0, 4).badgeLabel, '1');
  const afterPad13 = toggleBeatSubdivision(afterPad1, 0, 2, 4);
  assert.equal(analyzeBeatRhythmCell(afterPad13, 0, 4).badgeLabel, '1 - 3');
  assert.equal(analyzeBeatRhythmCell(afterPad13, 0, 4).matchedPresetId, '1-3');
  const afterPad134 = toggleBeatSubdivision(afterPad1, 0, 3, 4);
  assert.equal(analyzeBeatRhythmCell(afterPad134, 0, 4).badgeLabel, '1 - 4', 'Pattern personnalisé lisible "1 - 4"');

  // Presets : 1---, 1-2-4, _2-3-4, 1-2-3-4, triplet, silence
  const s1Full = applyBeatRhythmPreset(afterPad13, 0, '1---', 4);
  assert.equal(analyzeBeatRhythmCell(s1Full, 0, 4).badgeLabel, '1───');
  // Cliquer le 3e mini-pavé (tenue ━) sur 1─── le coupe en attaque "1 - 3" !
  const splitFromTie = toggleBeatSubdivision(s1Full, 0, 2, 4);
  assert.equal(analyzeBeatRhythmCell(splitFromTie, 0, 4).badgeLabel, '1 - 3');

  const s124 = applyBeatRhythmPreset(s1Full, 0, '1-2-4', 4);
  assert.equal(analyzeBeatRhythmCell(s124, 0, 4).badgeLabel, '1 - 2 - 4');
  const sRest234 = applyBeatRhythmPreset(s124, 0, '_2-3-4', 4);
  assert.equal(analyzeBeatRhythmCell(sRest234, 0, 4).badgeLabel, '_ 2 - 3 - 4');
  const s1234 = applyBeatRhythmPreset(sRest234, 0, '1-2-3-4', 4);
  assert.equal(analyzeBeatRhythmCell(s1234, 0, 4).badgeLabel, '1-2-3-4');
  const sTrip = applyBeatRhythmPreset(s124, 0, 'triplet', 4);
  assert.equal(analyzeBeatRhythmCell(sTrip, 0, 4).badgeLabel, '³(1-2-3)');

  // Tenue traversante sur le temps 2 -> jamais marquée comme temps 100 % silencieux
  const withThroughTie = s1Full.map((st, idx) => (idx >= 4 ? { ...st, active: true, isTie: true, note: '───', midiNumber: 60 } : st));
  const throughCell = analyzeBeatRhythmCell(withThroughTie, 1, 4);
  assert.equal(throughCell.isSilent, false);
  assert.equal(throughCell.badgeLabel, '───');

  // Silence nettoie aussi une éventuelle tenue orpheline débordant sur le temps suivant
  const silenced = clearBeatToSilence(withThroughTie, 0, 4);
  assert.equal(analyzeBeatRhythmCell(silenced, 0, 4).isSilent, true);
  assert.equal(analyzeBeatRhythmCell(silenced, 1, 4).isSilent, true);
  assert.equal(MARACATU_BEAT_PRESETS.length, 6);
  console.log('  ✅ Test 2 OK');
}

console.log('=== TEST 3 : DÉGAGEMENT TOTAL DES SYLLABES (COUTURE <-> AU SURVOL UNIQUEMENT) ===');
{
  const syllSrc = fs.readFileSync(path.join(SRC, 'components/livret-melodia/PianoRollSyllablesRow.tsx'), 'utf8');
  const popSrc = fs.readFileSync(path.join(SRC, 'components/livret-melodia/BeatRhythmPopover.tsx'), 'utf8');
  assert.ok(syllSrc.includes('group/seam') && syllSrc.includes('opacity-0') && syllSrc.includes('group-hover/seam:opacity-100'), 'Le bouton de liaison <-> est masqué au repos et révélé au survol exact de la couture');
  assert.ok(syllSrc.includes('px-1 text-center') && syllSrc.includes('font-semibold tracking-tight'), 'Style optimisé sur les inputs de syllabes courtes');
  assert.ok(syllSrc.includes('stroke="currentColor"') && popSrc.includes('fill="currentColor"'), 'Icônes <svg> monochromes currentColor');
  const colorEmojiRe = /[\u{1F300}-\u{1FAFF}]/u;
  assert.ok(!colorEmojiRe.test(syllSrc) && !colorEmojiRe.test(popSrc), 'Aucun emoji couleur 3D');
  console.log('  ✅ Test 3 OK');
}

console.log('\n🎉 TOUS LES TESTS DESKTOP LIVRETS 3 & 4 (LARGEUR, RYTHME 1-CLIC & SYLLABES) SONT PASSÉS !');
