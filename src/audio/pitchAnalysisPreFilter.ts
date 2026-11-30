/**
 * pitchAnalysisPreFilter.ts
 * Façade du canal fantôme d'analyse f0 déléguant au Blanchiment Spectral LPC (`lpcPreWhitener.ts`) (< 35 lignes).
 * Strictement réservé au détecteur de pitch : jamais envoyé au lecteur audio.
 */
import { createLpcWhitenedAnalysisPcm } from './lpcPreWhitener';

export interface AnalysisFilterBounds {
  minHz: number;
  maxHz: number;
  minMidi?: number;
  maxMidi?: number;
  comfortMidi?: number;
}

export function createPreConditionedAnalysisPcm(
  rawPcm: Float32Array,
  sampleRate: number,
  bounds: { minHz: number; maxHz: number }
): Float32Array {
  return createLpcWhitenedAnalysisPcm(rawPcm, sampleRate, {
    minHz: bounds.minHz,
    maxHz: bounds.maxHz,
    lpcOrder: 12,
    preEmphasis: 0.95,
  });
}
