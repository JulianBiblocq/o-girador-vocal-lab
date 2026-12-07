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
const {
  createHighPass80HzPcm,
  evaluateSubOctaveHarmonicSupport,
  SUB_OCTAVE_ODD_EVEN_THRESHOLD,
} = await import('../src/audio/yinHarmonicValidator.ts');
const { resolveGhostAnalysisCutoffs, DEFAULT_ANALYSIS_LOWPASS_HZ } = await import('../src/audio/pitchAnalysisPreFilter.ts');
const { extractContinuousPitchCurve } = await import('../src/audio/pitchExtractor.ts');
const { extractPatternMelodicData } = await import('../src/audio/melodicExtractionHelper.ts');
const { computeCurvePhraseModalMidi, rectifySubOctaveSyllableDrops } = await import('../src/audio/pitchOctaveGuider.ts');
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
  // Vérification des coupures du pré-filtre fantôme (~900 Hz LP, max(85, ambitusMinHz * 0.88) HP)
  const cutoffs = resolveGhostAnalysisCutoffs({ minHz: 110, maxHz: 349.23, isFromAmbitusTest: true });
  assert.ok(cutoffs.lpCutoffHz >= DEFAULT_ANALYSIS_LOWPASS_HZ && cutoffs.lpCutoffHz >= 900, `LP >= 900 Hz (reçu ${cutoffs.lpCutoffHz})`);
  assert.ok(Math.abs(cutoffs.hpCutoffHz - 110 * 0.88) < 0.01, `HP = max(85, 110*0.88)=96.8 Hz (reçu ${cutoffs.hpCutoffHz})`);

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

  const hpDo4 = createHighPass80HzPcm(pcmDo4WithFry, sr, 80);
  const specDo4 = evaluateSubOctaveHarmonicSupport(hpDo4, Math.floor(1.0 * sr), sr, fDo3);
  assert.ok(specDo4.oddEvenRatio < SUB_OCTAVE_ODD_EVEN_THRESHOLD, `Ratio impair/pair fantôme attendu < 0.26, obtenu ${specDo4.oddEvenRatio.toFixed(3)}`);
  assert.equal(specDo4.isPhantomSubOctave, true);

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
  assert.ok(activeBricksDo4.length >= 4, `Attendu au moins 4 briques actives, obtenu ${activeBricksDo4.length}`);
  for (const b of activeBricksDo4) {
    assert.equal(b.midiNumber, 60, `Chaque brique doit être sur Do4 (MIDI 60), reçu ${b.note} (MIDI ${b.midiNumber})`);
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

  const hpDo3 = createHighPass80HzPcm(pcmTrueDo3, sr, 80);
  const specDo3 = evaluateSubOctaveHarmonicSupport(hpDo3, Math.floor(1.0 * sr), sr, fDo3);
  assert.ok(specDo3.oddEvenRatio >= SUB_OCTAVE_ODD_EVEN_THRESHOLD, `Vrai Do3 doit avoir ratio >= 0.26, obtenu ${specDo3.oddEvenRatio.toFixed(3)}`);
  assert.equal(specDo3.isPhantomSubOctave, false);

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
  assert.ok(activeBricksDo3.length >= 3);
  for (const b of activeBricksDo3) {
    assert.equal(b.midiNumber, 48, `Vrai Do3 reconnu sur MIDI 48 (reçu ${b.midiNumber})`);
  }

  // 2C. Centre modal hors 15 % graves & repliement syllabique +12 ST
  const modalCurve = [
    // 12 % de trames graves parasites de fin de souffle (MIDI 48)
    { timeSec: 0.05, midiFloat: 48, voiced: true, rms: 0.03, confidence: 0.45 },
    { timeSec: 0.06, midiFloat: 48, voiced: true, rms: 0.03, confidence: 0.45 },
    // 88 % de trames franches sur C4 (MIDI 60)
    ...Array.from({ length: 18 }, (_, k) => ({ timeSec: 0.1 + k * 0.02, midiFloat: 60, voiced: true, rms: 0.22, confidence: 0.94 })),
  ];
  assert.equal(Math.round(computeCurvePhraseModalMidi(modalCurve)), 60);
  const rectified = rectifySubOctaveSyllableDrops({
    decoded: [
      { chosenMidi: 60, altMidi: 61, isUncertain: false, pitchConfidence: 0.92 },
      { chosenMidi: 48, altMidi: 49, isUncertain: true, pitchConfidence: 0.42 },
      { chosenMidi: 60, altMidi: 59, isUncertain: false, pitchConfidence: 0.91 },
    ],
    windows: [
      { rootIndex: 0, endIndex: 0, audioStartSec: 0.15, audioEndSec: 0.30, hasVoicedIsland: true },
      { rootIndex: 1, endIndex: 1, audioStartSec: 0.30, audioEndSec: 0.45, hasVoicedIsland: true },
      { rootIndex: 2, endIndex: 2, audioStartSec: 0.45, audioEndSec: 0.60, hasVoicedIsland: true },
    ],
    pitchCurve: modalCurve,
    pcm: pcmDo4WithFry,
    sampleRate: sr,
    ambitusFloorMidi: 52,
    maxMidi: 84,
  });
  assert.equal(rectified[1].chosenMidi, 60, 'Syllabe tombée à -12 ST sans support spectral repliée automatiquement à +12 ST (MIDI 60)');
  console.log(`  ✅ Volet 2 OK (Do4+8%Fry -> 100% MIDI 60 [ratio=${specDo4.oddEvenRatio.toFixed(3)}], Vrai Do3 -> 100% MIDI 48 [ratio=${specDo3.oddEvenRatio.toFixed(3)}])`);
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
