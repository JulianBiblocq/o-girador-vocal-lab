/**
 * organizadorDocumentPayloadBuilder.ts
 * Construction et préparation pures (sans dépendance Firebase) des payloads `/documents`
 * pour Organizador : zéro `undefined`, zéro mutation `groupId` sur mise à jour et respect du verrou Sequenciador.
 */
import { type ToadaProject, DEFAULT_TOADA_BPM } from '../types/toadaProject.types';
import { reconstituteToadaTxt } from './toadaTxtReconstitutor';
import { detectToadaLexicon } from './toadaLexiconDetector';
import { generateQuizFromLexicon } from './toadaQuizGenerator';
import { analyzeFullProjectScale, parseStoredScaleString } from '../audio/projectScaleAnalyzer';
import { resolveProjectDualScale, computeSemitoneDistance } from './scaleTranspositionHelper';
import { sanitizePitchHz } from './pitchHzContract';
import { VOCAL_GRAMMAR_VERSION, normalizeToadaTextV1ToV2 } from './vocalGrammarV2';
import { resolveCanonicalToadaPackId } from './toadaPackIdResolver';
import { isProjectDrivenBySequenciador } from './sequenciadorMasterLock';
import type { CloudMasterSnapshot } from './cloudMasterSyncHelpers';
import { stripUndefinedFirestoreDeep } from './firestorePayloadSanitizer';

export interface OrganizadorPublishPayloadResult {
  payload: Record<string, any>;
  rawTxtCode: string;
  parolesOriginales: string;
  resolvedBpm: number;
  formattedScaleLabel: string;
  tonaliteChanteeOrigine: string;
  transpositionSemitones: number;
  scaleRoot: string;
  scaleMode: string;
  targetGroupId: string;
}

export interface PrepareOrganizadorWriteOptions {
  isExistingDoc?: boolean;
  existingDocHasGroupId?: boolean;
  masterSnap?: CloudMasterSnapshot | null;
  canonicalPackId?: string;
}

export function buildOrganizadorDocumentPayload(
  project: ToadaProject,
  groupId?: string | null
): OrganizadorPublishPayloadResult {
  const { rawTxtCode: rawReconstituted, cleanHtml } = reconstituteToadaTxt(project, { upgradeToV2: true });
  const rawTxtCode = normalizeToadaTextV1ToV2(rawReconstituted, { grammarVersion: VOCAL_GRAMMAR_VERSION });
  const targetGroupId = String(groupId || project.toadaMeta?.groupId || '').trim().toLowerCase();

  const existingLexicon = project.toadaMeta?.notesLexique || [];
  const notesLexique = existingLexicon.length > 0 ? existingLexicon : detectToadaLexicon(project);
  const existingQuiz = project.toadaMeta?.questionsQcm || [];
  const questionsQcm = existingQuiz.length > 0 ? existingQuiz : generateQuizFromLexicon(notesLexique);

  const phoneticsList = project.patterns.map((p) => p.assignedPhoneticText?.trim()).filter(Boolean);
  const parolesPhonetiques = phoneticsList.length > 0 ? phoneticsList.join('\n') : (project.toadaMeta?.parolesPhonetiques || '');
  const resolvedBpm = Number(project.bpm || project.toadaMeta?.bpmDefaut || DEFAULT_TOADA_BPM);
  const resolvedHarmony = project.globalHarmonyGrid || project.toadaMeta?.harmonyGrid || project.patterns[0]?.harmonyGrid || null;

  const resolvedRefPitchHz = sanitizePitchHz(project.referencePitchHz ?? project.toadaMeta?.referencePitchHz);
  const detected = (project as any).detectedScale || analyzeFullProjectScale(project.patterns || [], 'fr', resolvedRefPitchHz);
  const dualScale = resolveProjectDualScale(project, 'fr', detected);
  const formattedScaleLabel = dualScale.troupeScaleLabel;
  const tonaliteChanteeOrigine = dualScale.sungScaleLabel;
  const transpositionSemitones = dualScale.transpositionSemitones;
  const scaleRoot = dualScale.troupeScaleRoot;
  const scaleMode = dualScale.troupeScaleMode;

  const meta: any = project.toadaMeta || {};
  const payload: Record<string, any> = {
    titre: project.title,
    type: 'song',
    categoryId: meta.categoryId || 'Toadas',
    categorie: meta.categorie || 'Toadas',
    groupId: targetGroupId,
    nacao: meta.nacao || '',
    rythme: meta.rythme || '',
    rawTxtCode,
    parolesOriginales: cleanHtml || meta.parolesOriginales || '',
    parolesPhonetiques,
    signature: project.timeSignature || '4/4',
    timeSignature: project.timeSignature || '4/4',
    bpmDefaut: resolvedBpm,
    bpm: resolvedBpm,
    tonaliteDefaut: formattedScaleLabel,
    grammarVersion: VOCAL_GRAMMAR_VERSION,
    referencePitchHz: sanitizePitchHz(project.referencePitchHz ?? meta.referencePitchHz),
    tonaliteChanteeOrigine,
    transpositionSemitones,
    sungScaleRoot: dualScale.sungScaleRoot,
    sungScaleMode: dualScale.sungScaleMode,
    troupeScaleRoot: dualScale.troupeScaleRoot,
    scaleRoot,
    scaleMode,
    cantadorToadaId: resolveCanonicalToadaPackId(project),
    cantadorValidated: true,
    traduction: meta.traduction || '',
    anecdote: meta.anecdote || '',
    notesLexique,
    questionsQcm,
    harmonyGrid: resolvedHarmony,
    globalHarmonyGrid: resolvedHarmony,
    quizCount: questionsQcm.length,
    lexiqueCount: notesLexique.length,
    annee: meta.annee || new Date().getFullYear(),
    dateMaj: new Date().toISOString(),
  };

  if (meta.audioUrl !== undefined) payload.audioUrl = meta.audioUrl;
  if (meta.youtubeUrl !== undefined) payload.youtubeUrl = meta.youtubeUrl;
  if (meta.videoUrl !== undefined) payload.videoUrl = meta.videoUrl;

  const cleanPayload = stripUndefinedFirestoreDeep(payload);
  return {
    payload: cleanPayload,
    rawTxtCode,
    parolesOriginales: cleanPayload.parolesOriginales,
    resolvedBpm,
    formattedScaleLabel,
    tonaliteChanteeOrigine,
    transpositionSemitones,
    scaleRoot,
    scaleMode,
    targetGroupId,
  };
}

/**
 * Prépare le payload Firestore final pour `/documents/{docId}` en garantissant :
 * 1) zéro `undefined` imbriqué, 2) zéro mutation de `groupId` sur un document existant,
 * 3) respect du verrou Sequenciador (`bpmDefaut` / `tonaliteDefaut`).
 */
export function prepareOrganizadorDocumentWritePayload(
  project: ToadaProject,
  basePayload: Record<string, any>,
  options: PrepareOrganizadorWriteOptions = {}
): Record<string, any> {
  const nextPayload: Record<string, any> = { ...basePayload };
  if (options.canonicalPackId) {
    nextPayload.cantadorToadaId = options.canonicalPackId;
  }
  if (options.isExistingDoc && options.existingDocHasGroupId !== false) {
    delete nextPayload.groupId;
  }
  if (isProjectDrivenBySequenciador(project)) {
    const masterSnap = options.masterSnap ?? null;
    if (masterSnap) {
      if (masterSnap.officialBpm) {
        nextPayload.bpmDefaut = masterSnap.officialBpm;
        nextPayload.bpm = masterSnap.officialBpm;
      }
      if (masterSnap.troupeKey) {
        nextPayload.tonaliteDefaut = masterSnap.troupeKey;
        const parsedTroupe = parseStoredScaleString(masterSnap.troupeKey);
        if (parsedTroupe) {
          nextPayload.troupeScaleRoot = parsedTroupe.tonic;
          nextPayload.scaleRoot = parsedTroupe.tonic;
          nextPayload.scaleMode = parsedTroupe.scaleType;
          nextPayload.transpositionSemitones = computeSemitoneDistance(
            nextPayload.sungScaleRoot || 'A',
            parsedTroupe.tonic
          );
        }
      } else if (masterSnap.transpositionSemitones !== undefined) {
        nextPayload.transpositionSemitones = masterSnap.transpositionSemitones;
      }
    } else if (options.isExistingDoc) {
      delete nextPayload.bpmDefaut;
      delete nextPayload.bpm;
      delete nextPayload.tonaliteDefaut;
      delete nextPayload.troupeScaleRoot;
      delete nextPayload.scaleRoot;
      delete nextPayload.scaleMode;
      delete nextPayload.transpositionSemitones;
    }
  }
  return stripUndefinedFirestoreDeep(nextPayload);
}
