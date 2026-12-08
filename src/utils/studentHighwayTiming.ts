/**
 * studentHighwayTiming.ts
 * Mise à l'échelle temporelle de la courbe f0 du Mestre dans l'Autoroute Mélodique
 * lorsque la prise enregistrée (`recordedBpm`) diffère du tempo de lecture élève (`targetBpm`).
 */
import type { PitchCurvePoint } from '../types/vocalPack.types';

/**
 * Met à l'échelle les horodatages d'une courbe `mestrePitchCurve` depuis l'origine métrique
 * afin que la cible défile exactement en phase avec l'audio étiré par WSOLA à `targetBpm`.
 */
export function scaleMestrePitchCurveForPlayback(
  curve: PitchCurvePoint[],
  recordedBpm: number,
  targetBpm: number,
  originSec = 0
): PitchCurvePoint[] {
  if (!curve || curve.length === 0) {
    return [];
  }
  const safeRec = Number.isFinite(recordedBpm) && recordedBpm > 0 ? recordedBpm : 88;
  const safeTgt = Number.isFinite(targetBpm) && targetBpm > 0 ? targetBpm : safeRec;
  const safeOrigin = Number.isFinite(originSec) && originSec > 0 ? originSec : 0;
  const ratio = safeRec / safeTgt;
  if (Math.abs(ratio - 1.0) < 0.001 && safeOrigin === 0) {
    return curve;
  }
  return curve.map((pt) => ({
    ...pt,
    timeSec: (pt.timeSec - safeOrigin) * ratio,
  }));
}
