/**
 * cloudToadaPublisher.ts
 * Téléversement dédupliqué d'un fichier .wav maître 16-bit Mono par buffer unique sur les patterns actifs (`usageCount > 0`),
 * publication dans `/toada_packs/{packId}` et purge automatique des anciens `.wav` Storage de cette Toada (< 140 lignes).
 */
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { doc, setDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { storage } from './firebaseClient';
import { type ToadaProject, type VocalPatternItem, DEFAULT_TOADA_BPM } from '../types/toadaProject.types';
import { getSequenciadorToadaUrl } from '../utils/ecosystemUrls';
import { getBeatsPerMeasure } from '../utils/musicalMath';
import { getPatternT1OffsetSec } from '../utils/anacrusisTimingHelper';
import { resolveProjectDualScale } from '../utils/scaleTranspositionHelper';
import { EXPORT_WAV_SAMPLE_RATE, slicePatternPcm, sanitizePatternForFirestore } from './toadaPublishHelpers';
import { renderVoiceDspInWorker, encodeWavInWorker } from '../workers/vocalDspWorkerClient';
import { getPatternUsageCount, getUnusedPatternsSummary } from '../utils/unusedPatternsPurger';
import { resolveActiveTenantContext } from './activeTenantResolver';
import { sanitizePitchHz } from '../utils/pitchHzContract';
import { resolveEffectivePatternTuningCents, sanitizeVocalTuningCents } from '../utils/projectExtractionOptions';
import { VOCAL_GRAMMAR_VERSION } from '../utils/vocalGrammarV2';
import { resolveCanonicalToadaPackId } from '../utils/toadaPackIdResolver';
import { computeWavBufferFingerprint, extractStoragePathFromAudioUrl, purgeStalePackWavsFromStorage } from './cloudToadaStorageCleaner';

export function removeUndefinedFields<T>(obj: T): T {
  if (obj === null || obj === undefined) return null as unknown as T;
  if (Array.isArray(obj)) return obj.map((item) => removeUndefinedFields(item)) as unknown as T;
  if (typeof obj === 'object') {
    const clean: Record<string, any> = {};
    for (const [key, value] of Object.entries(obj)) if (value !== undefined) clean[key] = removeUndefinedFields(value);
    return clean as T;
  }
  return obj;
}

export const getSequenciadorUrl = (toadaId: string): string => getSequenciadorToadaUrl(toadaId);

export function getActiveTimelinePatterns(project: ToadaProject): VocalPatternItem[] {
  if (!project.slots || project.slots.length === 0) return project.patterns || [];
  return (project.patterns || []).filter((p) => getPatternUsageCount(project, p.id) > 0);
}

export function buildSequencerToadaPackDocument(
  project: ToadaProject, processedPatterns?: Record<string, any>[], targetSequenciadorBpm?: number, explicitGroupId?: string | null
): Record<string, any> {
  const toadaId = resolveCanonicalToadaPackId(project);
  const groupId = String(explicitGroupId || project.toadaMeta?.groupId || '').trim().toLowerCase() || undefined;
  const referencePitchHz = sanitizePitchHz(project.referencePitchHz ?? project.toadaMeta?.referencePitchHz);
  const recordedAtPitchHz = sanitizePitchHz(project.recordedAtPitchHz ?? referencePitchHz);
  const projectBpm = Number(targetSequenciadorBpm || project.bpm || project.toadaMeta?.bpmDefaut || DEFAULT_TOADA_BPM);
  const dualScale = resolveProjectDualScale(project, 'fr'), shiftSt = dualScale.transpositionSemitones;
  const vocalTuningCents = sanitizeVocalTuningCents(project.vocalTuningCents);
  const sequenciadorExportMode = project.sequenciadorExportMode ?? 'rhythm_only', ignoreMelodyPitch = sequenciadorExportMode === 'rhythm_only';
  const sourcePatterns = getActiveTimelinePatterns(project);
  const patterns = (processedPatterns ?? sourcePatterns.map((p) => {
    const recBpm = Number((p as any).recordedBpm || p.recordingResult?.recordedBpm || p.baseBpm || p.bpm || projectBpm);
    return sanitizePatternForFirestore(p, p.audioUrl, undefined, p.t1OffsetSec, undefined, shiftSt, {
      sungKey: dualScale.sungScaleLabel, troupeKey: dualScale.troupeScaleLabel, ignoreMelodyPitch, recordedBpm: recBpm,
    });
  })).map((pat) => ({ ...pat, sungKey: pat.sungKey ?? dualScale.sungScaleLabel, troupeKey: pat.troupeKey ?? dualScale.troupeScaleLabel, transpositionSemitones: pat.transpositionSemitones ?? shiftSt, ignoreMelodyPitch }));

  return {
    id: toadaId, documentId: project.toadaMeta?.id, title: project.title, groupId, bpm: projectBpm, timeSignature: project.timeSignature,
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
  };
}

export async function publishToadaToSequencer(
  project: ToadaProject, onProgress?: (stepText: string) => void, targetSequenciadorBpm?: number, options?: { purgeStorageOrphans?: boolean }
): Promise<{ success: boolean; toadaId: string; sequenciadorUrl: string; exportedPatternsCount: number; uploadedWavsCount: number; purgedCloudFilesCount: number; savedMegabytes: string; publishedPack: Record<string, any> }> {
  const toadaId = resolveCanonicalToadaPackId(project), normalizedProject = { ...project, id: toadaId };
  const processedPatterns: Record<string, any>[] = [], uploadedByHash = new Map<string, { audioUrl: string; storagePath: string }>(), keptStoragePaths = new Set<string>();
  const projectBpm = Number(project.bpm || project.toadaMeta?.bpmDefaut || DEFAULT_TOADA_BPM), beatsPerMeasure = getBeatsPerMeasure(project.timeSignature);
  const dualScale = resolveProjectDualScale(project, 'fr'), shiftSt = dualScale.transpositionSemitones;
  const referencePitchHz = sanitizePitchHz(project.referencePitchHz ?? project.toadaMeta?.referencePitchHz);
  const ignoreMelodyPitch = (project.sequenciadorExportMode ?? 'rhythm_only') === 'rhythm_only';
  const activePatterns = getActiveTimelinePatterns(normalizedProject), unusedSummary = getUnusedPatternsSummary(normalizedProject);

  for (let i = 0; i < activePatterns.length; i++) {
    const p = activePatterns[i];
    onProgress?.(`Préparation audio maître (${i + 1}/${activePatterns.length})...`);
    let audioUrl: string | undefined, slicedDurationSec: number | undefined, exportedT1OffsetSec: number | undefined, startOffsetSec: number | undefined;
    const masterVar = p.variants?.norm_norm || p.variants?.[p.activeVariantKey], rec = p.recordingResult ?? masterVar?.recordingResult;
    const recordedBpm = Number((p as any).recordedBpm || rec?.recordedBpm || p.baseBpm || p.bpm || projectBpm);
    const measureDurationSec = beatsPerMeasure * (60 / recordedBpm), sampleRate = rec?.sampleRate || p.pack?.audio?.sampleRate || 44100;
    const allPatSteps = [...(p.anacrusisSteps || []), ...(p.mainSteps || [])];
    const hasMelodyneEdits = Boolean(p.melodyneRegions?.some((r) => (r.pitchCenterPct ?? 0) > 0 || (r.driftCorrectionPct ?? 0) > 0 || (r.flattenPct ?? 0) > 0) || allPatSteps.some((s) => s.active && s.note !== '───' && (s.melodynePullPct ?? 0) > 0));
    const patternTuningCents = resolveEffectivePatternTuningCents(project, p);
    const hasStudioTuning = Math.abs(patternTuningCents) >= 3;
    const rawBasePcm = p.rawAudioSamples ?? rec?.pcm;
    const useSinglePassFromRaw = Boolean(rawBasePcm?.length && (hasStudioTuning || hasMelodyneEdits));
    const useCorr = Boolean(!useSinglePassFromRaw && p.correctedAudioSamples && p.correctedAudioSamples.length > 0);
    const fullPcm = useSinglePassFromRaw ? rawBasePcm : (useCorr ? p.correctedAudioSamples : (rec?.pcm ?? p.rawAudioSamples));
    const explicitT1 = p.t1OffsetSec ?? masterVar?.t1OffsetSec ?? rec?.t1OffsetSec;
    const rawT1 = useCorr || p.rawAudioSamples ? getPatternT1OffsetSec(p.hasAnacrusis, measureDurationSec) : getPatternT1OffsetSec(p.hasAnacrusis, measureDurationSec, explicitT1);
    const rawTrimStart = useCorr || p.rawAudioSamples ? (p.pack?.audio?.trim?.startSec ?? 0) : (p.trimStartSec ?? masterVar?.trimStartSec ?? 0);
    const rawEnd = useCorr || p.rawAudioSamples ? (p.pack?.audio?.trim?.endSec ?? 0) : (p.trimEndSec || masterVar?.trimEndSec || 0);
    const rawTrimEnd = rawEnd > 0 ? rawEnd : (fullPcm ? fullPcm.length / sampleRate : 0);

    if (fullPcm && fullPcm.length > 0) {
      try {
        let renderedFull = fullPcm;
        if (useSinglePassFromRaw || shiftSt !== 0) {
          renderedFull = (await renderVoiceDspInWorker({
            mode: 'melodyne_and_shift', pcm: fullPcm, sampleRate, totalDurationSec: fullPcm.length / sampleRate,
            rawPitchCurve: p.rawPitchCurve ?? p.pitchCurve, allSteps: allPatSteps, regions: p.melodyneRegions || [],
            tGridStart: p.hasAnacrusis !== false ? 0 : rawT1, shiftSemitones: shiftSt, vocalTuningCents: patternTuningCents, referencePitchHz,
          })).processedPCM;
        }
        const sliced = slicePatternPcm(renderedFull, sampleRate, rawT1, rawTrimStart, rawTrimEnd);
        slicedDurationSec = sliced.slicedDurationSec; exportedT1OffsetSec = sliced.exportedT1OffsetSec; startOffsetSec = sliced.startOffsetSec;
        const { wavArrayBuffer } = await encodeWavInWorker({ pcm: sliced.slicedPcm, sampleRate, targetSampleRate: EXPORT_WAV_SAMPLE_RATE });
        const fingerprint = computeWavBufferFingerprint(wavArrayBuffer), cached = uploadedByHash.get(fingerprint);
        if (cached) {
          audioUrl = cached.audioUrl; keptStoragePaths.add(cached.storagePath);
        } else {
          const storagePath = `vocalRecordings/${toadaId}_${p.id}.wav`, storageRef = ref(storage, storagePath);
          await uploadBytes(storageRef, new Blob([wavArrayBuffer], { type: 'audio/wav' }), { contentType: 'audio/wav' });
          audioUrl = await getDownloadURL(storageRef);
          uploadedByHash.set(fingerprint, { audioUrl, storagePath }); keptStoragePaths.add(storagePath);
        }
      } catch (err) { console.warn(`[cloudToadaPublisher] Échec upload audio maître ${p.id} :`, err); }
    } else if (p.audioUrl) {
      const existingPath = extractStoragePathFromAudioUrl(p.audioUrl);
      if (existingPath) keptStoragePaths.add(existingPath);
    }
    processedPatterns.push(sanitizePatternForFirestore(p, audioUrl, slicedDurationSec, exportedT1OffsetSec, startOffsetSec, shiftSt, {
      sungKey: dualScale.sungScaleLabel, troupeKey: dualScale.troupeScaleLabel, ignoreMelodyPitch, recordedBpm,
    }));
  }

  onProgress?.('Enregistrement du pack et nettoyage Cloud...');
  const tenantCtx = await resolveActiveTenantContext(project.toadaMeta?.groupId);
  const publishedPack = removeUndefinedFields(buildSequencerToadaPackDocument(normalizedProject, processedPatterns, targetSequenciadorBpm, tenantCtx.groupId));
  await setDoc(doc(db, 'toada_packs', toadaId), publishedPack);
  const purgedCloudFilesCount = options?.purgeStorageOrphans === false ? 0 : await purgeStalePackWavsFromStorage(toadaId, keptStoragePaths);
  return { success: true, toadaId, sequenciadorUrl: getSequenciadorUrl(toadaId), exportedPatternsCount: activePatterns.length, uploadedWavsCount: uploadedByHash.size, purgedCloudFilesCount, savedMegabytes: unusedSummary.formattedMegabytes, publishedPack };
}
