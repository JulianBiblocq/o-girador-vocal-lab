/**
 * puxadorVocalProfile.types.ts
 * Contrats typés et bornes physiques du profil d'empreinte vocale adaptative par Puxador
 * ainsi que du cliché brut initial (`InitialAutoSnapshot`).
 */

export type PhoneticConsonantFamily = 'plosive' | 'sibilant' | 'cluster' | 'sonorant' | 'vowel';

export type VocalTimbreVowelClass = 'open_nasal' | 'closed';

/** Compteur directionnel exigeant 3 observations concordantes avant d'ajuster un axe. */
export interface DirectionalAxisTracker {
  lastDirection: -1 | 0 | 1;
  concordantCount: number;
  pendingDeltaSum: number;
  totalCount: number;
}

export interface PuxadorAxisObservations {
  subharmonicOpenNasal: DirectionalAxisTracker;
  subharmonicClosed: DirectionalAxisTracker;
  attackScoop: DirectionalAxisTracker;
  prosogramTarget: DirectionalAxisTracker;
  naturalTuning: DirectionalAxisTracker;
  sustainRelease: DirectionalAxisTracker;
  consonantOffsets: Record<PhoneticConsonantFamily, DirectionalAxisTracker>;
  elisionSensitivity: DirectionalAxisTracker;
  grooveBias: DirectionalAxisTracker;
}

/** Empreinte vocale isolée par chanteur (Puxador) sur 4 axes acoustiques et prosodiques. */
export interface PuxadorVocalProfile {
  id: string;
  name: string;
  isPersonalDefault: boolean;
  isNeutral: boolean;
  validatedBlocksCount: number;
  createdAt: number;
  updatedAt: number;
  subharmonicWeightDelta: Record<VocalTimbreVowelClass, number>;
  habitualMidiMin: number | null;
  habitualMidiMax: number | null;
  attackScoopIgnoreMs: number;
  prosogramTargetRatio: number;
  naturalTuningOffsetCents: number;
  sustainReleaseFloorDbDelta: number;
  consonantPCenterOffsetsMs: Record<PhoneticConsonantFamily, number>;
  elisionMergeSensitivity: number;
  grooveQuantizeBiasMs: number;
  observations: PuxadorAxisObservations;
  learnedCommitHashes: string[];
}

export interface AutoSnapshotStepSummary {
  stepIndex: number;
  isAnacrusis: boolean;
  subdivisionIndex: number;
  midiNumber: number | null;
  syllable: string;
  isTie: boolean;
  isMelisma: boolean;
  sustainStepsCount: number;
}

export interface AutoSnapshotEventDescriptor {
  stepIndex: number;
  syllable: string;
  consonantFamily: PhoneticConsonantFamily;
  vowelClass: VocalTimbreVowelClass;
  h23ToH1Ratio: number;
  scoopCents70ms: number;
  pCenterGridDeltaMs: number;
  acousticSustainDurSec: number;
  gridStepDurSec: number;
  isShortOrFinal: boolean;
  originalVoiceMidi: number | null;
}

/** Photographie silencieuse non bloquante prise à l'extraction automatique initiale. */
export interface InitialAutoSnapshot {
  patternId?: string;
  capturedAt: number;
  learningCommitHash: string;
  bpm: number;
  beatsPerMeasure: number;
  measuresCount: number;
  hasAnacrusis: boolean;
  steps: AutoSnapshotStepSummary[];
  eventDescriptors: AutoSnapshotEventDescriptor[];
}

export const PUXADOR_PROFILE_IDS = {
  PERSONAL: 'puxador_personal_default',
  NEUTRAL: 'puxador_neutral_system',
} as const;

export const PUXADOR_COHERENCE_MIN_OCCURRENCES = 3;
export const PUXADOR_EMA_ALPHA = 0.22;

export const PUXADOR_PROFILE_BOUNDS = {
  subharmonicWeightDelta: { min: -0.35, max: 0.45, defaultVal: 0 },
  habitualMidi: { min: 36, max: 84 },
  attackScoopIgnoreMs: { min: 20, max: 110, defaultVal: 45 },
  prosogramTargetRatio: { min: 0.50, max: 0.82, defaultVal: 0.66 },
  naturalTuningOffsetCents: { min: -35, max: 35, defaultVal: 0 },
  sustainReleaseFloorDbDelta: { min: -6, max: 6, defaultVal: 0 },
  consonantPCenterOffsetsMs: { min: -45, max: 45, defaultVal: 0 },
  elisionMergeSensitivity: { min: 0.70, max: 1.35, defaultVal: 1.0 },
  grooveQuantizeBiasMs: { min: -45, max: 45, defaultVal: 0 },
} as const;
