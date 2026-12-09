/**
 * vocalEventTypes.ts
 * Contrats typés des événements vocaux continus « Event-First » (Lot 3) :
 * représente chaque noyau vocalique (attaque initiale, ré-articulation consonantique
 * ou palier de mélisme legato) avant toute projection sur la grille rythmique.
 */
import type { PhoneticPCenterProfile } from './pCenterPhoneticDetector';
import type { PuxadorVocalProfile } from '../types/puxadorVocalProfile.types';

export type VocalEventOnsetKind =
  | 'initial_attack'
  | 'rearticulated_syllable'
  | 'legato_melisma';

export interface VocalAcousticEvent {
  eventIndex: number;
  physicalOnsetSec: number;
  pCenterSec: number;
  vowelEndSec: number;
  preliminaryMidiFloat: number;
  meanConfidence: number;
  peakVowelEnergy: number;
  onsetKind: VocalEventOnsetKind;
  syllableDipConfidence: number;
  isSustainedPitchStep: boolean;
}

export interface VocalEventSegmenterOptions {
  startSec?: number;
  endSec?: number;
  hopSec?: number;
  pCenterProfile?: PhoneticPCenterProfile;
  minNucleusGapSec?: number;
  minFinalAtoneSec?: number;
  minMelismaPlateauSec?: number;
  melismaStepThresholdSt?: number;
  puxadorProfile?: PuxadorVocalProfile | null;
}

export interface AlignedAcousticGrid {
  originSec: number;
  hopSec: number;
  count: number;
  voiced: Uint8Array;
  midi: Float32Array;
  conf: Float32Array;
  rOpen: Float32Array;
}
