/**
 * NoteSeekerArbiterDrawer.tsx
 * Tiroir inline « Cherche-Notes Arbitre » monté au Livret 4 pour garder les briques et la courbe verte
 * visibles pendant l'écoute ralentie WSOLA, le doublage micro et l'arbitrage pas-à-pas (< 170 L utiles).
 */
import React, { useState } from 'react';
import { Compass, Headphones, Mic, Play, Square, Volume2, X } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { SLOW_REFERENCE_SPEEDS } from '../../audio/slowReferenceStretchPlayer';
import { formatPaperNoteCode, formatSolfegeNoteWithOctave } from '../../audio/forcedMelodyAligner';
import { sharedTonicDrone } from '../../audio/tonicDroneSynth';
import { UnifiedPitchDialCanvas } from '../common/UnifiedPitchDialCanvas';
import { MicLevelMeter } from '../common/MicLevelMeter';
import { DictationNoteRibbon } from './DictationNoteRibbon';
import { useMestreDictationController } from './useMestreDictationController';
import type { useNoteSeekerArbiter } from './useNoteSeekerArbiter';

export interface NoteSeekerArbiterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  arbiter: ReturnType<typeof useNoteSeekerArbiter>;
}

export const NoteSeekerArbiterDrawer: React.FC<NoteSeekerArbiterDrawerProps> = ({
  isOpen, onClose, arbiter,
}) => {
  const { t, language } = useLanguage();
  const [activeTab, setActiveTab] = useState<'slow_dub' | 'step_by_step'>('slow_dub');
  const dictCtrl = useMestreDictationController(isOpen && activeTab === 'step_by_step', onClose);

  if (!isOpen) return null;

  return (
    <div className="cordel-card p-3 rounded border-2 border-[#9a3412]/70 flex flex-col gap-2.5 text-xs font-mono shadow-md">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[var(--cordel-border-sub)]">
        <div className="flex flex-wrap items-center gap-2">
          <Compass className="w-4 h-4 text-[#9a3412] dark:text-amber-300 shrink-0" />
          <span className="font-black uppercase text-theme-ink">{t('arbiterDrawerTitle')}</span>
          <div className="inline-flex rounded border border-[var(--cordel-border-sub)] overflow-hidden">
            <button type="button" onClick={() => setActiveTab('slow_dub')} className={`px-2 py-0.5 text-[11px] font-bold cursor-pointer ${activeTab === 'slow_dub' ? 'bg-[#9a3412] text-[#f4ecd8]' : 'cordel-card-sm opacity-75'}`}>
              {t('arbiterTabSlowDub')}
            </button>
            <button type="button" onClick={() => { arbiter.stopAll(); setActiveTab('step_by_step'); }} className={`px-2 py-0.5 text-[11px] font-bold cursor-pointer ${activeTab === 'step_by_step' ? 'bg-[#9a3412] text-[#f4ecd8]' : 'cordel-card-sm opacity-75'}`}>
              {t('arbiterTabStepByStep')}
            </button>
          </div>
        </div>
        <button type="button" onClick={() => { arbiter.stopAll(); onClose(); }} className="p-1 rounded cordel-btn cursor-pointer" title={t('dialogCancel')}>
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {activeTab === 'slow_dub' ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <span className="font-bold opacity-80">{t('arbiterSpeedLabel')}</span>
              <div className="inline-flex rounded border border-[var(--cordel-border-sub)] overflow-hidden">
                {SLOW_REFERENCE_SPEEDS.map((sp) => (
                  <button key={sp} type="button" onClick={() => arbiter.setSpeedRatio(sp)} className={`px-2 py-0.5 text-[11px] font-bold border-r last:border-r-0 border-[var(--cordel-border-sub)] cursor-pointer ${arbiter.speedRatio === sp ? 'bg-theme-wood text-[#f4ecd8]' : 'hover:bg-white/10'}`}>
                    {Math.round(sp * 100)}%
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1">
              <span className="font-bold opacity-80">{t('arbiterScopeLabel')}</span>
              <div className="inline-flex rounded border border-[var(--cordel-border-sub)] overflow-hidden">
                <button type="button" disabled={arbiter.uncertainCount === 0} onClick={() => arbiter.setScopeMode('uncertain')} className={`px-2 py-0.5 text-[11px] font-bold border-r border-[var(--cordel-border-sub)] cursor-pointer disabled:opacity-40 ${arbiter.scopeMode === 'uncertain' ? 'bg-theme-wood text-[#f4ecd8]' : ''}`}>
                  {t('arbiterScopeUncertain')} ({arbiter.uncertainCount})
                </button>
                <button type="button" onClick={() => arbiter.setScopeMode('whole')} className={`px-2 py-0.5 text-[11px] font-bold cursor-pointer ${arbiter.scopeMode === 'whole' ? 'bg-theme-wood text-[#f4ecd8]' : ''}`}>
                  {t('arbiterScopeWhole')}
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <span className="font-bold opacity-80">{t('arbiterFilterLabel')}</span>
              <div className="inline-flex rounded border border-[var(--cordel-border-sub)] overflow-hidden">
                <button type="button" disabled={arbiter.uncertainCount === 0} onClick={() => arbiter.setFilterMode('uncertain_only')} className={`px-2 py-0.5 text-[11px] font-bold border-r border-[var(--cordel-border-sub)] cursor-pointer disabled:opacity-40 ${arbiter.filterMode === 'uncertain_only' ? 'bg-emerald-700 text-white' : ''}`}>
                  {t('arbiterFilterUncertainOnly')}
                </button>
                <button type="button" onClick={() => arbiter.setFilterMode('all_in_range')} className={`px-2 py-0.5 text-[11px] font-bold cursor-pointer ${arbiter.filterMode === 'all_in_range' ? 'bg-emerald-700 text-white' : ''}`}>
                  {t('arbiterFilterAllInRange')}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded border border-[var(--cordel-border-sub)] overflow-hidden">
                <button type="button" onClick={() => arbiter.setGuideMode('voice_headphones')} className={`px-2 py-0.5 text-[11px] font-bold inline-flex items-center gap-1 border-r border-[var(--cordel-border-sub)] cursor-pointer ${arbiter.guideMode === 'voice_headphones' ? 'bg-theme-wood text-[#f4ecd8]' : ''}`}>
                  <Headphones className="w-3 h-3" /><span>{t('arbiterGuideVoiceHeadphones')}</span>
                </button>
                <button type="button" onClick={() => arbiter.setGuideMode('click_drone_only')} className={`px-2 py-0.5 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${arbiter.guideMode === 'click_drone_only' ? 'bg-theme-wood text-[#f4ecd8]' : ''}`}>
                  <Volume2 className="w-3 h-3" /><span>{t('arbiterGuideClickDroneOnly')}</span>
                </button>
              </div>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={arbiter.clickEnabled} onChange={(e) => arbiter.setClickEnabled(e.target.checked)} className="accent-[#0f766e]" />
                <span>{t('arbiterClickToggle')}</span>
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={arbiter.droneEnabled} onChange={(e) => arbiter.setDroneEnabled(e.target.checked)} className="accent-[#0f766e]" />
                <span>{t('arbiterDroneToggle')}</span>
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer font-bold">
                <input type="checkbox" checked={arbiter.alignOctaveToOriginal} onChange={(e) => arbiter.setAlignOctaveToOriginal(e.target.checked)} className="accent-[#9a3412]" />
                <span>{t('arbiterAlignOctaveLabel')}</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={() => void arbiter.toggleSlowListen()} className={`px-2.5 py-1 rounded font-bold inline-flex items-center gap-1 cursor-pointer border ${arbiter.isSlowListening ? 'bg-red-800 text-[#f4ecd8] border-red-700' : 'cordel-btn'}`}>
                {arbiter.isSlowListening ? <Square className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                <span>{arbiter.isSlowListening ? t('arbiterStopSlowBtn') : `${t('arbiterListenSlowBtn')} (${Math.round(arbiter.speedRatio * 100)}%)`}</span>
              </button>
              <button type="button" onClick={() => void arbiter.toggleSlowDubbing()} className={`px-3 py-1 rounded font-bold inline-flex items-center gap-1 cursor-pointer border ${arbiter.isDubRecording ? 'bg-red-700 text-white border-red-500 animate-pulse' : 'cordel-btn-primary'}`}>
                <Mic className="w-3.5 h-3.5" />
                <span>{arbiter.isDubRecording ? t('arbiterFinishDubBtn') : t('arbiterRecordDubBtn')}</span>
              </button>
            </div>
          </div>

          {arbiter.uncertainCount === 0 && arbiter.lastOutcomes.length === 0 && (
            <span className="text-[11px] opacity-75">{t('arbiterNoUncertainNoteHint')}</span>
          )}
          {arbiter.lastOutcomes.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--cordel-border-sub)]">
              {arbiter.lastOutcomes.map((o) => (
                <span key={o.rootStepIndex} className="px-2 py-0.5 rounded bg-emerald-700/15 border border-emerald-500/40 text-emerald-900 dark:text-emerald-200 font-bold text-[11px]">
                  {o.syllable || '#'}: {o.arbitratedNote} ({formatSolfegeNoteWithOctave(o.arbitratedMidi, language)})
                </span>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded border border-[var(--cordel-border-sub)] overflow-hidden">
              <button type="button" onClick={() => dictCtrl.setKeyView('sung')} className={`px-2 py-0.5 text-[11px] font-bold cursor-pointer ${dictCtrl.keyView === 'sung' ? 'cordel-btn-primary' : 'cordel-btn opacity-75'}`}>{t('dialViewSungKey')} ({dictCtrl.dual.sungSolfegeRoot})</button>
              <button type="button" onClick={() => dictCtrl.setKeyView('troupe')} className={`px-2 py-0.5 text-[11px] font-bold cursor-pointer ${dictCtrl.keyView === 'troupe' ? 'cordel-btn-primary' : 'cordel-btn opacity-75'}`}>{t('dialViewTroupeKey')} ({dictCtrl.dual.troupeSolfegeRoot})</button>
            </div>
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => { if (dictCtrl.isDroneOn) { sharedTonicDrone.stopImmediate(); dictCtrl.setIsDroneOn(false); } else { void sharedTonicDrone.start(dictCtrl.activeTonic, dictCtrl.refHz); dictCtrl.setIsDroneOn(true); } }} className={`px-2 py-0.5 rounded text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer border ${dictCtrl.isDroneOn ? 'bg-emerald-700 text-white border-emerald-500' : 'cordel-btn'}`}>
                <Volume2 className="w-3 h-3" /><span>{dictCtrl.isDroneOn ? `${t('dialDroneActive')} (${dictCtrl.activeTonic})` : `${t('dialDroneBtn')} (${dictCtrl.activeTonic})`}</span>
              </button>
              <button type="button" onClick={dictCtrl.toggleMic} className={`px-2.5 py-0.5 rounded text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer border ${dictCtrl.isMicOn ? 'bg-[#c25e38] text-white border-[#c25e38]' : 'cordel-btn-primary'}`}>
                <Mic className="w-3 h-3" /><span>{dictCtrl.isMicOn ? t('dialMicStopBtn') : t('dialMicStartBtn')}</span>
              </button>
            </div>
          </div>
          <MicLevelMeter levelRef={dictCtrl.micLevelRef} active={dictCtrl.isMicOn} />
          <UnifiedPitchDialCanvas liveStateRef={dictCtrl.liveDialRef} heightPx={160} onCenterTap={() => void dictCtrl.playNoteWithFreeze(dictCtrl.curMidi)} centerTapTitle={t('dialListenNoteTitle')} />
          <DictationNoteRibbon
            notes={dictCtrl.notes} viewOffsetSt={dictCtrl.viewOffset} currentCandidateMidi={dictCtrl.curMidi}
            onAddCurrentNote={() => dictCtrl.setNotes((prev) => [...prev, dictCtrl.curMidi])}
            onPlayNote={(m) => void dictCtrl.playNoteWithFreeze(m, 480)}
            onRemoveAt={(idx) => dictCtrl.setNotes((prev) => prev.filter((_, i) => i !== idx))}
            onPlaySequence={dictCtrl.handlePlaySequence}
            onCopyPaperLine={() => { const line = dictCtrl.notes.map((m) => formatPaperNoteCode(m + dictCtrl.viewOffset)).join('  '); void navigator.clipboard?.writeText(line); window.dispatchEvent(new CustomEvent('app-toast', { detail: { type: 'success', message: `${t('dialCopiedToast')} : ${line}` } })); }}
            onClear={() => dictCtrl.setNotes([])}
            onAttachToPattern={dictCtrl.handleAttach}
          />
        </div>
      )}
    </div>
  );
};
