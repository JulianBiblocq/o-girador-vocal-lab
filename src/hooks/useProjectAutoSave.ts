/**
 * useProjectAutoSave.ts
 * Hook de synchronisation automatique avec IndexedDB (debounce 800 ms + flush unload) (< 85 lignes).
 * Ne court-circuite jamais un deep-link URL (?songId=, ?toadaId=).
 */
import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { ToadaProject } from '../types/toadaProject.types';
import { saveProjectToIndexedDB, loadProjectFromIndexedDB } from '../utils/projectAutoSave';
import { saveToadaToLibrary, deleteToadaFromLibrary } from '../utils/toadaLibraryStorage';
import { resolveFreshTimeAnchors, computeMeasuresCountFromAnchors } from '../utils/timeAnchorParser';
import { extractProjectRawLyricsSource } from '../audio/livretResetHelper';
import { getBeatsPerMeasure } from '../utils/musicalMath';
import { isLegacyDefaultToadaId, resolveCanonicalToadaPackId } from '../utils/toadaPackIdResolver';
import { sanitizeProjectStepsInvariants } from '../utils/vocalStepInvariants';
import { scheduleSilentCloudMasterReconcile } from '../services/cloudMasterSyncService';
import { createDeNorteASulDemoProject, hasDemoUrlParam, isDemoSessionActive, setDemoSessionActive } from '../data/demo/deNorteASulDemo';

const AUTOSAVE_DEBOUNCE_MS = 800;

function getSummarySignature(p: ToadaProject): string {
  return `${p.id}|${p.title || ''}|${p.bpm || 88}|${p.timeSignature || '4/4'}|${p.patterns?.length || 0}`;
}

export function useProjectAutoSave(
  project: ToadaProject,
  onHydrateProject: (hydrated: ToadaProject) => void,
  onReconcileSilent?: Dispatch<SetStateAction<ToadaProject>>
) {
  const isHydratedRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const latestProjectRef = useRef<ToadaProject>(project);
  const hasPendingRef = useRef(false);
  const lastSummarySigRef = useRef<string>('');

  useEffect(() => {
    latestProjectRef.current = project;
  }, [project]);

  // 1. Restauration initiale depuis IndexedDB (sauf si ?demo=1 ou un deep-link URL est actif)
  useEffect(() => {
    let isMounted = true;
    if (typeof window !== 'undefined') {
      if (hasDemoUrlParam()) {
        setDemoSessionActive(true);
        const demoProject = createDeNorteASulDemoProject();
        lastSummarySigRef.current = getSummarySignature(demoProject);
        onHydrateProject(demoProject);
        isHydratedRef.current = true;
        return;
      }
      const params = new URLSearchParams(window.location.search);
      if (params.get('songId') || params.get('toadaId') || params.get('loadToadaId')) {
        isHydratedRef.current = true;
        return;
      }
    }
    loadProjectFromIndexedDB().then((saved) => {
      if (isMounted && saved && saved.patterns && saved.patterns.length > 0) {
        const bpmCount = getBeatsPerMeasure(saved.timeSignature);
        const hydratedPatterns = saved.patterns.map((pat) => {
          const grammarVersion = pat.grammarVersion ?? saved.grammarVersion ?? 2;
          const timeAnchors = resolveFreshTimeAnchors(
            pat.rawLineCode,
            pat.timeAnchors,
            bpmCount,
            pat.hasAnacrusis === false,
            pat.assignedLyricsText,
            extractProjectRawLyricsSource(saved, pat),
            grammarVersion
          );
          const isThetic = Boolean(timeAnchors?.length && timeAnchors[0].beat === 1 && timeAnchors[0].measureOffset === 0);
          const measuresCount = computeMeasuresCountFromAnchors(timeAnchors, isThetic ? false : pat.hasAnacrusis !== false, pat.measuresCount ?? 1);
          return { ...pat, timeAnchors, measuresCount };
        });
        const wasLegacyId = isLegacyDefaultToadaId(saved.id);
        const canonicalId = wasLegacyId ? resolveCanonicalToadaPackId(saved) : saved.id;
        const hydrated = sanitizeProjectStepsInvariants({ ...saved, id: canonicalId, patterns: hydratedPatterns });
        lastSummarySigRef.current = getSummarySignature(hydrated);
        onHydrateProject(hydrated);
        if (onReconcileSilent) {
          scheduleSilentCloudMasterReconcile(hydrated, onReconcileSilent, () => isMounted);
        }
        if (wasLegacyId) {
          void deleteToadaFromLibrary('toada-default').then(() => Promise.all([saveProjectToIndexedDB(hydrated), saveToadaToLibrary(hydrated)]));
        }
      }
      isHydratedRef.current = true;
    });
    return () => {
      isMounted = false;
    };
  }, [onHydrateProject, onReconcileSilent]);

  // 2. Sauvegarde continue automatique régulée (debounce 800 ms, désactivée en session ?demo=1)
  useEffect(() => {
    if (!isHydratedRef.current || isDemoSessionActive()) return;
    hasPendingRef.current = true;

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }

    timerRef.current = window.setTimeout(async () => {
      timerRef.current = null;
      hasPendingRef.current = false;
      if (isDemoSessionActive()) return;
      const cur = latestProjectRef.current;
      await Promise.all([saveProjectToIndexedDB(cur), saveToadaToLibrary(cur)]);
      const nextSig = getSummarySignature(cur);
      if (nextSig !== lastSummarySigRef.current) {
        lastSummarySigRef.current = nextSig;
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('toada-saved'));
        }
      }
    }, AUTOSAVE_DEBOUNCE_MS);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, [project]);

  // 3. Flush immédiat à la fermeture de l'onglet
  useEffect(() => {
    const flushPending = () => {
      if (!hasPendingRef.current || !isHydratedRef.current || isDemoSessionActive()) return;
      hasPendingRef.current = false;
      const cur = latestProjectRef.current;
      saveProjectToIndexedDB(cur);
      saveToadaToLibrary(cur);
    };
    window.addEventListener('pagehide', flushPending);
    window.addEventListener('beforeunload', flushPending);
    return () => {
      window.removeEventListener('pagehide', flushPending);
      window.removeEventListener('beforeunload', flushPending);
    };
  }, []);
}
