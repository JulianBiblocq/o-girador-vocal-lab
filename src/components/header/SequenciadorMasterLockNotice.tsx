/**
 * SequenciadorMasterLockNotice.tsx
 * Encadré informatif Cordel affiché lorsqu'une Toada est pilotée par un morceau maître Sequenciador (Option C1).
 */
import React from 'react';
import { Lock, ExternalLink } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { launchCrossAppWithSso } from '../../services/crossAppSsoService';
import { getSequenciadorPresetUrl } from '../../utils/sequenciadorMasterLock';

interface SequenciadorMasterLockNoticeProps {
  presetId: string | null;
  message: string;
}

export const SequenciadorMasterLockNotice: React.FC<SequenciadorMasterLockNoticeProps> = ({
  presetId,
  message,
}) => {
  const { t } = useLanguage();

  return (
    <div className="p-2 rounded border border-amber-500/50 bg-amber-500/10 text-[11px] font-mono flex flex-col gap-1.5 text-theme-ink">
      <div className="flex items-center gap-1.5 font-bold text-[#9a3412] dark:text-amber-300">
        <Lock className="w-3.5 h-3.5 shrink-0" />
        <span>{t('sequenciadorMasterLockBadge')}</span>
      </div>
      <p className="leading-snug opacity-85 m-0">{message}</p>
      {presetId && (
        <a
          href={getSequenciadorPresetUrl(presetId)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            e.preventDefault();
            void launchCrossAppWithSso(getSequenciadorPresetUrl(presetId), {
              appLabel: 'Sequenciador',
              appKey: 'sequenciador',
            });
          }}
          className="inline-flex items-center gap-1 font-bold text-theme-accent hover:underline w-fit"
        >
          <span>{t('sequenciadorOpenPresetBtn')}</span>
          <ExternalLink className="w-3 h-3 shrink-0" />
        </a>
      )}
    </div>
  );
};
