/**
 * vocalEventDipSplitter.ts
 * Détection des ré-articulations consonantiques intervocaliques voisées douces
 * (v, m, n, nh, l, lh, d, b, g, battement alvéolaire /ɾ/) par creux buccal >= 2.2 dB
 * sur enveloppe locale + chute du ratio d'ouverture orale `R_open(t)`, avec garde anti-trémolo.
 */
import { interpolateImpulsePeakTime } from './pCenterBandFilter';
import type { PhoneticPCenterProfile } from './pCenterPhoneticDetector';
import type { CoarseVocalIsland } from './vocalEventIslandDetector';
import type { AlignedAcousticGrid } from './vocalEventTypes';

interface DipCandidate {
  dipF: number;
  pCenterF: number;
  pCenterSec: number;
  physicalOnsetSec: number;
  confidence: number;
}

/**
 * Scinde un îlot vocalique continu aux creux consonantiques voisés corroborés par `R_open(t)`
 * et un rebond positif de `I_pCenter(t)`, tout en préservant les finales atones (-15 dB, >= 25 ms).
 */
export function splitIslandOnVoicedConsonantDips(
  profile: PhoneticPCenterProfile,
  grid: AlignedAcousticGrid,
  island: CoarseVocalIsland,
  sampleRate: number,
  minNucleusGapSec: number,
  minFinalAtoneSec: number
): CoarseVocalIsland[] {
  const { eVowel, eHf, pCenterImpulse, originSec, hopSec } = profile;
  const win120F = Math.max(8, Math.round(0.120 / hopSec));
  const minRightF = Math.max(3, Math.ceil(minFinalAtoneSec / hopSec));
  const candidates: DipCandidate[] = [];

  for (let f = island.pCenterF + 3; f <= island.endF - minRightF; f++) {
    if (eVowel[f] > eVowel[f - 1] || eVowel[f] > eVowel[f + 1]) {
      continue;
    }

    let peakL = 0;
    let maxROpenL = 0;
    for (let k = Math.max(island.startF, f - win120F); k < f; k++) {
      if (eVowel[k] > peakL) peakL = eVowel[k];
      if (grid.rOpen[k] > maxROpenL) maxROpenL = grid.rOpen[k];
    }

    let peakR = 0;
    let peakRF = f + 1;
    let maxROpenR = 0;
    for (let k = f + 1; k <= Math.min(island.endF, f + win120F); k++) {
      if (eVowel[k] > peakR) {
        peakR = eVowel[k];
        peakRF = k;
      }
      if (grid.rOpen[k] > maxROpenR) maxROpenR = grid.rOpen[k];
    }

    const refPeak = Math.min(peakL, peakR);
    const dipDb = 20 * Math.log10(Math.max(1e-7, refPeak) / Math.max(1e-7, eVowel[f]));
    if (dipDb < 2.2) {
      continue;
    }

    const minDipROpen = Math.min(grid.rOpen[f - 1], grid.rOpen[f], grid.rOpen[f + 1]);
    const refROpen = Math.max(1e-5, Math.min(maxROpenL, maxROpenR));
    const openDropFrac = Math.max(0, 1 - minDipROpen / refROpen);

    let rebF = f + 1;
    let rebImp = 0;
    const rebLimit = Math.min(profile.count - 2, Math.min(island.endF, peakRF + 2));
    for (let k = Math.max(1, f + 1); k <= rebLimit; k++) {
      if (pCenterImpulse[k] > rebImp) {
        rebImp = pCenterImpulse[k];
        rebF = k;
      }
    }
    if (rebImp <= 0) {
      continue;
    }

    const hfDom = sampleRate >= 8000 && eHf[f] > eVowel[f] * 0.85;
    const hasOralClosure =
      openDropFrac >= 0.30 ||
      (minDipROpen < 0.75 && openDropFrac >= 0.16) ||
      (dipDb >= 7.5 && openDropFrac >= 0.12);
    if (!hfDom && !hasOralClosure) {
      continue;
    }

    const pCenterSec = interpolateImpulsePeakTime(pCenterImpulse, rebF, originSec, hopSec);
    if (pCenterSec - island.pCenterSec < minNucleusGapSec) {
      continue;
    }
    const islandEndSec = originSec + (island.endF + 1) * hopSec;
    if (islandEndSec - pCenterSec < minFinalAtoneSec) {
      continue;
    }

    let physF = f;
    while (physF > island.pCenterF + 2 && eVowel[physF - 1] < peakL * 0.72) {
      physF--;
    }
    const physicalOnsetSec = Math.max(
      island.pCenterSec + 0.025,
      Math.min(pCenterSec, originSec + physF * hopSec)
    );
    const confidence = Math.min(
      1,
      0.35 + 0.06 * Math.max(0, dipDb - 2.2) + 0.65 * openDropFrac + Math.min(0.25, rebImp / Math.max(1e-4, peakR))
    );
    candidates.push({ dipF: f, pCenterF: rebF, pCenterSec, physicalOnsetSec, confidence });
  }

  if (candidates.length === 0) {
    return [island];
  }

  const chosen: DipCandidate[] = [];
  for (const cand of candidates) {
    const prev = chosen[chosen.length - 1];
    if (prev && cand.pCenterSec - prev.pCenterSec < minNucleusGapSec) {
      if (cand.confidence > prev.confidence) {
        chosen[chosen.length - 1] = cand;
      }
    } else {
      chosen.push(cand);
    }
  }

  const out: CoarseVocalIsland[] = [];
  let curStartF = island.startF;
  let curPCenterF = island.pCenterF;
  let curPCenterSec = island.pCenterSec;
  let curPhysSec = island.physicalOnsetSec;
  let curKind = island.onsetKind;
  let curConf = island.dipConfidence;

  for (const split of chosen) {
    const segEndF = Math.max(curPCenterF, Math.min(split.dipF, Math.floor((split.physicalOnsetSec - originSec) / hopSec)));
    out.push({
      startF: curStartF,
      endF: segEndF,
      pCenterF: curPCenterF,
      pCenterSec: curPCenterSec,
      physicalOnsetSec: curPhysSec,
      onsetKind: curKind,
      dipConfidence: curConf,
    });
    curStartF = Math.max(segEndF + 1, split.pCenterF);
    curPCenterF = split.pCenterF;
    curPCenterSec = split.pCenterSec;
    curPhysSec = split.physicalOnsetSec;
    curKind = 'rearticulated_syllable';
    curConf = Math.round(split.confidence * 1000) / 1000;
  }

  out.push({
    startF: curStartF,
    endF: island.endF,
    pCenterF: curPCenterF,
    pCenterSec: curPCenterSec,
    physicalOnsetSec: curPhysSec,
    onsetKind: curKind,
    dipConfidence: curConf,
  });

  return out;
}
