/**
 * ToadaLibraryDropdown.tsx
 * Menu déroulant unifié 'Toadas' : Nouvelle Toada, Restauration `.json`, Fiches Organizador et Bibliothèque.
 */
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { FolderKanban, ChevronDown } from 'lucide-react';
import { useToadaProject } from '../../context/ToadaProjectContext';
import { useLanguage } from '../../i18n/LanguageContext';
import { useVocalTransportStore } from '../../stores/useVocalTransportStore';
import { listSavedToadas, loadToadaFromLibrary, deleteToadaFromLibrary, type SavedToadaSummary } from '../../utils/toadaLibraryStorage';
import { createFreshProjectWithTroupeDiapason, loadCachedTroupeDiapason } from '../../services/troupeDiapasonSync';
import { isLegacyDefaultToadaId, resolveCanonicalToadaPackId } from '../../utils/toadaPackIdResolver';
import { scheduleSilentCloudMasterReconcile } from '../../services/cloudMasterSyncService';
import { confirmAsync } from '../../stores/useCordelDialogStore';
import { useRestoreProjectBackup } from '../../hooks/useRestoreProjectBackup';
import { ToadaLibraryList } from './ToadaLibraryList';
import { createDeNorteASulDemoProject, isDemoToadaProject, setDemoSessionActive } from '../../data/demo/deNorteASulDemo';

interface Props {
  onOpenOrganizador: () => void;
  groupName?: string;
}

export const ToadaLibraryDropdown: React.FC<Props> = ({ onOpenOrganizador, groupName }) => {
  const { project, loadProject, setProjectSilent, canUndo } = useToadaProject();
  const { t } = useLanguage();
  const viewRoleMode = useVocalTransportStore((s) => s.viewRoleMode);
  const [isOpen, setIsOpen] = useState(false);
  const [toadas, setToadas] = useState<SavedToadaSummary[]>([]);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const closeDropdown = useCallback(() => setIsOpen(false), []);
  const {
    fileInputRef: backupFileInputRef,
    isRestoring,
    openBackupFilePicker,
    handleBackupFileChange,
  } = useRestoreProjectBackup(closeDropdown);

  const refreshList = async () => {
    try {
      setToadas(await listSavedToadas());
    } catch (err) {
      console.warn('[ToadaLibraryDropdown] err:', err);
    }
  };

  useEffect(() => {
    let mounted = true;
    void listSavedToadas()
      .then((items) => { if (mounted) setToadas(items); })
      .catch((err) => console.warn('[ToadaLibraryDropdown] err:', err));
    const handleSaved = () => { void refreshList(); };
    const onClosePopovers = () => setIsOpen(false);
    const onClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) setIsOpen(false);
    };
    window.addEventListener('toada-saved', handleSaved);
    window.addEventListener('cordel-close-popovers', onClosePopovers);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      mounted = false;
      window.removeEventListener('toada-saved', handleSaved);
      window.removeEventListener('cordel-close-popovers', onClosePopovers);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, []);

  const handleNewToada = async () => {
    setIsOpen(false);
    const ok = await confirmAsync({
      title: t('newToadaTitle'), message: t('newToadaConfirm'),
      confirmLabel: t('dialogConfirm'), cancelLabel: t('dialogCancel'),
    });
    if (ok) {
      setDemoSessionActive(false);
      const troupeHz = loadCachedTroupeDiapason(groupName)?.referencePitchHz;
      const fresh = createFreshProjectWithTroupeDiapason(troupeHz);
      fresh.title = `Toada ${toadas.length + 1}`;
      fresh.source = 'local';
      loadProject(fresh);
    }
  };

  const handleLoadDemoToada = async () => {
    setIsOpen(false);
    const hasUnsavedWork = !isDemoToadaProject(project) && (
      canUndo || project.patterns.some((p) => Boolean(p.recordingResult?.pcm?.length || p.rawAudioSamples?.length))
    );
    if (hasUnsavedWork) {
      const ok = await confirmAsync({
        title: t('demoLoadConfirmTitle'),
        message: t('demoLoadConfirmMsg'),
        confirmLabel: t('dialogConfirm'),
        cancelLabel: t('dialogCancel'),
      });
      if (!ok) return;
    }
    loadProject(createDeNorteASulDemoProject());
    window.dispatchEvent(new CustomEvent('app-toast', { detail: { type: 'success', message: t('demoLoadedToast') } }));
  };

  const handleSelectToada = async (id: string) => {
    if (id === project.id) { setIsOpen(false); return; }
    const loaded = await loadToadaFromLibrary(id);
    if (loaded) {
      setDemoSessionActive(false);
      const upgraded = isLegacyDefaultToadaId(loaded.id) ? { ...loaded, id: resolveCanonicalToadaPackId(loaded) } : loaded;
      if (isLegacyDefaultToadaId(loaded.id)) void deleteToadaFromLibrary(id);
      loadProject(upgraded);
      scheduleSilentCloudMasterReconcile(upgraded, setProjectSilent);
      setIsOpen(false);
    }
  };

  const handleDeleteToada = async (e: React.MouseEvent, item: SavedToadaSummary) => {
    e.stopPropagation();
    const ok = await confirmAsync({
      title: t('deleteToadaTitle'), message: `${t('deleteToadaConfirm')} "${item.title}" ?`,
      confirmLabel: t('dialogConfirm'), cancelLabel: t('dialogCancel'), variant: 'danger',
    });
    if (ok) {
      await deleteToadaFromLibrary(item.id);
      await refreshList();
    }
  };

  const groupLabel = groupName ? groupName.charAt(0).toUpperCase() + groupName.slice(1).toLowerCase() : 'Organizador';

  return (
    <div className="relative inline-flex items-center" ref={dropdownRef}>
      <input
        ref={backupFileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleBackupFileChange}
        className="hidden"
      />
      <button
        type="button"
        onClick={() => { setIsOpen((prev) => { if (!prev) refreshList(); return !prev; }); }}
        className="h-8 px-1.5 2xl:px-2 cordel-card-sm text-xs font-mono font-bold flex items-center gap-1 hover:opacity-90 text-theme-ink transition-colors cursor-pointer max-w-[116px] xl:max-w-[100px] 2xl:max-w-[205px]"
        title={`Toadas — ${project.title || 'Sans titre'}`}
      >
        <FolderKanban className="w-3.5 h-3.5 text-[var(--cordel-accent-text)] shrink-0" />
        <span className="truncate">{project.title || 'Toadas'}</span>
        <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
      </button>

      {isOpen && (
        <ToadaLibraryList
          toadas={toadas}
          activeProjectId={project.id}
          isStudioMode={viewRoleMode !== 'eleve'}
          isRestoring={isRestoring}
          groupLabel={groupLabel}
          onNewToada={handleNewToada}
          onLoadDemoToada={handleLoadDemoToada}
          onRestoreBackup={openBackupFilePicker}
          onOpenOrganizador={() => { setIsOpen(false); onOpenOrganizador(); }}
          onSelect={handleSelectToada}
          onDelete={handleDeleteToada}
        />
      )}
    </div>
  );
};
