/**
 * vocalStepInvariants.ts
 * Fonctions pures d'assainissement et de comptage des invariants d'état des pas vocaux :
 * - vélocité strictement positive (>= 100 par défaut) sur tout pas actif utilisable ;
 * - purge de `isUncertain`, `alternativeNote` et `doubtReason` sur les tenues `isTie` et les pas inactifs/'unused' ;
 * - préservation stricte de l'identité référentielle lorsqu'aucune correction n'est nécessaire.
 */
import type { VocalStepData, VocalPackExport } from '../types/vocalPack.types';
import type { ToadaProject, VocalPatternItem } from '../types/toadaProject.types';

export const DEFAULT_ACTIVE_STEP_VELOCITY = 100;

const CLEAR_DOUBT_PATCH = { isUncertain: false, alternativeNote: undefined, doubtReason: undefined } as const;

function hasDoubtFields(step: VocalStepData): boolean {
  return Boolean(step.isUncertain || step.alternativeNote !== undefined || step.doubtReason !== undefined);
}

/**
 * Indique si un pas vocal correspond à une tête d'attaque active portant un doute `?` légitime.
 */
export function isUncertainVocalAttackStep(step: VocalStepData): boolean {
  return Boolean(step.active && step.tripletSlot !== 'unused' && !step.isTie && step.note !== '───' && step.isUncertain);
}

/**
 * Compte les têtes d'attaque actives portant un doute `?` dans un tableau de pas.
 */
export function countUncertainVocalSteps(steps: VocalStepData[]): number {
  if (!Array.isArray(steps)) return 0;
  return steps.reduce((acc, step) => (isUncertainVocalAttackStep(step) ? acc + 1 : acc), 0);
}

/**
 * Assainit un pas vocal unique tout en retournant la référence d'origine s'il est déjà conforme.
 */
export function sanitizeVocalStepInvariant(step: VocalStepData): VocalStepData {
  if (!step.active || step.tripletSlot === 'unused') {
    const isClean = step.active === false && !step.isTie && !hasDoubtFields(step);
    return isClean ? step : { ...step, active: false, isTie: false, ...CLEAR_DOUBT_PATCH };
  }
  const nextVelocity =
    typeof step.velocity === 'number' && Number.isFinite(step.velocity) && step.velocity > 0
      ? step.velocity
      : DEFAULT_ACTIVE_STEP_VELOCITY;
  if (step.isTie || step.note === '───') {
    const isClean = step.isTie === true && step.velocity === nextVelocity && !hasDoubtFields(step);
    return isClean ? step : { ...step, isTie: true, velocity: nextVelocity, ...CLEAR_DOUBT_PATCH };
  }
  const staleDoubt = !step.isUncertain && hasDoubtFields(step);
  if (step.velocity === nextVelocity && !staleDoubt) return step;
  return { ...step, velocity: nextVelocity, ...(staleDoubt ? { alternativeNote: undefined, doubtReason: undefined } : {}) };
}

function mapLazy<T>(items: T[], transform: (item: T) => T): T[] {
  if (!Array.isArray(items) || items.length === 0) return items;
  let next: T[] | null = null;
  for (let i = 0; i < items.length; i++) {
    const updated = transform(items[i]);
    if (updated !== items[i]) {
      if (!next) next = items.slice();
      next[i] = updated;
    }
  }
  return next ?? items;
}

/**
 * Assainit un tableau de pas vocaux avec copie paresseuse : retourne `steps` à l'identique si déjà sain.
 */
export function sanitizeVocalStepsInvariants(steps: VocalStepData[]): VocalStepData[] {
  return mapLazy(steps, sanitizeVocalStepInvariant);
}

function sanitizePackSteps(pack: VocalPackExport | null | undefined): VocalPackExport | null | undefined {
  if (!pack) return pack;
  const anac = pack.alignment?.anacrusis?.steps;
  const grid = pack.grid?.steps;
  const nextAnac = Array.isArray(anac) ? sanitizeVocalStepsInvariants(anac) : anac;
  const nextGrid = Array.isArray(grid) ? sanitizeVocalStepsInvariants(grid) : grid;
  if (nextAnac === anac && nextGrid === grid) return pack;
  return {
    ...pack,
    ...(nextAnac !== anac
      ? { alignment: { ...pack.alignment, anacrusis: { ...pack.alignment.anacrusis, steps: nextAnac } } }
      : {}),
    ...(nextGrid !== grid ? { grid: { ...pack.grid, steps: nextGrid } } : {}),
  };
}

/**
 * Assainit les pas (`anacrusisSteps`, `mainSteps`, `pack`) d'un motif vocal sans casser sa référence si sain.
 */
export function sanitizePatternStepsInvariants<
  T extends Pick<VocalPatternItem, 'anacrusisSteps' | 'mainSteps' | 'pack'>,
>(pattern: T): T {
  const nextAnac = sanitizeVocalStepsInvariants(pattern.anacrusisSteps);
  const nextMain = sanitizeVocalStepsInvariants(pattern.mainSteps);
  const nextPack = sanitizePackSteps(pattern.pack);
  if (nextAnac === pattern.anacrusisSteps && nextMain === pattern.mainSteps && nextPack === pattern.pack) return pattern;
  return { ...pattern, anacrusisSteps: nextAnac, mainSteps: nextMain, ...(nextPack !== pattern.pack ? { pack: nextPack } : {}) };
}

/**
 * Assainit l'ensemble des motifs d'un `ToadaProject` tout en préservant sa référence si déjà sain.
 */
export function sanitizeProjectStepsInvariants(project: ToadaProject): ToadaProject {
  const nextPatterns = mapLazy(project.patterns, sanitizePatternStepsInvariants);
  return nextPatterns === project.patterns ? project : { ...project, patterns: nextPatterns };
}
