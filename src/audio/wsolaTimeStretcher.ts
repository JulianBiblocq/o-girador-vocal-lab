/**
 * wsolaTimeStretcher.ts
 * Time-stretching WSOLA à hauteur constante (`0 cent`, fenêtre Hann périodique 50 % +
 * verrouillage de phase grossier/fin) et extraction des tampons canoniques du Mestre.
 */
import type { VocalPatternItem } from '../types/toadaProject.types';
import { rebuildCanonicalCleanAudio } from './melodicExtractionHelper';
import { resolvePatternPlaybackBuffer, resolvePatternRecordedBpm } from '../utils/patternAudioGeometry';

/**
 * Calcule le facteur de vitesse effectif et le ratio temporel WSOLA (`cible / source`)
 * pour amener une prise enregistrée à `recordedBpm` vers le tempo officiel `targetOfficialBpm`
 * multiplié par un palier élève `speedRatio` (`0.75`, `0.88`, `1.0`).
 */
export function computeStudentWsolaRatios(
  recordedBpm: number,
  targetOfficialBpm: number,
  speedRatio = 1.0
): { effectiveSpeedRatio: number; timeScaleRatio: number } {
  const safeRec = Number.isFinite(recordedBpm) && recordedBpm > 0 ? recordedBpm : 88;
  const safeTarget = Number.isFinite(targetOfficialBpm) && targetOfficialBpm > 0 ? targetOfficialBpm : safeRec;
  const safeSpeed = Number.isFinite(speedRatio) && speedRatio > 0 ? speedRatio : 1.0;
  const effectiveSpeedRatio = Math.max(0.5, Math.min(2.0, (safeTarget / safeRec) * safeSpeed));
  return {
    effectiveSpeedRatio,
    timeScaleRatio: 1.0 / effectiveSpeedRatio,
  };
}

/**
 * Applique un micro-fondu anti-clic aux deux bornes d'un segment PCM mono sans muter l'entrée.
 */
export function applyMicroEdgeFade(
  pcm: Float32Array,
  sampleRate: number,
  fadeSec = 0.005
): Float32Array {
  const out = new Float32Array(pcm);
  if (out.length === 0 || sampleRate <= 0 || fadeSec <= 0) {
    return out;
  }
  const fadeSamples = Math.min(Math.floor(out.length / 2), Math.max(1, Math.round(sampleRate * fadeSec)));
  for (let i = 0; i < fadeSamples; i++) {
    const gain = i / fadeSamples;
    out[i] *= gain;
    out[out.length - 1 - i] *= gain;
  }
  return out;
}

/**
 * Étire ou compresse temporellement un segment PCM mono sans altérer sa hauteur (WSOLA Hann 50 %, 0 cent).
 * @param pcm Tampon audio mono source.
 * @param sampleRate Fréquence d'échantillonnage (Hz).
 * @param timeScaleRatio Ratio de durée `cible / source` (ex. `recordedBpm / projectBpm` : `88 / 92 ≈ 0.9565`).
 * @param edgeFadeSec Fondu anti-clic optionnel aux deux bornes en secondes (défaut : `0`).
 */
export function stretchPcmWsola(
  pcm: Float32Array,
  sampleRate: number,
  timeScaleRatio: number,
  edgeFadeSec = 0
): Float32Array {
  if (!pcm || pcm.length === 0) {
    return new Float32Array(0);
  }
  const clampedTimeRatio = Math.max(0.5, Math.min(2.0, Number.isFinite(timeScaleRatio) && timeScaleRatio > 0 ? timeScaleRatio : 1.0));
  if (Math.abs(clampedTimeRatio - 1.0) < 0.002) {
    return edgeFadeSec > 0 ? applyMicroEdgeFade(pcm, sampleRate, edgeFadeSec) : new Float32Array(pcm);
  }

  const speedRatio = 1.0 / clampedTimeRatio;
  const outLen = Math.max(1, Math.round(pcm.length * clampedTimeRatio));
  const rawWinLen = Math.max(256, Math.round(sampleRate * 0.032));
  const winLen = rawWinLen % 2 === 0 ? rawWinLen : rawWinLen + 1;
  const hopS = winLen / 2;

  if (pcm.length <= winLen + 8 || outLen <= winLen) {
    const fallback = new Float32Array(outLen);
    const copyLen = Math.min(outLen, pcm.length);
    fallback.set(pcm.subarray(0, copyLen), 0);
    return edgeFadeSec > 0 ? applyMicroEdgeFade(fallback, sampleRate, edgeFadeSec) : fallback;
  }

  const searchRadius = Math.max(24, Math.round(sampleRate * 0.012));
  const out = new Float32Array(outLen);
  const norm = new Float32Array(outLen);
  const hann = new Float32Array(winLen);
  for (let i = 0; i < winLen; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / winLen));
  }

  const maxStart = pcm.length - winLen;
  let frameIdx = 0;
  let synPos = 0;
  let prevChosenAna = 0;

  while (synPos < outLen) {
    const targetAna = Math.min(maxStart, Math.max(0, Math.round(frameIdx * hopS * speedRatio)));
    let chosenAna = targetAna;

    if (frameIdx > 0) {
      const naturalCont = Math.min(maxStart, prevChosenAna + hopS);
      const minCand = Math.max(0, targetAna - searchRadius);
      const maxCand = Math.min(maxStart, targetAna + searchRadius);
      const cmpLen = Math.min(hopS, pcm.length - naturalCont);

      if (cmpLen > 32 && maxCand >= minCand) {
        let bestCoarse = targetAna;
        let bestCorr = -Infinity;
        for (let cand = minCand; cand <= maxCand; cand += 4) {
          let corr = 0;
          for (let k = 0; k < cmpLen; k += 4) {
            corr += pcm[naturalCont + k] * pcm[cand + k];
          }
          if (corr > bestCorr) {
            bestCorr = corr;
            bestCoarse = cand;
          }
        }
        const fineMin = Math.max(minCand, bestCoarse - 3);
        const fineMax = Math.min(maxCand, bestCoarse + 3);
        let bestFine = bestCoarse;
        let bestFineCorr = -Infinity;
        for (let cand = fineMin; cand <= fineMax; cand++) {
          let corr = 0;
          for (let k = 0; k < cmpLen; k += 2) {
            corr += pcm[naturalCont + k] * pcm[cand + k];
          }
          if (corr > bestFineCorr) {
            bestFineCorr = corr;
            bestFine = cand;
          }
        }
        chosenAna = bestFine;
      }
    }

    const writeLen = Math.min(winLen, outLen - synPos);
    for (let i = 0; i < writeLen; i++) {
      const w = hann[i];
      out[synPos + i] += pcm[chosenAna + i] * w;
      norm[synPos + i] += w;
    }

    prevChosenAna = chosenAna;
    synPos += hopS;
    frameIdx++;
  }

  for (let i = 0; i < outLen; i++) {
    if (norm[i] > 1e-4) {
      out[i] /= norm[i];
    }
  }
  return edgeFadeSec > 0 ? applyMicroEdgeFade(out, sampleRate, edgeFadeSec) : out;
}

/**
 * Étire ou compresse temporellement un signal vocal mono sans modifier sa hauteur (WSOLA Hann 50 %).
 * @param speedRatio Ratio de vitesse (`0.75` pour ralentir à 75 %, `0.85` pour 85 %, `1.0` pour 100 %).
 */
export function timeStretchConstantPitch(
  pcm: Float32Array,
  sampleRate: number,
  speedRatio: number
): Float32Array {
  const clampedSpeed = Math.max(0.5, Math.min(1.5, speedRatio || 1.0));
  if (!pcm || pcm.length === 0 || Math.abs(clampedSpeed - 1.0) < 0.015) {
    return pcm;
  }
  return stretchPcmWsola(pcm, sampleRate, 1.0 / clampedSpeed, 0);
}

/**
 * Retourne le buffer vocal canonique du Mestre (calé sur T1) pour l'entraînement synchronisé.
 */
export function extractCanonicalMestreBuffer(
  pattern: VocalPatternItem,
  bpm: number,
  beatsPerMeasure = 4,
  fallbackSampleRate = 44100
): { pcm: Float32Array; sampleRate: number; recordedBpm: number } | null {
  const variant = pattern.variants?.[pattern.activeVariantKey];
  const rec = variant?.recordingResult ?? pattern.recordingResult;
  const sampleRate = pattern.pack?.audio?.sampleRate ?? rec?.sampleRate ?? fallbackSampleRate;
  const recordedBpm = resolvePatternRecordedBpm(pattern, bpm, variant);
  const activeClean = pattern.correctedAudioSamples ?? pattern.rawAudioSamples;

  if (activeClean && activeClean.length > 0) {
    return { pcm: activeClean, sampleRate, recordedBpm };
  }
  if (rec?.pcm && rec.pcm.length > 0) {
    const clean = rebuildCanonicalCleanAudio({
      rawPCM: rec.pcm,
      sampleRate,
      bpm: recordedBpm,
      measuresCount: pattern.measuresCount || 2,
      beatsPerMeasure,
      hasAnacrusis: pattern.hasAnacrusis !== false,
      trimStartSec: variant?.trimStartSec ?? pattern.trimStartSec,
      trimEndSec: variant?.trimEndSec ?? pattern.trimEndSec,
      t1OffsetSec: variant?.t1OffsetSec ?? pattern.t1OffsetSec ?? rec.t1OffsetSec,
    });
    return { pcm: clean, sampleRate, recordedBpm };
  }
  return null;
}

/**
 * Extrait uniquement le segment vocal actif découpé (sans silence de pré-roll) pour l'atelier Prononciation.
 */
export function extractTrimmedPhraseAudio(
  pattern: VocalPatternItem,
  fallbackSampleRate = 44100
): { pcm: Float32Array; sampleRate: number; recordedBpm: number } | null {
  const resolved = resolvePatternPlaybackBuffer(
    pattern,
    pattern.recordedBpm ?? pattern.bpm ?? pattern.baseBpm ?? 88,
    { fallbackSampleRate }
  );
  if (!resolved) {
    return null;
  }
  const s0 = Math.max(0, Math.floor(resolved.trimStartSec * resolved.sampleRate));
  const s1 = Math.min(resolved.pcm.length, Math.ceil(resolved.trimEndSec * resolved.sampleRate));
  return {
    pcm: s1 > s0 ? resolved.pcm.subarray(s0, s1) : resolved.pcm,
    sampleRate: resolved.sampleRate,
    recordedBpm: resolved.recordedBpm,
  };
}
