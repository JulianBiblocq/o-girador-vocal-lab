/**
 * cloudMasterPitchSyncHelper.ts
 * Helpers purs de validation et d'application de `referencePitchHz` lors de la réconciliation Cloud
 * tout en sanctuarisant `recordedAtPitchHz` des prises audio existantes.
 */
import type { ToadaProject } from '../types/toadaProject.types';
import {
  MAX_REFERENCE_PITCH_HZ,
  MIN_REFERENCE_PITCH_HZ,
  sanitizePitchHz,
} from './pitchHzContract';

/**
 * Valide un diapason Cloud optionnel dans `[415, 466]` Hz.
 * Retourne `undefined` si la valeur est absente, booléenne ou hors bornes.
 */
export function toValidPitchHz(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '' || typeof value === 'boolean') {
    return undefined;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < MIN_REFERENCE_PITCH_HZ || num > MAX_REFERENCE_PITCH_HZ) {
    return undefined;
  }
  return sanitizePitchHz(num);
}

function projectHasRecordedAudio(project: ToadaProject): boolean {
  return (project.patterns || []).some((pattern) =>
    Boolean(
      pattern.rawAudioSamples?.length ||
      pattern.recordingResult?.pcm?.length ||
      pattern.audioUrl ||
      pattern.recordedAtPitchHz !== undefined
    )
  );
}

/**
 * Applique `referencePitchHz` issu du maître Cloud sans jamais écraser `recordedAtPitchHz`.
 * Si des prises existent déjà sans `recordedAtPitchHz`, fige l'ancien diapason avant mise à jour.
 */
export function applySnapshotPitchHzToProject(
  project: ToadaProject,
  rawSnapshotPitchHz: unknown,
  isEmptyShell?: boolean
): { updatedProject: ToadaProject; changed: boolean } {
  const nextPitchHz = isEmptyShell ? undefined : toValidPitchHz(rawSnapshotPitchHz);
  if (nextPitchHz === undefined) {
    return { updatedProject: project, changed: false };
  }
  const currentPitchHz = sanitizePitchHz(project.referencePitchHz ?? project.toadaMeta?.referencePitchHz);
  if (Math.abs(nextPitchHz - currentPitchHz) < 0.01) {
    return { updatedProject: project, changed: false };
  }
  const shouldFreezeRecordedPitch =
    project.recordedAtPitchHz === undefined && projectHasRecordedAudio(project);
  return {
    updatedProject: {
      ...project,
      referencePitchHz: nextPitchHz,
      ...(shouldFreezeRecordedPitch ? { recordedAtPitchHz: currentPitchHz } : {}),
      toadaMeta: { ...(project.toadaMeta || {}), referencePitchHz: nextPitchHz },
    },
    changed: true,
  };
}
