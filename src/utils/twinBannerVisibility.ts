/**
 * twinBannerVisibility.ts
 * Logique pure de visibilité et de persistance de fermeture du bandeau d'arbitrage
 * des prises jumelles (« Phrase répétée X fois dans le chant ») (< 105 L utiles).
 */
import type { ToadaProject, VocalPatternItem } from '../types/toadaProject.types';
import { hasPatternRecordedAudio } from './sequenciadorMasterLock';
import { findTwinPatterns, normalizePatternLyricKey } from './twinPatternsHelper';

const TWIN_SESSION_KEY = 'ogirador_dismissed_twins_v1';
const TWIN_LOCAL_KEY = 'ogirador_dismissed_twins_v2';

function loadDismissedKeys(): Set<string> {
  const merged = new Set<string>();
  try {
    const rawLocal = typeof localStorage !== 'undefined' ? localStorage.getItem(TWIN_LOCAL_KEY) : null;
    if (rawLocal) for (const k of JSON.parse(rawLocal)) merged.add(String(k));
  } catch { /* stockage local indisponible */ }
  try {
    const rawSession = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(TWIN_SESSION_KEY) : null;
    if (rawSession) for (const k of JSON.parse(rawSession)) merged.add(String(k));
  } catch { /* stockage session indisponible */ }
  return merged;
}

function persistDismissedKeys(keys: ReadonlySet<string>): void {
  const payload = JSON.stringify([...keys]);
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(TWIN_LOCAL_KEY, payload); } catch { /* ignore */ }
  try { if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(TWIN_SESSION_KEY, payload); } catch { /* ignore */ }
}

export const dismissedRepeatBannerPatternIds = loadDismissedKeys();

/**
 * Compte le nombre d'occurrences de patterns jumeaux portant réellement une prise audio distincte.
 */
export function countDistinctRecordedTwinTakes(project: ToadaProject, patternId: string): number {
  const twins = findTwinPatterns(project, patternId);
  if (twins.length < 2) return 0;
  const seenPcmRefs = new Set<Float32Array>();
  const seenAudioUrls = new Set<string>();
  let distinctCount = 0;

  for (const pat of twins) {
    if (!hasPatternRecordedAudio(pat)) continue;
    const varPcm = pat.variants?.[pat.activeVariantKey]?.recordingResult?.pcm;
    const pcm = pat.recordingResult?.pcm?.length ? pat.recordingResult.pcm : pat.rawAudioSamples?.length ? pat.rawAudioSamples : varPcm;
    if (pcm && pcm.length > 0) {
      if (seenPcmRefs.has(pcm)) continue;
      seenPcmRefs.add(pcm);
      distinctCount++;
      continue;
    }
    if (pat.audioUrl) {
      if (seenAudioUrls.has(pat.audioUrl)) continue;
      seenAudioUrls.add(pat.audioUrl);
      distinctCount++;
      continue;
    }
    distinctCount++;
  }
  return distinctCount;
}

export function buildTwinDismissalKeys(
  projectId: string | undefined,
  pat: VocalPatternItem,
  twins: VocalPatternItem[] = []
): string[] {
  const scope = projectId || 'local';
  const lyricKey = normalizePatternLyricKey(pat) || pat.id;
  const keys = new Set<string>([`${scope}::${lyricKey}`, `${scope}::${pat.id}`, lyricKey, pat.id]);
  for (const tw of twins) {
    keys.add(`${scope}::${tw.id}`);
    keys.add(tw.id);
  }
  return [...keys];
}

export function isTwinBannerDismissedInSet(
  dismissedKeys: ReadonlySet<string>,
  pat: VocalPatternItem,
  projectId?: string
): boolean {
  return buildTwinDismissalKeys(projectId, pat).some((k) => dismissedKeys.has(k));
}

export function isTwinBannerDismissed(pat: VocalPatternItem, projectId?: string): boolean {
  return isTwinBannerDismissedInSet(dismissedRepeatBannerPatternIds, pat, projectId);
}

export function setTwinBannerDismissed(project: ToadaProject, pat: VocalPatternItem, dismissed: boolean): void {
  const twins = findTwinPatterns(project, pat.id);
  const keys = buildTwinDismissalKeys(project.id, pat, twins);
  for (const k of keys) {
    if (dismissed) dismissedRepeatBannerPatternIds.add(k);
    else dismissedRepeatBannerPatternIds.delete(k);
  }
  persistDismissedKeys(dismissedRepeatBannerPatternIds);
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('twin-banner-changed'));
}

/**
 * Condition stricte d'affichage : au moins 2 prises audio distinctes à départager et non fermé.
 */
export function shouldShowTwinArbitrationBanner(params: {
  project: ToadaProject;
  pattern?: VocalPatternItem | null;
  dismissedKeys: ReadonlySet<string>;
}): boolean {
  const { project, pattern, dismissedKeys } = params;
  if (!pattern) return false;
  if (countDistinctRecordedTwinTakes(project, pattern.id) < 2) return false;
  if (isTwinBannerDismissedInSet(dismissedKeys, pattern, project.id)) return false;
  return true;
}

export function clearTwinBannerDismissalsForTest(): void {
  dismissedRepeatBannerPatternIds.clear();
  try { if (typeof localStorage !== 'undefined') localStorage.removeItem(TWIN_LOCAL_KEY); } catch { /* ignore */ }
  try { if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(TWIN_SESSION_KEY); } catch { /* ignore */ }
}
