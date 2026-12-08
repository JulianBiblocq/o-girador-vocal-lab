/**
 * useAsyncTroupePlaybackPcm.ts
 * Hook d'écoute transposée `troupeKey` non-bloquante en une seule passe TD-PSOLA/LPC via Web Worker DSP
 * (combinée à `vocalTuningCents` et Melodyne depuis `rawPCM` intact, sans double passe) (< 85 lignes).
 */
import { useState, useEffect } from 'react';
import type { PitchCurvePoint, VocalStepData, MelodyneRegion } from '../types/vocalPack.types';
import { sanitizeVocalTuningCents } from '../utils/projectExtractionOptions';
import { peekCachedTroupePCM, storeCachedTroupePCM } from '../audio/formantPreservingPitchShifter';
import { renderVoiceDspInWorker, subscribeVocalDspBusy, isVocalDspCancelled } from '../workers/vocalDspWorkerClient';

export interface TroupePlaybackSinglePassOptions {
  rawPCM?: Float32Array;
  rawPitchCurve?: PitchCurvePoint[];
  allSteps?: VocalStepData[];
  regions?: MelodyneRegion[];
  totalDurationSec?: number;
  tGridStart?: number;
  gridDur?: number;
  vocalTuningCents?: number;
  referencePitchHz?: number;
}

export function useAsyncTroupePlaybackPcm(
  patternId: string,
  activePCM: Float32Array,
  sampleRate: number,
  listenTarget: 'sung' | 'troupe',
  transpositionSemitones: number,
  singlePassOpts?: TroupePlaybackSinglePassOptions
): { playbackPCM: Float32Array; isDspBusy: boolean } {
  const [isDspBusy, setIsDspBusy] = useState(false);
  const cents = sanitizeVocalTuningCents(singlePassOpts?.vocalTuningCents);
  const hasMelodyneEdits = Boolean(
    singlePassOpts?.regions?.some((r) => (r.pitchCenterPct ?? 0) > 0 || (r.driftCorrectionPct ?? 0) > 0 || (r.flattenPct ?? 0) > 0) ||
    singlePassOpts?.allSteps?.some((s) => s.active && s.note !== '───' && (s.melodynePullPct ?? 0) > 0)
  );
  const useSinglePass = Boolean(singlePassOpts?.rawPCM?.length && (Math.abs(cents) >= 3 || hasMelodyneEdits));

  const renderKey = `${patternId}|${sampleRate}|${transpositionSemitones}|${useSinglePass ? 1 : 0}|${cents}|${activePCM.length}|${singlePassOpts?.rawPCM?.length ?? 0}`;
  const [shiftedResult, setShiftedResult] = useState<{ key: string; pcm: Float32Array } | null>(null);

  useEffect(() => subscribeVocalDspBusy((count) => setIsDspBusy(count > 0)), []);

  useEffect(() => {
    if (listenTarget !== 'troupe' || transpositionSemitones === 0 || !activePCM?.length) {
      return;
    }
    if (!useSinglePass && peekCachedTroupePCM(activePCM, sampleRate, transpositionSemitones)) {
      return;
    }
    let cancelled = false;
    const req = useSinglePass && singlePassOpts?.rawPCM
      ? {
          mode: 'melodyne_and_shift' as const,
          pcm: singlePassOpts.rawPCM,
          sampleRate,
          totalDurationSec: singlePassOpts.totalDurationSec,
          rawPitchCurve: singlePassOpts.rawPitchCurve,
          allSteps: singlePassOpts.allSteps,
          regions: singlePassOpts.regions,
          tGridStart: singlePassOpts.tGridStart,
          gridDur: singlePassOpts.gridDur,
          shiftSemitones: transpositionSemitones,
          vocalTuningCents: cents,
          referencePitchHz: singlePassOpts.referencePitchHz,
        }
      : {
          mode: 'formant_shift' as const,
          pcm: activePCM,
          sampleRate,
          shiftSemitones: transpositionSemitones,
        };

    renderVoiceDspInWorker(req, { dedupeKey: `troupe_preview_${patternId}` })
      .then((res) => {
        if (cancelled) return;
        if (!useSinglePass) storeCachedTroupePCM(activePCM, sampleRate, transpositionSemitones, res.processedPCM);
        setShiftedResult({ key: renderKey, pcm: res.processedPCM });
      })
      .catch((err) => {
        if (!isVocalDspCancelled(err)) console.warn('[useAsyncTroupePlaybackPcm] Worker error:', err);
      });
    return () => { cancelled = true; };
  }, [
    renderKey, patternId, activePCM, sampleRate, listenTarget, transpositionSemitones, useSinglePass, cents,
    singlePassOpts?.rawPCM, singlePassOpts?.totalDurationSec, singlePassOpts?.rawPitchCurve,
    singlePassOpts?.allSteps, singlePassOpts?.regions, singlePassOpts?.tGridStart,
    singlePassOpts?.gridDur, singlePassOpts?.referencePitchHz,
  ]);

  const matchedShifted = shiftedResult?.key === renderKey ? shiftedResult.pcm : null;
  const playbackPCM =
    listenTarget === 'troupe' && transpositionSemitones !== 0
      ? (matchedShifted ?? (!useSinglePass ? peekCachedTroupePCM(activePCM, sampleRate, transpositionSemitones) : null) ?? activePCM)
      : activePCM;

  return { playbackPCM, isDspBusy };
}
