/**
 * useSlicerSingleController.ts
 * État et actions du mode « Découpe 1 Bloc & Time-Warp » extraits de MasterTakeSlicerModal (< 65 lignes).
 */
import { useState, useEffect, useMemo, useCallback } from 'react';
import type { DecodedAudioResult } from '../../utils/directAudioImporter';
import type { ToadaProject, VocalPatternItem, VocalRole } from '../../types/toadaProject.types';
import { SlicerAudioEngine } from '../../audio/slicerAudioEngine';
import { analyzeBeatPegs, piecewiseTimeWarp } from '../../audio/piecewiseTimeWarper';
import { applySingleSliceExtraction } from './slicerSingleExtractHelper';

export function useSlicerSingleController(params: {
  project?: ToadaProject;
  audio: DecodedAudioResult | null;
  defaultRole: VocalRole;
  engine: SlicerAudioEngine;
  addPattern: (role: VocalRole, name?: string) => string;
  updatePattern: (id: string, partial: Partial<VocalPatternItem>) => void;
}) {
  const { project, audio, defaultRole, engine, addPattern, updatePattern } = params;
  const [trimIn, setTrimIn] = useState(0);
  const [trimOut, setTrimOut] = useState(8);
  const [beatPegs, setBeatPegs] = useState<number[]>([]);
  const [warpPct, setWarpPct] = useState(0);
  const [customBpm, setCustomBpm] = useState<number | undefined>(undefined);
  const [role, setRole] = useState<VocalRole>(defaultRole);
  const [patternName, setPatternName] = useState('Puxador 1');
  const [targetPatternId, setTargetPatternId] = useState<string>('new');
  const [measures, setMeasures] = useState<1 | 2 | 3 | 4>(2);
  const [hasAnacrusis, setHasAnacrusis] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [witnessClick, setWitnessClick] = useState(true);
  const [isExtracting, setIsExtracting] = useState(false);
  const [lastExtracted, setLastExtracted] = useState<string | null>(null);

  const { phraseBpm, targetPegs } = useMemo(() => analyzeBeatPegs(beatPegs, customBpm), [beatPegs, customBpm]);

  useEffect(() => {
    if (!isPlaying) return;
    let id = requestAnimationFrame(function tick() {
      if (engine.getIsPlaying()) id = requestAnimationFrame(tick);
      else setIsPlaying(false);
    });
    return () => cancelAnimationFrame(id);
  }, [isPlaying, engine]);

  const resetForLoadedAudio = useCallback((aud: DecodedAudioResult, nextRole: VocalRole) => {
    setRole(nextRole);
    setTrimIn(0);
    setTrimOut(Math.min(aud.durationSec, 8));
    setBeatPegs([]);
  }, []);

  const handleSinglePlay = useCallback(async () => {
    if (!audio) return;
    if (isPlaying) { engine.stop(); setIsPlaying(false); return; }
    setIsPlaying(true);
    const slice = piecewiseTimeWarp(audio.pcm, audio.sampleRate, trimIn, trimOut, beatPegs, warpPct, phraseBpm);
    await engine.play({ pcm: slice, sampleRate: audio.sampleRate, loop, witnessClick, targetPegsRelativeSec: targetPegs.map((p) => p - trimIn), onEnded: () => setIsPlaying(false) });
  }, [audio, isPlaying, engine, trimIn, trimOut, beatPegs, warpPct, phraseBpm, loop, witnessClick, targetPegs]);

  const handleSingleExtract = useCallback(async () => {
    if (!audio || isExtracting || beatPegs.length < 2) return;
    setIsExtracting(true);
    try { setLastExtracted(await applySingleSliceExtraction({ project, audio, trimIn, trimOut, beatPegs, warpPct, phraseBpm, role, patternName, targetPatternId, measures, hasAnacrusis, addPattern, updatePattern })); }
    finally { setIsExtracting(false); }
  }, [project, audio, isExtracting, beatPegs, trimIn, trimOut, warpPct, phraseBpm, role, patternName, targetPatternId, measures, hasAnacrusis, addPattern, updatePattern]);

  return {
    trimIn, setTrimIn, trimOut, setTrimOut, beatPegs, setBeatPegs, warpPct, setWarpPct,
    setCustomBpm, role, setRole, patternName, setPatternName, targetPatternId, setTargetPatternId,
    measures, setMeasures, hasAnacrusis, setHasAnacrusis, isPlaying, setIsPlaying, loop, setLoop,
    witnessClick, setWitnessClick, isExtracting, lastExtracted, phraseBpm, targetPegs,
    resetForLoadedAudio, handleSinglePlay, handleSingleExtract,
  };
}
