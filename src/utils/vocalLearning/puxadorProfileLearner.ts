/**
 * puxadorProfileLearner.ts
 * Moteur de diagnostic différentiel et d'apprentissage amorti (EMA alpha = 0,22, seuil de cohérence >= 3)
 * déclenché exclusivement sur validation explicite (`learnFromValidatedPattern`).
 */
import type { VocalPatternItem } from '../../types/toadaProject.types';
import {
  PUXADOR_COHERENCE_MIN_OCCURRENCES,
  PUXADOR_EMA_ALPHA,
  PUXADOR_PROFILE_BOUNDS,
  type AutoSnapshotEventDescriptor,
  type PhoneticConsonantFamily,
  type PuxadorVocalProfile,
} from '../../types/puxadorVocalProfile.types';
import { sanitizePuxadorProfile } from '../../store/puxadorProfileStorage';
import {
  detectValidatedMaracatuFigures,
  extractIntervalTransitions,
  type RecognitionDiffLogEntry,
} from './recognitionDiffLogger';
import {
  clampProfileVal,
  collectCurrentBricks,
  matchSnapshotToCurrent,
  observeDirectionalAxis,
} from './puxadorSnapshotMatcher';

export interface LearnFromPatternResult {
  updatedProfile: PuxadorVocalProfile;
  learned: boolean;
  skippedReason?: 'neutral' | 'no_snapshot' | 'already_learned';
  appliedAxes: string[];
  diffEntry?: RecognitionDiffLogEntry;
}

export function learnFromValidatedPattern(
  pattern: VocalPatternItem,
  activeProfile: PuxadorVocalProfile,
  options: { beatsPerMeasure?: number } = {}
): LearnFromPatternResult {
  if (activeProfile.isNeutral) {
    return { updatedProfile: activeProfile, learned: false, skippedReason: 'neutral', appliedAxes: [] };
  }
  const snap = pattern.initialAutoSnapshot;
  if (!snap) {
    return { updatedProfile: activeProfile, learned: false, skippedReason: 'no_snapshot', appliedAxes: [] };
  }
  if (activeProfile.learnedCommitHashes.includes(snap.learningCommitHash)) {
    return { updatedProfile: activeProfile, learned: false, skippedReason: 'already_learned', appliedAxes: [] };
  }

  const b = PUXADOR_PROFILE_BOUNDS;
  const allSteps = pattern.hasAnacrusis !== false
    ? [...(pattern.anacrusisSteps || []), ...(pattern.mainSteps || [])]
    : [...(pattern.mainSteps || [])];
  const curBricks = collectCurrentBricks(allSteps, 4);
  const { pairs, elisionDelta } = matchSnapshotToCurrent(snap.steps, curBricks);
  const descByStep = new Map<number, AutoSnapshotEventDescriptor>(snap.eventDescriptors.map((d) => [d.stepIndex, d]));

  const next = sanitizePuxadorProfile({ ...activeProfile, updatedAt: Date.now() });
  const obs = next.observations;
  const applied = new Set<string>();
  const pitchResiduals: number[] = [];
  const shifts: Array<{ shift: number; family: PhoneticConsonantFamily; desc?: AutoSnapshotEventDescriptor }> = [];
  let sustainDeltaSum = 0;

  for (const { snap: sStep, cur, shift } of pairs) {
    const desc = descByStep.get(sStep.stepIndex);
    if (sStep.midiNumber !== null && cur.midiNumber !== null) {
      const mDiff = cur.midiNumber - sStep.midiNumber;
      const absDiff = Math.abs(mDiff);
      if (desc && ((absDiff >= 11 && absDiff <= 13) || (absDiff >= 6 && absDiff <= 8)) && desc.h23ToH1Ratio >= 1.35) {
        const delta = mDiff < 0 ? 0.25 : -0.25;
        const key = desc.vowelClass === 'open_nasal' ? 'open_nasal' : 'closed';
        const trk = key === 'open_nasal' ? obs.subharmonicOpenNasal : obs.subharmonicClosed;
        const r = observeDirectionalAxis(trk, next.subharmonicWeightDelta[key], delta, b.subharmonicWeightDelta.min, b.subharmonicWeightDelta.max);
        next.subharmonicWeightDelta[key] = Math.round(r.nextValue * 1000) / 1000;
        if (key === 'open_nasal') obs.subharmonicOpenNasal = r.nextTracker;
        else obs.subharmonicClosed = r.nextTracker;
        if (r.moved) applied.add('timbre');
      } else if (desc && absDiff >= 1 && absDiff <= 2 && desc.isShortOrFinal && Math.abs(desc.scoopCents70ms) >= 45) {
        const sgn = mDiff > 0 && desc.scoopCents70ms > 0 ? 1 : mDiff < 0 && desc.scoopCents70ms < 0 ? -1 : 0;
        if (sgn !== 0) {
          const rA = observeDirectionalAxis(obs.attackScoop, next.attackScoopIgnoreMs, sgn * 25, b.attackScoopIgnoreMs.min, b.attackScoopIgnoreMs.max);
          const rP = observeDirectionalAxis(obs.prosogramTarget, next.prosogramTargetRatio, sgn * 0.08, b.prosogramTargetRatio.min, b.prosogramTargetRatio.max);
          next.attackScoopIgnoreMs = Math.round(rA.nextValue);
          obs.attackScoop = rA.nextTracker;
          next.prosogramTargetRatio = Math.round(rP.nextValue * 1000) / 1000;
          obs.prosogramTarget = rP.nextTracker;
          if (rA.moved || rP.moved) applied.add('attack_scoop');
        }
      } else if (desc?.originalVoiceMidi && absDiff <= 1) {
        pitchResiduals.push((cur.midiNumber - desc.originalVoiceMidi) * 100);
      }
    }
    sustainDeltaSum += cur.sustainStepsCount - sStep.sustainStepsCount;
    if (shift !== 0 && Math.abs(shift) <= 1 && desc) shifts.push({ shift, family: desc.consonantFamily, desc });
  }

  if (pitchResiduals.length >= 2) {
    const meanRes = pitchResiduals.reduce((a, v) => a + v, 0) / pitchResiduals.length;
    if (Math.abs(meanRes) >= 12 && Math.abs(meanRes) <= 45) {
      const rT = observeDirectionalAxis(obs.naturalTuning, next.naturalTuningOffsetCents, clampProfileVal(-meanRes, -30, 30), b.naturalTuningOffsetCents.min, b.naturalTuningOffsetCents.max);
      next.naturalTuningOffsetCents = Math.round(rT.nextValue * 10) / 10;
      obs.naturalTuning = rT.nextTracker;
      if (rT.moved) applied.add('natural_tuning');
    }
  }
  if (Math.abs(sustainDeltaSum) >= 1) {
    const rS = observeDirectionalAxis(obs.sustainRelease, next.sustainReleaseFloorDbDelta, sustainDeltaSum > 0 ? -2.0 : 2.0, b.sustainReleaseFloorDbDelta.min, b.sustainReleaseFloorDbDelta.max);
    next.sustainReleaseFloorDbDelta = Math.round(rS.nextValue * 100) / 100;
    obs.sustainRelease = rS.nextTracker;
    if (rS.moved) applied.add('sustain_release');
  }

  const posCount = shifts.filter((s) => s.shift > 0).length;
  const negCount = shifts.filter((s) => s.shift < 0).length;
  if (shifts.length >= 2 && Math.max(posCount, negCount) / shifts.length >= 0.7) {
    const domSign = posCount > negCount ? 1 : -1;
    const stepMs = (shifts[0].desc?.gridStepDurSec ?? 0.15) * 1000;
    const rG = observeDirectionalAxis(obs.grooveBias, next.grooveQuantizeBiasMs, -domSign * clampProfileVal(stepMs * 0.45, 18, 35), b.grooveQuantizeBiasMs.min, b.grooveQuantizeBiasMs.max);
    next.grooveQuantizeBiasMs = Math.round(rG.nextValue * 10) / 10;
    obs.grooveBias = rG.nextTracker;
    if (rG.moved) applied.add('groove');
  } else {
    for (const item of shifts) {
      const stepMs = (item.desc?.gridStepDurSec ?? 0.15) * 1000;
      const rC = observeDirectionalAxis(obs.consonantOffsets[item.family], next.consonantPCenterOffsetsMs[item.family], item.shift * clampProfileVal(stepMs * 0.45, 15, 35), b.consonantPCenterOffsetsMs.min, b.consonantPCenterOffsetsMs.max);
      next.consonantPCenterOffsetsMs[item.family] = Math.round(rC.nextValue * 10) / 10;
      obs.consonantOffsets[item.family] = rC.nextTracker;
      if (rC.moved) applied.add(`diction_${item.family}`);
    }
  }
  if (elisionDelta !== 0) {
    const rE = observeDirectionalAxis(obs.elisionSensitivity, next.elisionMergeSensitivity, elisionDelta > 0 ? 0.18 : -0.18, b.elisionMergeSensitivity.min, b.elisionMergeSensitivity.max);
    next.elisionMergeSensitivity = Math.round(rE.nextValue * 1000) / 1000;
    obs.elisionSensitivity = rE.nextTracker;
    if (rE.moved) applied.add('elision');
  }

  next.validatedBlocksCount += 1;
  next.learnedCommitHashes = [...next.learnedCommitHashes, snap.learningCommitHash].slice(-200);
  const validMidis = curBricks.map((c) => c.midiNumber).filter((m): m is number => m !== null && m >= 36 && m <= 84);
  if (next.validatedBlocksCount >= PUXADOR_COHERENCE_MIN_OCCURRENCES && validMidis.length > 0) {
    const lo = Math.max(b.habitualMidi.min, Math.min(...validMidis) - 2);
    const hi = Math.min(b.habitualMidi.max, Math.max(...validMidis) + 2);
    next.habitualMidiMin = next.habitualMidiMin === null ? lo : Math.round(next.habitualMidiMin + PUXADOR_EMA_ALPHA * (lo - next.habitualMidiMin));
    next.habitualMidiMax = next.habitualMidiMax === null ? hi : Math.round(next.habitualMidiMax + PUXADOR_EMA_ALPHA * (hi - next.habitualMidiMax));
  }

  const appliedAxes = Array.from(applied);
  const diffEntry: RecognitionDiffLogEntry = {
    timestamp: Date.now(),
    profileId: next.id,
    patternId: pattern.id,
    learningCommitHash: snap.learningCommitHash,
    appliedAxes,
    maracatuFigures: detectValidatedMaracatuFigures(pattern.mainSteps || [], pattern.measuresCount, options.beatsPerMeasure ?? 4),
    intervalTransitions: extractIntervalTransitions(allSteps),
    correctedEventsCount: shifts.length + pitchResiduals.length + Math.abs(elisionDelta),
  };
  return { updatedProfile: sanitizePuxadorProfile(next), learned: true, appliedAxes, diffEntry };
}
