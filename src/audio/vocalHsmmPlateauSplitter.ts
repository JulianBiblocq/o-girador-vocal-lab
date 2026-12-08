/**
 * vocalHsmmPlateauSplitter.ts
 * Utilitaires structurels du décodeur HSMM :
 * - Scission acoustique d'un long plateau vocalique legato continu (`>= 245 ms`) en 2 fenêtres syllabiques distinctes
 * - Projection des hauteurs de référence (`referenceMidiNotes`) et construction des fenêtres Viterbi.
 */
import type { PitchCurvePoint, VocalStepData } from '../types/vocalPack.types';
import { findLastTiedStepIndex, getStepTimeWindowSec } from '../utils/tripletBeatHelper';
import { isVoicedPitchPoint } from './pitchCurveCleaner';
import type { PhoneticPCenterProfile } from './pCenterPhoneticDetector';
import { buildAllowedPitchClasses, type ScaleType } from './scaleQuantizer';
import type { AlignedSyllableWindow } from './syllableVocalDtwAligner';
import type { VocalAcousticEvent } from './vocalEventTypes';

/**
 * Construit le mapping non-destructif `audioSec -> gridSec` à partir de `(t1OffsetSec, grooveOffsetSec, alphaRubato)`.
 */
export function buildAudioToGridMapper(
  t1OffsetSec: number,
  grooveOffsetSec = 0,
  alphaRubato = 1
): (audioSec: number) => number {
  const effAlpha = Math.max(0.75, Math.min(1.35, alphaRubato || 1));
  if (Math.abs(effAlpha - 1) < 0.004 && Math.abs(grooveOffsetSec) < 0.002) {
    return (t: number) => t;
  }
  return (t: number) => t1OffsetSec + (t - t1OffsetSec - grooveOffsetSec) / effAlpha;
}

/**
 * Résout l'ensemble des classes de hauteurs autorisées (ou `null` en mode chromatique complet).
 */
export function resolveHsmmScaleSet(
  tonic: string,
  scaleType: ScaleType,
  allowedPitchClasses?: Set<number> | number[] | null
): Set<number> | null {
  if (allowedPitchClasses instanceof Set) {
    return allowedPitchClasses.size > 0 && allowedPitchClasses.size < 12 ? allowedPitchClasses : null;
  }
  if (Array.isArray(allowedPitchClasses) && allowedPitchClasses.length > 0 && allowedPitchClasses.length < 12) {
    return new Set(allowedPitchClasses);
  }
  return scaleType !== 'chromatic' ? buildAllowedPitchClasses(tonic, scaleType, null) : null;
}

/**
 * Extrait la liste ordonnée des fenêtres syllabiques actives à décoder par Prosogram + Viterbi.
 */
export function buildHsmmViterbiWindows(
  steps: VocalStepData[],
  gridStartSec: number,
  beatDurationSec: number
): AlignedSyllableWindow[] {
  const windows: AlignedSyllableWindow[] = [];
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    if (st.tripletSlot === 'unused' || !st.active || st.isTie || st.note === '───') continue;
    const endIdx = findLastTiedStepIndex(steps, i);
    const nom = getStepTimeWindowSec(steps, i, gridStartSec, beatDurationSec);
    const hasAudio =
      st.audioStartSec !== undefined &&
      st.audioEndSec !== undefined &&
      st.audioEndSec > st.audioStartSec;
    windows.push({
      rootIndex: i,
      endIndex: endIdx,
      nomStartSec: nom.startSec,
      nomEndSec: nom.endSec,
      audioStartSec: hasAudio ? st.audioStartSec! : nom.startSec,
      audioEndSec: hasAudio ? st.audioEndSec! : nom.endSec,
      hasVoicedIsland: hasAudio,
      physicalOnsetSec: st.physicalOnsetSec,
      pCenterSec: st.pCenterSec,
    });
    i = endIdx;
  }
  return windows;
}

/**
 * Projette les hauteurs de référence optionnelles `referenceMidiNotes` sur les jetons syllabiques
 * avec recalage d'octave global par médiane.
 */
export function buildRefTargetsForTokens(
  tokenCount: number,
  events: VocalAcousticEvent[],
  refs: number[] | null | undefined
): Array<number | null> {
  const valid = (refs || []).filter((m) => Number.isFinite(m) && m >= 24 && m <= 108);
  if (!valid.length || tokenCount === 0) {
    return new Array(tokenCount).fill(null);
  }
  const voicedMidis = events
    .map((e) => e.preliminaryMidiFloat)
    .filter((m) => m >= 24 && m <= 108)
    .sort((a, b) => a - b);
  const medVoice = voicedMidis.length ? voicedMidis[Math.floor(voicedMidis.length / 2)] : valid[0];
  const sortedRefs = [...valid].sort((a, b) => a - b);
  const medRef = sortedRefs[Math.floor(sortedRefs.length / 2)];
  const octShift = Math.abs(medVoice - medRef) >= 9.5 ? Math.round((medVoice - medRef) / 12) * 12 : 0;
  return Array.from({ length: tokenCount }, (_, k) => {
    const idx =
      valid.length === tokenCount
        ? k
        : Math.min(valid.length - 1, Math.round((k * (valid.length - 1)) / Math.max(1, tokenCount - 1)));
    return valid[idx] + octShift;
  });
}

function estimateWindowMedianMidi(
  curve: PitchCurvePoint[] | undefined,
  startSec: number,
  endSec: number,
  fallbackMidi: number
): number {
  if (!curve?.length) return fallbackMidi;
  const vals: number[] = [];
  for (const pt of curve) {
    const t = pt.audioTimeSec ?? pt.timeSec;
    if (t >= startSec && t <= endSec && !pt.isBridge && isVoicedPitchPoint(pt)) {
      vals.push(pt.midiFloat);
    }
  }
  if (vals.length === 0) return fallbackMidi;
  vals.sort((a, b) => a - b);
  return vals[Math.floor(vals.length / 2)];
}

/**
 * Découpe un long plateau vocalique continu (`>= 245 ms`) en deux événements syllabiques distincts
 * au minimum local d'énergie buccale dans `[35 % .. 65 %]` (ou au point médian à défaut de profil).
 */
export function splitLongLegatoEventIntoTwo(
  ev: VocalAcousticEvent,
  pCenterProfile?: PhoneticPCenterProfile,
  analyticalCurve?: PitchCurvePoint[]
): [VocalAcousticEvent, VocalAcousticEvent] {
  const durSec = Math.max(0.06, ev.vowelEndSec - ev.pCenterSec);
  const searchStart = ev.pCenterSec + 0.35 * durSec;
  const searchEnd = ev.pCenterSec + 0.65 * durSec;
  let splitSec = ev.pCenterSec + 0.50 * durSec;

  if (pCenterProfile && pCenterProfile.count > 4) {
    const f0 = Math.max(0, Math.ceil((searchStart - pCenterProfile.originSec) / pCenterProfile.hopSec));
    const f1 = Math.min(
      pCenterProfile.count - 1,
      Math.floor((searchEnd - pCenterProfile.originSec) / pCenterProfile.hopSec)
    );
    if (f1 >= f0) {
      let bestF = Math.round((f0 + f1) * 0.5);
      let minE = Infinity;
      for (let f = f0; f <= f1; f++) {
        if (pCenterProfile.eVowel[f] < minE) {
          minE = pCenterProfile.eVowel[f];
          bestF = f;
        }
      }
      splitSec = pCenterProfile.originSec + bestF * pCenterProfile.hopSec;
    }
  }

  splitSec =
    Math.round(Math.max(ev.pCenterSec + 0.03, Math.min(ev.vowelEndSec - 0.03, splitSec)) * 10000) / 10000;
  const midiA = estimateWindowMedianMidi(analyticalCurve, ev.pCenterSec, splitSec, ev.preliminaryMidiFloat);
  const midiB = estimateWindowMedianMidi(analyticalCurve, splitSec, ev.vowelEndSec, ev.preliminaryMidiFloat);

  const evA: VocalAcousticEvent = {
    ...ev,
    vowelEndSec: splitSec,
    preliminaryMidiFloat: midiA,
  };
  const evB: VocalAcousticEvent = {
    ...ev,
    physicalOnsetSec: splitSec,
    pCenterSec: splitSec,
    vowelEndSec: ev.vowelEndSec,
    preliminaryMidiFloat: midiB,
    onsetKind: 'rearticulated_syllable',
    isSustainedPitchStep: false,
  };
  return [evA, evB];
}

/**
 * Replie après décodage Viterbi toute brique de mélisme générée automatiquement
 * (`isAutoMelisma === true` ou présente dans `autoStepIndices`) dont le `midiNumber` décodé
 * est identique à celui de la syllabe porteuse immédiatement précédente :
 * conversion en tenue iso-hauteur `───` (`isTie: true, isMelisma: false, syllable: ''`)
 * et fusion de `audioEndSec` sur la brique porteuse.
 */
export function foldIsoPitchAutoMelismas(
  steps: VocalStepData[],
  autoStepIndices?: ReadonlySet<number>
): VocalStepData[] {
  const out = steps.map((s) => ({ ...s }));
  let carrierIdx = -1;

  for (let i = 0; i < out.length; i++) {
    const st = out[i];
    if (st.tripletSlot === 'unused') {
      continue;
    }
    if (!st.active) {
      carrierIdx = -1;
      continue;
    }
    if (st.isTie || st.note === '───') {
      continue;
    }

    const isAutoMel = Boolean(
      st.isMelisma && (st.isAutoMelisma === true || autoStepIndices?.has(i))
    );
    const carrier = carrierIdx >= 0 ? out[carrierIdx] : null;
    if (
      isAutoMel &&
      carrier &&
      carrier.midiNumber !== null &&
      st.midiNumber === carrier.midiNumber
    ) {
      const melEndIdx = findLastTiedStepIndex(out, i);
      const mergedAudioEnd =
        st.audioEndSec !== undefined
          ? Math.max(carrier.audioEndSec ?? st.audioEndSec, st.audioEndSec)
          : carrier.audioEndSec;
      if (mergedAudioEnd !== undefined) {
        out[carrierIdx] = { ...out[carrierIdx], audioEndSec: mergedAudioEnd };
      }
      const {
        audioStartSec: _as,
        audioEndSec: _ae,
        physicalOnsetSec: _po,
        pCenterSec: _pc,
        alternativeNote: _alt,
        doubtReason: _dr,
        ...rest
      } = st;
      out[i] = {
        ...rest,
        active: true,
        note: '───',
        midiNumber: carrier.midiNumber,
        syllable: '',
        syllableAttack: false,
        isMelisma: false,
        isAutoMelisma: false,
        isTie: true,
        velocity: 90,
        isUncertain: false,
      };
      for (let t = i + 1; t <= melEndIdx; t++) {
        if (out[t].tripletSlot !== 'unused') {
          out[t] = {
            ...out[t],
            midiNumber: carrier.midiNumber,
            isUncertain: false,
            alternativeNote: undefined,
            doubtReason: undefined,
          };
        }
      }
      continue;
    }
    carrierIdx = i;
  }
  return out;
}
