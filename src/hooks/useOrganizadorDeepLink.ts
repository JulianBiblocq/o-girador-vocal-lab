/**
 * useOrganizadorDeepLink.ts
 * Prise en charge des paramètres d'URL d'Organizador & Sequenciador :
 * ?mode=eleve, ?presetId=... (ou ?loadPreset=...), ?groupId=..., ?toadaId=..., ?songId=..., ?unsavedPreset=1.
 * Attend la fin de l'initialisation SSO avant de requêter Firestore.
 */
import { useEffect, useRef } from 'react';
import { useToadaProject } from '../context/ToadaProjectContext';
import { useLanguage } from '../i18n/LanguageContext';
import { useVocalTransportStore } from '../stores/useVocalTransportStore';
import { fetchToadaPackById, fetchOrganizadorToadaById } from '../services/firebaseClient';
import { parseToadaDocument } from '../utils/toadaSheetParser';
import { generateToadaFromSheet } from '../utils/toadaConductorGenerator';
import { scheduleSilentCloudMasterReconcile } from '../services/cloudMasterSyncService';
import {
  preloadSequenciadorDeepLink,
  resolveUnsavedPresetToast,
} from '../services/sequenciadorDeepLinkPreloader';

export function useOrganizadorDeepLink(groupId: string | null, isAuthLoading = false) {
  const { project, loadProject, setProjectSilent } = useToadaProject();
  const { language } = useLanguage();
  const hasExecutedRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined' || isAuthLoading || hasExecutedRef.current) return;

    const params = new URLSearchParams(window.location.search);
    const mode = params.get('mode');
    const isDemoParam = params.get('demo') === '1' || params.get('demo') === 'true';
    const subtabParam = (params.get('subtab') || '').trim();
    const livretParam = (params.get('livret') || '').trim();
    const presetId = (params.get('presetId') || params.get('loadPreset') || '').trim() || null;
    const urlGroupId = (params.get('groupId') || params.get('groupe') || '').trim() || null;
    const toadaId = (params.get('toadaId') || params.get('loadToadaId') || '').trim() || null;
    const songId = (params.get('songId') || '').trim() || null;
    const unsavedPreset = params.get('unsavedPreset');

    if (!mode && !presetId && !toadaId && !songId && !unsavedPreset) {
      hasExecutedRef.current = true;
      return;
    }

    hasExecutedRef.current = true;

    const cleanUrl = new URL(window.location.href);
    [
      'mode',
      'presetId',
      'loadPreset',
      'groupId',
      'groupe',
      'toadaId',
      'loadToadaId',
      'songId',
      'unsavedPreset',
    ].forEach((key) => cleanUrl.searchParams.delete(key));
    window.history.replaceState(
      {},
      document.title,
      cleanUrl.pathname + (cleanUrl.search ? cleanUrl.search : '') + cleanUrl.hash
    );

    if (mode === 'eleve') {
      const transport = useVocalTransportStore.getState();
      transport.setViewRoleMode('eleve');
      transport.setActiveLivret(livretParam === 'reglages' ? 'reglages' : 'treino');
      if (!subtabParam) {
        transport.setTreinoSubTab(isDemoParam ? 'fiche_paroles' : (toadaId || songId || presetId ? 'chanter_toada' : 'ambitus'));
      }
    }

    if (unsavedPreset === '1') {
      window.dispatchEvent(
        new CustomEvent('app-toast', { detail: resolveUnsavedPresetToast(language) })
      );
    }

    const executeLoad = async () => {
      if (presetId) {
        try {
          await preloadSequenciadorDeepLink({
            presetId,
            groupId: urlGroupId || groupId,
            toadaId,
            songId,
            currentProject: project,
            locale: language,
            loadProject,
            setProjectSilent,
          });
        } catch (err) {
          console.warn('[useOrganizadorDeepLink] Échec pré-chargement preset Sequenciador :', err);
        }
        return;
      }

      if (toadaId) {
        try {
          const pack = await fetchToadaPackById(toadaId);
          if (pack) {
            loadProject(pack);
            scheduleSilentCloudMasterReconcile(pack, setProjectSilent);
            window.dispatchEvent(
              new CustomEvent('app-toast', {
                detail: { type: 'success', message: `Toada « ${pack.title} » chargée depuis le Cloud !` },
              })
            );
            return;
          }
        } catch (err) {
          console.warn('[useOrganizadorDeepLink] Échec chargement toada pack :', err);
        }
      }

      if (songId) {
        try {
          const doc = await fetchOrganizadorToadaById(songId, urlGroupId || groupId);
          if (doc) {
            const parsed = parseToadaDocument(doc, 'puxador');
            const updated = generateToadaFromSheet(project, parsed);
            loadProject(updated);
            scheduleSilentCloudMasterReconcile(updated, setProjectSilent);
            window.dispatchEvent(
              new CustomEvent('app-toast', {
                detail: { type: 'success', message: `Fiche « ${doc.titre} » chargée depuis Organizador !` },
              })
            );
          }
        } catch (err) {
          console.warn('[useOrganizadorDeepLink] Échec chargement song fiche :', err);
        }
      }
    };

    void executeLoad();
  }, [groupId, isAuthLoading, project, language, loadProject, setProjectSilent]);
}
