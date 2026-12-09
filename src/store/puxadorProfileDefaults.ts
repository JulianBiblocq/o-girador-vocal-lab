/**
 * puxadorProfileDefaults.ts
 * Fabriques et assainissement borné des profils d'empreinte vocale par Puxador.
 */
import {
  PUXADOR_PROFILE_BOUNDS,
  PUXADOR_PROFILE_IDS,
  type DirectionalAxisTracker,
  type PhoneticConsonantFamily,
  type PuxadorAxisObservations,
  type PuxadorVocalProfile,
} from '../types/puxadorVocalProfile.types';

function clampVal(v: unknown, min: number, max: number, def: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return def;
  return Math.max(min, Math.min(max, v));
}

export function createEmptyTracker(): DirectionalAxisTracker {
  return { lastDirection: 0, concordantCount: 0, pendingDeltaSum: 0, totalCount: 0 };
}

export function createEmptyObservations(): PuxadorAxisObservations {
  return {
    subharmonicOpenNasal: createEmptyTracker(),
    subharmonicClosed: createEmptyTracker(),
    attackScoop: createEmptyTracker(),
    prosogramTarget: createEmptyTracker(),
    naturalTuning: createEmptyTracker(),
    sustainRelease: createEmptyTracker(),
    consonantOffsets: {
      plosive: createEmptyTracker(),
      sibilant: createEmptyTracker(),
      cluster: createEmptyTracker(),
      sonorant: createEmptyTracker(),
      vowel: createEmptyTracker(),
    },
    elisionSensitivity: createEmptyTracker(),
    grooveBias: createEmptyTracker(),
  };
}

function createBaseProfileFields(
  now: number
): Omit<PuxadorVocalProfile, 'id' | 'name' | 'isPersonalDefault' | 'isNeutral'> {
  return {
    validatedBlocksCount: 0,
    createdAt: now,
    updatedAt: now,
    subharmonicWeightDelta: { open_nasal: 0, closed: 0 },
    habitualMidiMin: null,
    habitualMidiMax: null,
    attackScoopIgnoreMs: PUXADOR_PROFILE_BOUNDS.attackScoopIgnoreMs.defaultVal,
    prosogramTargetRatio: PUXADOR_PROFILE_BOUNDS.prosogramTargetRatio.defaultVal,
    naturalTuningOffsetCents: PUXADOR_PROFILE_BOUNDS.naturalTuningOffsetCents.defaultVal,
    sustainReleaseFloorDbDelta: PUXADOR_PROFILE_BOUNDS.sustainReleaseFloorDbDelta.defaultVal,
    consonantPCenterOffsetsMs: { plosive: 0, sibilant: 0, cluster: 0, sonorant: 0, vowel: 0 },
    elisionMergeSensitivity: PUXADOR_PROFILE_BOUNDS.elisionMergeSensitivity.defaultVal,
    grooveQuantizeBiasMs: PUXADOR_PROFILE_BOUNDS.grooveQuantizeBiasMs.defaultVal,
    observations: createEmptyObservations(),
    learnedCommitHashes: [],
  };
}

export function createPersonalDefaultProfile(now = Date.now()): PuxadorVocalProfile {
  return {
    id: PUXADOR_PROFILE_IDS.PERSONAL,
    name: 'Mon empreinte vocale',
    isPersonalDefault: true,
    isNeutral: false,
    ...createBaseProfileFields(now),
  };
}

export function createNeutralProfile(now = Date.now()): PuxadorVocalProfile {
  return {
    id: PUXADOR_PROFILE_IDS.NEUTRAL,
    name: 'Voix neutre (sans adaptation)',
    isPersonalDefault: false,
    isNeutral: true,
    ...createBaseProfileFields(now),
  };
}

export function createNamedPuxadorProfile(name: string, now = Date.now()): PuxadorVocalProfile {
  const cleanName = name.trim() || 'Puxador';
  const id = `pux_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return { id, name: cleanName, isPersonalDefault: false, isNeutral: false, ...createBaseProfileFields(now) };
}

function sanitizeTracker(raw: any): DirectionalAxisTracker {
  const dir = raw?.lastDirection === 1 ? 1 : raw?.lastDirection === -1 ? -1 : 0;
  return {
    lastDirection: dir,
    concordantCount: Math.max(0, Math.round(Number(raw?.concordantCount) || 0)),
    pendingDeltaSum: Number.isFinite(raw?.pendingDeltaSum) ? Number(raw.pendingDeltaSum) : 0,
    totalCount: Math.max(0, Math.round(Number(raw?.totalCount) || 0)),
  };
}

export function sanitizePuxadorProfile(
  raw: Partial<PuxadorVocalProfile> & { id: string; name: string }
): PuxadorVocalProfile {
  const now = Date.now();
  if (raw.isNeutral || raw.id === PUXADOR_PROFILE_IDS.NEUTRAL) {
    return {
      ...createNeutralProfile(raw.createdAt || now),
      name: raw.name || 'Voix neutre (sans adaptation)',
      updatedAt: raw.updatedAt || now,
    };
  }
  const b = PUXADOR_PROFILE_BOUNDS;
  const rawCons = raw.consonantPCenterOffsetsMs || ({} as Record<PhoneticConsonantFamily, number>);
  const rawObsCons = raw.observations?.consonantOffsets || ({} as Record<PhoneticConsonantFamily, DirectionalAxisTracker>);
  const minH = typeof raw.habitualMidiMin === 'number' && Number.isFinite(raw.habitualMidiMin)
    ? Math.max(b.habitualMidi.min, Math.min(b.habitualMidi.max, Math.round(raw.habitualMidiMin))) : null;
  const maxH = typeof raw.habitualMidiMax === 'number' && Number.isFinite(raw.habitualMidiMax)
    ? Math.max(b.habitualMidi.min, Math.min(b.habitualMidi.max, Math.round(raw.habitualMidiMax))) : null;

  return {
    id: raw.id,
    name: raw.name.trim() || 'Puxador',
    isPersonalDefault: Boolean(raw.isPersonalDefault || raw.id === PUXADOR_PROFILE_IDS.PERSONAL),
    isNeutral: false,
    validatedBlocksCount: Math.max(0, Math.round(Number(raw.validatedBlocksCount) || 0)),
    createdAt: Number(raw.createdAt) || now,
    updatedAt: Number(raw.updatedAt) || now,
    subharmonicWeightDelta: {
      open_nasal: clampVal(raw.subharmonicWeightDelta?.open_nasal, b.subharmonicWeightDelta.min, b.subharmonicWeightDelta.max, 0),
      closed: clampVal(raw.subharmonicWeightDelta?.closed, b.subharmonicWeightDelta.min, b.subharmonicWeightDelta.max, 0),
    },
    habitualMidiMin: minH !== null && maxH !== null ? Math.min(minH, maxH) : minH,
    habitualMidiMax: minH !== null && maxH !== null ? Math.max(minH, maxH) : maxH,
    attackScoopIgnoreMs: clampVal(raw.attackScoopIgnoreMs, b.attackScoopIgnoreMs.min, b.attackScoopIgnoreMs.max, b.attackScoopIgnoreMs.defaultVal),
    prosogramTargetRatio: clampVal(raw.prosogramTargetRatio, b.prosogramTargetRatio.min, b.prosogramTargetRatio.max, b.prosogramTargetRatio.defaultVal),
    naturalTuningOffsetCents: clampVal(raw.naturalTuningOffsetCents, b.naturalTuningOffsetCents.min, b.naturalTuningOffsetCents.max, 0),
    sustainReleaseFloorDbDelta: clampVal(raw.sustainReleaseFloorDbDelta, b.sustainReleaseFloorDbDelta.min, b.sustainReleaseFloorDbDelta.max, 0),
    consonantPCenterOffsetsMs: {
      plosive: clampVal(rawCons.plosive, b.consonantPCenterOffsetsMs.min, b.consonantPCenterOffsetsMs.max, 0),
      sibilant: clampVal(rawCons.sibilant, b.consonantPCenterOffsetsMs.min, b.consonantPCenterOffsetsMs.max, 0),
      cluster: clampVal(rawCons.cluster, b.consonantPCenterOffsetsMs.min, b.consonantPCenterOffsetsMs.max, 0),
      sonorant: clampVal(rawCons.sonorant, b.consonantPCenterOffsetsMs.min, b.consonantPCenterOffsetsMs.max, 0),
      vowel: clampVal(rawCons.vowel, b.consonantPCenterOffsetsMs.min, b.consonantPCenterOffsetsMs.max, 0),
    },
    elisionMergeSensitivity: clampVal(raw.elisionMergeSensitivity, b.elisionMergeSensitivity.min, b.elisionMergeSensitivity.max, b.elisionMergeSensitivity.defaultVal),
    grooveQuantizeBiasMs: clampVal(raw.grooveQuantizeBiasMs, b.grooveQuantizeBiasMs.min, b.grooveQuantizeBiasMs.max, 0),
    observations: {
      subharmonicOpenNasal: sanitizeTracker(raw.observations?.subharmonicOpenNasal),
      subharmonicClosed: sanitizeTracker(raw.observations?.subharmonicClosed),
      attackScoop: sanitizeTracker(raw.observations?.attackScoop),
      prosogramTarget: sanitizeTracker(raw.observations?.prosogramTarget),
      naturalTuning: sanitizeTracker(raw.observations?.naturalTuning),
      sustainRelease: sanitizeTracker(raw.observations?.sustainRelease),
      consonantOffsets: {
        plosive: sanitizeTracker(rawObsCons.plosive),
        sibilant: sanitizeTracker(rawObsCons.sibilant),
        cluster: sanitizeTracker(rawObsCons.cluster),
        sonorant: sanitizeTracker(rawObsCons.sonorant),
        vowel: sanitizeTracker(rawObsCons.vowel),
      },
      elisionSensitivity: sanitizeTracker(raw.observations?.elisionSensitivity),
      grooveBias: sanitizeTracker(raw.observations?.grooveBias),
    },
    learnedCommitHashes: Array.isArray(raw.learnedCommitHashes) ? raw.learnedCommitHashes.slice(-200) : [],
  };
}

export function resetPuxadorProfileBiases(profile: PuxadorVocalProfile, now = Date.now()): PuxadorVocalProfile {
  if (profile.isNeutral) return createNeutralProfile(profile.createdAt);
  return {
    ...createBaseProfileFields(now),
    id: profile.id,
    name: profile.name,
    isPersonalDefault: profile.isPersonalDefault,
    isNeutral: false,
    createdAt: profile.createdAt,
  };
}

export function hasActiveProfileBiases(profile?: PuxadorVocalProfile | null): boolean {
  if (!profile || profile.isNeutral) return false;
  const b = PUXADOR_PROFILE_BOUNDS;
  const c = profile.consonantPCenterOffsetsMs;
  return (
    Math.abs(profile.subharmonicWeightDelta.open_nasal) > 1e-4 ||
    Math.abs(profile.subharmonicWeightDelta.closed) > 1e-4 ||
    profile.habitualMidiMin !== null ||
    profile.habitualMidiMax !== null ||
    Math.abs(profile.attackScoopIgnoreMs - b.attackScoopIgnoreMs.defaultVal) > 1e-3 ||
    Math.abs(profile.prosogramTargetRatio - b.prosogramTargetRatio.defaultVal) > 1e-4 ||
    Math.abs(profile.naturalTuningOffsetCents) > 1e-3 ||
    Math.abs(profile.sustainReleaseFloorDbDelta) > 1e-4 ||
    Math.abs(c.plosive) > 1e-3 ||
    Math.abs(c.sibilant) > 1e-3 ||
    Math.abs(c.cluster) > 1e-3 ||
    Math.abs(c.sonorant) > 1e-3 ||
    Math.abs(c.vowel) > 1e-3 ||
    Math.abs(profile.elisionMergeSensitivity - b.elisionMergeSensitivity.defaultVal) > 1e-4 ||
    Math.abs(profile.grooveQuantizeBiasMs) > 1e-3
  );
}
