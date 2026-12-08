/**
 * sequenciadorPresetBuilder.ts
 * Construction et injection directe d'un pack Toada Cantador dans un Preset Sequenciador v3 :
 * 1) `version: 3`, bus Toada (12) et préservation non destructive des pistes 10/11,
 * 2) appariement stable des `Pattern.id` / `nudgeMs` et politique A/B/C,
 * 3) conversion grammaire v2 et métadonnées SSOT complètes.
 */
import type { ToadaProject } from '../types/toadaProject.types';
import { freezePatternRecordedBpm, hasPatternRecordedAudio } from './sequenciadorMasterLock';
import { isEmptySequenciadorPreset } from './sequenciadorPresetStateDetector';
import {
  buildToadaConductorSlotsForPreset,
  matchExistingVocalPatterns,
  resolveVocalTrackAssignments,
  type VocalPlacementMode,
} from './sequenciadorVocalPlacementHelper';
import { buildPreservedVocalTracksTopology } from './sequenciadorVocalBusBuilder';
import { buildSequenciadorVocalPattern } from './sequenciadorVocalPatternBuilder';
import { isPatternSectionTempoDivergent } from './slotEffectiveBpmResolver';
import { VOCAL_GRAMMAR_VERSION } from './vocalGrammarV2';
import { isLegacyDefaultToadaId } from './toadaPackIdResolver';

export interface SamambaiaMorceauSummary {
  id: string;
  name: string;
  bpm: number;
  ritmo?: string;
  nacao?: string;
  toadaPackId?: string;
  hasVocalToada: boolean;
  isEmptyShell?: boolean;
  updatedAt?: number;
  rawDoc?: Record<string, any>;
  parsedPreset?: Record<string, any>;
}

export interface InjectToadaPresetOptions {
  isEmptyShell?: boolean;
  placementMode?: VocalPlacementMode;
  toadaDocId?: string;
}

/**
 * Normalise un titre de morceau pour le rapprochement automatique Cantador <-> Sequenciador.
 */
export function normalizeMorceauTitle(title?: string | null): string {
  return (title || '')
    .replace(/\.json$/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

/**
 * Sélectionne le meilleur morceau Sequenciador correspondant au projet Cantador actif.
 */
export function findBestMatchingSamambaiaMorceau(
  morceaux: SamambaiaMorceauSummary[],
  project: ToadaProject
): SamambaiaMorceauSummary | null {
  if (!morceaux.length) return null;
  const linkedId = (project.toadaMeta as any)?.lienSequenceurId || project.toadaMeta?.repertoireId;
  if (linkedId) {
    const byId = morceaux.find((m) => m.id === linkedId || normalizeMorceauTitle(m.id) === normalizeMorceauTitle(linkedId));
    if (byId) return byId;
  }
  const targetNorm = normalizeMorceauTitle(project.title || project.toadaMeta?.titre);
  if (!targetNorm) return morceaux[0];
  const exact = morceaux.find((m) => normalizeMorceauTitle(m.name) === targetNorm);
  if (exact) return exact;
  if (targetNorm.length >= 4) {
    const partial = morceaux.find((m) => {
      const mn = normalizeMorceauTitle(m.name);
      return mn.length >= 4 && (mn.includes(targetNorm) || targetNorm.includes(mn));
    });
    if (partial) return partial;
  }
  return null;
}

/**
 * Injecte un pack Toada Cantador dans un preset Sequenciador en produisant systématiquement un preset `version: 3`.
 */
export function injectToadaPackIntoSequenciadorPreset(
  existingPreset: Record<string, any> | null,
  toadaPack: Record<string, any>,
  sequenciadorBpm: number,
  presetId?: string,
  options?: InjectToadaPresetOptions
): Record<string, any> {
  const rawSlots: any[] = toadaPack.slots || toadaPack.arrangementSlots || [];
  const rawPatterns: any[] = toadaPack.patterns || [];
  const isEmptyTarget = options?.isEmptyShell ?? (!existingPreset || isEmptySequenciadorPreset(null, existingPreset));
  const packBpm = Number(
    toadaPack.bpm ||
      toadaPack.project?.bpm ||
      rawPatterns[0]?.recordedBpm ||
      rawPatterns[0]?.baseBpm ||
      rawPatterns[0]?.bpm ||
      0
  );
  const rawTargetBpm =
    isEmptyTarget && existingPreset && packBpm > 0 && (!sequenciadorBpm || Number(sequenciadorBpm) === Number(existingPreset.bpm))
      ? packBpm
      : sequenciadorBpm || (isEmptyTarget ? packBpm : 0) || existingPreset?.bpm || 96;
  const masterBpm = Math.max(30, Math.round(Number(rawTargetBpm)));

  const base = existingPreset
    ? JSON.parse(JSON.stringify(existingPreset))
    : { bpm: masterBpm, timeSig: toadaPack.timeSignature || '4/4', totalMeasures: 8, tracks: [], metadata: {} };
  const baseTracks = Array.isArray(base.tracks) ? base.tracks : [];

  const { patIdMap, matchedByCantadorId } = matchExistingVocalPatterns(baseTracks, rawPatterns);
  const conductorSlots = buildToadaConductorSlotsForPreset(rawSlots, rawPatterns, patIdMap);
  const cycleMeasures = conductorSlots.reduce((acc, s) => acc + s.advanceMeasures, 0);
  const nextTotal = Math.max(Number(base.totalMeasures) || 8, cycleMeasures || 8);

  const packIgnorePitch = Boolean(toadaPack.ignoreMelodyPitch ?? (toadaPack.sequenciadorExportMode === 'rhythm_only'));
  const shiftSt = Number(toadaPack.transpositionSemitones ?? 0);
  const padArr = <T>(arr: T[] | undefined, fill: T): T[] =>
    Array.from({ length: nextTotal }, (_, i) => (Array.isArray(arr) && arr[i] !== undefined ? arr[i] : fill));
  const resolvedMeasureBpms = isEmptyTarget ? Array(nextTotal).fill(masterBpm) : padArr(base.measureBpms, masterBpm);

  const vocalAssignmentsMap = resolveVocalTrackAssignments({
    baseTracks,
    conductorSlots,
    rawPatterns,
    patIdMap,
    nextTotal,
    isEmptyTarget,
    placementMode: options?.placementMode,
    matchedByCantadorId,
  });

  const buildRolePatterns = (role: 'puxador' | 'coro') =>
    rawPatterns
      .filter((p) => (p.role === 'coro' ? 'coro' : 'puxador') === role)
      .map((p) => {
        const matchMeta = matchedByCantadorId.get(p.id);
        return buildSequenciadorVocalPattern({
          pattern: p,
          role,
          numId: patIdMap.get(p.id)!,
          masterBpm,
          packIgnorePitch,
          shiftSt,
          sungKey: toadaPack.sungKey,
          troupeKey: toadaPack.troupeKey,
          measureAssignments: vocalAssignmentsMap.get(p.id) ?? Array(nextTotal).fill(false),
          preservedNudgeMs: matchMeta?.nudgeMs ?? 0,
        });
      });

  const topology = buildPreservedVocalTracksTopology({
    baseTracks,
    puxPatterns: buildRolePatterns('puxador'),
    coroPatterns: buildRolePatterns('coro'),
    nextTotal,
  });

  const rawDocIdCandidate =
    options?.toadaDocId || toadaPack.documentId || toadaPack.toadaDocId || toadaPack.toadaMeta?.id;
  const resolvedToadaDocId =
    typeof rawDocIdCandidate === 'string' && rawDocIdCandidate.trim() && !isLegacyDefaultToadaId(rawDocIdCandidate)
      ? rawDocIdCandidate.trim()
      : (base.metadata?.toadaDocId || undefined);

  return {
    ...base,
    version: 3,
    bpm: masterBpm,
    totalMeasures: nextTotal,
    tracks: topology.tracks,
    toadaConductorSlots: conductorSlots,
    vocalTransposeSteps: shiftSt,
    measureBpms: resolvedMeasureBpms,
    measureTimeSigs: padArr(base.measureTimeSigs, base.timeSig || toadaPack.timeSignature || '4/4'),
    measureVols: padArr(base.measureVols, 100),
    measureBpmTransitions: padArr(base.measureBpmTransitions, 'immediate'),
    measureVolTransitions: padArr(base.measureVolTransitions, 'immediate'),
    measureSignals: padArr(base.measureSignals, null),
    metadata: {
      ...(base.metadata || {}),
      officialBpm: masterBpm,
      toada: toadaPack.title || base.metadata?.toada || '',
      morceauId: presetId || base.metadata?.morceauId,
      toadaPackId: toadaPack.id,
      ...(resolvedToadaDocId ? { toadaDocId: resolvedToadaDocId } : {}),
      ignoreMelodyPitch: packIgnorePitch,
      sequenciadorExportMode: packIgnorePitch ? 'rhythm_only' : 'with_notes',
      sungKey: toadaPack.sungKey,
      troupeKey: toadaPack.troupeKey,
      sungScaleMode: toadaPack.sungScaleMode,
      packTranspositionSemitones: shiftSt,
      transpositionSemitones: shiftSt,
      vocalTransposeSteps: shiftSt,
      vocalGrammarVersion: VOCAL_GRAMMAR_VERSION,
    },
  };
}

/**
 * Répercute le tempo maître Sequenciador vers le projet Cantador en préservant `recordedBpm`.
 */
export function applySequenciadorBpmBackToProject(
  project: ToadaProject,
  sequenciadorBpm: number,
  linkedMorceauId: string
): ToadaProject {
  const targetBpm = Math.max(30, Math.round(Number(sequenciadorBpm || project.bpm || 88)));
  const fallbackBpm = project.bpm || targetBpm;

  return {
    ...project,
    bpm: targetBpm,
    sequenciadorSyncedAt: Date.now(),
    toadaMeta: {
      ...(project.toadaMeta || {}),
      bpmDefaut: targetBpm,
      lienSequenceurId: linkedMorceauId,
      sequenciadorPresetIsEmptyShell: false,
      repertoireId: project.toadaMeta?.repertoireId || linkedMorceauId,
    },
    patterns: (project.patterns || []).map((p) => {
      const refPatBpm = p.recordedBpm ?? p.bpm ?? p.baseBpm;
      const keepSectionTempo = isPatternSectionTempoDivergent(refPatBpm, targetBpm);
      if (hasPatternRecordedAudio(p)) {
        const frozen = freezePatternRecordedBpm(p, fallbackBpm);
        if (keepSectionTempo) {
          return frozen;
        }
        return { ...frozen, bpm: targetBpm, baseBpm: targetBpm };
      }
      if (keepSectionTempo) {
        return p;
      }
      return { ...p, bpm: targetBpm, baseBpm: targetBpm };
    }),
  };
}
