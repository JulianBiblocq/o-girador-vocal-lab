/**
 * useRestoreProjectBackup.ts
 * Hook partagé de restauration locale `.json` Cantador :
 * préserve la Toada active, persiste de façon isolée dans IndexedDB et affiche un toast FR / PT-BR.
 */
import { useCallback, useRef, useState, type ChangeEvent } from 'react';
import { useToadaProject } from '../context/ToadaProjectContext';
import { useLanguage } from '../i18n/LanguageContext';
import { restoreProjectFromBackupJson } from '../utils/projectBackupRestorer';
import { saveProjectToIndexedDB } from '../utils/projectAutoSave';
import { saveToadaToLibrary } from '../utils/toadaLibraryStorage';

function emitToast(type: 'success' | 'info' | 'error', message: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('app-toast', { detail: { type, message } }));
  }
}

export function useRestoreProjectBackup(onRestored?: () => void) {
  const { project, loadProject } = useToadaProject();
  const { t } = useLanguage();
  const [isRestoring, setIsRestoring] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const openBackupFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleBackupFileChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;

      setIsRestoring(true);
      try {
        const outcome = restoreProjectFromBackupJson(await file.text());
        if (!outcome.ok) {
          const errKey = outcome.errorCode === 'invalid_json'
            ? 'recoveryRestoreInvalidJsonToast'
            : 'recoveryRestoreInvalidStructureToast';
          emitToast('error', t(errKey));
          return;
        }
        if (project.id && project.id !== outcome.project.id) {
          await saveToadaToLibrary(project);
        }
        await saveToadaToLibrary(outcome.project);
        await saveProjectToIndexedDB(outcome.project);
        loadProject(outcome.project);
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('toada-saved'));
        const params = {
          title: outcome.project.title,
          patterns: outcome.project.patterns.length,
          audio: outcome.restoredAudioCount,
          sanitized: outcome.sanitizedAudioCount,
        };
        const hasSanitized = outcome.sanitizedAudioCount > 0;
        const msgKey = hasSanitized ? 'recoveryRestoreSanitizedToast' : 'recoveryRestoreSuccessToast';
        emitToast(hasSanitized ? 'info' : 'success', t(msgKey, params));
        onRestored?.();
      } catch (err: unknown) {
        emitToast('error', err instanceof Error ? err.message : String(err));
      } finally {
        setIsRestoring(false);
      }
    },
    [project, loadProject, t, onRestored]
  );

  return { fileInputRef, isRestoring, openBackupFilePicker, handleBackupFileChange };
}
