/**
 * BeatRhythmPresetBar.tsx
 * Afficheur de Cellule Rythmique Clair par Temps (Docked Footer) avec ré-analyse 100 % Worker v3.0
 * transmettant PCM, `beatDurationSec`, `vocalBounds`, `referenceMidiNotes` et `(grooveOffsetSec, alphaRubato)` (< 120 lignes).
 */
import React, { useState, useCallback } from 'react';
import type { VocalStepData, PitchCurvePoint } from '../../types/vocalPack.types';
import type { ScaleType } from '../../audio/scaleQuantizer';
import type { EffectiveVocalBounds } from '../../utils/ambitusStorage';
import { reanalyzeSyllablesInWorker, isVocalDspCancelled } from '../../workers/vocalDspWorkerClient';
import { sanitizeVocalStepsInvariants } from '../../utils/vocalStepInvariants';
import { useLanguage } from '../../i18n/LanguageContext';
import {
  applyBeatRhythmPreset, toggleBeatSubdivision, analyzeBeatRhythmCell, type SubdivVisualState,
} from './beatRhythmHelpers';
import { BeatRhythmPopover } from './BeatRhythmPopover';

interface BeatRhythmPresetBarProps {
  allSteps: VocalStepData[]; gridWidth: number; resPerBeat?: number; readOnly?: boolean;
  pitchCurve?: PitchCurvePoint[]; rawPCM?: Float32Array; sampleRate?: number;
  gridStartSec?: number; stepDurationSec?: number; beatDurationSec?: number; t1OffsetSec?: number;
  vocalBounds?: Partial<EffectiveVocalBounds>; referenceMidiNotes?: number[] | null;
  grooveOffsetSec?: number; alphaRubato?: number; referencePitchHz?: number; vocalTuningCents?: number; patternId?: string;
  tonic?: string; scaleType?: ScaleType; allowedPitchClasses?: Set<number> | null;
  onUpdateSteps: (newSteps: VocalStepData[], commit?: boolean) => void;
}

function padClassName(state: SubdivVisualState): string {
  if (state === 'attack') return 'bg-[#9a3412] border-[#9a3412] dark:border-amber-400/80 hover:brightness-115';
  if (state === 'tie') return 'bg-amber-500/15 border-amber-700/40 dark:border-amber-400/40 hover:bg-amber-500/30';
  return 'bg-transparent border-[var(--cordel-border-panel)] opacity-55 hover:opacity-100 hover:border-amber-500';
}

export const BeatRhythmPresetBar: React.FC<BeatRhythmPresetBarProps> = ({
  allSteps, gridWidth, resPerBeat = 4, readOnly = false,
  pitchCurve, rawPCM, sampleRate = 48000, gridStartSec = 0, stepDurationSec = 0.17, beatDurationSec, t1OffsetSec,
  vocalBounds, referenceMidiNotes, grooveOffsetSec, alphaRubato, referencePitchHz, vocalTuningCents = 0, patternId,
  tonic = 'C', scaleType = 'chromatic', allowedPitchClasses, onUpdateSteps,
}) => {
  const { t, language } = useLanguage();
  const [openPop, setOpenPop] = useState<{ beatIndex: number; rect: DOMRect } | null>(null);

  const commitWithReanalysis = useCallback((updatedSteps: VocalStepData[]) => {
    const safeSteps = sanitizeVocalStepsInvariants(updatedSteps);
    const effBeatDur = beatDurationSec ?? stepDurationSec * resPerBeat;
    const hasPcm = Boolean(rawPCM && rawPCM.length > 0);
    const hasCurve = Boolean(pitchCurve && pitchCurve.length > 0);
    if (!hasPcm && !hasCurve) {
      onUpdateSteps(safeSteps, true);
      return;
    }
    reanalyzeSyllablesInWorker([{
      id: patternId || 'beat_rhythm_bar',
      steps: safeSteps,
      pitchCurve: pitchCurve || [],
      extractCurveFromPcm: hasPcm && !hasCurve,
      pcm: hasPcm ? rawPCM : null,
      sampleRate,
      gridStartSec,
      stepDurationSec: effBeatDur / resPerBeat,
      beatDurationSec: effBeatDur,
      tonic,
      scaleType,
      allowedPitchClasses: allowedPitchClasses ? Array.from(allowedPitchClasses) : null,
      vocalBounds,
      referenceMidiNotes,
      t1Sec: t1OffsetSec,
      grooveOffsetSec,
      alphaRubato,
      referencePitchHz,
      vocalTuningCents,
    }], { dedupeKey: `beat_rhythm_${patternId || 'active'}` })
      .then((res) => {
        const out = res.items[0];
        onUpdateSteps(sanitizeVocalStepsInvariants(out ? out.steps : safeSteps), true);
      })
      .catch((err) => {
        if (!isVocalDspCancelled(err)) onUpdateSteps(safeSteps, true);
      });
  }, [
    beatDurationSec, stepDurationSec, resPerBeat, rawPCM, pitchCurve, patternId, sampleRate,
    gridStartSec, tonic, scaleType, allowedPitchClasses, vocalBounds, referenceMidiNotes,
    t1OffsetSec, grooveOffsetSec, alphaRubato, referencePitchHz, vocalTuningCents, onUpdateSteps,
  ]);

  const togglePopover = (bIdx: number, btn: HTMLButtonElement) => {
    setOpenPop((prev) => (prev?.beatIndex === bIdx ? null : { beatIndex: bIdx, rect: btn.getBoundingClientRect() }));
  };

  if (readOnly || allSteps.length === 0) return null;
  const totalBeats = Math.floor(allSteps.length / resPerBeat), beatWidth = gridWidth / Math.max(1, totalBeats);
  const activePopCell = openPop ? analyzeBeatRhythmCell(allSteps, openPop.beatIndex, resPerBeat) : null;

  return (
    <div className="flex items-center border-t border-[var(--cordel-border-sub)] bg-[var(--cordel-surface)] select-none" style={{ width: `${64 + gridWidth}px`, height: '34px' }}>
      <div className="pianoroll-sticky-left sticky left-0 z-20 shrink-0 w-[64px] h-full bg-[var(--cordel-panel)] border-r-2 border-[var(--cordel-border-panel)] flex items-center justify-center">
        <span className="text-[7.5px] font-mono font-bold text-[var(--cordel-secondary-text)] tracking-wider uppercase">{language === 'br' ? 'RITMO' : 'RYTHME'}</span>
      </div>
      <div className="flex items-stretch h-full" style={{ width: `${gridWidth}px` }}>
        {Array.from({ length: totalBeats }, (_, bIdx) => {
          const cell = analyzeBeatRhythmCell(allSteps, bIdx, resPerBeat), isOpen = openPop?.beatIndex === bIdx;
          if (cell.isSilent) {
            return (
              <button key={bIdx} type="button" data-rhythm-trigger={bIdx} style={{ width: `${beatWidth}px` }} onClick={(e) => togglePopover(bIdx, e.currentTarget)} className={`group/beat relative h-full px-1 border-r border-[var(--cordel-border-sub)] flex items-center justify-center overflow-hidden cursor-pointer transition-colors ${isOpen ? 'bg-amber-500/15' : 'hover:bg-amber-500/10'}`}>
                <span className={`font-mono text-[11px] tracking-widest text-[var(--cordel-secondary-text)] whitespace-nowrap transition-opacity ${isOpen ? 'opacity-0' : 'opacity-45 group-hover/beat:opacity-0'}`} aria-hidden="true">· · · ·</span>
                <span className={`absolute inset-0 flex items-center justify-center px-1 font-mono text-[9.5px] font-bold text-[#9a3412] dark:text-amber-300 whitespace-nowrap transition-opacity ${isOpen ? 'opacity-100' : 'opacity-0 group-hover/beat:opacity-100'}`}>
                  {beatWidth < 88 ? t('rhythmChooseShortHover') : t('rhythmChooseHover')}
                </span>
              </button>
            );
          }
          const badgeTone = isOpen ? 'bg-[#9a3412] text-[#f4ecd8] ring-1 ring-amber-400' : cell.isTriplet ? 'bg-amber-500/20 text-[#9a3412] dark:text-amber-300 hover:bg-amber-500/30' : 'bg-[var(--cordel-subcard-bg)] text-theme-ink hover:bg-[#9a3412]/15 dark:hover:bg-amber-500/20';
          return (
            <div key={bIdx} style={{ width: `${beatWidth}px` }} className="h-full px-1 py-[2px] border-r border-[var(--cordel-border-sub)] flex flex-col justify-between overflow-hidden">
              <div className="h-[11px] w-full flex items-center gap-[2px]">
                {cell.isTriplet && <span className="text-[7.5px] font-mono font-black text-[#9a3412] dark:text-amber-300 leading-none shrink-0">┌3┐</span>}
                {cell.pads.map((pad, sIdx) => (
                  <button key={sIdx} type="button" title={t('rhythmPadToggleTitle', { beat: bIdx + 1, sub: sIdx + 1 })} onClick={() => commitWithReanalysis(toggleBeatSubdivision(allSteps, bIdx, sIdx, resPerBeat))} className={`flex-1 h-[9px] rounded-[1.5px] border flex items-center justify-center cursor-pointer transition-all ${padClassName(pad)}`}>
                    {pad === 'tie' && <span className="w-3/4 h-[2px] rounded-full bg-[#9a3412] dark:bg-amber-300 pointer-events-none" />}
                  </button>
                ))}
              </div>
              <button type="button" data-rhythm-trigger={bIdx} title={t('rhythmOpenPopoverTitle', { beat: bIdx + 1, label: cell.badgeLabel })} onClick={(e) => togglePopover(bIdx, e.currentTarget)} className={`h-[17px] w-full px-1 rounded-xs font-mono text-[10px] font-black leading-none whitespace-nowrap overflow-hidden flex items-center justify-center gap-0.5 cursor-pointer transition-colors ${badgeTone}`}>
                <span className="whitespace-nowrap">{cell.badgeLabel}</span>
              </button>
            </div>
          );
        })}
      </div>
      {openPop && activePopCell && (
        <BeatRhythmPopover
          beatIndex={openPop.beatIndex} anchorRect={openPop.rect} matchedPresetId={activePopCell.matchedPresetId}
          onSelectPreset={(presetId) => commitWithReanalysis(applyBeatRhythmPreset(allSteps, openPop.beatIndex, presetId, resPerBeat))}
          onClose={() => setOpenPop(null)}
        />
      )}
    </div>
  );
};
