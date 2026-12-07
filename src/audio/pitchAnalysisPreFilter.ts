/**
 * pitchAnalysisPreFilter.ts
 * Façade du canal fantôme d'analyse f0 déléguant au Blanchiment Spectral LPC (`lpcPreWhitener.ts`).
 * Calibre le passe-bas autour de 900 Hz (préserve le ratio f0 / 2*f0 sur G3-F4) et le passe-haut sur
 * max(85, ambitusMinHz * 0.88) lorsque le profil Mon Ambitus est actif (< 55 lignes).
 */
import { hasSavedAmbitusProfile, getEffectiveVocalBounds } from '../utils/ambitusStorage';
import { createLpcWhitenedAnalysisPcm } from './lpcPreWhitener';

export const DEFAULT_ANALYSIS_LOWPASS_HZ = 900;

export interface AnalysisFilterBounds {
  minHz: number;
  maxHz: number;
  minMidi?: number;
  maxMidi?: number;
  comfortMidi?: number;
  isFromAmbitusTest?: boolean;
}

export function resolveGhostAnalysisCutoffs(bounds: AnalysisFilterBounds): { hpCutoffHz: number; lpCutoffHz: number } {
  const savedBounds = hasSavedAmbitusProfile() ? getEffectiveVocalBounds() : null;
  const hasAmbitus = Boolean(bounds.isFromAmbitusTest || savedBounds?.isFromAmbitusTest || (bounds.minHz && bounds.minHz > 90));
  const ambitusMinHz = bounds.minHz > 0 ? bounds.minHz : (savedBounds?.minHz ?? 85);
  const hpCutoffHz = hasAmbitus ? Math.max(85, ambitusMinHz * 0.88) : Math.max(80, ambitusMinHz * 0.85);
  const lpCutoffHz = Math.min(1150, Math.max(DEFAULT_ANALYSIS_LOWPASS_HZ, (bounds.maxHz || 523) * 1.55));
  return { hpCutoffHz, lpCutoffHz };
}

export function createPreConditionedAnalysisPcm(
  rawPcm: Float32Array,
  sampleRate: number,
  bounds: AnalysisFilterBounds
): Float32Array {
  const { hpCutoffHz, lpCutoffHz } = resolveGhostAnalysisCutoffs(bounds);
  return createLpcWhitenedAnalysisPcm(rawPcm, sampleRate, {
    minHz: hpCutoffHz,
    maxHz: lpCutoffHz,
    hpCutoffHz,
    lpCutoffHz,
    lpcOrder: 12,
    preEmphasis: 0.95,
  });
}
