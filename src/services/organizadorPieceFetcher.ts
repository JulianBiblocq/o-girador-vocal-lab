/**
 * organizadorPieceFetcher.ts
 * Récupération des morceaux sauvegardés du répertoire du groupe actif (Sequenciador `presets`) (< 70 L utiles).
 */
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../firebase/config';
import { parseSequenciadorPresetData } from '../utils/lzStringCodec';
import {
  type GroupPieceSummary,
  normalizeMorceauTitle,
} from '../utils/sequenciadorPresetBuilder';
import { resolveActiveTenantContext, buildGroupCandidates } from './activeTenantResolver';
import { isEmptySequenciadorPreset } from '../utils/sequenciadorPresetStateDetector';

function detectHasVocalToada(parsed: Record<string, any> | null, rawDoc: Record<string, any>): boolean {
  if (rawDoc?.toadaPackId || parsed?.metadata?.toadaPackId) return true;
  if (!Array.isArray(parsed?.tracks)) return false;
  return parsed.tracks.some((t: any) =>
    (t?.instrumentIdx === 10 || t?.instrumentIdx === 11) && Array.isArray(t.patterns) &&
    t.patterns.some((p: any) => Boolean(p?.vocalAudioUrl || p?.vocalClip || (Array.isArray(p?.activeSteps) && p.activeSteps.some((s: any) => s === 'P' || s === 'C'))))
  );
}

export async function fetchGroupSavedPieces(explicitGroupId?: string | null): Promise<GroupPieceSummary[]> {
  const presetsRef = collection(db, 'presets');
  const { uid: currentUid, groupId } = await resolveActiveTenantContext(explicitGroupId);
  const groupVariants = buildGroupCandidates(groupId);
  const queries = [getDocs(query(presetsRef, where('visibility', 'in', ['admin_global', 'public']), limit(150)))];
  if (groupVariants.length > 0) queries.unshift(getDocs(query(presetsRef, where('groupId', 'in', groupVariants), limit(150))));
  if (currentUid) {
    queries.push(getDocs(query(presetsRef, where('ownerId', '==', currentUid), limit(100))));
    queries.push(getDocs(query(presetsRef, where('mestreId', '==', currentUid), limit(100))));
  }

  const settled = await Promise.allSettled(queries);
  const seenIds = new Set<string>();
  const seenNormNames = new Set<string>();
  const list: GroupPieceSummary[] = [];

  for (const res of settled) {
    if (res.status !== 'fulfilled') continue;
    res.value.forEach((docSnap) => {
      if (seenIds.has(docSnap.id)) return;
      const raw = docSnap.data() || {};
      if (typeof raw.name === 'string' && /^test_e2e_/i.test(raw.name)) return;
      const parsed = parseSequenciadorPresetData(raw.data);
      const name = String(raw.name || parsed?.metadata?.toada || docSnap.id).trim();
      const norm = normalizeMorceauTitle(name);
      if (norm && seenNormNames.has(norm)) return;
      seenIds.add(docSnap.id);
      if (norm) seenNormNames.add(norm);
      const bpm = Math.max(30, Math.round(Number(parsed?.bpm || raw.bpm || 96)));
      list.push({
        id: docSnap.id,
        name,
        bpm,
        ritmo: parsed?.metadata?.ritmo || raw.ritmo || 'Baque Virado',
        nacao: parsed?.metadata?.nacao || raw.nacao || '',
        toadaPackId: parsed?.metadata?.toadaPackId || raw.toadaPackId,
        hasVocalToada: detectHasVocalToada(parsed, raw),
        isEmptyShell: isEmptySequenciadorPreset(raw, parsed),
        updatedAt: Number(raw.updatedAt || raw.createdAt || 0),
        rawDoc: raw,
        parsedPreset: parsed || undefined,
      });
    });
  }
  return list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0) || a.name.localeCompare(b.name));
}
