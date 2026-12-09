/**
 * scoreCreatorModeHelper.ts
 * Arbitrage pur du mode créateur pour la Partition 2 Portées vs Tablature 4 Étages dans Cantador :
 * garantit qu'en Vue Élève (`viewRoleMode === 'eleve'`) ou sans `canAccessVocalStudio`,
 * seule la Partition 2 Portées épurée (clé Auto) est exposée.
 */
import { canAccessVocalStudio, type VocalUserPermissions } from '../vocalPermissions';
import type { ClefModeOption } from './scoreTheoryHelper';

export type ScorePreviewMode = 'two_staves' | 'tab_4e';

export interface CantadorScoreCreatorInput {
  userPermissions?: VocalUserPermissions | null;
  viewRoleMode?: 'studio' | 'eleve';
  explicitCreatorMode?: boolean;
}

export interface ScoreTabDisplayState {
  creatorMode: boolean;
  effectiveViewMode: ScorePreviewMode;
  effectiveClefMode: ClefModeOption;
  showModeSwitcher: boolean;
  showClefSelector: boolean;
  showNotationSelector: boolean;
}

export function resolveCantadorScoreCreatorMode({
  userPermissions = null,
  viewRoleMode = 'eleve',
  explicitCreatorMode,
}: CantadorScoreCreatorInput = {}): boolean {
  if (explicitCreatorMode === false) return false;
  if (viewRoleMode === 'eleve') return false;
  if (explicitCreatorMode === true) return true;
  return canAccessVocalStudio(userPermissions);
}

export function resolveVocalScoreTabDisplayState({
  creatorMode = false,
  viewMode = 'two_staves',
  clefMode = 'auto',
}: {
  creatorMode?: boolean;
  viewMode?: ScorePreviewMode;
  clefMode?: ClefModeOption;
} = {}): ScoreTabDisplayState {
  if (!creatorMode) {
    return {
      creatorMode: false,
      effectiveViewMode: 'two_staves',
      effectiveClefMode: 'auto',
      showModeSwitcher: false,
      showClefSelector: false,
      showNotationSelector: false,
    };
  }
  const effectiveViewMode: ScorePreviewMode = viewMode === 'tab_4e' ? 'tab_4e' : 'two_staves';
  return {
    creatorMode: true,
    effectiveViewMode,
    effectiveClefMode: clefMode || 'auto',
    showModeSwitcher: true,
    showClefSelector: effectiveViewMode === 'two_staves',
    showNotationSelector: effectiveViewMode === 'tab_4e',
  };
}
