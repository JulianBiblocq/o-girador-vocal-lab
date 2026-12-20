/**
 * troupeDiapasonSync.ts
 * Lecture Cloud + cache hors-ligne de `batuqueTuning.referencePitchHz` (Afinador) dans Cantador.
 * Repli sur `associations/{groupId}.referencePitchHz`. Ne touche jamais à `pattern.referencePitch: string`.
 */
import { doc, getDoc, onSnapshot, type Firestore } from 'firebase/firestore';
import { db as defaultDb } from '../firebase/config';
import type { ToadaProject } from '../types/toadaProject.types';
import { MAX_REFERENCE_PITCH_HZ, MIN_REFERENCE_PITCH_HZ, sanitizePitchHz } from '../utils/pitchHzContract';
import { createDefaultToadaProject } from '../utils/toadaProjectDefaults';
import { buildGroupCandidates } from './activeTenantResolver';

export interface TroupeDiapasonInfo {
  groupId: string;
  groupName: string | null;
  referencePitchHz: number;
  referenceBellHz: number | null;
  source: 'batuqueTuning' | 'association' | 'cache';
}

export interface TroupeDiapasonDeps {
  db?: Firestore | null;
  docFn?: typeof doc;
  getDocFn?: typeof getDoc;
  onSnapshotFn?: typeof onSnapshot;
}

export function normalizeDiapasonGroupId(groupId?: string | null): string {
  return String(groupId || '').trim().toLowerCase();
}

export function getTroupeDiapasonCacheKey(groupId?: string | null): string {
  return `o-girador-cantador:batuque-tuning-v1:${normalizeDiapasonGroupId(groupId)}`;
}

function readValidPitchHz(val: unknown): number | null {
  if (val === undefined || val === null || val === '' || typeof val === 'boolean') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < MIN_REFERENCE_PITCH_HZ || num > MAX_REFERENCE_PITCH_HZ) return null;
  return sanitizePitchHz(num);
}

function readValidBellHz(val: unknown): number | null {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 20 || num >= 4000) return null;
  return Math.round(num * 10) / 10;
}

function extractRefBellFromSections(rawSections: unknown): number | null {
  if (!Array.isArray(rawSections)) return null;
  for (const sec of rawSections) {
    if (!sec || typeof sec !== 'object') continue;
    const bells = (sec as Record<string, unknown>).bells;
    if (!Array.isArray(bells)) continue;
    for (const b of bells) {
      if (!b || typeof b !== 'object') continue;
      const bell = b as Record<string, unknown>;
      if (bell.isReference === true) {
        const hz = readValidBellHz(bell.targetHz ?? bell.hz);
        if (hz !== null) return hz;
      }
    }
  }
  return null;
}

export function parseBatuqueTuningDiapason(groupId: string, raw: unknown): TroupeDiapasonInfo | null {
  const normId = normalizeDiapasonGroupId(groupId);
  if (!normId || !raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const pitchHz = readValidPitchHz(obj.referencePitchHz);
  if (pitchHz === null) return null;
  const groupName = typeof obj.groupName === 'string' && obj.groupName.trim() ? obj.groupName.trim() : null;
  const referenceBellHz = readValidBellHz(obj.referenceBellHz) ?? extractRefBellFromSections(obj.sections);
  return { groupId: normId, groupName, referencePitchHz: pitchHz, referenceBellHz, source: 'batuqueTuning' };
}

export function loadCachedTroupeDiapason(groupId?: string | null): TroupeDiapasonInfo | null {
  const normId = normalizeDiapasonGroupId(groupId);
  if (!normId || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(getTroupeDiapasonCacheKey(normId));
    if (!raw) return null;
    const parsed = parseBatuqueTuningDiapason(normId, JSON.parse(raw));
    return parsed ? { ...parsed, source: 'cache' } : null;
  } catch {
    return null;
  }
}

export function saveCachedTroupeDiapason(groupId: string, info: TroupeDiapasonInfo): void {
  const normId = normalizeDiapasonGroupId(groupId);
  if (!normId || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(getTroupeDiapasonCacheKey(normId), JSON.stringify({ ...info, groupId: normId }));
  } catch {
    // Stockage indisponible
  }
}

export function shouldApplyTroupeDiapasonToProject(project: ToadaProject, troupeHz?: number | null): boolean {
  if (readValidPitchHz(troupeHz) === null) return false;
  if (project.referencePitchHz !== undefined || project.toadaMeta?.referencePitchHz !== undefined) return false;
  if (project.source === 'organizador' || Boolean(project.toadaMeta?.id)) return false;
  if (project.sheetLines && project.sheetLines.length > 0) return false;
  return project.patterns.every((p) => {
    if (p.recordingResult || p.rawAudioSamples || p.assignedLyricsText?.trim()) return false;
    if (p.mainSteps.some((s) => s.active) || p.anacrusisSteps.some((s) => s.active)) return false;
    return true;
  });
}

export function createFreshProjectWithTroupeDiapason(troupeHz?: number | null): ToadaProject {
  const base = createDefaultToadaProject();
  const validHz = readValidPitchHz(troupeHz);
  return validHz !== null ? { ...base, referencePitchHz: validHz } : base;
}

export function subscribeTroupeDiapason(
  groupId: string | null | undefined,
  onUpdate: (info: TroupeDiapasonInfo | null) => void,
  deps?: TroupeDiapasonDeps
): () => void {
  const trimmed = String(groupId || '').trim();
  const normId = normalizeDiapasonGroupId(trimmed);
  if (!normId) { onUpdate(null); return () => undefined; }
  const cached = loadCachedTroupeDiapason(normId);
  if (cached) onUpdate(cached);
  const db = deps && 'db' in deps ? deps.db : defaultDb;
  if (!db) return () => undefined;
  let active = true;
  const docImpl = deps?.docFn ?? doc;
  const getDocImpl = deps?.getDocFn ?? getDoc;
  const onSnapImpl = deps?.onSnapshotFn ?? onSnapshot;
  const readFallbackAssociation = async () => {
    for (const candidate of buildGroupCandidates(trimmed)) {
      try {
        const snap = await getDocImpl(docImpl(db, 'associations', candidate));
        if (!active || !snap.exists()) continue;
        const data = snap.data() as Record<string, unknown>;
        const pitchHz = readValidPitchHz(data?.referencePitchHz);
        if (pitchHz === null) continue;
        const name = typeof data?.nom === 'string' ? data.nom.trim() : typeof data?.name === 'string' ? data.name.trim() : null;
        const info: TroupeDiapasonInfo = { groupId: normId, groupName: name || null, referencePitchHz: pitchHz, referenceBellHz: null, source: 'association' };
        saveCachedTroupeDiapason(normId, info);
        onUpdate(info);
        return;
      } catch { /* ignore */ }
    }
  };
  let unsub: (() => void) | null = null;
  try {
    unsub = onSnapImpl(
      docImpl(db, 'groups', normId, 'config', 'batuqueTuning'),
      (snap) => {
        if (!active) return;
        if (!snap.exists()) { void readFallbackAssociation(); return; }
        const parsed = parseBatuqueTuningDiapason(normId, snap.data());
        if (parsed) { saveCachedTroupeDiapason(normId, parsed); onUpdate(parsed); }
      },
      () => { if (active && !cached) onUpdate(null); }
    );
  } catch { if (active && !cached) onUpdate(null); }
  return () => { active = false; unsub?.(); };
}
