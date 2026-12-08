/**
 * lot8eTestFixtures.ts
 * Utilitaires et générateurs de signaux vocaux synthétiques pour la batterie de tests Lot 8e.
 */
import assert from 'node:assert/strict';
import {
  createDefaultVocalPattern,
  type VocalPatternItem,
} from '../../types/toadaProject.types';
import { getCanonicalCleanT1Sec } from '../../utils/patternAudioGeometry';
import { extractContinuousPitchCurve } from '../pitchExtractor';
import { createPaddedPreviewBuffer, audioBufferToWavBase64 } from '../../utils/wavEncoder';

export const LOT8E_TEST_SR = 44100;

export function makeHarmonicVoice(
  durationSec: number,
  f0Hz: number,
  amp = 0.25,
  silenceHeadSec = 0
): Float32Array {
  const total = Math.round(durationSec * LOT8E_TEST_SR);
  const out = new Float32Array(total);
  const start = Math.round(silenceHeadSec * LOT8E_TEST_SR);
  for (let i = start; i < total; i++) {
    const t = (i - start) / LOT8E_TEST_SR;
    out[i] =
      amp *
      (0.62 * Math.sin(2 * Math.PI * f0Hz * t) +
        0.26 * Math.sin(2 * Math.PI * f0Hz * 2 * t) +
        0.12 * Math.sin(2 * Math.PI * f0Hz * 3 * t));
  }
  return out;
}

export function computeRmsDbfs(pcm: Float32Array, startSec = 0, endSec?: number): number {
  const s0 = Math.max(0, Math.floor(startSec * LOT8E_TEST_SR));
  const s1 = Math.min(pcm.length, endSec !== undefined ? Math.floor(endSec * LOT8E_TEST_SR) : pcm.length);
  if (s1 <= s0) return -120;
  let sumSq = 0;
  for (let i = s0; i < s1; i++) {
    sumSq += pcm[i] * pcm[i];
  }
  return 20 * Math.log10(Math.max(1e-6, Math.sqrt(sumSq / (s1 - s0))));
}

export function decodeWavBase64Mono(b64: string): { pcm: Float32Array; sampleRate: number } {
  const buf = Buffer.from(b64, 'base64');
  const sampleRate = buf.readUInt32LE(24);
  const dataOffset = 44;
  const count = Math.floor((buf.length - dataOffset) / 2);
  const pcm = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pcm[i] = buf.readInt16LE(dataOffset + i * 2) / 32768;
  }
  return { pcm, sampleRate };
}

export function medianVoicedMidi(pcm: Float32Array, sampleRate: number): number {
  const curve = extractContinuousPitchCurve(pcm, {
    sampleRate,
    totalDurationSec: pcm.length / sampleRate,
    trimStartSec: 0,
    trimEndSec: pcm.length / sampleRate,
  });
  const mids = curve
    .filter((pt) => pt.midiFloat > 30 && (pt.confidence ?? 0) > 0.4)
    .map((pt) => pt.midiFloat)
    .sort((a, b) => a - b);
  assert.ok(mids.length >= 5, `Courbe F0 trop pauvre (${mids.length} points)`);
  return mids[Math.floor(mids.length / 2)];
}

export interface BuildRecordedPatternParams {
  id: string;
  name: string;
  role: 'puxador' | 'coro';
  bpm: number;
  hasAnacrusis: boolean;
  measuresCount: 1 | 2 | 3 | 4;
  f0Hz: number;
  frameAT1: number;
  frameATrimStart: number;
  frameATrimEnd: number;
  rawAmplitude?: number;
}

export function buildRecordedPattern(params: BuildRecordedPatternParams): VocalPatternItem {
  const pat = createDefaultVocalPattern(params.role, params.name, params.measuresCount, params.bpm, 'A3');
  pat.id = params.id;
  pat.recordedBpm = params.bpm;
  pat.hasAnacrusis = params.hasAnacrusis;
  pat.anacrusisBeats = params.hasAnacrusis ? 2 : 0;

  const rawBufDur = Math.max(params.frameATrimEnd + 0.4, 4.5);
  const rawRecPcm = makeHarmonicVoice(rawBufDur, params.f0Hz, params.rawAmplitude ?? 0.08, 0);
  const measureDur = 4 * (60 / params.bpm);
  const canonicalT1 = getCanonicalCleanT1Sec(params.bpm, params.hasAnacrusis, 4);
  const totalCleanDur = canonicalT1 + params.measuresCount * measureDur + 60 / params.bpm + 0.25;
  const cleanPcm = createPaddedPreviewBuffer(
    rawRecPcm,
    LOT8E_TEST_SR,
    totalCleanDur,
    params.frameATrimStart,
    params.frameATrimEnd,
    0,
    false,
    true,
    false,
    params.frameAT1,
    canonicalT1
  );
  const deltaT = canonicalT1 - params.frameAT1;
  const cleanTrimStart = Math.max(0, params.frameATrimStart + deltaT);
  const cleanTrimEnd = Math.min(totalCleanDur, Math.max(cleanTrimStart + 0.1, params.frameATrimEnd + deltaT));

  const rec = {
    pcm: rawRecPcm,
    sampleRate: LOT8E_TEST_SR,
    t1OffsetSec: params.frameAT1,
    recordedBpm: params.bpm,
  };
  pat.recordingResult = rec;
  pat.rawAudioSamples = cleanPcm;
  pat.correctedAudioSamples = null;
  pat.t1OffsetSec = params.frameAT1;
  pat.trimStartSec = params.frameATrimStart;
  pat.trimEndSec = params.frameATrimEnd;
  pat.hasCanonicalAlignment = true;

  const activeKey = pat.activeVariantKey;
  pat.variants[activeKey] = {
    ...pat.variants[activeKey],
    recordingResult: rec,
    t1OffsetSec: params.frameAT1,
    trimStartSec: params.frameATrimStart,
    trimEndSec: params.frameATrimEnd,
  };
  pat.pack = {
    schemaVersion: '1.0',
    metadata: {
      bpm: params.bpm,
      timeSignature: '4/4',
      measuresCount: params.measuresCount,
      beatResolutions: [4, 4, 4, 4],
      referencePitch: 'A3',
      createdAt: '2026-01-01T00:00:00Z',
    },
    alignment: {
      startOffsetSec: cleanTrimStart - canonicalT1,
      anacrusis: {
        hasAnacrusis: params.hasAnacrusis,
        durationSec: params.hasAnacrusis ? measureDur : 0,
        beats: params.hasAnacrusis ? 4 : 0,
        startOffsetSec: cleanTrimStart - canonicalT1,
        preRollSteps: params.hasAnacrusis ? 16 : 0,
        steps: [],
      },
      nudgeMs: 0,
    },
    grid: { steps: [], totalSteps: 0 },
    pitchCurve: [],
    audio: {
      format: 'wav',
      sampleRate: LOT8E_TEST_SR,
      channels: 1,
      durationSec: totalCleanDur,
      audioBase64: audioBufferToWavBase64(cleanPcm, LOT8E_TEST_SR),
      nudgeMs: 0,
      trim: { startSec: cleanTrimStart, endSec: cleanTrimEnd },
    },
  };
  return pat;
}

export const DE_NORTE_A_SUL_RAW_TXT = `*[3]0 Negro [4]vem de Lu[1]anda [2]Trazen[3]_ do [4]o baque vir[1]ado [2]nação*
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
[1]0 [2]Sou batu[3]queiro de [4]Cangarussu`;

export function buildCoroNegroRecoveryFixture() {
  return {
    ctx: {
      bpm: 88,
      beatsPerMeasure: 4,
      projectTitle: 'De Norte a Sul',
      projectDocumentId: 'doc-de-norte',
      patterns: [
        {
          id: 'pat-coro-negro',
          role: 'coro' as const,
          name: 'Negro',
          assignedLyricsText: '[3]0 Negro [4]vem de Lu[1]anda [2]Trazen[3]_ do o [4]baque vir[1]ado [2]nação',
          cardIndex: 1,
          measuresCount: 2,
          hasAnacrusis: true,
          anacrusisBeats: 2,
          hasTailBeat: false,
        },
      ],
    },
    inv: {
      pack: { id: 'de-norte-a-sul', title: 'De Norte a Sul', documentId: 'doc-de-norte', transpositionSemitones: 0 },
      packTakes: [
        {
          key: 'pack:coro-negro',
          source: 'pack' as const,
          storagePath: 'vocalRecordings/de-norte-a-sul_pat-coro-negro.wav',
          sizeKb: 874,
          durationSec: 9.11,
          durationExact: true,
          batchKey: 'b1',
          batchLabel: 'b1',
          patternId: 'pat-coro-negro',
          role: 'coro' as const,
          lyrics: 'Negro vem de Luanda Trazendo o baque virado nação',
          cardIndex: 1,
          hasTailBeat: true,
          t1OffsetSec: 2.73,
          trimStartSec: 0,
          trimEndSec: 9.11,
          recordedBpm: 88,
          transpositionSemitones: 0,
        },
      ],
      orphanTakes: [],
    },
  };
}
