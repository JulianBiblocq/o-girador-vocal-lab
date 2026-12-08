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
const { analyzeProjectACappellaKeyAndTuning } = await tsImport('../src/audio/aCappellaKeyAndTuningAnalyzer.ts');
const { reanalyzeNotesOnAlignedSyllables } = await tsImport('../src/audio/syllableGuidedPitchReanalyzer.ts');
const { buildAllowedPitchClasses } = await tsImport('../src/audio/scaleQuantizer.ts');

const audioPath = process.argv[2] || DEFAULT_AUDIO_PATH;
console.log(`🎧 Décodage audio réel : ${audioPath}`);
const { pcm, sampleRate } = loadAudioFileMono(audioPath, 44100);
console.log(`   -> ${pcm.length} échantillons (${(pcm.length / sampleRate).toFixed(2)} s @ ${sampleRate} Hz)`);

const doc = normalizeToadaDoc('de-norte-a-sul', {
  id: 'de-norte-a-sul',
  titre: 'De Norte a Sul',
  bpmDefaut: 88,
  signature: '4/4',
  rawTxtCode: `*[3]_ Negro _ [4]vem _ de _ Lu[1]anda _ [2]Trazen[3]_ do _ [4]o _ baque _ vir[1]ado _ [2]nação*
[3]_ Negro _ [4]vem _ de _ Lu[1]anda _ [2]Trazen[3]_ do _ o _ [4]baque _ vir[1]ado _ [2]nação _ [3]_ [4]_
*[1]_ [2]_ Trouxe _ a _ [3]caixa, _ Trouxe _ o _ [4]gonguê*
*[1]_ [2]_ A _ ma[3]raca _ e _ o _ [4]tambor [1]_ [2]_ [3]_ [4]_*
*[1]_ Mais _ [2]é _ no _ [3]baque _ do _ [4]maracatu*
*[1]_ Es[2]trela _ Bri[3]lhante _ Brilha _ [4]de _ norte _ a _ sul*
*[1]_ [2]É _ no _ [3]baque _ do _ [4]maracatu*
*[1]_ [2]Sou _ batu[3]queiro _ de _ [4]Cangarussu*
[1]_ Mais _ [2]é _ no _ [3]baque _ do _ [4]maracatu
[1]_ Es[2]trela _ Bri[3]lhante _ Brilha _ [4]de _ norte _ a _ sul
[1]_ [2]É _ no _ [3]baque _ do _ [4]maracatu
[1]_ [2]Sou _ batu[3]queiro _ de _ [4]Cangarussu`,
  parolesOriginales: 'Negro vem de Luanda...',
});

const parsed = parseToadaDocument(doc, 'puxador');
const baseProj = generateToadaFromSheet(createDefaultToadaProject(), parsed, { bpm: 88 });
const detected = detectVocalPhrases(pcm, sampleRate);
const gridOffset = calculateInitialMasterGridOffsetSec(baseProj.patterns, 'puxador', 88, detected, baseProj.slots);
const slices = buildOrganizadorSlices(baseProj.patterns, 'puxador', 88, detected, gridOffset, baseProj.slots, pcm, sampleRate, 'with_gaps');

const batch = executeBatchAssign({
  project: baseProj,
  masterPCM: pcm,
  sampleRate,
  segments: slices,
});
const tunedProject = batch.updatedProject;
const analysis = analyzeProjectACappellaKeyAndTuning(tunedProject.patterns, { lang: 'fr', referencePitchHz: 440 });

console.log('\n🎼 ANALYSE CONJOINTE A CAPPELLA (DE NORTE A SUL) :');
console.log(`   -> Tonalité élue      : ${analysis.label} (${analysis.keySignatureBadge})`);
console.log(`   -> Accordage vocal    : ${analysis.vocalTuningCents >= 0 ? '+' : ''}${analysis.vocalTuningCents} cents`);
console.log(`   -> Confiance          : ${Math.round(analysis.confidence * 100)} % (${analysis.analyzedPatternsCount} phrases, ${analysis.totalNucleiCount} noyaux Prosogram)`);
console.log('   -> Alternatives       :', analysis.alternatives.map((a) => `${a.label} (${a.keySignatureBadge}, ${a.vocalTuningCents >= 0 ? '+' : ''}${a.vocalTuningCents}c)`));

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

console.log('\n📋 PHRASE 1 — Negro vem de Luanda... :');
console.table(formatBricks(negroPat));

// Simulation retouche manuelle du rythme : `vi` placé en 4e double-croche de M1•T4 (stepIndex 31) puis `◎ Cadrer`
const negroSteps = [...negroPat.anacrusisSteps, ...negroPat.mainSteps];
const beatDur = 60 / 88;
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
  vocalTuningCents: analysis.vocalTuningCents,
});
const queRow = viManualCadrer[30];
const viRow = viManualCadrer[31];
assert.ok(viRow.active && (viRow.syllable || '').trim().startsWith('vi'), 'vi présent sur la 4e double-croche de M1•T4');
assert.ok((viRow.audioStartSec ?? 0) > (queRow.audioEndSec ?? 0), 'vi ne retombe pas sur la fenêtre audio de -que');
console.log(`\n🎯 Retouche manuelle M1•T4 (que -> vi -> ra) après ◎ Cadrer : que=${queRow.note}(${queRow.originalVoiceMidi}) | vi=${viRow.note}(${viRow.originalVoiceMidi}) | ra=${viManualCadrer[32].note}(${viManualCadrer[32].originalVoiceMidi})`);

console.log('\n📋 PHRASE 3 — Trouxe a caixa, Trouxe o gonguê :');
console.table(formatBricks(trouxePat));

console.log('\n📋 PHRASE 4 — A maraca e o tambor :');
console.table(formatBricks(maracaPat));

console.log('\n✅ E2E DE NORTE A SUL RÉEL 100 % VALIDÉ !');
