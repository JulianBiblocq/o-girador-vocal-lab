/**
 * onsetDetector.ts
 * Détection acoustique des attaques syllabiques unifiée sur le moteur P-Center phonétique (Lot 2) :
 * détecte l'éclosion vocalique `I_pCenter` et le creux d'occlusion dans la bande vocalique
 * sans jamais déclencher à tort sur une fricative sourde isolée (`ch-/s-`) ou une barre voisée grave (`v-/m-`).
 */
import {
  computePhoneticPCenterProfile,
  locatePhoneticPCenterWindow,
} from './pCenterPhoneticDetector';

function meanEnvelopeInRange(
  env: Float32Array,
  originSec: number,
  hopSec: number,
  startSec: number,
  endSec: number
): number {
  const f0 = Math.max(0, Math.floor((startSec - originSec) / hopSec));
  const f1 = Math.min(env.length - 1, Math.ceil((endSec - originSec) / hopSec));
  if (f1 < f0 || env.length === 0) {
    return 0;
  }
  let sum = 0;
  for (let f = f0; f <= f1; f++) {
    sum += env[f];
  }
  return sum / (f1 - f0 + 1);
}

/**
 * Indique si une attaque vocalique (éclosion P-Center ou rebond d'occlusion vocalique)
 * survient à l'entrée du pas `[stepStartSec, stepEndSec]`.
 */
export function hasSyllableAttack(
  pcm: Float32Array,
  sampleRate: number,
  stepStartSec: number,
  stepEndSec: number,
  syllableText?: string | null
): boolean {
  if (!pcm || pcm.length === 0 || sampleRate <= 0 || stepStartSec <= 0.03) {
    return false;
  }

  const totalSec = pcm.length / sampleRate;
  const sliceStart = Math.max(0, stepStartSec - 0.12);
  const sliceEnd = Math.min(totalSec, stepEndSec + 0.05);
  const profile = computePhoneticPCenterProfile(pcm, sampleRate, {
    startSec: sliceStart,
    endSec: sliceEnd,
  });
  if (profile.count < 4) {
    return false;
  }

  const winStart = Math.max(profile.originSec, stepStartSec - 0.025);
  const winEnd = Math.min(totalSec, Math.min(stepEndSec, stepStartSec + 0.065));
  const located = locatePhoneticPCenterWindow({
    profile,
    searchStartSec: winStart,
    searchEndSec: winEnd,
    expectedSec: stepStartSec,
    syllableText,
    mode: 'strongest',
  });

  const fCheck = Math.min(profile.count - 1, Math.max(0, Math.round((located.pCenterSec - profile.originSec) / profile.hopSec) + 1));
  const hfDominates = sampleRate >= 8000 && profile.eHf[fCheck] > profile.eVowel[fCheck] * 1.15;
  if (located.found && !hfDominates && located.peakImpulse >= Math.max(0.005, profile.peakVowel * 0.14)) {
    return true;
  }

  // Fallback creux d'occlusion purement vocalique (> 35 % de chute entre noyau précédent et frontière)
  const prevCoreVowel = meanEnvelopeInRange(profile.eVowel, profile.originSec, profile.hopSec, stepStartSec - 0.080, stepStartSec - 0.030);
  const boundaryVowel = meanEnvelopeInRange(profile.eVowel, profile.originSec, profile.hopSec, stepStartSec - 0.020, stepStartSec + 0.015);
  const nextCoreVowel = meanEnvelopeInRange(profile.eVowel, profile.originSec, profile.hopSec, stepStartSec + 0.025, Math.min(stepEndSec, stepStartSec + 0.080));

  if (prevCoreVowel > 0.012 && boundaryVowel < prevCoreVowel * 0.65 && nextCoreVowel > boundaryVowel * 1.33) {
    return true;
  }

  return false;
}
