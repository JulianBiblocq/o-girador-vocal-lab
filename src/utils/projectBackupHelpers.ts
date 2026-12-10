/**
 * projectBackupHelpers.ts
 * Utilitaires purs de validation, normalisation de slots/variantes et assainissement pack pour la restauration `.json`.
 */
import {
  type ToadaArrangementSlot,
  type VocalAudioVariant,
  type VocalPatternItem,
  type VocalRole,
  createDefaultVariant,
  createDefaultVocalPattern,
} from '../types/toadaProject.types';
import type { TimeSignatureString, VocalPackExport } from '../types/vocalPack.types';
import type { WavDecodeFailureReason } from './wavBase64Decoder';

export interface BackupAudioWarning {
  patternId: string;
  patternName: string;
  reason: WavDecodeFailureReason;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

export function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function pickPositive(values: unknown[], fallback: number): number {
  for (const val of values) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  }
  return fallback;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function normalizeMeasures(value: unknown): 1 | 2 | 3 | 4 {
  const num = Number(value);
  return num === 1 || num === 2 || num === 3 || num === 4 ? num : 2;
}

export function resolveTimeSignature(rawSig: unknown): TimeSignatureString {
  if (rawSig === '2/4' || rawSig === '3/4' || rawSig === '4/4' || rawSig === '6/8' || rawSig === '12/8') {
    return rawSig;
  }
  return '4/4';
}

export function sanitizePackAudioBase64(pack: VocalPackExport | null): VocalPackExport | null {
  if (!pack || !isRecord(pack.audio)) return pack;
  return { ...pack, audio: { ...pack.audio, audioBase64: '' } };
}

export function buildRestoredVariants(
  role: VocalRole,
  name: string,
  measuresCount: 1 | 2 | 3 | 4,
  baseBpm: number,
  referencePitch: string,
  activeKey: string,
  lowCutEnabled: boolean,
  enableTonePolish: boolean
): Record<string, VocalAudioVariant> {
  const baseVariants = createDefaultVocalPattern(role, name, measuresCount, baseBpm, referencePitch).variants;
  const variants: Record<string, VocalAudioVariant> = {};
  for (const [key, variant] of Object.entries(baseVariants)) {
    variants[key] = { ...variant, lowCutEnabled, enableTonePolish };
  }
  if (!variants[activeKey]) {
    variants[activeKey] = {
      ...createDefaultVariant(1.0, 0),
      variantKey: activeKey,
      lowCutEnabled,
      enableTonePolish,
    };
  }
  return variants;
}

export function normalizeBackupSlots(
  rawSlots: unknown,
  patterns: VocalPatternItem[]
): ToadaArrangementSlot[] {
  const validIds = new Set(patterns.map((p) => p.id));
  if (Array.isArray(rawSlots) && rawSlots.length > 0) {
    const cleaned: ToadaArrangementSlot[] = [];
    rawSlots.forEach((entry, idx) => {
      if (!isRecord(entry)) return;
      const slotId = nonEmptyString(entry.slotId) ?? `slot-${idx + 1}`;
      const pux = nonEmptyString(entry.puxadorPatternId);
      const cor = nonEmptyString(entry.coroPatternId);
      const adv = finiteNumber(entry.advanceMeasures);
      cleaned.push({
        slotId,
        puxadorPatternId: pux && validIds.has(pux) ? pux : null,
        coroPatternId: cor && validIds.has(cor) ? cor : null,
        ...(adv !== undefined ? { advanceMeasures: adv } : {}),
      });
    });
    if (cleaned.length > 0) return cleaned;
  }
  return patterns.map((p, idx) => ({
    slotId: `slot-${idx + 1}`,
    puxadorPatternId: p.role === 'puxador' ? p.id : null,
    coroPatternId: p.role === 'coro' ? p.id : null,
  }));
}
