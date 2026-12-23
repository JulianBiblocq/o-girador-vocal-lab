/**
 * useCloudBackingPicker.ts
 * État et actions de chargement de la modale Cloud 2 onglets (Morceaux Sequenciador / Boucles d'atelier).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import {
  fetchCloudCabineBackings,
  type CloudPresetBackingItem,
  type CloudSectionBackingItem,
} from '../../services/cloudCabineBackingsFetcher';
import { loadCloudBackingTrackToActive } from '../../services/cloudBackingAudioLoader';
import type { BackingTrackStemKind } from '../../utils/backingTrackStorage';

function emitBackingToast(type: 'success' | 'error', message: string): void {
  window.dispatchEvent(new CustomEvent('app-toast', { detail: { type, message } }));
}

export function useCloudBackingPicker(
  isOpen: boolean,
  projectId: string,
  groupId: string | null | undefined,
  onClose: () => void
) {
  const { t } = useLanguage();
  const [tab, setTab] = useState<'presets' | 'sections'>('presets');
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [loadingItemId, setLoadingItemId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [presets, setPresets] = useState<CloudPresetBackingItem[]>([]);
  const [sections, setSections] = useState<CloudSectionBackingItem[]>([]);
  const [stemChoices, setStemChoices] = useState<Record<string, BackingTrackStemKind>>({});

  const refreshList = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchCloudCabineBackings(groupId);
      setPresets(data.presets);
      setSections(data.sections);
    } catch {
      setErrorMsg(t('cloudBackingFetchError'));
    } finally {
      setIsLoading(false);
    }
  }, [groupId, t]);

  useEffect(() => {
    if (!isOpen) return;
    void refreshList();
  }, [isOpen, refreshList]);

  const queryNorm = search.trim().toLowerCase();
  const filteredPresets = useMemo(
    () => (queryNorm ? presets.filter((p) => p.name.toLowerCase().includes(queryNorm)) : presets),
    [presets, queryNorm]
  );
  const filteredSections = useMemo(
    () => (queryNorm ? sections.filter((s) => s.name.toLowerCase().includes(queryNorm)) : sections),
    [sections, queryNorm]
  );

  const handleLoadPreset = async (item: CloudPresetBackingItem) => {
    const preferred: BackingTrackStemKind = item.baqueAudioUrl
      ? (stemChoices[item.id] ?? 'baque')
      : 'full_mix';
    const audioUrl = preferred === 'baque' ? item.baqueAudioUrl : item.fullMixAudioUrl;
    const storagePath = preferred === 'baque' ? item.baqueStoragePath : item.storagePath;
    if (!audioUrl && !storagePath) return;

    setLoadingItemId(item.id);
    try {
      await loadCloudBackingTrackToActive({
        projectId,
        sourceKind: 'cloud_preset',
        cloudSourceId: item.id,
        fileName: item.name,
        storagePath,
        audioUrl,
        referenceBpm: item.bpm,
        isLoop: false,
        selectedStem: preferred,
        hasBothStems: item.hasBothStems,
        baqueAudioUrl: item.baqueAudioUrl,
        fullMixAudioUrl: item.fullMixAudioUrl,
        baqueStoragePath: item.baqueStoragePath,
        timeSignature: item.timeSignature,
      });
      emitBackingToast('success', t('cloudBackingLoadedToast', { name: item.name, bpm: item.bpm }));
      onClose();
    } catch (err: any) {
      emitBackingToast('error', t('cloudBackingLoadErrorToast', { err: err?.message || 'err' }));
    } finally {
      setLoadingItemId(null);
    }
  };

  const handleLoadSection = async (item: CloudSectionBackingItem) => {
    setLoadingItemId(item.id);
    try {
      await loadCloudBackingTrackToActive({
        projectId,
        sourceKind: 'cloud_section',
        cloudSourceId: item.id,
        fileName: item.name,
        storagePath: item.storagePath,
        audioUrl: item.audioUrl,
        referenceBpm: item.bpm,
        isLoop: true,
        musicalDurationSec: item.musicalDurationSec,
        tailDurationSec: item.tailDurationSec,
        measureCount: item.measureCount,
        timeSignature: item.timeSignature,
      });
      emitBackingToast('success', t('cloudBackingLoadedToast', { name: item.name, bpm: item.bpm }));
      onClose();
    } catch (err: any) {
      emitBackingToast('error', t('cloudBackingLoadErrorToast', { err: err?.message || 'err' }));
    } finally {
      setLoadingItemId(null);
    }
  };

  const setStemChoice = (id: string, stem: BackingTrackStemKind) => {
    setStemChoices((prev) => ({ ...prev, [id]: stem }));
  };

  return {
    tab,
    setTab,
    search,
    setSearch,
    isLoading,
    loadingItemId,
    errorMsg,
    presetsCount: presets.length,
    sectionsCount: sections.length,
    filteredPresets,
    filteredSections,
    stemChoices,
    setStemChoice,
    refreshList,
    handleLoadPreset,
    handleLoadSection,
  };
}
