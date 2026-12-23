/**
 * cloudCabineBackingsFetcher.ts
 * Requêtes Firestore parallèles sans index composite serveur pour les accompagnements Cloud
 * de la Cabine Cantador (`presets` et `sections`).
 */
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../firebase/config';
import { buildGroupCandidates, resolveActiveTenantContext } from './activeTenantResolver';
import {
  filterAuthorizedCloudPresets,
  filterAuthorizedCloudSections,
  isAuthorizedCloudBackingDoc,
  type CloudBackingRawEntry,
  type CloudPresetBackingItem,
  type CloudSectionBackingItem,
} from './cloudCabineBackingsFilters';

export {
  filterAuthorizedCloudPresets,
  filterAuthorizedCloudSections,
  isAuthorizedCloudBackingDoc,
  type CloudBackingRawEntry,
  type CloudPresetBackingItem,
  type CloudSectionBackingItem,
};

async function runCollectionQueries(
  collectionName: 'presets' | 'sections',
  groupVariants: string[],
  currentUid: string | null,
  includeMestreId: boolean
): Promise<CloudBackingRawEntry[]> {
  const colRef = collection(db, collectionName);
  const queries = [
    getDocs(query(colRef, where('visibility', 'in', ['public', 'admin_global']), limit(150))),
  ];
  if (groupVariants.length > 0) {
    queries.unshift(getDocs(query(colRef, where('groupId', 'in', groupVariants), limit(150))));
  }
  if (currentUid) {
    queries.push(getDocs(query(colRef, where('ownerId', '==', currentUid), limit(100))));
    if (includeMestreId) {
      queries.push(getDocs(query(colRef, where('mestreId', '==', currentUid), limit(100))));
    }
  }

  const settled = await Promise.allSettled(queries);
  const entries: CloudBackingRawEntry[] = [];
  for (const res of settled) {
    if (res.status !== 'fulfilled') continue;
    res.value.forEach((docSnap) => {
      entries.push({ id: docSnap.id, data: (docSnap.data() || {}) as Record<string, any> });
    });
  }
  return entries;
}

export async function fetchCloudCabineBackings(explicitGroupId?: string | null): Promise<{
  presets: CloudPresetBackingItem[];
  sections: CloudSectionBackingItem[];
}> {
  const tenant = await resolveActiveTenantContext(explicitGroupId);
  const groupVariants = buildGroupCandidates(tenant.groupId);
  const [presetEntries, sectionEntries] = await Promise.all([
    runCollectionQueries('presets', groupVariants, tenant.uid, true),
    runCollectionQueries('sections', groupVariants, tenant.uid, false),
  ]);
  return {
    presets: filterAuthorizedCloudPresets(presetEntries, tenant.groupId, tenant.uid),
    sections: filterAuthorizedCloudSections(sectionEntries, tenant.groupId, tenant.uid),
  };
}
