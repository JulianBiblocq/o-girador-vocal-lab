/**
 * fullSongPcmRenderer.ts
 * Moteur pur de mixage PCM mono du chant complet (Node.js + Navigateur) :
 * 1) Résolution atomique via `resolvePatternPlaybackBuffer` (Repère B `-16 dBFS` prioritaire, 0.0 ms),
 * 2) Rendu vocal en 1 passe unique sans double pitch-shift (`renderPatternSinglePassPcmSync`),
 * 3) Étirement temporel WSOLA à hauteur constante (`0 cent`, zéro `playbackRate` varispeed) si `|projectBpm - recordedBpm| >= 0.25`,
 * 4) Micro-fondu anti-clic de `5 ms` aux bornes et mesure préliminaire avant `slot 0` uniquement si pré-T1 réel.
 */
import type { ToadaProject, VocalPatternItem } from '../types/toadaProject.types';
import { getBeatsPerMeasure } from '../utils/musicalMath';
import { computeSlotsMeasureLayout, type SlotMeasureLayout } from '../components/conductor/toadaTimingScheduler';
import { resolvePatternPlaybackBuffer } from '../utils/patternAudioGeometry';
import {
  doesPatternRequireSinglePassDsp,
  renderPatternSinglePassPcmSync,
  type SinglePassVoiceRenderOptions,
} from '../utils/patternSinglePassDsp';
import {
  resolveEffectivePatternTuningCents,
  resolveVoiceTuningRenderMode,
} from '../utils/projectExtractionOptions';
import { sanitizePitchHz } from '../utils/pitchHzContract';
import { resolveConductorSlotTargetBpm } from '../utils/slotEffectiveBpmResolver';
import { applyMicroEdgeFade, stretchPcmWsola } from './wsolaTimeStretcher';
import { resamplePcmHermite } from '../services/toadaPublishHelpers';

export interface FullSongSlotPlacement {
  slotIndex: number;
  patternId: string;
  role: 'puxador' | 'coro';
  slotT1Sec: number;
  audioStartSec: number;
  audioEndSec: number;
  recordedBpm: number;
  targetBpm?: number;
  usedWsola: boolean;
  rmsDbfs: number;
}

export interface RenderedFullSongPcm {
  pcm: Float32Array;
  sampleRate: number;
  bpm: number;
  beatsPerMeasure: number;
  measureDurationSec: number;
  leadInMeasures: number;
  slotPlacements: FullSongSlotPlacement[];
  hasSynthOnlyPatterns: boolean;
}

interface PreparedVoicePlacement extends FullSongSlotPlacement {
  pcm: Float32Array;
}

function computeRmsDbfs(pcm: Float32Array): number {
  if (pcm.length === 0) return -120;
  let sumSq = 0;
  for (let i = 0; i < pcm.length; i++) {
    sumSq += pcm[i] * pcm[i];
  }
  return 20 * Math.log10(Math.max(1e-6, Math.sqrt(sumSq / pcm.length)));
}

function resolveSongSampleRate(project: ToadaProject, beatsPerMeasure: number, bpm: number): number {
  for (const pat of project.patterns) {
    const resolved = resolvePatternPlaybackBuffer(pat, bpm, { beatsPerMeasure, allowCorrected: false });
    if (resolved && resolved.sampleRate > 0) {
      return resolved.sampleRate;
    }
  }
  return 44100;
}

function computeSlot0LeadInMeasures(
  project: ToadaProject,
  layouts: SlotMeasureLayout[],
  bpm: number,
  beatsPerMeasure: number,
  measureDurationSec: number
): number {
  const firstLayout = layouts[0];
  if (!firstLayout) return 0;
  const slot0 = project.slots[firstLayout.slotIndex];
  if (!slot0) return 0;

  let maxPreT1Sec = 0;
  const candidates = [
    project.patterns.find((p) => p.id === slot0.puxadorPatternId),
    project.patterns.find((p) => p.id === slot0.coroPatternId),
  ];

  for (const pat of candidates) {
    if (!pat) continue;
    const resolved = resolvePatternPlaybackBuffer(pat, bpm, { beatsPerMeasure, allowCorrected: false });
    if (resolved) {
      if (resolved.trimStartSec < resolved.t1OffsetSec - 0.005) {
        const needsWsola = Math.abs(bpm - resolved.recordedBpm) >= 0.25;
        const scale = needsWsola ? resolved.recordedBpm / bpm : 1.0;
        maxPreT1Sec = Math.max(maxPreT1Sec, (resolved.t1OffsetSec - resolved.trimStartSec) * scale);
      }
    } else if (pat.hasAnacrusis !== false && pat.anacrusisSteps?.some((s) => s.active)) {
      maxPreT1Sec = Math.max(maxPreT1Sec, measureDurationSec);
    }
  }

  return maxPreT1Sec > 0.005 ? Math.max(1, Math.ceil(maxPreT1Sec / measureDurationSec)) : 0;
}

function preparePatternPlacement(
  project: ToadaProject,
  pat: VocalPatternItem,
  slotIndex: number,
  slotT1Sec: number,
  projectBpm: number,
  beatsPerMeasure: number,
  targetSampleRate: number
): PreparedVoicePlacement | null {
  const shiftSt =
    project.previewListenTarget === 'sung'
      ? 0
      : (project.transpositionSemitones ?? project.toadaMeta?.transpositionSemitones ?? 0);
  const singlePassOpts: SinglePassVoiceRenderOptions = {
    transpositionSemitones: shiftSt,
    vocalTuningCents: resolveEffectivePatternTuningCents(project, pat),
    voiceTuningRenderMode: resolveVoiceTuningRenderMode(project),
    referencePitchHz: sanitizePitchHz(project.referencePitchHz ?? project.toadaMeta?.referencePitchHz),
    beatsPerMeasure,
  };
  const needsDsp = doesPatternRequireSinglePassDsp(pat, singlePassOpts);
  const resolved = resolvePatternPlaybackBuffer(pat, projectBpm, {
    beatsPerMeasure,
    preferRawForSinglePass: needsDsp,
    allowCorrected: false,
  });
  if (!resolved) return null;

  const fullPcm = renderPatternSinglePassPcmSync(pat, resolved, singlePassOpts);
  const sStart = Math.max(0, Math.round(resolved.trimStartSec * resolved.sampleRate));
  const sEnd = Math.min(fullPcm.length, Math.round(resolved.trimEndSec * resolved.sampleRate));
  if (sEnd <= sStart) return null;

  const rawSegment = fullPcm.subarray(sStart, sEnd);
  const srAligned =
    resolved.sampleRate !== targetSampleRate
      ? resamplePcmHermite(rawSegment, resolved.sampleRate, targetSampleRate)
      : rawSegment;

  const usedWsola = Math.abs(projectBpm - resolved.recordedBpm) >= 0.25;
  const timeScaleRatio = usedWsola ? resolved.recordedBpm / projectBpm : 1.0;
  const finalPcm = usedWsola
    ? stretchPcmWsola(srAligned, targetSampleRate, timeScaleRatio, 0.005)
    : applyMicroEdgeFade(srAligned, targetSampleRate, 0.005);

  const audioStartSec = slotT1Sec + resolved.offsetFromT1Sec * timeScaleRatio;
  const audioEndSec = audioStartSec + finalPcm.length / targetSampleRate;

  return {
    slotIndex,
    patternId: pat.id,
    role: pat.role,
    slotT1Sec,
    audioStartSec,
    audioEndSec,
    recordedBpm: resolved.recordedBpm,
    targetBpm: projectBpm,
    usedWsola,
    pcm: finalPcm,
    rmsDbfs: computeRmsDbfs(finalPcm),
  };
}

/**
 * Effectue le mixage PCM mono complet et déterministe de tous les blocs vocaux du Conducteur
 * sans aucun `playbackRate` varispeed (WSOLA 0 cent si `project.bpm !== recordedBpm`).
 */
export function renderFullSongPcm(
  project: ToadaProject,
  options?: { sampleRate?: number }
): RenderedFullSongPcm {
  const projectBpm = project.bpm || 88;
  const beatsPerMeasure = getBeatsPerMeasure(project.timeSignature);
  const measureDurationSec = beatsPerMeasure * (60 / projectBpm);
  const layouts = computeSlotsMeasureLayout(project.slots, project.patterns);
  const sampleRate = options?.sampleRate ?? resolveSongSampleRate(project, beatsPerMeasure, projectBpm);
  const slot0 = layouts[0] ? project.slots[layouts[0].slotIndex] : undefined;
  const slot0Bpm = resolveConductorSlotTargetBpm(slot0, project.patterns, projectBpm, projectBpm);
  const slot0MeasureDur = beatsPerMeasure * (60 / slot0Bpm);
  const leadInMeasures = computeSlot0LeadInMeasures(project, layouts, slot0Bpm, beatsPerMeasure, slot0MeasureDur);

  const placements: PreparedVoicePlacement[] = [];
  let hasSynthOnlyPatterns = false;
  let cursorSec = leadInMeasures * slot0MeasureDur;

  for (const layout of layouts) {
    const slot = project.slots[layout.slotIndex];
    const puxPat = project.patterns.find((p) => p.id === slot.puxadorPatternId);
    const coroPat = project.patterns.find((p) => p.id === slot.coroPatternId);
    const slotBpm = resolveConductorSlotTargetBpm(slot, project.patterns, projectBpm, projectBpm);
    const slotMeasureDur = beatsPerMeasure * (60 / slotBpm);
    const slotT1Sec = cursorSec;

    for (const pat of [puxPat, coroPat]) {
      if (!pat) continue;
      const placed = preparePatternPlacement(
        project,
        pat,
        layout.slotIndex,
        slotT1Sec,
        slotBpm,
        beatsPerMeasure,
        sampleRate
      );
      if (placed) {
        placements.push(placed);
      } else if (pat.mainSteps && pat.mainSteps.length > 0) {
        hasSynthOnlyPatterns = true;
      }
    }
    cursorSec += layout.advanceMeasures * slotMeasureDur;
  }

  const gridEndSec = layouts.length > 0 ? cursorSec : 2 * measureDurationSec;
  const maxAudioEndSec = placements.reduce((acc, p) => Math.max(acc, p.audioEndSec), 0);
  const totalDurationSec = Math.max(gridEndSec + 0.5, maxAudioEndSec + 0.25);
  const bpm = projectBpm;
  const mixBuffer = new Float32Array(Math.max(1, Math.ceil(totalDurationSec * sampleRate)));

  for (const p of placements) {
    const startIdx = Math.round(p.audioStartSec * sampleRate);
    const srcOffset = startIdx < 0 ? -startIdx : 0;
    const dstOffset = Math.max(0, startIdx);
    const copyLen = Math.min(p.pcm.length - srcOffset, mixBuffer.length - dstOffset);
    for (let i = 0; i < copyLen; i++) {
      mixBuffer[dstOffset + i] += p.pcm[srcOffset + i];
    }
  }

  let peak = 0;
  for (let i = 0; i < mixBuffer.length; i++) {
    const abs = Math.abs(mixBuffer[i]);
    if (abs > peak) peak = abs;
  }
  if (peak > 0.99) {
    const normGain = 0.98 / peak;
    for (let i = 0; i < mixBuffer.length; i++) {
      mixBuffer[i] *= normGain;
    }
  }

  return {
    pcm: mixBuffer,
    sampleRate,
    bpm,
    beatsPerMeasure,
    measureDurationSec,
    leadInMeasures,
    slotPlacements: placements.map(({ pcm: _drop, ...meta }) => meta),
    hasSynthOnlyPatterns,
  };
}
