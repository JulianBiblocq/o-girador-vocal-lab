/**
 * vocalEventDipSplitter.ts
 * Détection des ré-articulations consonantiques intervocaliques voisées douces
 * (v, m, n, nh, l, lh, d, b, g, battement alvéolaire /ɾ/) par creux buccal >= 2.2 dB
 * ou encoche douce `/ɾ/` / `/l/` / `/ʎ/` (`dipDb >= 0.95 dB` + `openDropFrac >= 0.16` sur paliers >= 90 ms),
 * avec garde anti-vibrato et fusion des micro-éclats consonantiques de pré-attaque (`< 52 ms`).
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
  isSoftDip: boolean;
}

const SOFT_DIP_MIN_PLATEAU_SEC = 0.090;
const MICRO_PREATTACK_MAX_DUR_SEC = 0.052;
const MICRO_PREATTACK_MAX_GAP_SEC = 0.042;
const MICRO_PREATTACK_MAX_PCENTER_GAP_SEC = 0.065;
const MICRO_PREATTACK_ENERGY_RATIO = 0.35;

/**
 * Fusionne tout micro-fragment consonantique initial court (`< 52 ms`, ex. voisement d'attaque `Tr-` 31 ms)
 * précédant immédiatement (`gap < 42 ms`) un noyau vocalique franc nettement plus énergique
 * (`peakEnergy_micro < 0.35 * peakEnergy_main`) dans la phase d'attaque (`physicalOnsetSec`) du noyau principal.
 */
export function mergePreAttackConsonantMicroFragments(
  nuclei: CoarseVocalIsland[],
  profile: PhoneticPCenterProfile
): CoarseVocalIsland[] {
  if (nuclei.length < 2) {
    return nuclei;
  }
  const { eVowel, pCenterImpulse, originSec, hopSec } = profile;
  const peakOf = (isl: CoarseVocalIsland): number => {
    let pk = 0;
    for (let k = isl.startF; k <= isl.endF && k < eVowel.length; k++) {
      if (eVowel[k] > pk) pk = eVowel[k];
    }
    return pk;
  };
  const maxImpOf = (isl: CoarseVocalIsland): number => {
    let pk = 0;
    const s = Math.max(0, isl.startF - 1);
    const e = Math.min(pCenterImpulse.length - 1, isl.endF);
    for (let k = s; k <= e; k++) {
      if (pCenterImpulse[k] > pk) pk = pCenterImpulse[k];
    }
    return pk;
  };

  const out: CoarseVocalIsland[] = [];
  const items = nuclei.map((n) => ({ ...n }));
  for (let i = 0; i < items.length; i++) {
    const cur = items[i];
    const next = items[i + 1];
    const curStartSec = originSec + cur.startF * hopSec;
    const curEndSec = originSec + (cur.endF + 1) * hopSec;
    const curDurSec = curEndSec - curStartSec;
    const curPeakE = peakOf(cur);

    if (out.length > 0 && curDurSec < MICRO_PREATTACK_MAX_DUR_SEC) {
      const prev = out[out.length - 1];
      const prevEndSec = originSec + (prev.endF + 1) * hopSec;
      const prevPeakE = peakOf(prev);
      const gapAfterPrev = Math.max(0, curStartSec - prevEndSec);
      const startE = eVowel[cur.startF] ?? 0;
      const isPureDecayTail =
        gapAfterPrev < 0.048 &&
        prevPeakE > 1e-5 &&
        curPeakE < 0.25 * prevPeakE &&
        curPeakE <= startE * 1.15 &&
        maxImpOf(cur) < 0.005;
      if (isPureDecayTail) {
        continue;
      }
    }

    if (next) {
      const nextStartSec = originSec + next.startF * hopSec;
      const gapSec = Math.max(0, nextStartSec - curEndSec);
      const pCenterGapSec = next.pCenterSec - curEndSec;
      const nextPeakE = peakOf(next);

      if (
        curDurSec < MICRO_PREATTACK_MAX_DUR_SEC &&
        gapSec < MICRO_PREATTACK_MAX_GAP_SEC &&
        pCenterGapSec < MICRO_PREATTACK_MAX_PCENTER_GAP_SEC &&
        nextPeakE > 1e-5 &&
        curPeakE < MICRO_PREATTACK_ENERGY_RATIO * nextPeakE
      ) {
        next.physicalOnsetSec = Math.min(next.physicalOnsetSec, cur.physicalOnsetSec);
        if (cur.onsetKind === 'initial_attack') {
          next.onsetKind = 'initial_attack';
        }
        continue;
      }
    }
    out.push(cur);
  }
  return out;
}

/**
 * Scinde un îlot vocalique continu aux creux consonantiques voisés (standards >= 2.2 dB
 * et encoches douces `/ɾ/`, `/l/`, `/ʎ/` >= 0.95 dB + chute d'ouverture orale `>= 16 %`)
 * tout en préservant les finales atones et l'immunité au vibrato soutenu.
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
    if (dipDb < 0.95) {
      continue;
    }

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

    const rebRatio = rebImp / Math.max(1e-4, peakR);
    const minDipROpen = Math.min(grid.rOpen[f - 1], grid.rOpen[f], grid.rOpen[f + 1]);
    let minClosureROpen = minDipROpen;
    const closureEnd = Math.min(island.endF, Math.min(rebF, f + 4));
    for (let k = f + 1; k <= closureEnd; k++) {
      if (grid.rOpen[k] < minClosureROpen) minClosureROpen = grid.rOpen[k];
    }

    const refROpen = Math.max(1e-5, Math.min(maxROpenL, maxROpenR));
    const openDropFrac = Math.max(0, 1 - minDipROpen / refROpen);
    const closureDropFromLeft = Math.max(0, 1 - minClosureROpen / Math.max(1e-5, maxROpenL));
    const hfDom = sampleRate >= 8000 && eHf[f] > eVowel[f] * 0.85;
    const isSoftDip = dipDb < 2.2;

    let isValidConsonantDip = false;
    if (!isSoftDip) {
      const isWideOpenVibratoSwell = !hfDom && minDipROpen >= 1.25 && dipDb < 6.0 && rebRatio < 0.20;
      const hasOralClosure =
        openDropFrac >= 0.30 ||
        (minDipROpen < 0.75 && openDropFrac >= 0.16) ||
        (dipDb >= 7.5 && openDropFrac >= 0.12) ||
        (dipDb >= 3.0 && rebRatio >= 0.25 && closureDropFromLeft >= 0.18);
      isValidConsonantDip = !isWideOpenVibratoSwell && (hfDom || hasOralClosure);
    } else {
      const leftPlateauSec = (f - island.startF) * hopSec;
      const rightPlateauSec = (island.endF - f) * hopSec;
      isValidConsonantDip =
        leftPlateauSec >= SOFT_DIP_MIN_PLATEAU_SEC &&
        rightPlateauSec >= SOFT_DIP_MIN_PLATEAU_SEC &&
        rebRatio >= 0.18 &&
        (openDropFrac >= 0.16 || hfDom);
    }
    if (!isValidConsonantDip) {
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
      0.35 + 0.06 * Math.max(0, dipDb - 0.95) + 0.65 * openDropFrac + Math.min(0.25, rebRatio)
    );
    candidates.push({ dipF: f, pCenterF: rebF, pCenterSec, physicalOnsetSec, confidence, isSoftDip });
  }

  if (candidates.length === 0) {
    return [island];
  }

  const deduped: DipCandidate[] = [];
  for (const cand of candidates) {
    const prev = deduped[deduped.length - 1];
    if (prev && cand.pCenterSec - prev.pCenterSec < minNucleusGapSec) {
      if (cand.confidence > prev.confidence) {
        deduped[deduped.length - 1] = cand;
      }
    } else {
      deduped.push(cand);
    }
  }

  // Vérification des deux paliers encadrants (>= 90 ms) pour toute encoche douce `/ɾ/`, `/l/`, `/ʎ/`
  const islandEndSec = originSec + (island.endF + 1) * hopSec;
  const chosen: DipCandidate[] = [];
  for (let i = 0; i < deduped.length; i++) {
    const cand = deduped[i];
    if (cand.isSoftDip) {
      const prevAnchorSec = chosen.length > 0 ? chosen[chosen.length - 1].pCenterSec : island.pCenterSec;
      const nextAnchorSec = i + 1 < deduped.length ? deduped[i + 1].physicalOnsetSec : islandEndSec;
      const dipSec = originSec + cand.dipF * hopSec;
      if (dipSec - prevAnchorSec < SOFT_DIP_MIN_PLATEAU_SEC || nextAnchorSec - dipSec < SOFT_DIP_MIN_PLATEAU_SEC) {
        continue;
      }
    }
    chosen.push(cand);
  }
  if (chosen.length === 0) {
    return [island];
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
