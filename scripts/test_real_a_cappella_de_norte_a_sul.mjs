/**
 * test_real_a_cappella_de_norte_a_sul.mjs
 * Validation E2E du Lot 7 sur le fichier audio réel *De Norte a Sul* (Puxador, 88 BPM, a cappella).
 * Décode le fichier `.ogg` (ou `.wav` direct) en PCM mono `Float32Array`, découpe les 7 phrases Puxador,
 * exécute l'analyseur conjoint `(Tonalité Lisible + Accordage Cents)` et affiche le tableau syllabique détaillé.
 */
import './resolve-ts.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

// Polyfill minimal localStorage pour l'exécution Node.js pure
if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
    clear: () => mem.clear(),
  };
}

const tsImport = (p) => import(new URL(p, import.meta.url).href);

const DEFAULT_AUDIO_PATH = 'E:\\Samambaia\\toada-VX\\de norte a sul puxador.ogg';

function findFfmpegBinary() {
  const candidates = [
    process.env.FFMPEG_PATH,
    'ffmpeg',
    'C:\\Program Files\\Steinberg\\Cubase 15\\Externals\\FFmpeg\\5.1.1\\ffmpeg.exe',
    'E:\\o-girador\\o-girador-organizador\\functions\\node_modules\\ffmpeg-static\\ffmpeg.exe',
  ].filter(Boolean);
  for (const cand of candidates) {
    if (cand === 'ffmpeg' || fs.existsSync(cand)) {
      try {
        execFileSync(cand, ['-version'], { stdio: 'ignore' });
        return cand;
      } catch {}
    }
  }
  throw new Error('Aucun binaire ffmpeg trouvé pour décoder le fichier .ogg');
}

function readWavMonoFloat32(filePath) {
  const buf = fs.readFileSync(filePath);
  const riff = buf.toString('ascii', 0, 4);
  if (riff !== 'RIFF') throw new Error(`WAV invalide : ${filePath}`);
  let off = 12;
  let channels = 1;
  let sampleRate = 44100;
  let bitsPerSample = 16;
  let audioFormat = 1;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') {
      audioFormat = buf.readUInt16LE(off + 8);
      channels = buf.readUInt16LE(off + 10);
      sampleRate = buf.readUInt32LE(off + 12);
      bitsPerSample = buf.readUInt16LE(off + 22);
    } else if (id === 'data') {
      const dataBuf = buf.subarray(off + 8, off + 8 + size);
      const frames = Math.floor(dataBuf.length / (channels * (bitsPerSample / 8)));
      const pcm = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let sum = 0;
        for (let c = 0; c < channels; c++) {
          const pos = (i * channels + c) * (bitsPerSample / 8);
          if (audioFormat === 3 && bitsPerSample === 32) sum += dataBuf.readFloatLE(pos);
          else if (bitsPerSample === 16) sum += dataBuf.readInt16LE(pos) / 32768;
          else if (bitsPerSample === 24) {
            const b0 = dataBuf[pos];
            const b1 = dataBuf[pos + 1];
            const b2 = dataBuf.readInt8(pos + 2);
            sum += ((b2 << 16) | (b1 << 8) | b0) / 8388608;
          }
        }
        pcm[i] = sum / channels;
      }
      return { pcm, sampleRate };
    }
    off += 8 + size + (size % 2);
  }
  throw new Error(`Chunk data introuvable dans ${filePath}`);
}

function loadAudioFileMono(filePath, targetSr = 44100) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Fichier audio introuvable : ${filePath}`);
  }
  if (path.extname(filePath).toLowerCase() === '.wav') {
    return readWavMonoFloat32(filePath);
  }
  const ffmpeg = findFfmpegBinary();
  const rawBuf = execFileSync(
    ffmpeg,
    ['-hide_banner', '-loglevel', 'error', '-i', filePath, '-ac', '1', '-ar', String(targetSr), '-f', 'f32le', 'pipe:1'],
    { maxBuffer: 64 * 1024 * 1024 }
  );
  const pcm = new Float32Array(rawBuf.buffer, rawBuf.byteOffset, Math.floor(rawBuf.byteLength / 4));
  return { pcm: new Float32Array(pcm), sampleRate: targetSr };
}

const { parseToadaDocument } = await tsImport('../src/utils/toadaSheetParser.ts');
const { generateToadaFromSheet } = await tsImport('../src/utils/toadaConductorGenerator.ts');
const { createDefaultToadaProject } = await tsImport('../src/types/toadaProject.types.ts');
const { normalizeToadaDoc } = await tsImport('../src/utils/toadaDocNormalizer.ts');
const { detectVocalPhrases } = await tsImport('../src/audio/silenceDetector.ts');
const { buildOrganizadorSlices, calculateInitialMasterGridOffsetSec } = await tsImport('../src/utils/slicerAlignmentHelper.ts');
const { executeBatchAssign } = await tsImport('../src/utils/slicerBatchAssigner.ts');
const { analyzeProjectACappellaKeyAndTuning, estimatePatternPhraseTuningCents } = await tsImport('../src/audio/aCappellaKeyAndTuningAnalyzer.ts');
const { reanalyzeNotesOnAlignedSyllables } = await tsImport('../src/audio/syllableGuidedPitchReanalyzer.ts');
const { buildAllowedPitchClasses } = await tsImport('../src/audio/scaleQuantizer.ts');
const { computeExpectedVocalEntryOffsetSec } = await tsImport('../src/audio/vocalOnsetDetector.ts');
const { resolveEffectivePatternTuningCents } = await tsImport('../src/utils/projectExtractionOptions.ts');
const { formatStoredNoteLabel, shouldPreferFlatsForScale } = await tsImport('../src/utils/enharmonicNoteFormatter.ts');
const { isBeatTriplet } = await tsImport('../src/utils/tripletBeatHelper.ts');
const { analyzeBeatRhythmCell } = await tsImport('../src/components/livret-melodia/beatRhythmHelpers.ts');
const { copyPatternElements } = await tsImport('../src/utils/patternModularCopier.ts');
const { renderFullSongPcm } = await tsImport('../src/utils/fullSongWavExporter.ts');
const { extractContinuousPitchCurve } = await tsImport('../src/audio/pitchExtractor.ts');

const audioPath = process.argv[2] || DEFAULT_AUDIO_PATH;
console.log(`🎧 Décodage audio réel : ${audioPath}`);
const { pcm, sampleRate } = loadAudioFileMono(audioPath, 44100);
console.log(`   -> ${pcm.length} échantillons (${(pcm.length / sampleRate).toFixed(2)} s @ ${sampleRate} Hz)`);

const doc = normalizeToadaDoc('de-norte-a-sul', {
  id: 'de-norte-a-sul',
  titre: 'De Norte a Sul',
  bpmDefaut: 88,
  signature: '4/4',
  grammarVersion: 2,
  rawTxtCode: `*[3]0 Negro [4]vem de Lu[1]anda [2]Trazen[3]_ do [4]o baque vir[1]ado [2]nação*
[3]0 Negro [4]vem de Lu[1]anda [2]Trazen[3]_ do o [4]baque vir[1]ado [2]nação [3]0 [4]0
*[1]0 [2]0 Trouxe a [3]caixa, [4]Trouxe o gon[1]guê*
*[1]0 [2]0 A ma[3]raca e o [4]tambor [1]_ [2]_ [3]_ [4]_*
*[1]0 Mais [2]é no [3]baque do [4]maracatu*
*[1]0 Es[2]trela Bri[3]lhante Brilha [4]de norte a sul*
*[1]0 [2]É no [3]baque do [4]maracatu*
*[1]0 [2]Sou batu[3]queiro de [4]Cangarussu*
[1]0 Mais [2]é no [3]baque do [4]maracatu
[1]0 Es[2]trela Bri[3]lhante Brilha [4]de norte a sul
[1]0 [2]É no [3]baque do [4]maracatu
[1]0 [2]Sou batu[3]queiro de [4]Cangarussu`,
  parolesOriginales: 'Negro vem de Luanda...',
});

const parsed = parseToadaDocument(doc, 'puxador');
const baseProj = generateToadaFromSheet(createDefaultToadaProject(), parsed, { bpm: 88 });
const detected = detectVocalPhrases(pcm, sampleRate);
const gridOffset = calculateInitialMasterGridOffsetSec(baseProj.patterns, 'puxador', 88, detected, baseProj.slots, 4, pcm, sampleRate, 'with_gaps');
const firstPux = baseProj.patterns.find((p) => p.role === 'puxador');
const expectedEntrySec = computeExpectedVocalEntryOffsetSec(88, firstPux.timeAnchors, true, 4);
const expectedEntryBeats = expectedEntrySec / (60 / 88);
console.log(`⏱️  Calage structurel Organizador (88 BPM) : T1 Maître = ${gridOffset.toFixed(2)} s | entrée anacrouse = ${expectedEntryBeats.toFixed(2)} temps`);
assert.ok(Math.abs(expectedEntryBeats - (-1.5)) < 0.01, `Entrée [3]0 Negro attendue à -1.5 temps, reçu ${expectedEntryBeats}`);
assert.ok(gridOffset >= 2.63 && gridOffset <= 2.73, `T1 Maître attendu ∈ [2.63, 2.73] s, reçu ${gridOffset}`);

const slices = buildOrganizadorSlices(baseProj.patterns, 'puxador', 88, detected, gridOffset, baseProj.slots, pcm, sampleRate, 'with_gaps');

const batch = executeBatchAssign({
  project: baseProj,
  masterPCM: pcm,
  sampleRate,
  segments: slices,
});
const tunedProject = batch.updatedProject;
const analysis = analyzeProjectACappellaKeyAndTuning(tunedProject.patterns, { lang: 'fr', referencePitchHz: 440 });

console.log('\n🎼 ANALYSE CONJOINTE A CAPPELLA (DE NORTE A SUL — LOT 7b) :');
console.log(`   -> Tonalité globale   : ${analysis.label} (${analysis.keySignatureBadge})`);
console.log(`   -> Accordage moyen    : ${analysis.vocalTuningCents >= 0 ? '+' : ''}${analysis.vocalTuningCents} cents`);
console.log(`   -> Confiance          : ${Math.round(analysis.confidence * 100)} % (${analysis.analyzedPatternsCount} phrases, ${analysis.totalNucleiCount} noyaux Prosogram)`);
console.log('   -> Alternatives       :', analysis.alternatives.map((a) => `${a.label} (${a.keySignatureBadge}, ${a.vocalTuningCents >= 0 ? '+' : ''}${a.vocalTuningCents}c)`));

const puxadorPatterns = tunedProject.patterns.filter((p) => p.role === 'puxador');
console.log('\n🎚️  DIAPASON CONTINU & MICRO-AJUSTEMENT ANALYTIQUE MIDI (7 phrases Puxador — Lot 8d) :');
console.table(
  puxadorPatterns.map((p, idx) => {
    const analytical = estimatePatternPhraseTuningCents(
      p,
      analysis.rootPitchClass,
      analysis.mode,
      analysis.vocalTuningCents,
      440
    );
    return {
      phrase: `#${idx + 1} ${p.name}`,
      measures: p.measuresCount,
      phraseTuningCents: p.phraseTuningCents === undefined ? 'none (0 saut)' : `${p.phraseTuningCents}c`,
      audioCents: `${resolveEffectivePatternTuningCents(tunedProject, p) >= 0 ? '+' : ''}${resolveEffectivePatternTuningCents(tunedProject, p)}c`,
      midiAnalyticalCents: typeof analytical === 'number' ? `${analytical >= 0 ? '+' : ''}${analytical}c` : 'n/a',
    };
  })
);

for (const pat of puxadorPatterns) {
  assert.equal(pat.phraseTuningCents, undefined, `Zéro phraseTuningCents audio sur ${pat.name}`);
  assert.equal(
    resolveEffectivePatternTuningCents(tunedProject, pat),
    tunedProject.vocalTuningCents,
    `Diapason audio continu unique sur ${pat.name}`
  );
  const analytical = estimatePatternPhraseTuningCents(
    pat,
    analysis.rootPitchClass,
    analysis.mode,
    analysis.vocalTuningCents,
    440
  );
  if (typeof analytical === 'number') {
    assert.ok(
      Math.abs(analytical - analysis.vocalTuningCents) <= 20,
      `Micro-ajustement analytique sur ${pat.name} (${analytical}c) doit rester dans ±20c du global (${analysis.vocalTuningCents}c)`
    );
  }
}

assert.ok(!(analysis.root === 'C#' && analysis.mode === 'major'), 'Ne doit JAMAIS élire Do# Majeur');
assert.equal(analysis.root, 'D', `Attendu Ré (D) lisible, reçu ${analysis.root} ${analysis.mode}`);
assert.equal(analysis.mode, 'natural_minor');
assert.ok(analysis.accidentalsCount <= 1, 'Armure lisible (<= 1 altération)');

const formatBricks = (pat) => {
  const all = [...(pat.anacrusisSteps || []), ...(pat.mainSteps || [])];
  return all
    .filter((s) => s.active && !s.isTie && s.note !== '───')
    .map((s) => ({
      stepIndex: s.stepIndex,
      syllable: (s.syllable || '').trim(),
      note: s.note,
      midiNumber: s.midiNumber,
      originalVoiceMidi: s.originalVoiceMidi,
      isUncertain: Boolean(s.isUncertain),
      alternativeNote: s.alternativeNote ?? '',
    }));
};

const negroPat = tunedProject.patterns.find((p) => p.name === 'Negro');
const trouxePat = tunedProject.patterns.find((p) => p.name === 'Trouxe');
const maracaPat = tunedProject.patterns.find((p) => p.name === 'A');

const negroBricks = formatBricks(negroPat);
console.log(`\n📋 PHRASE 1 — Negro vem de Luanda... (T1 = ${gridOffset.toFixed(2)} s, vocalTuning = +${tunedProject.vocalTuningCents}c) :`);
console.table(negroBricks);

const anBrick = negroBricks.find((b) => b.stepIndex === 0 && b.syllable === 'an');
const raBrick = negroBricks.find((b) => b.stepIndex === 16 && b.syllable === 'ra');
const negroDoubtsCount = negroBricks.filter((b) => b.isUncertain).length;
assert.ok(anBrick && anBrick.midiNumber === 57, `"an" (M1•T1) attendu sur A3 (57), reçu ${anBrick?.note} (${anBrick?.midiNumber})`);
assert.ok(raBrick && raBrick.midiNumber === 57, `"ra" (M2•T1) attendu sur A3 (57), reçu ${raBrick?.note} (${raBrick?.midiNumber})`);
assert.ok(negroDoubtsCount <= 3, `Phrase 1 doit avoir <= 3 doutes légitimes, reçu ${negroDoubtsCount}`);

// Simulation retouche manuelle du rythme : `vi` placé en 4e double-croche de M1•T4 (stepIndex 31) puis `◎ Cadrer`
const negroSteps = [...negroPat.anacrusisSteps, ...negroPat.mainSteps];
const beatDur = 60 / 88;
const negroEffCents = resolveEffectivePatternTuningCents(tunedProject, negroPat);
const viManualCadrer = reanalyzeNotesOnAlignedSyllables({
  steps: negroSteps,
  pitchCurve: negroPat.rawPitchCurve,
  gridStartSec: 0,
  stepDurationSec: beatDur / 4,
  beatDurationSec: beatDur,
  tonic: analysis.root,
  scaleType: analysis.mode,
  allowedPitchClasses: buildAllowedPitchClasses(analysis.root, analysis.mode),
  pcm: negroPat.rawAudioSamples,
  sampleRate,
  t1Sec: 4 * beatDur,
  grooveOffsetSec: negroPat.grooveOffsetSec ?? 0,
  alphaRubato: negroPat.alphaRubato ?? 1,
  vocalTuningCents: negroEffCents,
});
const queRow = viManualCadrer.find((s, i) => i >= 28 && i < 31 && s.active && !s.isTie && (s.syllable || '').trim().startsWith('que')) ?? viManualCadrer[29];
const viRow = viManualCadrer[31];
assert.ok(viRow.active && (viRow.syllable || '').trim().startsWith('vi'), 'vi présent sur la 4e double-croche de M1•T4');
assert.ok((viRow.audioStartSec ?? 0) > (queRow.audioEndSec ?? 0), 'vi ne retombe pas sur la fenêtre audio de -que');
assert.equal(viManualCadrer[32].midiNumber, 57, 'ra après retouche manuelle doit rester sur A3 (57)');
console.log(`\n🎯 Retouche manuelle M1•T4 (que -> vi -> ra) après ◎ Cadrer : que=${queRow.note}(${queRow.originalVoiceMidi}) | vi=${viRow.note}(${viRow.originalVoiceMidi}) | ra=${viManualCadrer[32].note}(${viManualCadrer[32].originalVoiceMidi})`);

console.log(`\n📋 PHRASE 3 — Trouxe a caixa, Trouxe o gonguê (vocalTuning = +${tunedProject.vocalTuningCents}c) :`);
console.table(formatBricks(trouxePat));

console.log(`\n📋 PHRASE 4 — A maraca e o tambor (vocalTuning = +${tunedProject.vocalTuningCents}c) :`);
const maracaBricks = formatBricks(maracaPat);
console.table(maracaBricks);

// Assertions Lot 8b sur les 7 phrases Puxador réelles
assert.deepEqual(
  maracaBricks.map((b) => b.syllable),
  ['A', 'ma', 'ra', 'ca', "e'o", 'tam', 'bor'],
  'Phrase #4 doit produire exactement A | ma | ra | ca | e\'o | tam | bor'
);
const maracaM2Ties = (maracaPat.mainSteps || []).slice(16, 32).filter((s) => s.active && s.isTie && s.note === '───');
assert.equal(maracaM2Ties.length, 16, `bor doit être tenu sur les 16 pas de M2 (reçu ${maracaM2Ties.length})`);

assert.ok(negroBricks.some((b) => b.syllable === "do'o"), 'Phrase #1 doit élider "do\'o"');
assert.ok(
  negroPat.mainSteps[8]?.isTie && negroPat.mainSteps[9]?.isTie && negroPat.mainSteps[10]?.isTie,
  'Phrase #1 doit tenir zen sur M1•T3.1..T3.3 avant do\'o'
);

const maisPat = tunedProject.patterns.find((p) => p.name === 'Mais');
const estrelaPat = tunedProject.patterns.find((p) => p.name === 'Estrela');
const ePat = tunedProject.patterns.find((p) => p.name === 'É');
const souPat = tunedProject.patterns.find((p) => p.name === 'Sou');

assert.ok(formatBricks(maisPat).some((b) => b.syllable === 'baque'), 'Phrase #5 Mais doit conserver apocope "baque"');
assert.ok(formatBricks(ePat).some((b) => b.syllable === 'baque'), 'Phrase #7 É doit conserver apocope "baque"');
const estrelaSylls = formatBricks(estrelaPat).map((b) => b.syllable);
const souSylls = formatBricks(souPat).map((b) => b.syllable);
for (const forbidden of ['trela', 'lhante', 'Brilha', 'queiro']) {
  assert.ok(!estrelaSylls.includes(forbidden), `Phrase #6 Estrela ne doit jamais fusionner "${forbidden}"`);
  assert.ok(!souSylls.includes(forbidden), `Phrase #8 Sou ne doit jamais fusionner "${forbidden}"`);
}
console.log(`✅ Lot 8b vérifié : Estrela=[${estrelaSylls.join(' | ')}] | Sou=[${souSylls.join(' | ')}] | M2(bor)=${maracaM2Ties.length}/16 pas`);

// Assertions Lot 8c — Triolets automatiques ³(...), figures 4e double-croche & notes sur Sou
const beatBadge = (pat, absBeatIdx) => {
  const all = [...(pat.anacrusisSteps || []), ...(pat.mainSteps || [])];
  return analyzeBeatRhythmCell(all, absBeatIdx, 4).badgeLabel;
};
assert.equal(beatBadge(negroPat, 2), '2 - 4', '#1 Negro MA•T3 Ne-gro doit être en 2 - 4');
assert.equal(beatBadge(negroPat, 3), '³(1-2-3)', '#1 Negro MA•T4 vem-de-Lu doit être en ³(1-2-3)');
assert.equal(beatBadge(negroPat, 4), '1 - 4', '#1 Negro M1•T1 an-da doit être en 1 - 4');
assert.equal(beatBadge(negroPat, 5), '1 - 3', '#1 Negro M1•T2 Tra-zen doit être en 1 - 3');
assert.equal(negroPat.mainSteps[11]?.syllable?.trim(), "do'o", '#1 Negro M1•T3 do\'o doit être sur _ 4');
assert.equal(beatBadge(negroPat, 7), '1 - 3 - 4', '#1 Negro M1•T4 ba-que-vi doit être en 1 - 3 - 4');
assert.equal(beatBadge(negroPat, 9), '1 - 3', '#1 Negro M2•T2 na-ção doit être en 1 - 3');

assert.ok(['2 - 4', '³(_-2-3)'].includes(beatBadge(trouxePat, 1)), `#3 Trouxe M1•T2 Trou-xe'a attendu en 2 - 4 ou ³(_-2-3), reçu ${beatBadge(trouxePat, 1)}`);
assert.ok(['1 - 3', '³(1-_-3)'].includes(beatBadge(trouxePat, 2)), `#3 Trouxe M1•T3 cai-xa, attendu en 1 - 3 ou ³(1-_-3), reçu ${beatBadge(trouxePat, 2)}`);
assert.equal(beatBadge(trouxePat, 3), '³(1-2-3)', '#3 Trouxe M1•T4 Trou-xe\'o-gon doit être en ³(1-2-3)');
assert.equal(trouxePat.mainSteps[16]?.syllable?.trim(), 'guê', '#3 Trouxe +T1 doit porter guê');
assert.equal(beatBadge(maracaPat, 2), '1 - 2 - 4', '#4 A M1•T3 ra-ca-e\'o doit être en 1 - 2 - 4');
assert.equal(beatBadge(maisPat, 0), '_ 3', '#5 Mais M1•T1 Mais doit être en _ 3');
assert.equal(beatBadge(maisPat, 1), '1 - 3', '#5 Mais M1•T2 é-no doit être en 1 - 3');
assert.equal(beatBadge(maisPat, 2), '1 - 4', '#5 Mais M1•T3 baque-do doit être en 1 - 4');
assert.equal(maisPat.mainSteps[16]?.syllable?.trim(), 'tu', '#5 Mais +T1 doit porter tu');

for (const beatIdx of [1, 2, 3]) {
  assert.equal(isBeatTriplet(souPat.mainSteps, beatIdx * 4), true, `#8 Sou M1•T${beatIdx + 1} doit être en triolet`);
  assert.equal(beatBadge(souPat, beatIdx), '³(1-2-3)', `#8 Sou M1•T${beatIdx + 1} doit être ³(1-2-3)`);
  assert.equal(souPat.mainSteps[beatIdx * 4 + 3]?.tripletSlot, 'unused');
  assert.equal(souPat.mainSteps[beatIdx * 4 + 3]?.active, false);
}
const souBricks = formatBricks(souPat);
assert.deepEqual(
  souBricks.map((b) => `${b.syllable}:${b.note}`),
  ['Sou:A3', 'ba:A3', 'tu:A3', 'quei:G3', 'ro:G3', 'de:G3', 'Can:G3', 'ga:F3', 'rus:E3', 'su:F3'],
  '#8 Sou doit décoder exactement Sou-ba-tu (A3-A3-A3), quei-ro-de (G3-G3-G3), Can-ga-rus (G3-F3-E3) + su (F3)'
);
assert.equal(souPat.mainSteps[16]?.syllable?.trim(), 'su', '#8 Sou +T1 doit porter su');

// Assertions Lot 8d — Garde chromatique stricte, 0 saut -20c/-32c & affichage enharmonique bémols
const dMinorSet = buildAllowedPitchClasses('D', 'natural_minor');
const preferFlats = shouldPreferFlatsForScale('D', 'natural_minor');
assert.equal(preferFlats, true, 'Ré Mineur (1♭) doit activer preferFlats');

const maisBricks = formatBricks(maisPat);
const maisRa = maisBricks.find((b) => b.syllable === 'ra');
const maisBaque = maisBricks.find((b) => b.syllable === 'baque');
assert.equal(maisRa?.note, 'C4', `#5 Mais "ra" attendu sur C4 (0 C#4), reçu ${maisRa?.note}`);
assert.equal(maisBricks.some((b) => b.note === 'C#4'), false, '#5 Mais ne doit contenir aucun C#4');
assert.equal(maisBaque?.note, 'A#3', `#5 Mais "baque" stocké en ASCII canonique A#3, reçu ${maisBaque?.note}`);
assert.equal(formatStoredNoteLabel(maisBaque?.note, preferFlats), 'Bb3', '#5 Mais "baque" affiché Bb3 en Ré Mineur');

const estrelaBricks = formatBricks(estrelaPat);
const estrelaEs = estrelaBricks.find((b) => b.syllable === 'Es');
assert.ok(
  estrelaEs && dMinorSet.has(((estrelaEs.midiNumber % 12) + 12) % 12),
  `#6 Estrela "Es" doit appartenir à Ré Mineur (0 D#3), reçu ${estrelaEs?.note}`
);
assert.equal(estrelaBricks.some((b) => b.note === 'D#3'), false, '#6 Estrela ne doit contenir aucun D#3');

const eBricks = formatBricks(ePat);
for (const b of eBricks) {
  assert.ok(
    dMinorSet.has(((b.midiNumber % 12) + 12) % 12),
    `#7 É "${b.syllable}" doit appartenir à Ré Mineur (0 G#3), reçu ${b.note}`
  );
}
assert.equal(eBricks.some((b) => b.note === 'G#3'), false, '#7 É ne doit contenir aucun G#3');
const eTu = eBricks.find((b) => b.syllable === 'tu');
assert.equal(eTu?.note, 'A3', `#7 É "tu" attendu sur A3, reçu ${eTu?.note}`);

console.log('\n📋 SYNTHÈSE RYTHMES & NOTES LOT 8d (7 PHRASES PUXADOR — DE NORTE A SUL) :');
for (const pat of puxadorPatterns) {
  const all = [...(pat.anacrusisSteps || []), ...(pat.mainSteps || [])];
  const totalBeats = Math.floor(all.length / 4);
  const parts = [];
  for (let b = 0; b < totalBeats; b++) {
    const cell = analyzeBeatRhythmCell(all, b, 4);
    if (cell.isSilent) continue;
    const isTrip = isBeatTriplet(all, b * 4);
    const notes = all
      .slice(b * 4, b * 4 + (isTrip ? 3 : 4))
      .filter((s) => s.active && !s.isTie && s.note !== '───')
      .map((s) => `${(s.syllable || '').trim()}=${formatStoredNoteLabel(s.note, preferFlats)}`)
      .join(' ');
    parts.push(`${cell.badgeLabel}${notes ? `[${notes}]` : ''}`);
  }
  console.log(`   #${pat.cardIndex + 1} ${pat.name.padEnd(8)} : ${parts.join(' | ')}`);
}

// =========================================================================
// LOT 8e — Flux réel complet du Mestre : Copie Puxador -> 5 Coro + Export WAV complet 12 slots
// =========================================================================
assert.equal(tunedProject.slots.length, 12, 'De Norte a Sul doit comporter exactement 12 slots séquentiels Appel -> Réponse');
assert.equal(
  tunedProject.slots.some((s) => Boolean(s.puxadorPatternId && s.coroPatternId)),
  false,
  'Aucune superposition Puxador+Coro involontaire sur les 12 slots'
);

const copyPairs = [
  ['Negro', 0, 1],
  ['Mais', 4, 8],
  ['Estrela', 5, 9],
  ['É', 6, 10],
  ['Sou', 7, 11],
];
const fullSongPatterns = tunedProject.patterns.map((p) => ({ ...p }));
for (const [label, srcCardIdx, dstCardIdx] of copyPairs) {
  const srcPat = fullSongPatterns.find((p) => p.cardIndex === srcCardIdx);
  const dstIdx = fullSongPatterns.findIndex((p) => p.cardIndex === dstCardIdx);
  assert.ok(srcPat && dstIdx >= 0, `Paire de copie introuvable pour ${label}`);
  fullSongPatterns[dstIdx] = copyPatternElements(srcPat, fullSongPatterns[dstIdx], {
    audio: true,
    midi: true,
    rhythm: true,
    syllables: true,
  });
}
const fullProject = { ...tunedProject, patterns: fullSongPatterns };
const fullRender = renderFullSongPcm(fullProject, { sampleRate });
assert.equal(fullRender.slotPlacements.length, 12, 'Les 12 slots doivent être rendus dans le WAV complet');

const sliceByPatId = new Map();
for (const seg of slices) {
  if (seg.targetPatternId && seg.targetPatternId !== 'ignore') {
    sliceByPatId.set(seg.targetPatternId, seg);
  }
}
for (const [, srcCardIdx, dstCardIdx] of copyPairs) {
  const srcPat = fullProject.patterns.find((p) => p.cardIndex === srcCardIdx);
  const dstPat = fullProject.patterns.find((p) => p.cardIndex === dstCardIdx);
  if (srcPat && dstPat && sliceByPatId.has(srcPat.id)) {
    sliceByPatId.set(dstPat.id, sliceByPatId.get(srcPat.id));
  }
}

const computeLagMs = (origBuf, origStartSec, expBuf, expStartSec, winSec, sr) => {
  const n = Math.min(
    Math.floor(winSec * sr),
    origBuf.length - Math.round(origStartSec * sr) - 1,
    expBuf.length - Math.round(expStartSec * sr) - 1
  );
  if (n < Math.round(0.12 * sr)) return 0;
  const maxLag = Math.round(0.04 * sr);
  const step = 4;
  const origIdx0 = Math.round(origStartSec * sr);
  const expIdx0 = Math.round(expStartSec * sr);
  let bestLag = 0;
  let bestCorr = -Infinity;
  for (let lag = -maxLag; lag <= maxLag; lag += step) {
    let dot = 0;
    let eA = 0;
    let eB = 0;
    for (let i = maxLag; i < n - maxLag; i += step) {
      const a = origBuf[origIdx0 + i];
      const b = expBuf[expIdx0 + i + lag];
      dot += a * b;
      eA += a * a;
      eB += b * b;
    }
    const norm = eA > 1e-9 && eB > 1e-9 ? dot / Math.sqrt(eA * eB) : -Infinity;
    if (norm > bestCorr) {
      bestCorr = norm;
      bestLag = lag;
    }
  }
  return Number(((bestLag / sr) * 1000).toFixed(2));
};

const computePairedDeltaCents = (origBuf, origStartSec, expBuf, expStartSec, durSec, sr) => {
  const n = Math.min(
    Math.round(durSec * sr),
    origBuf.length - Math.round(origStartSec * sr),
    expBuf.length - Math.round(expStartSec * sr)
  );
  if (n < Math.round(0.12 * sr)) return 0;
  const origSub = origBuf.subarray(Math.round(origStartSec * sr), Math.round(origStartSec * sr) + n);
  const expSub = expBuf.subarray(Math.round(expStartSec * sr), Math.round(expStartSec * sr) + n);
  const origCurve = extractContinuousPitchCurve(origSub, {
    sampleRate: sr,
    totalDurationSec: n / sr,
    trimStartSec: 0,
    trimEndSec: n / sr,
  });
  const expCurve = extractContinuousPitchCurve(expSub, {
    sampleRate: sr,
    totalDurationSec: n / sr,
    trimStartSec: 0,
    trimEndSec: n / sr,
  });
  const len = Math.min(origCurve.length, expCurve.length);
  const diffs = [];
  for (let k = 0; k < len; k++) {
    const a = origCurve[k];
    const b = expCurve[k];
    if (a.midiFloat > 36 && b.midiFloat > 36 && a.confidence > 0.5 && b.confidence > 0.5) {
      diffs.push((b.midiFloat - a.midiFloat) * 100);
    }
  }
  if (diffs.length < 5) return 0;
  diffs.sort((x, y) => x - y);
  return Number(diffs[Math.floor(diffs.length / 2)].toFixed(2));
};

const e2eRows = [];
for (let idx = 0; idx < fullRender.slotPlacements.length; idx++) {
  const pl = fullRender.slotPlacements[idx];
  const prevPl = idx > 0 ? fullRender.slotPlacements[idx - 1] : null;
  const nextPl = idx + 1 < fullRender.slotPlacements.length ? fullRender.slotPlacements[idx + 1] : null;
  const pat = fullProject.patterns.find((p) => p.id === pl.patternId);
  const seg = sliceByPatId.get(pl.patternId);
  assert.ok(pat && seg, `Tranche source introuvable pour slot ${pl.slotIndex}`);

  // Fenêtre strictement solo dans le mix complet (hors tuilage naturel d'anacrouse du slot voisin)
  const relHeadTrim = prevPl && prevPl.audioEndSec > pl.audioStartSec ? Math.min(1.0, prevPl.audioEndSec - pl.audioStartSec + 0.02) : 0.04;
  const relTailTrim = nextPl && nextPl.audioStartSec < pl.audioEndSec ? Math.min(2.5, pl.audioEndSec - nextPl.audioStartSec + 0.02) : 0.04;
  const maxAvailable = Math.min(seg.endSec - seg.startSec, pl.audioEndSec - pl.audioStartSec);
  const winDur = Math.max(0.25, maxAvailable - relHeadTrim - relTailTrim);
  const deltaMs = computeLagMs(pcm, seg.startSec + relHeadTrim, fullRender.pcm, pl.audioStartSec + relHeadTrim, winDur, sampleRate);
  const deltaCents = computePairedDeltaCents(pcm, seg.startSec + relHeadTrim, fullRender.pcm, pl.audioStartSec + relHeadTrim, winDur, sampleRate);

  e2eRows.push({
    slot: `#${pl.slotIndex + 1}`,
    role: pl.role.toUpperCase(),
    name: pat.name,
    t1Sec: Number(pl.slotT1Sec.toFixed(3)),
    startSec: Number(pl.audioStartSec.toFixed(3)),
    endSec: Number(pl.audioEndSec.toFixed(3)),
    deltaMs,
    deltaCents,
    rmsDbfs: Number(pl.rmsDbfs.toFixed(2)),
    wsola: pl.usedWsola,
  });
}

const rmsVals = e2eRows.map((r) => r.rmsDbfs);
const rmsSpreadDb = Number((Math.max(...rmsVals) - Math.min(...rmsVals)).toFixed(2));
console.log(`\n🎛️  VALIDATION E2E WAV COMPLET — 12 SLOTS SÉQUENTIELS DE NORTE A SUL (spread RMS = ${rmsSpreadDb} dB) :`);
console.table(e2eRows);

for (const r of e2eRows) {
  assert.ok(Math.abs(r.deltaMs) <= 2.0, `Dérive Δt_ms hors tolérance sur ${r.slot} ${r.name} : ${r.deltaMs} ms`);
  assert.ok(Math.abs(r.deltaCents) <= 5.0, `Écart Δpitch_cents hors tolérance sur ${r.slot} ${r.name} : ${r.deltaCents} c`);
  assert.equal(r.wsola, false, `Mode natif 88 BPM ne doit pas déclencher WSOLA sur ${r.name}`);
}

// Vérification parité stricte Puxador vs Coro copié (0.0 c & 0.0 dB) + homogénéité RMS (Estrela inclus)
for (const [label, srcCardIdx, dstCardIdx] of copyPairs) {
  const srcRow = e2eRows[srcCardIdx];
  const dstRow = e2eRows[dstCardIdx];
  assert.ok(Math.abs(srcRow.rmsDbfs - dstRow.rmsDbfs) <= 0.05, `Parité RMS Puxador/Coro sur ${label} (${srcRow.rmsDbfs} vs ${dstRow.rmsDbfs} dBFS)`);
  assert.ok(Math.abs(srcRow.deltaCents - dstRow.deltaCents) <= 2.0, `Parité pitch Puxador/Coro sur ${label} (${srcRow.deltaCents} vs ${dstRow.deltaCents} c)`);
}
assert.ok(rmsSpreadDb <= 4.5, `Niveau RMS homogène attendu sur les 12 blocs (écart reçu : ${rmsSpreadDb} dB)`);

console.log('\n✅ E2E DE NORTE A SUL RÉEL 100 % VALIDÉ !');
