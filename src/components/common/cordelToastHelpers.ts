/**
 * cordelToastHelpers.ts
 * Types, normalisation des deux formats `app-toast` (chaîne brute ou objet typé)
 * et constantes d'affichage pour `CordelToastHost`.
 */
export type AppToastType = 'success' | 'info' | 'error' | 'warning';

export interface NormalizedAppToast {
  type: AppToastType;
  message: string;
  durationMs: number;
}

export const DEFAULT_TOAST_DURATION_MS = 4000;
export const MAX_VISIBLE_TOASTS = 4;

const MIN_DURATION_MS = 1200;
const MAX_DURATION_MS = 15000;
const ALLOWED_TYPES: ReadonlySet<string> = new Set(['success', 'info', 'error', 'warning']);

export const TOAST_BORDER_BY_TYPE: Record<AppToastType, string> = {
  success: 'border-l-4 border-l-emerald-600 dark:border-l-emerald-400',
  info: 'border-l-4 border-l-amber-600 dark:border-l-amber-400',
  warning: 'border-l-4 border-l-orange-600 dark:border-l-orange-400',
  error: 'border-l-4 border-l-red-600 dark:border-l-red-400',
};

export function normalizeAppToastDetail(detail: unknown): NormalizedAppToast | null {
  if (typeof detail === 'string') {
    const trimmed = detail.trim();
    return trimmed
      ? { type: 'info', message: trimmed, durationMs: DEFAULT_TOAST_DURATION_MS }
      : null;
  }
  if (!detail || typeof detail !== 'object') {
    return null;
  }
  const obj = detail as { type?: unknown; message?: unknown; durationMs?: unknown };
  const message = typeof obj.message === 'string' ? obj.message.trim() : '';
  if (!message) {
    return null;
  }
  const rawType = typeof obj.type === 'string' ? obj.type.trim().toLowerCase() : 'info';
  const type: AppToastType = ALLOWED_TYPES.has(rawType) ? (rawType as AppToastType) : 'info';
  const rawDuration = Number(obj.durationMs);
  const durationMs =
    Number.isFinite(rawDuration) && rawDuration > 0
      ? Math.max(MIN_DURATION_MS, Math.min(MAX_DURATION_MS, Math.round(rawDuration)))
      : DEFAULT_TOAST_DURATION_MS;
  return { type, message, durationMs };
}
