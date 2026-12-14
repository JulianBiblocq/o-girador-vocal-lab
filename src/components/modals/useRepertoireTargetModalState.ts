/**
 * useRepertoireTargetModalState.ts
 * État et logique métier de la modale d'intégration d'une Toada dans un morceau du Répertoire (< 100 L utiles).
 */
import { useEffect, useMemo, useState } from 'react';
import { useToadaProject } from '../../context/ToadaProjectContext';
import { useLanguage } from '../../i18n/LanguageContext';
import { resolveProjectDualScale } from '../../utils/scaleTranspositionHelper';
import { type GroupPieceSummary, findBestMatchingGroupPiece } from '../../utils/sequenciadorPresetBuilder';
import {
  fetchGroupSavedPieces,
  integrateToadaIntoGroupPiece,
  type IntegrateMorceauResult,
} from '../../services/organizadorPieceIntegrator';
import { resolveActiveTenantContext, formatRepertoireLabel } from '../../services/activeTenantResolver';
import { detectExportTwinGroups, applyExportTwinMutualization, type ExportTwinChoice } from '../../utils/exportTwinMutualizer';
import { getUnusedPatternsSummary } from '../../utils/unusedPatternsPurger';
import { saveProjectToIndexedDB } from '../../utils/projectAutoSave';
import { saveToadaToLibrary } from '../../utils/toadaLibraryStorage';
import { hasExistingCustomVocalPlacement } from '../../utils/sequenciadorVocalPlacementHelper';
import type { SelectablePlacementMode } from './RepertoireTargetPlacementPicker';

export function useRepertoireTargetModalState(isOpen: boolean) {
  const { project, loadProject, setSequenciadorExportMode } = useToadaProject();
  const { t, language } = useLanguage();
  const isBr = language === 'br';
  const [morceaux, setMorceaux] = useState<GroupPieceSummary[]>([]);
  const [groupName, setGroupName] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [newTitle, setNewTitle] = useState(project.title || '');
  const [newBpm, setNewBpm] = useState<number>(project.bpm || 96);
  const [twinChoices, setTwinChoices] = useState<Record<string, ExportTwinChoice>>({});
  const [purgeLocalUnused, setPurgeLocalUnused] = useState(false);
  const [placementMode, setPlacementMode] = useState<SelectablePlacementMode>('bank_only');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [doneResult, setDoneResult] = useState<IntegrateMorceauResult | null>(null);

  const repLabel = formatRepertoireLabel(groupName, isBr);
  const twinGroups = useMemo(() => (isOpen ? detectExportTwinGroups(project) : []), [isOpen, project]);
  const unusedSummary = useMemo(() => getUnusedPatternsSummary(project), [project]);

  useEffect(() => {
    if (!isOpen) return;
    setDoneResult(null);
    setIsSubmitting(false);
    setProgressMsg('');
    setPurgeLocalUnused(false);
    const defaults: Record<string, ExportTwinChoice> = {};
    detectExportTwinGroups(project).forEach((g) => { defaults[g.groupKey] = g.recommendedChoice; });
    setTwinChoices(defaults);
    setNewTitle(project.title || 'Nouvelle Toada');
    setNewBpm(project.bpm || 96);
    setLoadingList(true);
    resolveActiveTenantContext(project.toadaMeta?.groupId).then((ctx) => setGroupName(ctx.groupName));
    fetchGroupSavedPieces(project.toadaMeta?.groupId).then((list) => {
      setMorceaux(list);
      const match = findBestMatchingGroupPiece(list, project);
      if (match) { setSelectedId(match.id); setIsCreatingNew(false); }
      else if (list.length > 0) { setSelectedId(list[0].id); setIsCreatingNew(false); }
      else setIsCreatingNew(true);
    }).finally(() => setLoadingList(false));
  }, [isOpen, project.id, project.toadaMeta?.groupId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q
      ? morceaux.filter((m) => m.name.toLowerCase().includes(q) || (m.ritmo || '').toLowerCase().includes(q) || (m.nacao || '').toLowerCase().includes(q))
      : morceaux;
  }, [morceaux, search]);

  const selectedMorceau = morceaux.find((m) => m.id === selectedId) || null;
  const firstPat = project.patterns[0];
  const hasPlacedVocal = Boolean(selectedMorceau && hasExistingCustomVocalPlacement(selectedMorceau.parsedPreset?.tracks || []));
  const showPlacementPicker = Boolean(!isCreatingNew && selectedMorceau && !selectedMorceau.isEmptyShell);

  useEffect(() => {
    if (!isOpen) return;
    setPlacementMode(hasPlacedVocal ? 'preserve_existing' : 'bank_only');
  }, [isOpen, selectedId, isCreatingNew, hasPlacedVocal]);

  const recordedBpm = Math.round(Number((firstPat as any)?.recordedBpm || firstPat?.recordingResult?.recordedBpm || firstPat?.baseBpm || project.bpm || 88));
  const sequenciadorBpm = isCreatingNew
    ? Math.max(30, Math.round(newBpm || 96))
    : (selectedMorceau?.isEmptyShell
      ? Math.max(30, Math.round(project.bpm || recordedBpm || 96))
      : (selectedMorceau?.bpm || project.bpm || 96));
  const m1Bpm = Number(selectedMorceau?.parsedPreset?.measureBpms?.[0] || selectedMorceau?.bpm || sequenciadorBpm);
  const dualScale = resolveProjectDualScale(project, language);
  const exportMode = project.sequenciadorExportMode ?? 'rhythm_only';

  const handleIntegrate = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const preparedProject = applyExportTwinMutualization(project, twinChoices, { purgeLocalUnused });
      const res = await integrateToadaIntoGroupPiece(
        preparedProject,
        isCreatingNew
          ? { createNewMorceau: { name: newTitle, bpm: sequenciadorBpm } }
          : { targetMorceau: selectedMorceau, ...(showPlacementPicker ? { placementMode } : {}) },
        (msg) => setProgressMsg(msg)
      );
      loadProject(res.updatedProject);
      await Promise.all([saveProjectToIndexedDB(res.updatedProject), saveToadaToLibrary(res.updatedProject)]);
      setDoneResult(res);
      window.dispatchEvent(new CustomEvent('app-toast', { detail: { type: 'success', message: t('exportDoneBannerTitle', { name: res.morceauName, bpm: res.sequenciadorBpm }) } }));
    } catch (err: any) {
      window.dispatchEvent(new CustomEvent('app-toast', { detail: { type: 'error', message: err?.message || 'Erreur' } }));
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    project, t, repLabel, twinGroups, unusedSummary, loadingList, filtered, selectedId, setSelectedId,
    search, setSearch, isCreatingNew, setIsCreatingNew, newTitle, setNewTitle, newBpm, setNewBpm,
    twinChoices, setTwinChoices, purgeLocalUnused, setPurgeLocalUnused, placementMode, setPlacementMode,
    isSubmitting, progressMsg, doneResult, selectedMorceau, hasPlacedVocal, showPlacementPicker,
    recordedBpm, sequenciadorBpm, m1Bpm, dualScale, exportMode, setSequenciadorExportMode, handleIntegrate,
  };
}
