/**
 * activeTenantResolver.ts
 * Résolution dynamique et étanche du groupe actif SaaS dans Cantador.
 * Expose également `logoUrl` et `combinedLogoUrl` depuis `associations/{groupId}`.
 * Zéro fallback sur un UID Mestre ou un nom de groupe en dur ; rétrocompatibilité de casse générique.
 */
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../firebase/config';

export interface ActiveTenantContext {
  uid: string | null;
  groupId: string | null;
  groupName: string | null;
  logoUrl: string | null;
  combinedLogoUrl: string | null;
}

interface CachedTenantBranding {
  groupName: string | null;
  logoUrl: string | null;
  combinedLogoUrl: string | null;
}

const tenantBrandingCache = new Map<string, CachedTenantBranding>();

function extractUrl(candidate: unknown): string | null {
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function buildGroupCandidates(groupId?: string | null): string[] {
  const trimmed = String(groupId || '').trim();
  if (!trimmed) return [];
  const lower = trimmed.toLowerCase();
  const capitalized = lower.charAt(0).toUpperCase() + lower.slice(1);
  const upper = lower.toUpperCase();
  return Array.from(new Set([trimmed, lower, capitalized, upper])).filter(Boolean);
}

export function formatRepertoireLabel(groupName: string | null | undefined, isBr: boolean): string {
  const clean = String(groupName || '').trim();
  if (clean) return isBr ? `Repertório ${clean}` : `Répertoire ${clean}`;
  return isBr ? 'Repertório do grupo' : 'Répertoire du groupe';
}

export async function resolveActiveTenantContext(explicitGroupId?: string | null): Promise<ActiveTenantContext> {
  const uid = auth.currentUser?.uid || null;
  let groupId = String(explicitGroupId || '').trim() || null;

  if (!groupId && typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    groupId = (params.get('groupId') || params.get('groupe') || '').trim() || null;
  }

  if (!groupId && uid) {
    try {
      const userSnap = await getDoc(doc(db, 'users', uid));
      if (userSnap.exists()) groupId = String(userSnap.data()?.groupId || '').trim() || null;
    } catch {}
  }

  let groupName: string | null = null;
  let logoUrl: string | null = null;
  let combinedLogoUrl: string | null = null;

  if (groupId) {
    const cacheKey = groupId.toLowerCase();
    const cached = tenantBrandingCache.get(cacheKey);
    if (cached) {
      groupName = cached.groupName;
      logoUrl = cached.logoUrl;
      combinedLogoUrl = cached.combinedLogoUrl;
    } else {
      for (const candidate of buildGroupCandidates(groupId)) {
        try {
          const assocSnap = await getDoc(doc(db, 'associations', candidate));
          if (!assocSnap.exists()) continue;
          const data = assocSnap.data() || {};
          const branding = (data.branding && typeof data.branding === 'object') ? data.branding : {};
          const resolvedName = String(data.nom || data.name || '').trim() || null;
          const resolvedLogo =
            extractUrl(branding.logoUrl) ||
            extractUrl(data.logoUrl) ||
            extractUrl(data.logo) ||
            null;
          const resolvedCombined =
            extractUrl(branding.combinedLogoUrl) ||
            extractUrl(data.combinedLogoUrl) ||
            null;

          if (resolvedName || resolvedLogo || resolvedCombined) {
            groupName = resolvedName;
            logoUrl = resolvedLogo;
            combinedLogoUrl = resolvedCombined;
            tenantBrandingCache.set(cacheKey, {
              groupName: resolvedName,
              logoUrl: resolvedLogo,
              combinedLogoUrl: resolvedCombined,
            });
            break;
          }
        } catch {}
      }
    }
  }

  return { uid, groupId, groupName, logoUrl, combinedLogoUrl };
}
