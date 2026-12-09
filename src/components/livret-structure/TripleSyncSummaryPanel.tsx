/**
 * TripleSyncSummaryPanel.tsx
 * Panneau récapitulatif gravé Cordel « Bilan Triple Sync » au Livret 1 :
 * état réel et envoi sortant 1-clic vers Organizador (/documents), Banque Vocale Cloud (/toada_packs)
 * et Sequenciador (/presets), plus bouton maître « Publier vers les 3 cibles » (< 175 L utiles).
 */
import React, { useMemo } from 'react';
import { CloudUpload, Drum, FileText, Loader2 } from 'lucide-react';
import { OutboundArrowIcon, OutboundSendIcon } from '../icons/CordelActionIcons';
import { useToadaProject } from '../../context/ToadaProjectContext';
import { useOrganizadorAuth } from '../../hooks/useOrganizadorAuth';
import { useLanguage } from '../../i18n/LanguageContext';
import { computeTripleSyncStatus } from '../../utils/tripleSyncStatusHelper';
import { useTripleSyncRunner, type SyncStepStatus } from '../../hooks/useTripleSyncRunner';
import { SamambaiaRepertoireTargetModal } from '../modals/SamambaiaRepertoireTargetModal';
import { TripleSyncTargetBadge } from './TripleSyncTargetBadge';

function CardErrorBanner({
  status,
  message,
  fallback,
}: {
  status: SyncStepStatus;
  message?: string;
  fallback: string;
}) {
  if (status !== 'error') return null;
  const text = (message || fallback).trim();
  return (
    <p
      role="alert"
      title={text}
      className="m-0 mt-1 px-2 py-1 rounded border border-red-500/45 bg-red-600/10 text-[10px] leading-snug text-red-700 dark:text-red-300 break-words line-clamp-2"
    >
      {text}
    </p>
  );
}

export const TripleSyncSummaryPanel: React.FC = () => {
  const { project, loadProject } = useToadaProject();
  const { groupId } = useOrganizadorAuth();
  const { t, language } = useLanguage();

  const status = useMemo(() => computeTripleSyncStatus(project, language), [project, language]);
  const runner = useTripleSyncRunner({ project, groupId, loadProject });
  const anyBusy = runner.isRunningAll || runner.runState.organizador === 'running' || runner.runState.vocalPack === 'running' || runner.runState.sequenciador === 'running';

  return (
    <section className="cordel-card p-3 rounded flex flex-col gap-3 text-xs font-mono">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--cordel-border-sub)]">
        <div className="flex flex-col gap-0.5">
          <h3 className="font-black uppercase tracking-wider text-theme-ink m-0 text-xs">
            {t('tripleSyncTitle')}
          </h3>
          <span className="text-[10.5px] text-[var(--cordel-secondary-text)] inline-flex items-center gap-1">
            <OutboundArrowIcon className="w-3 h-3 shrink-0 text-emerald-700 dark:text-emerald-400" />
            <span>{t('tripleSyncOutboundHint')}</span>
          </span>
          {runner.progressMsg && (
            <span className="text-[10.5px] text-theme-accent font-bold">{runner.progressMsg}</span>
          )}
        </div>

        <button
          type="button"
          disabled={anyBusy}
          onClick={runner.syncAllThreeTargets}
          className="px-3 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white font-black inline-flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-55"
        >
          {runner.isRunningAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <OutboundSendIcon className="w-3.5 h-3.5 shrink-0" />}
          <span>{runner.isRunningAll ? t('tripleSyncMasterRunning') : t('tripleSyncMasterBtn')}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="p-2.5 rounded border border-[var(--cordel-border-sub)] bg-[var(--cordel-subcard-bg)] flex flex-col justify-between gap-2">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-theme-ink inline-flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[#9a3412] dark:text-amber-300 shrink-0" />
                <span>{t('tripleSyncOrgTitle')}</span>
              </span>
              <TripleSyncTargetBadge
                state={status.organizador.state}
                stepStatus={runner.runState.organizador}
                badge={status.organizador.badge}
                errorMessage={runner.stepErrors.organizador}
                t={t}
              />
            </div>
            <span className="text-[10.5px] text-[var(--cordel-secondary-text)]">
              {status.organizador.documentId
                ? t('tripleSyncOrgLinkedBadge', { id: status.organizador.documentId.slice(0, 12) })
                : t('tripleSyncOrgUnlinkedBadge')}
            </span>
            <span className="text-[10.5px] opacity-85">
              {t('tripleSyncOrgScoreHint', {
                v: status.organizador.grammarVersion,
                bpm: status.organizador.officialBpm,
                key: status.organizador.troupeKey,
              })}
            </span>
            <CardErrorBanner
              status={runner.runState.organizador}
              message={runner.stepErrors.organizador}
              fallback={t('tripleSyncTipErrorGeneric')}
            />
          </div>
          <button
            type="button"
            disabled={anyBusy || !status.organizador.canSync}
            onClick={runner.syncOrganizador}
            className="w-full py-1.5 px-2.5 rounded cordel-btn-primary font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            {runner.runState.organizador === 'running' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <OutboundSendIcon className="w-3.5 h-3.5 shrink-0" />}
            <span>{t('tripleSyncOrgActionBtn')}</span>
          </button>
        </div>

        <div className="p-2.5 rounded border border-[var(--cordel-border-sub)] bg-[var(--cordel-subcard-bg)] flex flex-col justify-between gap-2">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-theme-ink inline-flex items-center gap-1.5">
                <CloudUpload className="w-3.5 h-3.5 text-[#0f766e] dark:text-teal-300 shrink-0" />
                <span>{t('tripleSyncPackTitle')}</span>
              </span>
              <TripleSyncTargetBadge
                state={status.vocalPack.state}
                stepStatus={runner.runState.vocalPack}
                badge={status.vocalPack.badge}
                errorMessage={runner.stepErrors.vocalPack}
                t={t}
              />
            </div>
            <span className="text-[10.5px] text-[var(--cordel-secondary-text)] truncate">
              {status.vocalPack.packId}
            </span>
            <span className="text-[10.5px] opacity-85">
              {t('tripleSyncPackCounts', {
                audio: status.vocalPack.readyAudioCount,
                notes: status.vocalPack.notesReadyCount,
                anchors: status.vocalPack.anchorsReadyCount,
                total: status.vocalPack.totalActivePatterns,
              })}
            </span>
            <CardErrorBanner
              status={runner.runState.vocalPack}
              message={runner.stepErrors.vocalPack}
              fallback={t('tripleSyncTipErrorGeneric')}
            />
          </div>
          <button
            type="button"
            disabled={anyBusy || !status.vocalPack.canPublish}
            onClick={runner.publishVocalPack}
            className="w-full py-1.5 px-2.5 rounded bg-[#0f766e] hover:opacity-90 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            {runner.runState.vocalPack === 'running' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <OutboundSendIcon className="w-3.5 h-3.5 shrink-0" />}
            <span>{t('tripleSyncPackActionBtn')}</span>
          </button>
        </div>

        <div className="p-2.5 rounded border border-[var(--cordel-border-sub)] bg-[var(--cordel-subcard-bg)] flex flex-col justify-between gap-2">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-theme-ink inline-flex items-center gap-1.5">
                <Drum className="w-3.5 h-3.5 text-theme-accent shrink-0" />
                <span>{t('tripleSyncSeqTitle')}</span>
              </span>
              <TripleSyncTargetBadge
                state={status.sequenciador.state}
                stepStatus={runner.runState.sequenciador}
                badge={status.sequenciador.badge}
                errorMessage={runner.stepErrors.sequenciador}
                t={t}
              />
            </div>
            <span className="text-[10.5px] text-[var(--cordel-secondary-text)]">
              {status.sequenciador.isLinked
                ? t('tripleSyncSeqLinkedBadge')
                : t('tripleSyncSeqSelectBadge')}
            </span>
            <span className="text-[10.5px] opacity-85">
              {t('tripleSyncSeqReadyCounts', {
                ready: status.sequenciador.readyPatternsCount,
                total: status.sequenciador.totalActivePatterns,
              })}
            </span>
            <CardErrorBanner
              status={runner.runState.sequenciador}
              message={runner.stepErrors.sequenciador}
              fallback={t('tripleSyncTipErrorGeneric')}
            />
          </div>
          <button
            type="button"
            disabled={anyBusy || status.sequenciador.totalActivePatterns === 0}
            onClick={() => runner.setIsSeqModalOpen(true)}
            className="w-full py-1.5 px-2.5 rounded bg-amber-600 hover:bg-amber-500 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            {runner.runState.sequenciador === 'running' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <OutboundSendIcon className="w-3.5 h-3.5 shrink-0" />}
            <span>{t('tripleSyncSeqActionBtn')}</span>
          </button>
        </div>
      </div>

      <SamambaiaRepertoireTargetModal isOpen={runner.isSeqModalOpen} onClose={() => runner.setIsSeqModalOpen(false)} />
    </section>
  );
};
