/**
 * toadaSyncService.ts
 * Service de re-synchronisation unifiée non destructive depuis Firestore Organizador & Sequenciador `/toada_packs` (< 170 lignes).
 * Préserve `referenceMidiNotes`, transmet `vocalBounds`/`referencePitchHz`/`allowedPitchClasses` et délègue au Worker v3.0 côté navigateur.
 */
import { type ToadaProject, type VocalPatternItem, DEFAULT_TOADA_BPM } from '../types/toadaProject.types';
import { fetchOrganizadorToadas, fetchOrganizadorToadaById, fetchToadaPackById, type ToadaDocument } from '../services/firebaseClient';
import { normalizeSongTitle } from './varalSongFilter';
import { parseToadaDocument } from './toadaSheetParser';
import { generateToadaFromSheet } from './toadaConductorGenerator';
import { getBeatsPerMeasure } from './musicalMath';
import { getDefaultBeatResolutions } from './alignmentMath';
import { resolveProjectExtractionOptions, buildPatternAnalysisFingerprint } from './projectExtractionOptions';
import { extractPatternMelodicData, type ExtractMelodicParams, type ExtractMelodicResult } from '../audio/melodicExtractionHelper';
import { extractMelodicDataInWorker } from '../workers/vocalDspWorkerClient';
import { parseStoredScaleString } from '../audio/projectScaleAnalyzer';
import { applyDualScaleToProject, computeSemitoneDistance, resolveProjectDualScale } from './scaleTranspositionHelper';
import { buildSyncedPatternMatchMap, mergeCloudOnlyMatchedPattern } from './patternTakeMatcher';
import { resolveCanonicalToadaPackId } from './toadaPackIdResolver';
import { resolvePatternRecordedBpm } from './patternAudioGeometry';
import { freezePatternRecordedBpm } from './sequenciadorMasterLock';
import { doesToadaPackMatchProject } from './cloudMasterSyncHelpers';
import { fetchSequenciadorMasterSnapshot } from '../services/cloudMasterSyncService';
import { isPatternSectionTempoDivergent } from './slotEffectiveBpmResolver';

export function applySequenciadorPackTranspositionToProject(
  project: ToadaProject,
  packData: { transpositionSemitones?: number; troupeKey?: string; sungKey?: string; sungScaleRoot?: string; sungScaleMode?: string; troupeScaleRoot?: string }
): ToadaProject {
  const currentDual = resolveProjectDualScale(project, 'fr');
  const parsedSung = parseStoredScaleString(packData.sungKey);
  const parsedTroupe = parseStoredScaleString(packData.troupeKey);
  const sungRoot = packData.sungScaleRoot || parsedSung?.tonic || currentDual.sungScaleRoot;
  const sungMode = (packData.sungScaleMode || parsedSung?.scaleType || parsedTroupe?.scaleType || currentDual.sungScaleMode) as any;

  let nextSt = packData.transpositionSemitones;
  if (nextSt === undefined && (packData.troupeScaleRoot || parsedTroupe?.tonic)) {
    nextSt = computeSemitoneDistance(sungRoot, (packData.troupeScaleRoot || parsedTroupe?.tonic)!);
  }
  return applyDualScaleToProject(project, sungRoot, sungMode, nextSt ?? currentDual.transpositionSemitones, currentDual.sungReferencePitch, 'fr');
}

function buildSyncedBaseProject(project: ToadaProject, doc: ToadaDocument): { freshProject: ToadaProject; targetBpm: number; beatsPerMeasure: number; defaultResolutions: number[]; matchMap: Map<string, VocalPatternItem> } {
  const parsed = parseToadaDocument(doc, 'puxador');
  const targetBpm = Number(doc.bpmDefaut || (doc as any).bpm || (doc as any).tempo || parsed.docMeta?.bpmDefaut || project.bpm || DEFAULT_TOADA_BPM);
  const freshProject = generateToadaFromSheet(project, parsed, { bpm: targetBpm });
  freshProject.bpm = targetBpm;
  return {
    freshProject, targetBpm,
    beatsPerMeasure: getBeatsPerMeasure(freshProject.timeSignature),
    defaultResolutions: getDefaultBeatResolutions(freshProject.timeSignature),
    matchMap: buildSyncedPatternMatchMap(freshProject.patterns, project.patterns),
  };
}

function buildSyncedPatternExtractParams(
  freshProject: ToadaProject, newPat: VocalPatternItem, matched: VocalPatternItem, physicalRecBpm: number, beatsPerMeasure: number, defaultResolutions: number[]
): { extractParams: ExtractMelodicParams; fingerprint: string } {
  const rec = matched.recordingResult!;
  const opts = resolveProjectExtractionOptions(freshProject, matched);
  const t1 = matched.t1OffsetSec ?? rec.t1OffsetSec;
  const extractParams: ExtractMelodicParams = {
    rawPCM: rec.pcm, sampleRate: rec.sampleRate, bpm: physicalRecBpm,
    timeSignature: freshProject.timeSignature, measuresCount: newPat.measuresCount,
    beatsPerMeasure, beatResolutions: matched.pack?.metadata.beatResolutions || defaultResolutions,
    hasAnacrusis: newPat.hasAnacrusis !== false, trimStartSec: matched.trimStartSec, trimEndSec: matched.trimEndSec,
    referencePitch: matched.referencePitch || 'C4', referencePitchHz: opts.referencePitchHz,
    tonic: opts.tonic, scaleType: opts.scaleType, allowedPitchClasses: opts.allowedPitchClasses,
    tessitura: matched.tessitura, vocalBounds: opts.vocalBounds,
    assignedLyricsText: newPat.assignedLyricsText, timeAnchors: newPat.timeAnchors,
    lowCutEnabled: matched.lowCutEnabled !== false, enableTonePolish: matched.enableTonePolish !== false,
    t1OffsetSec: t1, referenceMidiNotes: matched.referenceMidiNotes, patternId: newPat.id,
  };
  const fingerprint = buildPatternAnalysisFingerprint({
    pcmLength: rec.pcm.length, t1OffsetSec: t1, trimStartSec: matched.trimStartSec, trimEndSec: matched.trimEndSec,
    vocalBounds: opts.vocalBounds, referencePitchHz: opts.referencePitchHz,
  });
  return { extractParams, fingerprint };
}

function applySyncedPatternMelodic(
  newPat: VocalPatternItem, matched: VocalPatternItem, targetBpm: number, physicalRecBpm: number, melodic: ExtractMelodicResult, fingerprint: string
): VocalPatternItem {
  const rec = matched.recordingResult!;
  const frozenMatched = freezePatternRecordedBpm(matched, physicalRecBpm);
  const keepSectionTempo = isPatternSectionTempoDivergent(physicalRecBpm, targetBpm);
  const patDisplayBpm = keepSectionTempo ? (matched.bpm ?? physicalRecBpm) : targetBpm;
  const patBaseBpm = keepSectionTempo ? (matched.baseBpm ?? physicalRecBpm) : targetBpm;
  const packWithRecBpm = melodic.pack
    ? { ...melodic.pack, metadata: { ...melodic.pack.metadata, bpm: physicalRecBpm } }
    : melodic.pack;
  return {
    ...newPat, baseBpm: patBaseBpm, bpm: patDisplayBpm, recordedBpm: physicalRecBpm,
    referencePitch: matched.referencePitch || newPat.referencePitch, tessitura: matched.tessitura,
    referenceMidiNotes: matched.referenceMidiNotes,
    variants: frozenMatched.variants, activeVariantKey: matched.activeVariantKey,
    recordingResult: frozenMatched.recordingResult ?? { ...rec, recordedBpm: physicalRecBpm },
    rawAudioSamples: melodic.cleanPCM,
    correctedAudioSamples: null, melodyneRegions: [],
    trimStartSec: matched.trimStartSec, trimEndSec: matched.trimEndSec,
    t1OffsetSec: matched.t1OffsetSec ?? rec.t1OffsetSec,
    lowCutEnabled: matched.lowCutEnabled, enableTonePolish: matched.enableTonePolish,
    pack: packWithRecBpm, rawPitchCurve: melodic.pitchCurve, pitchCurve: melodic.pitchCurve,
    anacrusisSteps: melodic.anacrusisSteps, mainSteps: melodic.mainSteps,
    ...(melodic.vocalSyllableAnchors.length > 0 ? { vocalSyllableAnchors: melodic.vocalSyllableAnchors } : {}),
    initialAutoSnapshot: melodic.initialAutoSnapshot,
    grooveOffsetSec: melodic.grooveOffsetSec, alphaRubato: melodic.alphaRubato, analysisFingerprint: fingerprint,
    hasCanonicalAlignment: true, isMidiInitialized: true, midiLocked: true,
  };
}

function finalizeSyncedProject(project: ToadaProject, freshProject: ToadaProject, doc: ToadaDocument, targetBpm: number): { updatedProject: ToadaProject; toastMessage: string } {
  freshProject.toadaMeta = { ...(project.toadaMeta || {}), ...doc, bpmDefaut: targetBpm };
  const withDual = applySequenciadorPackTranspositionToProject(freshProject, {
    transpositionSemitones: doc.transpositionSemitones ?? project.transpositionSemitones,
    troupeKey: doc.tonaliteDefaut || project.toadaMeta?.tonaliteDefaut,
    sungKey: doc.tonaliteChanteeOrigine || project.toadaMeta?.tonaliteChanteeOrigine,
    sungScaleRoot: doc.sungScaleRoot || project.sungScaleRoot,
    sungScaleMode: doc.sungScaleMode || project.sungScaleMode,
    troupeScaleRoot: doc.troupeScaleRoot || project.troupeScaleRoot,
  });
  return { updatedProject: withDual, toastMessage: `Toada « ${doc.titre} » synchronisée (${withDual.patterns.length} blocs • Troupe : ${withDual.toadaMeta?.tonaliteDefaut || 'Auto'}) !` };
}

export function mergeSyncedToadaDocIntoProject(project: ToadaProject, doc: ToadaDocument): { updatedProject: ToadaProject; toastMessage: string } {
  const { freshProject, targetBpm, beatsPerMeasure, defaultResolutions, matchMap } = buildSyncedBaseProject(project, doc);
  freshProject.patterns = freshProject.patterns.map((newPat) => {
    const matched = matchMap.get(newPat.id);
    if (matched && matched.recordingResult && matched.recordingResult.pcm?.length > 0) {
      const physicalRecBpm = resolvePatternRecordedBpm(matched, project.bpm);
      const { extractParams, fingerprint } = buildSyncedPatternExtractParams(freshProject, newPat, matched, physicalRecBpm, beatsPerMeasure, defaultResolutions);
      return applySyncedPatternMelodic(newPat, matched, targetBpm, physicalRecBpm, extractPatternMelodicData(extractParams), fingerprint);
    }
    if (matched) return mergeCloudOnlyMatchedPattern(newPat, matched, targetBpm);
    return { ...newPat, baseBpm: targetBpm, bpm: targetBpm };
  });
  return finalizeSyncedProject(project, freshProject, doc, targetBpm);
}

export async function mergeSyncedToadaDocIntoProjectAsync(project: ToadaProject, doc: ToadaDocument): Promise<{ updatedProject: ToadaProject; toastMessage: string }> {
  const { freshProject, targetBpm, beatsPerMeasure, defaultResolutions, matchMap } = buildSyncedBaseProject(project, doc);
  freshProject.patterns = await Promise.all(freshProject.patterns.map(async (newPat) => {
    const matched = matchMap.get(newPat.id);
    if (matched && matched.recordingResult && matched.recordingResult.pcm?.length > 0) {
      const physicalRecBpm = resolvePatternRecordedBpm(matched, project.bpm);
      const { extractParams, fingerprint } = buildSyncedPatternExtractParams(freshProject, newPat, matched, physicalRecBpm, beatsPerMeasure, defaultResolutions);
      return applySyncedPatternMelodic(newPat, matched, targetBpm, physicalRecBpm, await extractMelodicDataInWorker(extractParams), fingerprint);
    }
    if (matched) return mergeCloudOnlyMatchedPattern(newPat, matched, targetBpm);
    return { ...newPat, baseBpm: targetBpm, bpm: targetBpm };
  }));
  return finalizeSyncedProject(project, freshProject, doc, targetBpm);
}

export async function syncProjectWithOrganizador(
  project: ToadaProject, groupId?: string | null
): Promise<{ updatedProject: ToadaProject; toastMessage: string } | null> {
  const targetId = project.toadaMeta?.id || project.id;
  const projectTitle = project.title || project.toadaMeta?.titre;
  const effectiveGroupId = groupId || project.toadaMeta?.groupId;
  let doc: ToadaDocument | null = null;
  try {
    if (targetId) doc = await fetchOrganizadorToadaById(targetId, effectiveGroupId, projectTitle);
    if (!doc && projectTitle) {
      const all = await fetchOrganizadorToadas(effectiveGroupId);
      const cleanTitle = normalizeSongTitle(projectTitle);
      doc = all.find((d) => normalizeSongTitle(d.titre) === cleanTitle) ?? null;
    }
    const canonicalPackId = resolveCanonicalToadaPackId(project, doc || undefined);
    const cloudPack = (await fetchToadaPackById(canonicalPackId).catch(() => null))
      || (canonicalPackId !== project.id ? await fetchToadaPackById(project.id).catch(() => null) : null);
    if (cloudPack && doc && doesToadaPackMatchProject(project, cloudPack.id, cloudPack)) {
      if (cloudPack.transpositionSemitones !== undefined) doc.transpositionSemitones = cloudPack.transpositionSemitones;
      if (cloudPack.toadaMeta?.tonaliteDefaut) doc.tonaliteDefaut = cloudPack.toadaMeta.tonaliteDefaut;
      if (cloudPack.toadaMeta?.tonaliteChanteeOrigine) doc.tonaliteChanteeOrigine = cloudPack.toadaMeta.tonaliteChanteeOrigine;
    }
    const linkedPresetId = doc?.lienSequenceurId || project.toadaMeta?.lienSequenceurId;
    if (doc && linkedPresetId) {
      const masterSnap = await fetchSequenciadorMasterSnapshot(linkedPresetId);
      if (masterSnap) {
        doc.lienSequenceurId = masterSnap.lienSequenceurId || linkedPresetId;
        if (masterSnap.isEmptyShell) {
          doc.sequenciadorPresetIsEmptyShell = true;
        } else {
          doc.sequenciadorPresetIsEmptyShell = false;
          if (masterSnap.officialBpm) doc.bpmDefaut = masterSnap.officialBpm;
          if (masterSnap.troupeKey) doc.tonaliteDefaut = masterSnap.troupeKey;
          if (masterSnap.transpositionSemitones !== undefined) doc.transpositionSemitones = masterSnap.transpositionSemitones;
        }
      }
    }
  } catch (err) {
    console.warn('[toadaSyncService] Échec récupération Organizador :', err);
  }
  return doc ? mergeSyncedToadaDocIntoProjectAsync(project, doc) : null;
}
