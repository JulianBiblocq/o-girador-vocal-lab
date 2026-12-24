/**
 * demoPatternBuilder.ts
 * Construction synchrone d'un pattern vocal de démonstration complet (pas MIDI, ancres,
 * audio PCM formantique, courbes F0 et contrat `VocalPackExport` v1.0).
 */
import { createDefaultVocalPattern, type VocalPatternItem } from '../../types/toadaProject.types';
import type { VocalStepData, VocalPackExport } from '../../types/vocalPack.types';
import { resolveFreshTimeAnchors } from '../../utils/timeAnchorParser';
import { extractVocalSyllableAnchorsFromSteps } from '../../utils/vocalLearning/vocalSyllableAnchors';
import type { DemoBlockBlueprint, DemoNoteToken } from './deNorteASulBlocks';
import { synthesizeDemoPatternAudio } from './demoVocalSynth';

export const DEMO_TOADA_BPM = 88;
export const DEMO_REFERENCE_PITCH_HZ = 440;
const BEATS_PER_MEASURE = 4;
const RES_PER_BEAT = 4;

function buildStepsArray(
  length: number,
  tokens: DemoNoteToken[],
  startOffsetSec: number,
  stepDurSec: number
): VocalStepData[] {
  const tokenByIdx = new Map<number, DemoNoteToken>();
  for (const tok of tokens) tokenByIdx.set(tok.idx, tok);

  const steps: VocalStepData[] = [];
  for (let i = 0; i < length; i++) {
    const tok = tokenByIdx.get(i);
    if (!tok) {
      steps.push({ stepIndex: i, active: false, note: '', midiNumber: null, syllable: '', velocity: 0, decay: 0 });
      continue;
    }
    const audioStart = Number((startOffsetSec + i * stepDurSec).toFixed(4));
    steps.push({
      stepIndex: i,
      active: true,
      note: tok.note,
      midiNumber: tok.midi,
      syllable: tok.isTie ? '' : (tok.syllable ?? ''),
      syllableAttack: !tok.isTie && !tok.isMelisma,
      isTie: Boolean(tok.isTie),
      isMelisma: Boolean(tok.isMelisma),
      ...(tok.tripletSlot ? { tripletSlot: tok.tripletSlot } : {}),
      velocity: tok.isTie ? 78 : 104,
      decay: Math.round(stepDurSec * 1000),
      originalVoiceMidi: tok.midi,
      audioStartSec: audioStart,
      audioEndSec: Number((audioStart + stepDurSec).toFixed(4)),
      pCenterSec: Number((audioStart + stepDurSec * 0.18).toFixed(4)),
      consonantHeadRatio: tok.isTie || tok.isMelisma ? 0 : 0.15,
      pitchConfidence: 0.94,
    });
  }
  return steps;
}

/** Construit un pattern vocal entièrement hydraté pour les Livrets 1 à 5. */
export function buildDemoPatternFromBlueprint(block: DemoBlockBlueprint): VocalPatternItem {
  const pat = createDefaultVocalPattern(block.role, block.name, block.measuresCount, DEMO_TOADA_BPM, 'D3');
  const beatDur = 60 / DEMO_TOADA_BPM;
  const stepDur = beatDur / RES_PER_BEAT;
  const anacLen = block.hasAnacrusis ? BEATS_PER_MEASURE * RES_PER_BEAT : 0;
  const mainLen = (block.measuresCount * BEATS_PER_MEASURE + 1) * RES_PER_BEAT;

  const anacrusisSteps = block.hasAnacrusis ? buildStepsArray(anacLen, block.anacrusisNotes, 0, stepDur) : [];
  const mainStartSec = block.hasAnacrusis ? BEATS_PER_MEASURE * beatDur : 0.15;
  const mainSteps = buildStepsArray(mainLen, block.mainNotes, mainStartSec, stepDur);
  const allSteps = [...anacrusisSteps, ...mainSteps].map((s, idx) => ({ ...s, stepIndex: idx }));

  const audio = synthesizeDemoPatternAudio({
    allSteps, bpm: DEMO_TOADA_BPM, measuresCount: block.measuresCount, hasAnacrusis: block.hasAnacrusis,
    role: block.role, beatsPerMeasure: BEATS_PER_MEASURE, resPerBeat: RES_PER_BEAT, referencePitchHz: DEMO_REFERENCE_PITCH_HZ,
  });
  const timeAnchors = resolveFreshTimeAnchors(
    block.rawLineCode, undefined, BEATS_PER_MEASURE, !block.hasAnacrusis, block.assignedLyricsText, block.rawLineCode, 2
  );
  const vocalSyllableAnchors = extractVocalSyllableAnchorsFromSteps({
    anacrusisSteps, mainSteps, hasAnacrusis: block.hasAnacrusis, bpm: DEMO_TOADA_BPM,
    beatsPerMeasure: BEATS_PER_MEASURE, t1OffsetSec: audio.canonicalT1Sec, beatResolutions: [4, 4, 4, 4],
  });

  const recordingResult = {
    pcm: audio.rawRecordingPcm, sampleRate: audio.sampleRate, t1OffsetSec: audio.rawT1OffsetSec, recordedBpm: DEMO_TOADA_BPM,
  };
  const startOffset = Number((audio.cleanTrimStartSec - audio.canonicalT1Sec).toFixed(4));
  const pack: VocalPackExport = {
    schemaVersion: '1.0',
    metadata: {
      title: `De Norte a Sul — ${block.name}`, bpm: DEMO_TOADA_BPM, timeSignature: '4/4',
      measuresCount: block.measuresCount, beatResolutions: [4, 4, 4, 4], suggestedRole: block.role,
      referencePitch: 'D3', referencePitchHz: DEMO_REFERENCE_PITCH_HZ, recordedAtPitchHz: DEMO_REFERENCE_PITCH_HZ,
      grammarVersion: 2, createdAt: '2026-01-01T12:00:00.000Z',
    },
    alignment: {
      startOffsetSec: startOffset, nudgeMs: 0,
      anacrusis: {
        hasAnacrusis: block.hasAnacrusis, durationSec: block.hasAnacrusis ? BEATS_PER_MEASURE * beatDur : 0,
        beats: block.anacrusisBeats, startOffsetSec: startOffset, preRollSteps: anacLen, steps: anacrusisSteps,
      },
    },
    grid: { steps: mainSteps, totalSteps: mainSteps.length, vocalSyllableAnchors },
    pitchCurve: audio.pitchCurve,
    audio: {
      format: 'wav', sampleRate: audio.sampleRate, channels: 1, durationSec: audio.totalCleanDurationSec,
      audioBase64: '', nudgeMs: 0, trim: { startSec: audio.cleanTrimStartSec, endSec: audio.cleanTrimEndSec },
    },
  };

  const activeKey = pat.activeVariantKey;
  pat.variants[activeKey] = {
    ...pat.variants[activeKey], recordingResult,
    t1OffsetSec: audio.rawT1OffsetSec, trimStartSec: audio.rawTrimStartSec, trimEndSec: audio.rawTrimEndSec,
  };

  return {
    ...pat, id: block.id, cardIndex: block.cardIndex, rawLineCode: block.rawLineCode, grammarVersion: 2,
    recordedBpm: DEMO_TOADA_BPM, baseBpm: DEMO_TOADA_BPM, bpm: DEMO_TOADA_BPM, referencePitch: 'D3',
    recordedAtPitchHz: DEMO_REFERENCE_PITCH_HZ, hasAnacrusis: block.hasAnacrusis, anacrusisBeats: block.anacrusisBeats,
    assignedLyricsText: block.assignedLyricsText, assignedPhoneticText: block.assignedPhoneticText,
    timeAnchors, harmonyGrid: block.harmonyGrid, recordingResult, rawAudioSamples: audio.cleanPcm,
    correctedAudioSamples: null, t1OffsetSec: audio.rawT1OffsetSec, trimStartSec: audio.rawTrimStartSec,
    trimEndSec: audio.rawTrimEndSec, anacrusisSteps, mainSteps, rawPitchCurve: audio.rawPitchCurve,
    pitchCurve: audio.pitchCurve, vocalSyllableAnchors, pack, hasCanonicalAlignment: true,
    isMidiInitialized: true, midiLocked: true, isRhythmValidated: true, isNotesValidated: true,
    stepStatus: { recorded: true, trimmed: true, rhythmValidated: true, notesValidated: true, variantsReady: true },
  };
}
