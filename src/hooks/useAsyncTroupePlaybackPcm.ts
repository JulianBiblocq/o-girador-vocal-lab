/**
 * useAsyncTroupePlaybackPcm.ts
 * Hook d'écoute transposée `troupeKey` non-bloquante en une seule passe TD-PSOLA/LPC via Web Worker DSP
 * avec signature par valeur pour éviter toute relance Worker sur changement de référence d'objet.
 */
import { useState, useEffect, useMemo, useRef } from 'react';
import type { PitchCurvePoint, VocalStepData, MelodyneRegion } from '../types/vocalPack.types';
import type { VoiceTuningRenderMode } from '../types/toadaProject.types';
import { DEFAULT_VOICE_TUNING_RENDER_MODE, sanitizeVocalTuningCents } from '../utils/projectExtractionOptions';
import {
  EMPTY_MELODYNE_REGIONS,
  buildMelodyneRenderSignature,
  hasActiveMelodyneRenderWork,
} from '../utils/melodyneRenderSignature';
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
  voiceTuningRenderMode?: VoiceTuningRenderMode;
  referencePitchHz?: number;
}

const EMPTY_STEPS: VocalStepData[] = [];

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
  const renderMode = singlePassOpts?.voiceTuningRenderMode ?? DEFAULT_VOICE_TUNING_RENDER_MODE;
  const steps = singlePassOpts?.allSteps ?? EMPTY_STEPS;
  const regions = singlePassOpts?.regions ?? EMPTY_MELODYNE_REGIONS;
  const baseRawPcm = singlePassOpts?.rawPCM?.length ? singlePassOpts.rawPCM : activePCM;
  const rawPcmLen = baseRawPcm.length;

  const useSinglePass = Boolean(
    singlePassOpts?.rawPCM?.length && hasActiveMelodyneRenderWork(cents, regions, steps, renderMode, 0)
  );

  const renderKey = useMemo(() => {
    const spSig = buildMelodyneRenderSignature({
      patternId,
      rawPcmLength: rawPcmLen,
      sampleRate,
      vocalTuningCents: cents,
      voiceTuningRenderMode: renderMode,
      transpositionSemitones,
      referencePitchHz: singlePassOpts?.referencePitchHz,
      tGridStart: singlePassOpts?.tGridStart,
      gridDur: singlePassOpts?.gridDur,
      totalDurationSec: singlePassOpts?.totalDurationSec,
      regions,
      allSteps: steps,
    });
    return `${useSinglePass ? 1 : 0}|${activePCM.length}|${spSig}`;
  }, [
    patternId,
    rawPcmLen,
    sampleRate,
    cents,
    renderMode,
    transpositionSemitones,
    singlePassOpts?.referencePitchHz,
    singlePassOpts?.tGridStart,
    singlePassOpts?.gridDur,
    singlePassOpts?.totalDurationSec,
    regions,
    steps,
    useSinglePass,
    activePCM.length,
  ]);

  const [shiftedResult, setShiftedResult] = useState<{ key: string; pcm: Float32Array } | null>(null);
  const lastRenderedKeyRef = useRef<string | null>(null);
  const inFlightKeyRef = useRef<string | null>(null);
  const latestRef = useRef({ activePCM, baseRawPcm, singlePassOpts });
  useEffect(() => {
    latestRef.current = { activePCM, baseRawPcm, singlePassOpts };
  });

  useEffect(() => subscribeVocalDspBusy((count) => setIsDspBusy(count > 0)), []);

  useEffect(() => {
    const snap = latestRef.current;
    if (listenTarget !== 'troupe' || transpositionSemitones === 0 || !snap.baseRawPcm?.length) {
      return;
    }
    if (!useSinglePass && peekCachedTroupePCM(snap.baseRawPcm, sampleRate, transpositionSemitones)) {
      lastRenderedKeyRef.current = renderKey;
      return;
    }
    if (lastRenderedKeyRef.current === renderKey || inFlightKeyRef.current === renderKey) {
      return;
    }

    let cancelled = false;
    inFlightKeyRef.current = renderKey;

    const opts = snap.singlePassOpts;
    const req =
      useSinglePass && opts?.rawPCM
        ? {
            mode: 'melodyne_and_shift' as const,
            pcm: opts.rawPCM,
            sampleRate,
            totalDurationSec: opts.totalDurationSec,
            rawPitchCurve: opts.rawPitchCurve,
            allSteps: opts.allSteps,
            regions: opts.regions,
            tGridStart: opts.tGridStart,
            gridDur: opts.gridDur,
            shiftSemitones: transpositionSemitones,
            vocalTuningCents: cents,
            voiceTuningRenderMode: renderMode,
            referencePitchHz: opts.referencePitchHz,
          }
        : {
            mode: 'formant_shift' as const,
            pcm: snap.baseRawPcm,
            sampleRate,
            shiftSemitones: transpositionSemitones,
            voiceTuningRenderMode: renderMode,
          };

    renderVoiceDspInWorker(req, { dedupeKey: `troupe_preview_${patternId}` })
      .then((res) => {
        if (cancelled) return;
        lastRenderedKeyRef.current = renderKey;
        if (inFlightKeyRef.current === renderKey) {
          inFlightKeyRef.current = null;
        }
        if (!useSinglePass) {
          storeCachedTroupePCM(snap.baseRawPcm, sampleRate, transpositionSemitones, res.processedPCM);
        }
        setShiftedResult({ key: renderKey, pcm: res.processedPCM });
      })
      .catch((err) => {
        if (inFlightKeyRef.current === renderKey) {
          inFlightKeyRef.current = null;
        }
        if (!isVocalDspCancelled(err)) {
          console.warn('[useAsyncTroupePlaybackPcm] Worker error:', err);
        }
      });

    return () => {
      cancelled = true;
      if (inFlightKeyRef.current === renderKey) {
        inFlightKeyRef.current = null;
      }
    };
  }, [renderKey, patternId, sampleRate, listenTarget, transpositionSemitones, useSinglePass, cents, renderMode]);

  const matchedShifted = shiftedResult?.key === renderKey ? shiftedResult.pcm : null;
  const playbackPCM =
    listenTarget === 'troupe' && transpositionSemitones !== 0
      ? (matchedShifted ??
          (!useSinglePass ? peekCachedTroupePCM(baseRawPcm, sampleRate, transpositionSemitones) : null) ??
          baseRawPcm)
      : activePCM;

  return { playbackPCM, isDspBusy };
}
