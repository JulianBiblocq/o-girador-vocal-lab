/**
 * cloudMasterSyncService.ts
 * Réconciliation silencieuse anti-IDB périmé entre Cantador, Sequenciador (`/presets`)
 * et Organizador (`/documents`) avec garde-fou anti-collision sur `/toada_packs`.
 */
import type { Dispatch, SetStateAction } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import type { ToadaProject } from '../types/toadaProject.types';
import {
  applyCloudMasterSnapshotToProject,
  doesToadaPackMatchProject,
  extractMasterMetadataFromPresetDoc,
  toValidPitchHz,
  type CloudMasterSnapshot,
} from '../utils/cloudMasterSyncHelpers';
import { isLegacyDefaultToadaId, resolveCanonicalToadaPackId } from '../utils/toadaPackIdResolver';

export {
  applyCloudMasterSnapshotToProject,
  doesToadaPackMatchProject,
  extractMasterMetadataFromPresetDoc,
  type CloudMasterSnapshot,
};

/**
 * Lit les métadonnées maîtresses d'un preset Sequenciador (`/presets/{presetId}`).
 * Tolérant au mode hors-ligne : retourne `null` en cas d'erreur réseau ou d'absence.
 */
export async function fetchSequenciadorMasterSnapshot(
  presetId: string
): Promise<CloudMasterSnapshot | null> {
  const cleanId = presetId.trim();
  if (!cleanId) return null;
  try {
    const snap = await getDoc(doc(db, 'presets', cleanId));
    if (!snap.exists()) return null;
    return extractMasterMetadataFromPresetDoc(snap.id, snap.data());
  } catch {
    return null;
  }
}

async function fetchDocumentMasterSnapshot(docId: string): Promise<CloudMasterSnapshot | null> {
  const cleanDocId = docId.trim();
  if (!cleanDocId || isLegacyDefaultToadaId(cleanDocId)) return null;
  try {
    const snap = await getDoc(doc(db, 'documents', cleanDocId));
    if (!snap.exists()) return null;
    const data = snap.data() || {};
    const linkedPreset = String(data.lienSequenceurId || data.sequenceurId || '').trim();
    if (linkedPreset) {
      const presetSnapshot = await fetchSequenciadorMasterSnapshot(linkedPreset);
      if (presetSnapshot) {
        return { ...presetSnapshot, toadaDocId: cleanDocId };
      }
    }
    const rawBpm = Number(data.bpmDefaut ?? data.bpm ?? data.tempo);
    const officialBpm = Number.isFinite(rawBpm) && rawBpm >= 30 ? Math.round(rawBpm) : undefined;
    const troupeKey = typeof data.tonaliteDefaut === 'string' && data.tonaliteDefaut.trim()
      ? data.tonaliteDefaut.trim()
      : undefined;
    const sungKey = typeof data.tonaliteChanteeOrigine === 'string' && data.tonaliteChanteeOrigine.trim()
      ? data.tonaliteChanteeOrigine.trim()
      : undefined;
    const rawSt = Number(data.transpositionSemitones);
    const transpositionSemitones = Number.isFinite(rawSt) ? rawSt : undefined;
    const referencePitchHz = toValidPitchHz(data.referencePitchHz);
    if (!officialBpm && !troupeKey && transpositionSemitones === undefined && referencePitchHz === undefined && !linkedPreset) {
      return null;
    }
    return {
      officialBpm,
      troupeKey,
      sungKey,
      transpositionSemitones,
      referencePitchHz,
      lienSequenceurId: linkedPreset || undefined,
      toadaDocId: cleanDocId,
      source: 'document',
    };
  } catch {
    return null;
  }
}

async function fetchPackFallbackSnapshot(project: ToadaProject): Promise<CloudMasterSnapshot | null> {
  const packId = resolveCanonicalToadaPackId(project);
  if (!packId) return null;
  try {
    const snap = await getDoc(doc(db, 'toada_packs', packId));
    if (!snap.exists()) return null;
    const data = snap.data() || {};
    if (!doesToadaPackMatchProject(project, snap.id, data)) {
      return null;
    }
    const rawBpm = Number(data.bpm ?? data.metadata?.bpm ?? data.project?.bpm);
    const officialBpm = Number.isFinite(rawBpm) && rawBpm >= 30 ? Math.round(rawBpm) : undefined;
    const troupeKey = typeof data.troupeKey === 'string' && data.troupeKey.trim()
      ? data.troupeKey.trim()
      : (typeof data.toadaMeta?.tonaliteDefaut === 'string' ? data.toadaMeta.tonaliteDefaut.trim() : undefined);
    const rawSt = Number(data.transpositionSemitones ?? data.metadata?.transpositionSemitones);
    const transpositionSemitones = Number.isFinite(rawSt) ? rawSt : undefined;
    const referencePitchHz = toValidPitchHz(
      data.referencePitchHz ??
      data.metadata?.referencePitchHz ??
      data.project?.referencePitchHz ??
      data.toadaMeta?.referencePitchHz
    );
    const linked = typeof data.toadaMeta?.lienSequenceurId === 'string' ? data.toadaMeta.lienSequenceurId.trim() : undefined;
    return {
      officialBpm,
      troupeKey,
      transpositionSemitones,
      referencePitchHz,
      lienSequenceurId: linked || undefined,
      source: 'toada_pack',
    };
  } catch {
    return null;
  }
}

/**
 * Réconcilie un projet Toada avec l'état maître Cloud selon l'ordre de priorité SSOT :
 * 1) `/presets/{lienSequenceurId}`, 2) `/documents/{docId}` (avec chaînage vers `/presets`),
 * 3) `/toada_packs/{packId}` validé par le garde-fou anti-collision.
 */
export async function reconcileProjectWithCloudMaster(
  project: ToadaProject
): Promise<{ updatedProject: ToadaProject; changed: boolean; snapshot: CloudMasterSnapshot } | null> {
  const linkedPresetId = project.toadaMeta?.lienSequenceurId?.trim();
  const docId = project.toadaMeta?.id?.trim();

  let snapshot: CloudMasterSnapshot | null = null;
  if (linkedPresetId) {
    snapshot = await fetchSequenciadorMasterSnapshot(linkedPresetId);
  }
  if (!snapshot && docId) {
    snapshot = await fetchDocumentMasterSnapshot(docId);
  }
  if (!snapshot) {
    snapshot = await fetchPackFallbackSnapshot(project);
  }
  if (!snapshot) {
    return null;
  }

  const applied = applyCloudMasterSnapshotToProject(project, snapshot);
  return { ...applied, snapshot };
}

/**
 * Lance la réconciliation Cloud en arrière-plan sans bloquer l'UI ni empiler d'entrée Undo/Redo.
 */
export function scheduleSilentCloudMasterReconcile(
  targetProject: ToadaProject,
  setProjectSilent: Dispatch<SetStateAction<ToadaProject>>,
  isStillActive: () => boolean = () => true
): void {
  void reconcileProjectWithCloudMaster(targetProject)
    .then((res) => {
      if (!res || !res.changed || !isStillActive()) return;
      setProjectSilent((current) => {
        if (current.id !== targetProject.id) return current;
        return applyCloudMasterSnapshotToProject(current, res.snapshot).updatedProject;
      });
    })
    .catch(() => {});
}
