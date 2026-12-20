/**
 * useTroupeDiapason.ts
 * Hook React d'abonnement au diapason de troupe (`batuqueTuning.referencePitchHz`)
 * et initialisation silencieuse des seuls projets vierges (< 45 L utiles).
 */
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import type { ToadaProject } from '../types/toadaProject.types';
import {
  shouldApplyTroupeDiapasonToProject,
  subscribeTroupeDiapason,
  type TroupeDiapasonInfo,
} from '../services/troupeDiapasonSync';
import { useOrganizadorAuth } from './useOrganizadorAuth';

export function useTroupeDiapason(groupId: string | null | undefined) {
  const [troupeDiapason, setTroupeDiapason] = useState<TroupeDiapasonInfo | null>(null);

  useEffect(() => {
    if (!groupId) {
      setTroupeDiapason(null);
      return;
    }
    return subscribeTroupeDiapason(groupId, (info) => setTroupeDiapason(info));
  }, [groupId]);

  return {
    troupeDiapason,
    troupeReferencePitchHz: troupeDiapason?.referencePitchHz ?? null,
    referenceBellHz: troupeDiapason?.referenceBellHz ?? null,
  };
}

export function useTroupeDiapasonAutoInit(
  project: ToadaProject,
  setProjectSilent: Dispatch<SetStateAction<ToadaProject>>
): void {
  const { groupId } = useOrganizadorAuth();
  const { troupeReferencePitchHz } = useTroupeDiapason(groupId);

  useEffect(() => {
    if (troupeReferencePitchHz === null) return;
    if (!shouldApplyTroupeDiapasonToProject(project, troupeReferencePitchHz)) return;
    setProjectSilent((prev) =>
      shouldApplyTroupeDiapasonToProject(prev, troupeReferencePitchHz)
        ? { ...prev, referencePitchHz: troupeReferencePitchHz }
        : prev
    );
  }, [project, troupeReferencePitchHz, setProjectSilent]);
}
