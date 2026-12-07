/**
 * scripts/test_pianoroll_zoom_and_suboctave.mjs
 * Suite de validation des 3 correctifs ergonomiques & acoustiques du Livret 4 (Piano Roll) :
 * 1. Clavier gauche 64px sticky (`PianoRollStickyKeysCanvas.tsx` < 115 L) + retour temps réel note jouée.
 * 2. Anti-Sous-Octave (-12 ST) : Do4 (261.6 Hz) + 8 % fry à Do3 (130.8 Hz) -> 100 % Do4 (MIDI 60, 0 brique Do3),
 *    tandis qu'un vrai Do3 (130.8 Hz avec harmoniques 1, 2, 3) -> 100 % Do3 (MIDI 48).
 * 3. Ancrage mathématique du zoom sur `playheadSec = 5.2 s` (pattern 8.0 s) : 1x -> 4x -> 8x conserve
 *    `playheadXNew - newScrollLeft` strictement identique au pixel près.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import './resolve-ts.mjs';
import { countUsefulLines, getUsefulLineCeiling } from '../.agents/hooks/pre_write_guard.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'src');

function countFileUsefulLines(relFromSrc) {
  const txt = fs.readFileSync(path.join(SRC, relFromSrc), 'utf8');
  return countUsefulLines(txt);
}

// Polyfill localStorage en mémoire pour Node
const memStore = new Map();
globalThis.localStorage = {
  getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
  setItem: (k, v) => memStore.set(k, String(v)),
  removeItem: (k) => memStore.delete(k),
  clear: () => memStore.clear(),
};

const { resolveActiveMidiAtSec } = await import('../src/components/livret-melodia/PianoRollStickyKeysCanvas.tsx');
const { secToGridX, computePlayheadAnchoredScrollLeft } = await import('../src/components/livret-melodia/usePianoRollViewport.ts');
const { decimateZeroPhase5200Hz, SwipeErbFrameScorer } = await import('../src/audio/swipeErbPitchScorer.ts');
const { extractContinuousPitchCurve } = await import('../src/audio/pitchExtractor.ts');
const { extractPatternMelodicData } = await import('../src/audio/melodicExtractionHelper.ts');
const { computeAnalyticalPhraseModalMidi } = await import('../src/audio/globalViterbiF0Tracker.ts');
const { isVoicedPitchPoint } = await import('../src/audio/pitchCurveCleaner.ts');

console.log('=== VOLET 1 : CLAVIER STICKY 64PX (< 115 L) & RETOUR VISUEL TEMPS RÉEL ===');
{
  const keysLines = countFileUsefulLines('components/livret-melodia/PianoRollStickyKeysCanvas.tsx');
  const vpLines = countFileUsefulLines('components/livret-melodia/usePianoRollViewport.ts');
  const edLines = countFileUsefulLines('components/livret-melodia/PianoRollEditor.tsx');
  const keysCeiling = getUsefulLineCeiling('src/components/livret-melodia/PianoRollStickyKeysCanvas.tsx');
  const vpCeiling = getUsefulLineCeiling('src/components/livret-melodia/usePianoRollViewport.ts');
  const edCeiling = getUsefulLineCeiling('src/components/livret-melodia/PianoRollEditor.tsx');
  assert.ok(keysLines <= keysCeiling, `PianoRollStickyKeysCanvas.tsx doit faire <= ${keysCeiling} L utiles (observé : ${keysLines})`);
  assert.ok(vpLines <= vpCeiling, `usePianoRollViewport.ts doit faire <= ${vpCeiling} L utiles (observé : ${vpLines})`);
  assert.ok(edLines <= edCeiling, `PianoRollEditor.tsx doit faire <= ${edCeiling} L utiles (observé : ${edLines})`);

  const keysSrc = fs.readFileSync(path.join(SRC, 'components/livret-melodia/PianoRollStickyKeysCanvas.tsx'), 'utf8');
  const headerSrc = fs.readFileSync(path.join(SRC, 'components/livret-melodia/PianoRollStickyHeader.tsx'), 'utf8');
  const syllSrc = fs.readFileSync(path.join(SRC, 'components/livret-melodia/PianoRollSyllablesRow.tsx'), 'utf8');
  const rhythmSrc = fs.readFileSync(path.join(SRC, 'components/livret-melodia/BeatRhythmPresetBar.tsx'), 'utf8');
  const editorSrc = fs.readFileSync(path.join(SRC, 'components/livret-melodia/PianoRollEditor.tsx'), 'utf8');

  assert.ok(keysSrc.includes('sticky left-0 z-20') && keysSrc.includes('KEYBOARD_WIDTH') && keysSrc.includes('ctx.scale(dpr, dpr)'));
  assert.ok(headerSrc.includes('sticky left-0 z-20') && headerSrc.includes('bg-[var(--cordel-panel)]'));
  assert.ok(syllSrc.includes('sticky left-0 z-20') && syllSrc.includes('bg-[var(--cordel-panel)]'));
  assert.ok(rhythmSrc.includes('sticky left-0 z-20') && rhythmSrc.includes('bg-[var(--cordel-panel)]'));
  assert.ok(editorSrc.includes('PianoRollStickyKeysCanvas') && editorSrc.includes('pianoroll-sticky-left'));

  // Test unitaire de resolveActiveMidiAtSec (note attaquée + tenue + silence)
  const mockSteps = Array.from({ length: 16 }, (_, i) => ({
    stepIndex: i,
    active: i >= 4 && i <= 6,
    isTie: i > 4 && i <= 6,
    note: i === 4 ? 'E4' : (i > 4 && i <= 6 ? '───' : ''),
    midiNumber: i >= 4 && i <= 6 ? 64 : 0,
    velocity: i >= 4 && i <= 6 ? 100 : 0,
    decay: 0.15,
  }));
  // bpm = 100 => beatDur = 0.6s, stepDur = 0.15s, hasAnacrusis = false, t1OffsetSec = 0 => pas 4..6 couvre [0.60s, 1.05s[
  assert.equal(resolveActiveMidiAtSec(mockSteps, 0.20, false, 0, 100, 4, 4), null, 'Pas silencieux -> null');
  assert.equal(resolveActiveMidiAtSec(mockSteps, 0.65, false, 0, 100, 4, 4), 64, 'Attaque E4 -> MIDI 64');
  assert.equal(resolveActiveMidiAtSec(mockSteps, 0.95, false, 0, 100, 4, 4), 64, 'Tenue E4 -> MIDI 64');
  console.log(`  ✅ Volet 1 OK (StickyKeys=${keysLines}L, Viewport=${vpLines}L, Editor=${edLines}L)`);
}

console.log('\n=== VOLET 2 : ANTI-SOUS-OCTAVE (-12 ST) — DO4 + 8% FRY DO3 VS VRAI DO3 ===');
{
  const sr = 48000;
  // 2A. Signal chanté sur Do4 (261.626 Hz, MIDI 60) avec 8 % de fry/jitter sous-harmonique à Do3 (130.813 Hz, MIDI 48)
  const bpm = 100; // beat = 0.6s, 1 mesure sans anacrouse
  const durSec = 2.8;
  const fDo4 = 261.625565;
  const fDo3 = 130.812783;
  const pcmDo4WithFry = new Float32Array(Math.floor(sr * durSec));
  let phaseDo4 = 0, phaseDo3 = 0.4;
  for (let i = Math.floor(0.15 * sr); i < Math.floor(2.55 * sr); i++) {
    const t = i / sr;
    const vibratoRatio = 1 + 0.003 * Math.sin(2 * Math.PI * 5.5 * t);
    phaseDo4 += (2 * Math.PI * fDo4 * vibratoRatio) / sr;
    phaseDo3 += (2 * Math.PI * fDo3 * vibratoRatio) / sr;
    // Voix Do4 (fondamentale 1.0 + H2 0.55 + H3 0.25) + léger fry 8 % à Do3 (130.8 Hz)
    const sig =
      1.00 * Math.sin(phaseDo4) +
      0.55 * Math.sin(2 * phaseDo4 + 0.2) +
      0.25 * Math.sin(3 * phaseDo4 + 0.5) +
      0.08 * Math.sin(phaseDo3);
    pcmDo4WithFry[i] = 0.22 * sig;
  }

  const decDo4 = decimateZeroPhase5200Hz(pcmDo4WithFry, sr);
  const swipeDo4 = new SwipeErbFrameScorer(decDo4.sampleRate, 440);
  swipeDo4.analyzeFrame(decDo4.samples, Math.floor(1.0 * decDo4.sampleRate), 4);
  const scoreDo4At60 = swipeDo4.scoreAtMidi(60);
  const scoreDo4At48 = swipeDo4.scoreAtMidi(48);
  assert.ok(scoreDo4At60 > scoreDo4At48 + 0.15, `SWIPE' rejette nativement la sous-octave Do3 (${scoreDo4At48.toFixed(3)}) face à Do4 (${scoreDo4At60.toFixed(3)})`);

  const extDo4 = extractPatternMelodicData({
    rawPCM: pcmDo4WithFry, sampleRate: sr, bpm, timeSignature: '4/4', measuresCount: 1, beatsPerMeasure: 4,
    beatResolutions: [4, 4, 4, 4], hasAnacrusis: false, referencePitch: 'C4', t1OffsetSec: 0.15,
    assignedLyricsText: 'La la la la', enablePhaseLock: false,
  });

  const voicedDo4 = extDo4.pitchCurve.filter((p) => isVoicedPitchPoint(p) && p.timeSec >= 0.22 && p.timeSec <= 2.45);
  assert.ok(voicedDo4.length >= 60, `Attendu >= 60 trames voisées sur Do4, obtenu ${voicedDo4.length}`);
  const framesAtDo3 = voicedDo4.filter((p) => Math.round(p.midiFloat) === 48).length;
  const framesAtDo4 = voicedDo4.filter((p) => Math.round(p.midiFloat) === 60).length;
  assert.equal(framesAtDo3, 0, `Zéro trame ne doit décrocher sur Do3 (MIDI 48), obtenu ${framesAtDo3}`);
  assert.equal(framesAtDo4, voicedDo4.length, `100 % des trames voisées doivent être sur Do4 (MIDI 60) : ${framesAtDo4}/${voicedDo4.length}`);

  const activeBricksDo4 = extDo4.mainSteps.filter((s) => s.active && s.note !== '───');
  const activeStepsDo4 = extDo4.mainSteps.filter((s) => s.active);
  assert.ok(activeBricksDo4.length >= 1, `Attendu au moins 1 brique active continue, obtenu ${activeBricksDo4.length}`);
  assert.ok(activeStepsDo4.length >= 12, `Attendu au moins 12 pas actifs sur 2.4 s, obtenu ${activeStepsDo4.length}`);
  for (const b of activeStepsDo4) {
    assert.equal(b.midiNumber, 60, `Chaque pas actif doit être sur Do4 (MIDI 60), reçu ${b.note} (MIDI ${b.midiNumber})`);
  }

  // 2B. Vraie note chantée à Do3 (130.8 Hz, MIDI 48) avec ses harmoniques 1, 2, 3
  const pcmTrueDo3 = new Float32Array(Math.floor(sr * durSec));
  for (let i = Math.floor(0.15 * sr); i < Math.floor(2.55 * sr); i++) {
    const t = i / sr;
    const sig =
      0.65 * Math.sin(2 * Math.PI * fDo3 * t) +
      0.85 * Math.sin(2 * Math.PI * (2 * fDo3) * t + 0.3) +
      0.45 * Math.sin(2 * Math.PI * (3 * fDo3) * t + 0.7) +
      0.20 * Math.sin(2 * Math.PI * (4 * fDo3) * t + 0.1);
    pcmTrueDo3[i] = 0.22 * sig;
  }

  const decDo3 = decimateZeroPhase5200Hz(pcmTrueDo3, sr);
  const swipeDo3 = new SwipeErbFrameScorer(decDo3.sampleRate, 440);
  swipeDo3.analyzeFrame(decDo3.samples, Math.floor(1.0 * decDo3.sampleRate), 4);
  const scoreDo3At48 = swipeDo3.scoreAtMidi(48);
  const scoreDo3At60 = swipeDo3.scoreAtMidi(60);
  assert.ok(scoreDo3At48 > scoreDo3At60, `SWIPE' valide nativement le vrai Do3 (${scoreDo3At48.toFixed(3)} > ${scoreDo3At60.toFixed(3)})`);

  const curveDo3 = extractContinuousPitchCurve(pcmTrueDo3, {
    sampleRate: sr, totalDurationSec: durSec, vocalBounds: { minMidi: 43, maxMidi: 67, comfortMidi: 52 },
  });
  const voicedDo3 = curveDo3.filter((p) => isVoicedPitchPoint(p) && p.timeSec >= 0.22 && p.timeSec <= 2.45);
  assert.ok(voicedDo3.length >= 60);
  assert.ok(voicedDo3.every((p) => Math.round(p.midiFloat) === 48), '100 % des trames du vrai Do3 reconnues sur MIDI 48 (Do3)');

  const extDo3 = extractPatternMelodicData({
    rawPCM: pcmTrueDo3, sampleRate: sr, bpm, timeSignature: '4/4', measuresCount: 1, beatsPerMeasure: 4,
    beatResolutions: [4, 4, 4, 4], hasAnacrusis: false, referencePitch: 'C3', t1OffsetSec: 0.15,
    vocalBounds: { minMidi: 43, maxMidi: 67, comfortMidi: 52 }, assignedLyricsText: 'Do grave franc', enablePhaseLock: false,
  });
  const activeBricksDo3 = extDo3.mainSteps.filter((s) => s.active && s.note !== '───');
  const activeStepsDo3 = extDo3.mainSteps.filter((s) => s.active);
  assert.ok(activeBricksDo3.length >= 1, `Attendu au moins 1 brique active sur le vrai Do3, obtenu ${activeBricksDo3.length}`);
  assert.ok(activeStepsDo3.length >= 12, `Attendu au moins 12 pas actifs sur 2.4 s, obtenu ${activeStepsDo3.length}`);
  for (const b of activeStepsDo3) {
    assert.equal(b.midiNumber, 48, `Vrai Do3 reconnu sur MIDI 48 (reçu ${b.midiNumber})`);
  }

  // 2C. Centre modal analytique robuste aux trames parasites de fin de souffle
  const modalCurve = [
    { timeSec: 0.05, midiFloat: 48, voiced: true, rms: 0.03, confidence: 0.45 },
    { timeSec: 0.06, midiFloat: 48, voiced: true, rms: 0.03, confidence: 0.45 },
    ...Array.from({ length: 18 }, (_, k) => ({ timeSec: 0.1 + k * 0.02, midiFloat: 60, voiced: true, rms: 0.22, confidence: 0.94 })),
  ];
  assert.equal(Math.round(computeAnalyticalPhraseModalMidi(modalCurve)), 60);
  console.log(`  ✅ Volet 2 OK (Do4+8%Fry -> 100% MIDI 60 [SWIPE=${scoreDo4At60.toFixed(3)}], Vrai Do3 -> 100% MIDI 48 [SWIPE=${scoreDo3At48.toFixed(3)}])`);
}

console.log('\n=== VOLET 3 : TEST MATHÉMATIQUE D’ANCRAGE DU ZOOM SUR PLAYHEADSEC (8.0s, playhead = 5.2s) ===');
{
  const gridDurationSec = 8.0;
  const playheadSec = 5.2;
  const viewportGridWidth = 640;

  // État initial : zoom 1x (gridWidth = 640, scrollLeft = 0)
  const w1 = viewportGridWidth * 1;
  const scroll1 = 0;
  const playheadX1 = secToGridX(playheadSec, w1, 0, gridDurationSec);
  const initialScreenOffsetPx = playheadX1 - scroll1;
  assert.equal(playheadX1, 416, 'À 1x sur 640px, playheadSec=5.2s/8.0s est à X = 416px');

  // Passage de zoom 1x -> 4x
  const w4 = viewportGridWidth * 4;
  const z4 = computePlayheadAnchoredScrollLeft({
    oldGridWidth: w1, newGridWidth: w4, viewportGridWidth, oldScrollLeft: scroll1,
    playheadSec, tGridStart: 0, gridDurationSec,
  });
  const screenOffsetAt4x = z4.playheadXNew - z4.newScrollLeft;
  assert.ok(
    Math.abs(screenOffsetAt4x - initialScreenOffsetPx) < 1e-9,
    `Zoom 1x -> 4x : playheadXNew - newScrollLeft doit rester à ${initialScreenOffsetPx}px (obtenu ${screenOffsetAt4x}px)`
  );

  // Passage de zoom 4x -> 8x
  const w8 = viewportGridWidth * 8;
  const z8 = computePlayheadAnchoredScrollLeft({
    oldGridWidth: w4, newGridWidth: w8, viewportGridWidth, oldScrollLeft: z4.newScrollLeft,
    playheadSec, tGridStart: 0, gridDurationSec,
  });
  const screenOffsetAt8x = z8.playheadXNew - z8.newScrollLeft;
  assert.ok(
    Math.abs(screenOffsetAt8x - initialScreenOffsetPx) < 1e-9,
    `Zoom 4x -> 8x : playheadXNew - newScrollLeft doit rester à ${initialScreenOffsetPx}px (obtenu ${screenOffsetAt8x}px)`
  );

  // Passage inverse 8x -> 2x -> 1x
  const w2 = viewportGridWidth * 2;
  const z2 = computePlayheadAnchoredScrollLeft({
    oldGridWidth: w8, newGridWidth: w2, viewportGridWidth, oldScrollLeft: z8.newScrollLeft,
    playheadSec, tGridStart: 0, gridDurationSec,
  });
  assert.ok(Math.abs((z2.playheadXNew - z2.newScrollLeft) - initialScreenOffsetPx) < 1e-9, 'Zoom 8x -> 2x conserve aussi la position écran exacte');

  // Si playhead hors écran (ex: scrollLeft=0 à 4x alors que playheadX=1664 > 640), centrage automatique à 50 % du viewport
  const zOffscreen = computePlayheadAnchoredScrollLeft({
    oldGridWidth: w4, newGridWidth: w8, viewportGridWidth, oldScrollLeft: 0,
    playheadSec, tGridStart: 0, gridDurationSec,
  });
  assert.ok(Math.abs((zOffscreen.playheadXNew - zOffscreen.newScrollLeft) - viewportGridWidth * 0.5) < 1e-9, 'Playhead hors écran recentrée à 50 % du viewport');

  // Priorité 2 : aucune barre placée (playheadSec = 0) -> ancrage sous la souris
  const zMouse = computePlayheadAnchoredScrollLeft({
    oldGridWidth: w1, newGridWidth: w4, viewportGridWidth, oldScrollLeft: 0,
    playheadSec: 0, tGridStart: 0, gridDurationSec, mouseGridX: 200,
  });
  assert.ok(Math.abs((0.3125 * w4 - zMouse.newScrollLeft) - 200) < 1e-9, 'Sans playhead, ancrage exact sous le curseur souris');
  console.log(`  ✅ Volet 3 OK (Offset écran conservé au pixel près : 1x=${initialScreenOffsetPx}px -> 4x=${screenOffsetAt4x}px -> 8x=${screenOffsetAt8x}px)`);
}

console.log('\n🎉 TOUS LES TESTS PIANO ROLL STICKY KEYS, ANTI-SOUS-OCTAVE (-12 ST) & ZOOM ANCRÉ PLAYHEAD SONT PASSÉS !');
