/**
 * sequenciadorVocalPatternBuilder.ts
 * Construction complète d'un `Pattern` vocal Sequenciador (anacrouse, chute `+1T` et `vocalClip`)
 * à partir d'un motif Toada Cantador.
 */
import { convertStepsForSequenciador } from './sequenciadorPatternStepConverter';
import {
  extractVocalSyllableAnchorsFromSteps,
  sanitizeVocalSyllableAnchors,
} from './vocalLearning/vocalSyllableAnchors';

export interface BuildVocalPatternParams {
  pattern: Record<string, any>;
  role: 'puxador' | 'coro';
  numId: number;
  masterBpm: number;
  packIgnorePitch: boolean;
  shiftSt: number;
  sungKey?: string;
  troupeKey?: string;
  measureAssignments: boolean[];
  preservedNudgeMs: number;
}

/**
 * Construit un objet `Pattern` Sequenciador complet à partir d'un motif Toada Cantador.
 */
export function buildSequenciadorVocalPattern(params: BuildVocalPatternParams): Record<string, any> {
  const {
    pattern: p,
    role,
    numId,
    masterBpm,
    packIgnorePitch,
    shiftSt,
    sungKey,
    troupeKey,
    measureAssignments,
    preservedNudgeMs,
  } = params;
  const roleSym: 'P' | 'C' = role === 'coro' ? 'C' : 'P';
  const recBpm = Number(p.recordedBpm || p.baseBpm || p.bpm || masterBpm);
  const stepsCount = Math.max(1, Number(p.measuresCount) || 1) * 16;
  const ignorePitch = p.ignoreMelodyPitch !== undefined ? Boolean(p.ignoreMelodyPitch) : packIgnorePitch;
  const hasAnacrusis = Boolean(p.hasAnacrusis);

  let anacrusisRaw: any[] = hasAnacrusis ? (p.anacrusisSteps || []) : [];
  let mainRaw: any[] = Array.isArray(p.mainSteps) ? p.mainSteps : [];
  let tailRaw: any[] = Array.isArray(p.tailSteps) ? p.tailSteps.slice(0, 4) : [];

  if (hasAnacrusis && mainRaw.length >= stepsCount + 16 && anacrusisRaw.length === 0) {
    anacrusisRaw = mainRaw.slice(0, 16);
    if (tailRaw.length === 0) {
      tailRaw = mainRaw.slice(16 + stepsCount, 16 + stepsCount + 4);
    }
    mainRaw = mainRaw.slice(16, 16 + stepsCount);
  } else {
    if (tailRaw.length === 0 && mainRaw.length > stepsCount) {
      tailRaw = mainRaw.slice(stepsCount, stepsCount + 4);
    }
    mainRaw = mainRaw.slice(0, stepsCount);
  }

  const paddedMain = Array.from({ length: stepsCount }, (_, i) => mainRaw[i] ?? null);
  const mainConv = convertStepsForSequenciador(
    [...paddedMain, ...tailRaw],
    stepsCount + 4,
    roleSym,
    ignorePitch,
    p.assignedLyricsText
  );
  const preConv = convertStepsForSequenciador(
    hasAnacrusis ? anacrusisRaw : [],
    16,
    roleSym,
    ignorePitch
  );

  const tailActiveSteps = mainConv.activeSteps.slice(stepsCount, stepsCount + 4);
  const hasTailBeat = Boolean(p.hasTailBeat) || p.exitBeat === 1 || tailActiveSteps.some(Boolean);
  const hasAudio = Boolean(p.audioUrl);
  const t1Off = Number(p.t1OffsetSec ?? 0);
  const trimStart = Number(p.trimStartSec ?? 0);
  const trimEnd = Number(p.trimEndSec ?? 0);
  const startOffsetSec =
    typeof p.startOffsetSec === 'number' && Number.isFinite(p.startOffsetSec)
      ? p.startOffsetSec
      : trimStart - t1Off;
  const anacSec = Math.max(0, -startOffsetSec);
  const packTranspositionSemitones = Number(p.transpositionSemitones ?? shiftSt);
  const vocalSyllableAnchors = p.vocalSyllableAnchors?.length
    ? sanitizeVocalSyllableAnchors(p.vocalSyllableAnchors)
    : extractVocalSyllableAnchorsFromSteps({
        anacrusisSteps: anacrusisRaw,
        mainSteps: mainRaw,
        hasAnacrusis,
        bpm: recBpm,
        t1OffsetSec: t1Off,
      });

  return {
    id: numId,
    cantadorPatternId: p.id,
    name: p.name || (role === 'coro' ? 'Coro' : 'Puxador'),
    steps: stepsCount,
    activeSteps: mainConv.activeSteps.slice(0, stepsCount),
    notes: mainConv.notes.slice(0, stepsCount),
    lyrics: mainConv.lyrics.slice(0, stepsCount),
    volumes: mainConv.volumes.slice(0, stepsCount),
    decays: mainConv.decays.slice(0, stepsCount),
    tailActiveSteps,
    tailNotes: mainConv.notes.slice(stepsCount, stepsCount + 4),
    tailLyrics: mainConv.lyrics.slice(stepsCount, stepsCount + 4),
    preRollActiveSteps: preConv.activeSteps,
    preRollNotes: preConv.notes,
    preRollLyrics: preConv.lyrics,
    preRollVolumes: preConv.volumes,
    preRollDecays: preConv.decays,
    hasAnacrusis,
    hasTailBeat,
    ignoreMelodyPitch: ignorePitch,
    sungKey,
    troupeKey,
    packTranspositionSemitones,
    measureAssignments,
    vocalMode: hasAudio ? 'micro' : 'synth',
    hasVocalAudio: hasAudio,
    vocalBpmSync: true,
    vocalBaseBpm: recBpm,
    vocalAudioUrl: p.audioUrl,
    ...(vocalSyllableAnchors.length > 0 ? { vocalSyllableAnchors } : {}),
    vocalClip: hasAudio
      ? {
          id: numId,
          patternId: numId,
          baseBpm: recBpm,
          sampleBpm: recBpm,
          recordedBpm: recBpm,
          trimStartSec: trimStart,
          trimEndSec: trimEnd,
          t1OffsetSec: t1Off,
          startOffsetSec,
          hasTailBeat,
          nudgeMs: preservedNudgeMs,
          anacrusisBeats: anacSec > 0 ? anacSec / (60 / recBpm) : 0,
          anacrusisSec: anacSec,
          packTranspositionSemitones,
          ...(vocalSyllableAnchors.length > 0 ? { vocalSyllableAnchors } : {}),
          updatedAt: Date.now(),
        }
      : undefined,
  };
}
