/**
 * puxadorProfileDspAdapter.ts
 * Adaptateur pur convertissant un `PuxadorVocalProfile` en surcharges DSP bornées.
 * Retourne `null` lorsque le profil est « Voix neutre » ou sans biais appris (garantie bit-exact).
 */
import {
  PUXADOR_PROFILE_BOUNDS,
  type PhoneticConsonantFamily,
  type PuxadorVocalProfile,
} from '../types/puxadorVocalProfile.types';
import { hasActiveProfileBiases } from '../store/puxadorProfileStorage';
import { classifyConsonantFamily } from './phoneticConsonantFamily';

export interface ProsogramAdaptiveParams {
  attackScoopIgnoreSec?: number;
  prosogramTargetRatio?: number;
}

export interface ActivePuxadorDspOverrides {
  profileId: string;
  subharmonicWeightOpenNasal: number;
  subharmonicWeightClosed: number;
  subharmonicWeightMean: number;
  habitualMidiMin: number | null;
  habitualMidiMax: number | null;
  prosogramAdaptive?: ProsogramAdaptiveParams;
  naturalTuningOffsetSt: number;
  sustainReleaseFloorDbDelta: number;
  sustainReleaseFloorGain: number;
  consonantPCenterOffsetsSec: Record<PhoneticConsonantFamily, number>;
  elisionMergeSensitivity: number;
  grooveQuantizeBiasSec: number;
}

/**
 * Résout les surcharges DSP actives d'un profil Puxador.
 * Retourne strictement `null` pour « Voix neutre » ou un profil neuf sans biais appris.
 */
export function resolvePuxadorDspOverrides(
  profile?: PuxadorVocalProfile | null
): ActivePuxadorDspOverrides | null {
  if (!profile || profile.isNeutral || !hasActiveProfileBiases(profile)) {
    return null;
  }
  const b = PUXADOR_PROFILE_BOUNDS;
  const c = profile.consonantPCenterOffsetsMs;
  const hasScoopBias = Math.abs(profile.attackScoopIgnoreMs - b.attackScoopIgnoreMs.defaultVal) > 0.5;
  const hasRatioBias = Math.abs(profile.prosogramTargetRatio - b.prosogramTargetRatio.defaultVal) > 1e-3;
  const prosogramAdaptive: ProsogramAdaptiveParams | undefined =
    hasScoopBias || hasRatioBias
      ? {
          ...(hasScoopBias ? { attackScoopIgnoreSec: profile.attackScoopIgnoreMs / 1000 } : {}),
          ...(hasRatioBias ? { prosogramTargetRatio: profile.prosogramTargetRatio } : {}),
        }
      : undefined;

  const openNasal = profile.subharmonicWeightDelta.open_nasal;
  const closed = profile.subharmonicWeightDelta.closed;
  return {
    profileId: profile.id,
    subharmonicWeightOpenNasal: openNasal,
    subharmonicWeightClosed: closed,
    subharmonicWeightMean: 0.5 * (openNasal + closed),
    habitualMidiMin: profile.habitualMidiMin,
    habitualMidiMax: profile.habitualMidiMax,
    prosogramAdaptive,
    naturalTuningOffsetSt: profile.naturalTuningOffsetCents / 100,
    sustainReleaseFloorDbDelta: profile.sustainReleaseFloorDbDelta,
    sustainReleaseFloorGain: Math.pow(10, profile.sustainReleaseFloorDbDelta / 20),
    consonantPCenterOffsetsSec: {
      plosive: c.plosive / 1000,
      sibilant: c.sibilant / 1000,
      cluster: c.cluster / 1000,
      sonorant: c.sonorant / 1000,
      vowel: c.vowel / 1000,
    },
    elisionMergeSensitivity: profile.elisionMergeSensitivity,
    grooveQuantizeBiasSec: profile.grooveQuantizeBiasMs / 1000,
  };
}

export function getSyllablePCenterOffsetSec(
  overrides: ActivePuxadorDspOverrides | null | undefined,
  syllableText?: string | null
): number {
  if (!overrides) return 0;
  const fam = classifyConsonantFamily(syllableText);
  return overrides.consonantPCenterOffsetsSec[fam] ?? 0;
}

/**
 * Applique le biais rythmique `grooveQuantizeBiasMs` UNIQUEMENT lors de la projection
 * sur la grille de subdivisions 16es (sans jamais modifier `t1OffsetSec` ni le signal PCM).
 */
export function applyProfileGrooveBiasToGridMapper(
  audioToGrid: (audioSec: number) => number,
  overrides?: ActivePuxadorDspOverrides | null
): (audioSec: number) => number {
  const bias = overrides?.grooveQuantizeBiasSec ?? 0;
  if (Math.abs(bias) < 1e-5) {
    return audioToGrid;
  }
  return (audioSec: number) => audioToGrid(audioSec) - bias;
}

export function buildPuxadorProfileFingerprint(profile?: PuxadorVocalProfile | null): string {
  const ov = resolvePuxadorDspOverrides(profile);
  if (!ov) return 'neutral';
  const c = ov.consonantPCenterOffsetsSec;
  return [
    ov.profileId,
    ov.subharmonicWeightMean.toFixed(3),
    ov.naturalTuningOffsetSt.toFixed(3),
    ov.sustainReleaseFloorDbDelta.toFixed(2),
    ov.elisionMergeSensitivity.toFixed(3),
    ov.grooveQuantizeBiasSec.toFixed(4),
    c.sibilant.toFixed(4),
    c.plosive.toFixed(4),
  ].join('|');
}
