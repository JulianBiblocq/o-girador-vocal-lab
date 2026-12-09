/**
 * patternValidationHelper.ts
 * Point de validation explicite d'un motif vocal au Livret 4 :
 * met à jour `vocalSyllableAnchors`, déclenche l'apprentissage différé (`learnFromValidatedPattern`)
 * et consigne les statistiques structurelles dans `RecognitionDiffLogger`.
 */
import type { VocalPatternItem } from '../../types/toadaProject.types';
import type { PuxadorVocalProfile } from '../../types/puxadorVocalProfile.types';
import { extractVocalSyllableAnchorsFromSteps } from './vocalSyllableAnchors';
import { learnFromValidatedPattern, type LearnFromPatternResult } from './puxadorProfileLearner';
import { appendRecognitionDiffLog } from './recognitionDiffLogger';

export interface ValidatePatternResult {
  patternPatch: Partial<VocalPatternItem>;
  learnResult: LearnFromPatternResult;
}

/**
 * Valide un motif du Livret 4, recalcule ses ancres P-Center et mémorise les corrections
 * dans l'empreinte vocale active du Puxador (sans effet si le profil est « Voix neutre »).
 */
export function validatePatternAndLearnImprint(params: {
  pattern: VocalPatternItem;
  activeProfile: PuxadorVocalProfile;
  beatsPerMeasure?: number;
  bpm?: number;
}): ValidatePatternResult {
  const { pattern, activeProfile, beatsPerMeasure = 4, bpm = 88 } = params;
  const effBpm = pattern.recordedBpm ?? pattern.bpm ?? pattern.baseBpm ?? bpm;
  const anchors = extractVocalSyllableAnchorsFromSteps({
    anacrusisSteps: pattern.anacrusisSteps,
    mainSteps: pattern.mainSteps,
    hasAnacrusis: pattern.hasAnacrusis,
    bpm: effBpm,
    beatsPerMeasure,
    t1OffsetSec: pattern.t1OffsetSec,
    beatResolutions: pattern.pack?.metadata?.beatResolutions,
  });

  const patternPatch: Partial<VocalPatternItem> = {
    isRhythmValidated: true,
    isNotesValidated: true,
    midiLocked: true,
    stepStatus: {
      ...(pattern.stepStatus || {}),
      rhythmValidated: true,
      notesValidated: true,
    },
    ...(anchors.length > 0 ? { vocalSyllableAnchors: anchors } : {}),
  };

  const learnResult = learnFromValidatedPattern(pattern, activeProfile, { beatsPerMeasure });
  if (learnResult.learned && learnResult.diffEntry) {
    appendRecognitionDiffLog(learnResult.diffEntry);
  }

  return { patternPatch, learnResult };
}
