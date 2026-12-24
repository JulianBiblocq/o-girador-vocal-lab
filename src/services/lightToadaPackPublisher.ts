/**
 * lightToadaPackPublisher.ts
 * Synchronisation automatique d'un pack mélodique et structurel léger (< 50 Ko, sans upload WAV)
 * vers Firestore `/toada_packs/{toadaId}` lors du renvoi Cantador -> Organizador.
 */
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { type ToadaProject, DEFAULT_TOADA_BPM } from '../types/toadaProject.types';
import { resolveProjectDualScale, transposeVocalSteps } from '../utils/scaleTranspositionHelper';
import { transposePitchNote } from '../utils/musicalMath';
import { sanitizePitchHz } from '../utils/pitchHzContract';
import { resolveVoiceTuningRenderMode, sanitizeVocalTuningCents } from '../utils/projectExtractionOptions';
import { VOCAL_GRAMMAR_VERSION } from '../utils/vocalGrammarV2';
import { getPatternUsageCount } from '../utils/unusedPatternsPurger';
import { resolveCanonicalToadaPackId } from '../utils/toadaPackIdResolver';
import { sanitizeVocalStepsInvariants } from '../utils/vocalStepInvariants';
import { resolvePatternRecordedBpm } from '../utils/patternAudioGeometry';
import { isProjectDrivenBySequenciador } from '../utils/sequenciadorMasterLock';
import { doesToadaPackMatchProject } from '../utils/cloudMasterSyncHelpers';
import { extractVocalSyllableAnchorsFromSteps, sanitizeVocalSyllableAnchors } from '../utils/vocalLearning/vocalSyllableAnchors';
import { ensureProjectVocalSyllableAnchors } from '../utils/vocalSyllableAnchorsBackfill';
import { stripUndefinedFirestoreDeep } from '../utils/firestorePayloadSanitizer';
import { resolvePatternReferenceLyrics } from '../utils/vocal-score/toadaLyricsRefResolver';
import { resolveActiveTenantContext } from './activeTenantResolver';

export function buildLightweightToadaScorePack(
  project: ToadaProject,
  documentIdOrOpts?: string | { toadaId?: string; documentId?: string; groupId?: string; ownerId?: string },
  targetGroupIdArg = ''
): Record<string, any> {
  const opts = typeof documentIdOrOpts === 'object' && documentIdOrOpts !== null ? documentIdOrOpts : null;
  const documentId = opts ? (opts.documentId || '') : String(documentIdOrOpts || '');
  const toadaId = opts?.toadaId || resolveCanonicalToadaPackId(
    project,
    documentId ? { id: documentId, cantadorToadaId: project.toadaMeta?.cantadorToadaId } : undefined
  );
  const targetGroupId = opts ? (opts.groupId || '') : targetGroupIdArg;
  const cleanGroupId = String(targetGroupId || project.toadaMeta?.groupId || '').trim().toLowerCase();
  const cleanOwnerId = String(opts?.ownerId || '').trim();
  const bpm = Number(project.bpm || project.toadaMeta?.bpmDefaut || DEFAULT_TOADA_BPM);
  const signature = project.timeSignature || '4/4';
  const referencePitchHz = sanitizePitchHz(project.referencePitchHz ?? project.toadaMeta?.referencePitchHz);
  const recordedAtPitchHz = sanitizePitchHz(project.recordedAtPitchHz ?? referencePitchHz);
  const dual = resolveProjectDualScale(project, 'fr');
  const shiftSt = dual.transpositionSemitones;
  const harmonyGrid = project.globalHarmonyGrid || (project as any).harmonyGrid || project.toadaMeta?.harmonyGrid || project.patterns[0]?.harmonyGrid || null;

  const stripHeavyStepFields = (steps: any[] = []) =>
    steps.map(({
      waveEnvelopeBins: _w,
      audioStartSec: _as,
      audioEndSec: _ae,
      physicalOnsetSec: _po,
      pCenterSec: _pc,
      isAutoMelisma: _am,
      ...rest
    }) => rest);
  const sourcePatterns = project.slots?.length
    ? (project.patterns || []).filter((p) => getPatternUsageCount(project, p.id) > 0)
    : (project.patterns || []);

  const lightPatterns = sourcePatterns.map((p, idx) => {
    const sungAna = stripHeavyStepFields(sanitizeVocalStepsInvariants(p.anacrusisSteps || []));
    const sungMain = stripHeavyStepFields(sanitizeVocalStepsInvariants(p.mainSteps || []));
    const recBpm = resolvePatternRecordedBpm(p, bpm);
    const patAudioUrl = (p as any).audioUrl;
    const rawAnchors = p.vocalSyllableAnchors?.length
      ? sanitizeVocalSyllableAnchors(p.vocalSyllableAnchors)
      : extractVocalSyllableAnchorsFromSteps({ anacrusisSteps: p.anacrusisSteps, mainSteps: p.mainSteps, hasAnacrusis: p.hasAnacrusis, bpm: recBpm, t1OffsetSec: p.t1OffsetSec });
    return {
      id: p.id, name: p.name, role: p.role, cardIndex: p.cardIndex ?? idx,
      bpm: Number(p.bpm || p.baseBpm || bpm), recordedBpm: recBpm, measuresCount: p.measuresCount || 1,
      hasAnacrusis: p.hasAnacrusis !== false, anacrusisBeats: p.anacrusisBeats,
      hasTailBeat: Boolean(p.hasTailBeat || p.exitBeat === 1), exitBeat: p.exitBeat,
      foldNotesView: Boolean(p.foldNotesView),
      referencePitch: transposePitchNote(p.referencePitch || 'A3', shiftSt),
      sungReferencePitch: p.referencePitch || 'A3', transpositionSemitones: shiftSt,
      packTranspositionSemitones: shiftSt,
      stepsInTroupeKey: true, referenceMidiNotes: p.referenceMidiNotes || [],
      lyrics: resolvePatternReferenceLyrics(p, project, idx),
      assignedLyricsText: p.assignedLyricsText || '', assignedPhoneticText: p.assignedPhoneticText || '',
      rawLineCode: p.rawLineCode || '', harmonyGrid: p.harmonyGrid || null,
      anacrusisSteps: transposeVocalSteps(sungAna, shiftSt), mainSteps: transposeVocalSteps(sungMain, shiftSt),
      sungAnacrusisSteps: sungAna, sungMainSteps: sungMain,
      ...(rawAnchors.length > 0 ? { vocalSyllableAnchors: rawAnchors } : {}),
      ...(patAudioUrl ? {
        audioUrl: patAudioUrl, t1OffsetSec: p.t1OffsetSec ?? 0,
        startOffsetSec: (p as any).startOffsetSec, trimStartSec: p.trimStartSec ?? 0, trimEndSec: p.trimEndSec ?? 0,
      } : {}),
    };
  });

  return stripUndefinedFirestoreDeep({
    id: toadaId, documentId,
    ...(cleanGroupId ? { groupId: cleanGroupId } : {}),
    ...(cleanOwnerId ? { ownerId: cleanOwnerId } : {}),
    title: project.title,
    status: 'valide', cantadorValidated: true, isLightScorePack: true,
    grammarVersion: VOCAL_GRAMMAR_VERSION, bpm, signature, timeSignature: signature, referencePitchHz, recordedAtPitchHz,
    sungKey: dual.sungScaleLabel, troupeKey: dual.troupeScaleLabel,
    sungScaleRoot: dual.sungScaleRoot, sungScaleMode: dual.sungScaleMode,
    troupeScaleRoot: dual.troupeScaleRoot, transpositionSemitones: shiftSt,
    vocalTuningCents: sanitizeVocalTuningCents(project.vocalTuningCents),
    voiceTuningRenderMode: resolveVoiceTuningRenderMode(project),
    harmonyGrid, globalHarmonyGrid: harmonyGrid,
    slots: project.slots || [], arrangementSlots: project.slots || [],
    patterns: lightPatterns, updatedAt: Date.now(),
  });
}

/**
 * Fusionne un pack léger avec le document `/toada_packs/{id}` existant afin de ne jamais
 * détruire `audioUrl`, `recordedBpm`, `t1OffsetSec`, `trimStartSec`, `trimEndSec` ni le tempo maître.
 */
export function mergeLightweightPackWithExisting(
  nextPack: Record<string, any>,
  existingPack: Record<string, any> | null | undefined,
  project: Pick<ToadaProject, 'id' | 'title' | 'toadaMeta'>
): Record<string, any> {
  if (!existingPack || !doesToadaPackMatchProject(project, String(nextPack.id || ''), existingPack)) {
    return nextPack;
  }
  const existingList: any[] = Array.isArray(existingPack.patterns) ? existingPack.patterns : [];
  const mergedPatterns = (Array.isArray(nextPack.patterns) ? nextPack.patterns : []).map((np: any) => {
    const match =
      existingList.find((ep) => ep?.id && ep.id === np.id) ??
      existingList.find((ep) => ep?.cardIndex !== undefined && ep.cardIndex === np.cardIndex && ep.role === np.role) ??
      existingList.find((ep) => ep?.name && ep.name === np.name && ep.role === np.role);
    if (!match) return np;
    return stripUndefinedFirestoreDeep({
      ...np,
      audioUrl: np.audioUrl ?? match.audioUrl,
      recordedBpm: match.recordedBpm ?? np.recordedBpm,
      t1OffsetSec: match.t1OffsetSec ?? np.t1OffsetSec,
      startOffsetSec: match.startOffsetSec ?? np.startOffsetSec,
      trimStartSec: match.trimStartSec ?? np.trimStartSec,
      trimEndSec: match.trimEndSec ?? np.trimEndSec,
      hasTailBeat: np.hasTailBeat || Boolean(match.hasTailBeat),
      vocalSyllableAnchors: np.vocalSyllableAnchors?.length ? np.vocalSyllableAnchors : match.vocalSyllableAnchors,
      packTranspositionSemitones: match.packTranspositionSemitones ?? np.packTranspositionSemitones,
      recordedAtPitchHz: match.recordedAtPitchHz ?? np.recordedAtPitchHz,
      sampleRate: match.sampleRate ?? np.sampleRate,
      isReady: Boolean(np.audioUrl || match.audioUrl || match.isReady),
    });
  });

  const hasAudioUrl = mergedPatterns.some((p: any) => Boolean(p.audioUrl));
  const seqDriven = isProjectDrivenBySequenciador(project);
  const masterBpm = seqDriven && typeof existingPack.bpm === 'number' ? existingPack.bpm : nextPack.bpm;
  const masterTroupeKey = seqDriven && existingPack.troupeKey ? existingPack.troupeKey : nextPack.troupeKey;
  const masterTroupeRoot = seqDriven && existingPack.troupeScaleRoot ? existingPack.troupeScaleRoot : nextPack.troupeScaleRoot;
  const masterSt = seqDriven && existingPack.transpositionSemitones !== undefined
    ? existingPack.transpositionSemitones
    : nextPack.transpositionSemitones;
  const preservedGroupId = String(existingPack.groupId || nextPack.groupId || '').trim().toLowerCase();
  const preservedOwnerId = String(existingPack.ownerId || nextPack.ownerId || '').trim();
  const preservedRecordedPitchHz = sanitizePitchHz(
    existingPack.recordedAtPitchHz ??
    existingPack.project?.recordedAtPitchHz ??
    existingPack.metadata?.recordedAtPitchHz ??
    nextPack.recordedAtPitchHz
  );

  return stripUndefinedFirestoreDeep({
    ...nextPack,
    ...(preservedGroupId ? { groupId: preservedGroupId } : {}),
    ...(preservedOwnerId ? { ownerId: preservedOwnerId } : {}),
    bpm: masterBpm,
    recordedAtPitchHz: preservedRecordedPitchHz,
    troupeKey: masterTroupeKey,
    troupeScaleRoot: masterTroupeRoot,
    transpositionSemitones: masterSt,
    isLightScorePack: hasAudioUrl ? false : nextPack.isLightScorePack,
    patterns: mergedPatterns,
  });
}

export async function syncLightweightToadaPackToFirestore(
  project: ToadaProject,
  documentId: string,
  targetGroupId: string
): Promise<Record<string, any>> {
  const { project: anchoredProject } = ensureProjectVocalSyllableAnchors(project);
  const tenantCtx = await resolveActiveTenantContext(targetGroupId || anchoredProject.toadaMeta?.groupId);
  const toadaId = resolveCanonicalToadaPackId(
    anchoredProject,
    documentId ? { id: documentId, cantadorToadaId: anchoredProject.toadaMeta?.cantadorToadaId } : undefined
  );
  const existingSnap = await getDoc(doc(db, 'toada_packs', toadaId)).catch(() => null);
  const existingData = existingSnap?.exists() ? existingSnap.data() : null;
  const effectiveGroupId = String(
    existingData?.groupId || targetGroupId || anchoredProject.toadaMeta?.groupId || tenantCtx.groupId || ''
  ).trim().toLowerCase();
  const effectiveOwnerId = String(existingData?.ownerId || tenantCtx.uid || '').trim() || undefined;
  const packPayload = buildLightweightToadaScorePack(anchoredProject, {
    toadaId,
    documentId,
    groupId: effectiveGroupId,
    ownerId: effectiveOwnerId,
  });
  const finalPayload = existingData
    ? mergeLightweightPackWithExisting(packPayload, existingData, anchoredProject)
    : packPayload;
  const sanitizedPayload = stripUndefinedFirestoreDeep(finalPayload);
  await setDoc(doc(db, 'toada_packs', toadaId), sanitizedPayload, { merge: true });
  if (documentId) {
    await updateDoc(doc(db, 'documents', documentId), stripUndefinedFirestoreDeep({
      cantadorToadaId: toadaId,
      cantadorValidated: true,
    })).catch((err) => {
      console.warn(`[lightToadaPackPublisher] Mise à jour secondaire /documents/${documentId} échouée :`, err);
    });
  }
  return sanitizedPayload;
}
