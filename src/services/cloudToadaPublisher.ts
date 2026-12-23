/**
 * cloudToadaPublisher.ts
 * Téléversement dédupliqué d'un fichier .wav maître 16-bit Mono par buffer unique sur les patterns actifs (`usageCount > 0`),
 * publication dans `/toada_packs/{packId}` et purge automatique des anciens `.wav` Storage de cette Toada (< 140 lignes).
 */
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase/config';
import { storage } from './firebaseClient';
import { type ToadaProject, type VocalPatternItem, DEFAULT_TOADA_BPM } from '../types/toadaProject.types';
import { getSequenciadorToadaUrl } from '../utils/ecosystemUrls';
import { getBeatsPerMeasure } from '../utils/musicalMath';
import { resolveProjectDualScale } from '../utils/scaleTranspositionHelper';
import {
  EXPORT_WAV_SAMPLE_RATE,
  buildVocalRecordingUploadMetadata,
  slicePatternPcm,
  sanitizePatternForFirestore,
} from './toadaPublishHelpers';
import { renderVoiceDspInWorker, encodeWavInWorker } from '../workers/vocalDspWorkerClient';
import { getPatternUsageCount, getUnusedPatternsSummary } from '../utils/unusedPatternsPurger';
import { resolveActiveTenantContext } from './activeTenantResolver';
import { sanitizePitchHz } from '../utils/pitchHzContract';
import {
  resolveEffectivePatternTuningCents,
  resolveVoiceTuningRenderMode,
  sanitizeVocalTuningCents,
} from '../utils/projectExtractionOptions';
import { VOCAL_GRAMMAR_VERSION } from '../utils/vocalGrammarV2';
import { resolveCanonicalToadaPackId } from '../utils/toadaPackIdResolver';
import { computeWavBufferFingerprint, extractStoragePathFromAudioUrl, purgeStalePackWavsFromStorage } from './cloudToadaStorageCleaner';
import { resolvePatternPlaybackBuffer, resolvePatternRecordedBpm } from '../utils/patternAudioGeometry';
import { alignPitchCurveToResolvedFrame, doesPatternRequireSinglePassDsp } from '../utils/patternSinglePassDsp';
import { ensureProjectVocalSyllableAnchors } from '../utils/vocalSyllableAnchorsBackfill';
import { stripUndefinedFirestoreDeep } from '../utils/firestorePayloadSanitizer';
import { resolvePatternReferenceLyrics } from '../utils/vocal-score/toadaLyricsRefResolver';

export const removeUndefinedFields = stripUndefinedFirestoreDeep;

export const getSequenciadorUrl = (toadaId: string): string => getSequenciadorToadaUrl(toadaId);

export function getActiveTimelinePatterns(project: ToadaProject): VocalPatternItem[] {
  if (!project.slots || project.slots.length === 0) return project.patterns || [];
  return (project.patterns || []).filter((p) => getPatternUsageCount(project, p.id) > 0);
}

export function buildSequencerToadaPackDocument(
  project: ToadaProject,
  processedPatterns?: Record<string, any>[],
  targetSequenciadorBpm?: number,
  explicitGroupId?: string | null,
  explicitOwnerId?: string | null
): Record<string, any> {
  const toadaId = resolveCanonicalToadaPackId(project);
  const groupId = String(explicitGroupId || project.toadaMeta?.groupId || '').trim().toLowerCase() || undefined;
  const ownerId = String(explicitOwnerId || '').trim() || undefined;
  const referencePitchHz = sanitizePitchHz(project.referencePitchHz ?? project.toadaMeta?.referencePitchHz);
  const recordedAtPitchHz = sanitizePitchHz(project.recordedAtPitchHz ?? referencePitchHz);
  const projectBpm = Number(targetSequenciadorBpm || project.bpm || project.toadaMeta?.bpmDefaut || DEFAULT_TOADA_BPM);
  const dualScale = resolveProjectDualScale(project, 'fr'), shiftSt = dualScale.transpositionSemitones;
  const vocalTuningCents = sanitizeVocalTuningCents(project.vocalTuningCents);
  const sequenciadorExportMode = project.sequenciadorExportMode ?? 'rhythm_only', ignoreMelodyPitch = sequenciadorExportMode === 'rhythm_only';
  const sourcePatterns = getActiveTimelinePatterns(project);
  const patterns = (processedPatterns ?? sourcePatterns.map((p, idx) => {
    const recBpm = resolvePatternRecordedBpm(p, projectBpm);
    return sanitizePatternForFirestore(p, p.audioUrl, undefined, p.t1OffsetSec, undefined, shiftSt, {
      sungKey: dualScale.sungScaleLabel, troupeKey: dualScale.troupeScaleLabel, ignoreMelodyPitch, recordedBpm: recBpm,
      lyrics: resolvePatternReferenceLyrics(p, project, idx),
    });
  })).map((pat, idx) => ({
    ...pat,
    lyrics: pat.lyrics ?? resolvePatternReferenceLyrics(pat, project, idx),
    sungKey: pat.sungKey ?? dualScale.sungScaleLabel, troupeKey: pat.troupeKey ?? dualScale.troupeScaleLabel,
    transpositionSemitones: pat.transpositionSemitones ?? shiftSt, ignoreMelodyPitch,
  }));

  return stripUndefinedFirestoreDeep({
    id: toadaId, documentId: project.toadaMeta?.id, title: project.title, groupId, ownerId, bpm: projectBpm, timeSignature: project.timeSignature,
    grammarVersion: VOCAL_GRAMMAR_VERSION, referencePitchHz, recordedAtPitchHz, sequenciadorExportMode, ignoreMelodyPitch,
    sungKey: dualScale.sungScaleLabel, troupeKey: dualScale.troupeScaleLabel,
    sungScaleRoot: dualScale.sungScaleRoot, sungScaleMode: dualScale.sungScaleMode, troupeScaleRoot: dualScale.troupeScaleRoot,
    transpositionSemitones: shiftSt, vocalTuningCents,
    project: {
      id: toadaId, title: project.title, groupId, bpm: projectBpm, timeSignature: project.timeSignature, grammarVersion: VOCAL_GRAMMAR_VERSION, referencePitchHz, recordedAtPitchHz, sequenciadorExportMode, ignoreMelodyPitch,
      sungKey: dualScale.sungScaleLabel, troupeKey: dualScale.troupeScaleLabel, transpositionSemitones: shiftSt, vocalTuningCents,
      measuresCount: (project as any).measuresCount || 2, harmonyConfig: project.harmonyConfig ?? null, updatedAt: Date.now(),
    },
    metadata: {
      title: project.title, toada: project.title, groupId, bpm: projectBpm, timeSignature: project.timeSignature, grammarVersion: VOCAL_GRAMMAR_VERSION, vocalGrammarVersion: VOCAL_GRAMMAR_VERSION, referencePitchHz, recordedAtPitchHz, sequenciadorExportMode, ignoreMelodyPitch,
      sungKey: dualScale.sungScaleLabel, troupeKey: dualScale.troupeScaleLabel, transpositionSemitones: shiftSt, vocalTuningCents, publishedAt: Date.now(),
    },
    toadaMeta: { ...(project.toadaMeta || {}), cantadorToadaId: toadaId, ...(groupId ? { groupId } : {}), grammarVersion: VOCAL_GRAMMAR_VERSION, referencePitchHz, bpmDefaut: projectBpm, tonaliteDefaut: dualScale.troupeScaleLabel, tonaliteChanteeOrigine: dualScale.sungScaleLabel, transpositionSemitones: shiftSt },
    patterns, arrangementSlots: project.slots || [], slots: project.slots || [],
    harmonyConfig: project.harmonyConfig ?? null, globalHarmonyGrid: project.globalHarmonyGrid ?? null,
    createdAt: (project as any).createdAt || Date.now(), updatedAt: Date.now(),
  });
}

export async function publishToadaToSequencer(
  project: ToadaProject, onProgress?: (stepText: string) => void, targetSequenciadorBpm?: number, options?: { purgeStorageOrphans?: boolean }
): Promise<{ success: boolean; toadaId: string; sequenciadorUrl: string; exportedPatternsCount: number; uploadedWavsCount: number; purgedCloudFilesCount: number; savedMegabytes: string; publishedPack: Record<string, any> }> {
  const { project: anchoredProject } = ensureProjectVocalSyllableAnchors(project);
  const toadaId = resolveCanonicalToadaPackId(anchoredProject), normalizedProject = { ...anchoredProject, id: toadaId };
  const processedPatterns: Record<string, any>[] = [], uploadedByHash = new Map<string, { audioUrl: string; storagePath: string }>(), keptStoragePaths = new Set<string>();
  const projectBpm = Number(anchoredProject.bpm || anchoredProject.toadaMeta?.bpmDefaut || DEFAULT_TOADA_BPM), beatsPerMeasure = getBeatsPerMeasure(anchoredProject.timeSignature);
  const dualScale = resolveProjectDualScale(anchoredProject, 'fr'), shiftSt = dualScale.transpositionSemitones;
  const referencePitchHz = sanitizePitchHz(anchoredProject.referencePitchHz ?? anchoredProject.toadaMeta?.referencePitchHz);
  const renderMode = resolveVoiceTuningRenderMode(anchoredProject);
  const ignoreMelodyPitch = (anchoredProject.sequenciadorExportMode ?? 'rhythm_only') === 'rhythm_only';
  const activePatterns = getActiveTimelinePatterns(normalizedProject), unusedSummary = getUnusedPatternsSummary(normalizedProject);
  const tenantCtx = await resolveActiveTenantContext(project.toadaMeta?.groupId);
  const existingPackSnap = await getDoc(doc(db, 'toada_packs', toadaId)).catch(() => null);
  const existingPackData = existingPackSnap?.exists() ? existingPackSnap.data() : null;
  const effectiveGroupId = String(existingPackData?.groupId || tenantCtx.groupId || project.toadaMeta?.groupId || '').trim().toLowerCase() || undefined;
  const effectiveOwnerId = String(existingPackData?.ownerId || tenantCtx.uid || '').trim() || undefined;
  const uploadOwnerId = String(auth.currentUser?.uid || tenantCtx.uid || effectiveOwnerId || '').trim() || undefined;
  const uploadMetadata = buildVocalRecordingUploadMetadata(uploadOwnerId, effectiveGroupId);

  for (let i = 0; i < activePatterns.length; i++) {
    const p = activePatterns[i];
    onProgress?.(`Préparation audio maître (${i + 1}/${activePatterns.length})...`);
    let audioUrl: string | undefined;
    let slicedDurationSec: number | undefined;
    let exportedT1OffsetSec: number | undefined;
    let startOffsetSec: number | undefined;

    const allPatSteps = [...(p.anacrusisSteps || []), ...(p.mainSteps || [])];
    const patternTuningCents = resolveEffectivePatternTuningCents(project, p);
    const needsDspRender = doesPatternRequireSinglePassDsp(p, {
      transpositionSemitones: shiftSt,
      vocalTuningCents: patternTuningCents,
      voiceTuningRenderMode: renderMode,
      referencePitchHz,
      beatsPerMeasure,
    });
    const resolved = resolvePatternPlaybackBuffer(p, projectBpm, {
      beatsPerMeasure,
      preferRawForSinglePass: needsDspRender,
      allowCorrected: false,
    });
    const recordedBpm = resolved ? resolved.recordedBpm : resolvePatternRecordedBpm(p, projectBpm);

    if (resolved) {
      try {
        let renderedFull = resolved.pcm;
        if (needsDspRender) {
          const { tGridStart, alignedPitchCurve } = alignPitchCurveToResolvedFrame(p, resolved, beatsPerMeasure);
          renderedFull = (await renderVoiceDspInWorker({
            mode: 'melodyne_and_shift',
            pcm: resolved.pcm,
            sampleRate: resolved.sampleRate,
            totalDurationSec: resolved.bufferDurationSec,
            rawPitchCurve: alignedPitchCurve,
            allSteps: allPatSteps,
            regions: p.melodyneRegions || [],
            tGridStart,
            shiftSemitones: shiftSt,
            vocalTuningCents: patternTuningCents,
            voiceTuningRenderMode: renderMode,
            referencePitchHz,
          })).processedPCM;
        }
        const sliced = slicePatternPcm(
          renderedFull,
          resolved.sampleRate,
          resolved.t1OffsetSec,
          resolved.trimStartSec,
          resolved.trimEndSec
        );
        slicedDurationSec = sliced.slicedDurationSec;
        exportedT1OffsetSec = sliced.exportedT1OffsetSec;
        startOffsetSec = sliced.startOffsetSec;
        const { wavArrayBuffer } = await encodeWavInWorker({
          pcm: sliced.slicedPcm,
          sampleRate: resolved.sampleRate,
          targetSampleRate: EXPORT_WAV_SAMPLE_RATE,
        });
        const fingerprint = computeWavBufferFingerprint(wavArrayBuffer);
        const cached = uploadedByHash.get(fingerprint);
        if (cached) {
          audioUrl = cached.audioUrl;
          keptStoragePaths.add(cached.storagePath);
        } else {
          const storagePath = `vocalRecordings/${toadaId}_${p.id}.wav`;
          const storageRef = ref(storage, storagePath);
          await uploadBytes(storageRef, new Blob([wavArrayBuffer], { type: 'audio/wav' }), uploadMetadata);
          audioUrl = await getDownloadURL(storageRef);
          uploadedByHash.set(fingerprint, { audioUrl, storagePath });
          keptStoragePaths.add(storagePath);
        }
      } catch (err) {
        console.warn(`[cloudToadaPublisher] Échec upload audio maître ${p.id} :`, err);
      }
    } else if (p.audioUrl) {
      const existingPath = extractStoragePathFromAudioUrl(p.audioUrl);
      if (existingPath) keptStoragePaths.add(existingPath);
    }
    processedPatterns.push(sanitizePatternForFirestore(p, audioUrl, slicedDurationSec, exportedT1OffsetSec, startOffsetSec, shiftSt, {
      sungKey: dualScale.sungScaleLabel, troupeKey: dualScale.troupeScaleLabel, ignoreMelodyPitch, recordedBpm,
      rawT1OffsetSec: resolved?.t1OffsetSec,
      lyrics: resolvePatternReferenceLyrics(p, normalizedProject, i),
    }));
  }

  onProgress?.('Enregistrement du pack et nettoyage Cloud...');
  const publishedPack = stripUndefinedFirestoreDeep(
    buildSequencerToadaPackDocument(normalizedProject, processedPatterns, targetSequenciadorBpm, effectiveGroupId, effectiveOwnerId)
  );
  await setDoc(doc(db, 'toada_packs', toadaId), publishedPack);
  const purgedCloudFilesCount = options?.purgeStorageOrphans === false ? 0 : await purgeStalePackWavsFromStorage(toadaId, keptStoragePaths);
  return { success: true, toadaId, sequenciadorUrl: getSequenciadorUrl(toadaId), exportedPatternsCount: activePatterns.length, uploadedWavsCount: uploadedByHash.size, purgedCloudFilesCount, savedMegabytes: unusedSummary.formattedMegabytes, publishedPack };
}
