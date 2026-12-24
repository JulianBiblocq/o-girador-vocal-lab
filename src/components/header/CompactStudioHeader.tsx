/**
 * CompactStudioHeader.tsx
 * En-tête compact 1 ligne Studio (3 poinçons + Sync) et En-tête Dédié Élève épuré (< 125 lignes).
 */
import React, { useState } from 'react';
import { Sun, Moon, Headphones, ArrowLeft, BookOpen, ExternalLink } from 'lucide-react';
import { useToadaProject } from '../../context/ToadaProjectContext';
import { useOrganizadorAuth } from '../../hooks/useOrganizadorAuth';
import { useOrganizadorDeepLink } from '../../hooks/useOrganizadorDeepLink';
import { useVocalTransportStore } from '../../stores/useVocalTransportStore';
import { canAccessVocalStudio } from '../../utils/vocalPermissions';
import { useLanguage } from '../../i18n/LanguageContext';
import { launchCrossAppWithSso, launchEcosystemAppWithSso } from '../../services/crossAppSsoService';
import { getEcosystemAppUrl } from '../../utils/ecosystemUrls';
import { getSequenciadorMasterPresetId, getSequenciadorPresetUrl } from '../../utils/sequenciadorMasterLock';
import { BrandHeaderLogo } from './BrandHeaderLogo';
import { ToadaLibraryDropdown } from './ToadaLibraryDropdown';
import { HeaderUndoRedoButtons } from './HeaderUndoRedoButtons';
import { BpmStampPopover } from './BpmStampPopover';
import { TonalityStampPopover } from './TonalityStampPopover';
import { HardwareStampPopover } from './HardwareStampPopover';
import { PuxadorProfileStampPopover } from './PuxadorProfileStampPopover';
import { SyncAndExportDropdown } from './SyncAndExportDropdown';
import { UserAvatarMenu } from './UserAvatarMenu';
import { PwaInstallButton } from './PwaInstallButton';
import { OrganizadorToadaModal } from '../modals/OrganizadorToadaModal';
import { ToadaLexiconModal } from '../lexicon/ToadaLexiconModal';
import { GuideCompassButton } from '../guide/GuideCompassButton';

interface Props {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  isInstalled: boolean;
  onTriggerInstall: () => void;
}

export const CompactStudioHeader: React.FC<Props> = ({
  theme, onToggleTheme, isInstalled, onTriggerInstall,
}) => {
  const { project, loadProject } = useToadaProject();
  const { currentUser, groupId, isLoading, loginWithGoogle } = useOrganizadorAuth();
  const viewRoleMode = useVocalTransportStore((s) => s.viewRoleMode);
  const userPermissions = useVocalTransportStore((s) => s.userPermissions);
  const canAccessStudio = canAccessVocalStudio(userPermissions);
  const activeLivret = useVocalTransportStore((s) => s.activeLivret);
  const setActiveLivret = useVocalTransportStore((s) => s.setActiveLivret);
  const setViewRoleMode = useVocalTransportStore((s) => s.setViewRoleMode);
  const { locale, setLocale, t } = useLanguage();
  const [isOrganizadorOpen, setIsOrganizadorOpen] = useState(false);
  const [isLexiconOpen, setIsLexiconOpen] = useState(false);

  useOrganizadorDeepLink(groupId, isLoading);
  const isEleve = viewRoleMode === 'eleve';
  const lexCount = project.toadaMeta?.notesLexique?.length || 0;
  const linkedPresetId = getSequenciadorMasterPresetId(project);
  const reopenSeqUrl = linkedPresetId ? getSequenciadorPresetUrl(linkedPresetId, project.toadaMeta?.groupId || groupId) : null;

  return (
    <header className="relative z-40 w-full cordel-card px-2.5 xl:px-2.5 py-1.5 flex flex-wrap xl:flex-nowrap items-center justify-between gap-1.5 xl:gap-1">
      <div className="flex items-center gap-1 flex-wrap xl:flex-nowrap min-w-0 shrink">
        <BrandHeaderLogo />
        <a
          href={getEcosystemAppUrl('organizador')}
          target="_blank"
          rel="noopener noreferrer"
          title={t('navReturnOrganizadorTitle')}
          onClick={(e) => {
            e.preventDefault();
            void launchEcosystemAppWithSso('organizador', '', { appLabel: 'Organizador' });
          }}
          className="h-8 px-1.5 2xl:px-2 cordel-card-sm text-[11px] font-mono font-bold inline-flex items-center whitespace-nowrap text-theme-ink hover:border-amber-500/60 transition-colors shrink-0 no-underline"
        >
          {t('navReturnOrganizadorBtn')}
        </a>
        {!isEleve && reopenSeqUrl && (
          <a
            href={reopenSeqUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={t('navReopenSequenciadorTitle')}
            onClick={(e) => {
              e.preventDefault();
              void launchCrossAppWithSso(reopenSeqUrl, { appLabel: 'Sequenciador', appKey: 'sequenciador' });
            }}
            className="h-8 px-2 cordel-card-sm text-[11px] font-mono font-bold inline-flex items-center gap-1 whitespace-nowrap text-theme-accent hover:border-amber-500/60 transition-colors shrink-0 no-underline"
          >
            <ExternalLink className="w-3 h-3 shrink-0" />
            <span>{t('navReopenSequenciadorBtn')}</span>
          </a>
        )}
        <ToadaLibraryDropdown onOpenOrganizador={() => setIsOrganizadorOpen(true)} groupName={groupId || undefined} />
      </div>

      {!isEleve && (
        <div className="flex items-center gap-1 flex-wrap xl:flex-nowrap min-w-0 shrink-0">
          <HeaderUndoRedoButtons />
          <BpmStampPopover />
          <TonalityStampPopover />
          <HardwareStampPopover />
          <PuxadorProfileStampPopover />
        </div>
      )}

      <div className="flex items-center gap-1 flex-wrap xl:flex-nowrap min-w-0 max-w-full xl:shrink-0">
        {isEleve ? (
          <>
            {lexCount > 0 && (
              <button type="button" onClick={() => setIsLexiconOpen(true)} title={t('lexiconBtnTitle')} className="h-8 px-2.5 cordel-card-sm text-xs font-mono font-bold inline-flex items-center gap-1.5 cursor-pointer">
                <BookOpen className="w-3.5 h-3.5 text-theme-accent" />
                <span className="hidden sm:inline">{t('lexiconBtnLabel')}</span>
                <span className="px-1 text-[10px] bg-theme-wood text-[var(--cordel-on-primary)] rounded">{lexCount}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveLivret(activeLivret === 'reglages' ? 'treino' : 'reglages')}
              className={`h-8 px-2.5 text-xs font-mono font-bold inline-flex items-center gap-1.5 rounded cursor-pointer transition-colors ${activeLivret === 'reglages' ? 'cordel-btn-primary' : 'cordel-card-sm hover:border-amber-500/60'}`}
            >
              <Headphones className="w-3.5 h-3.5 text-current" />
              <span>{t('btnStudentMicHeadphones')}</span>
            </button>
            {canAccessStudio && (
              <button
                type="button"
                onClick={() => setViewRoleMode('studio')}
                className="h-8 px-2.5 rounded bg-[#9a3412] text-[#f4ecd8] border border-[var(--cordel-border)] text-xs font-mono font-bold inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{t('btnBackToStudio')}</span>
              </button>
            )}
          </>
        ) : (
          <SyncAndExportDropdown project={project} groupId={groupId} isUserLoggedIn={Boolean(currentUser)} onProjectUpdate={loadProject} onOpenLexicon={() => setIsLexiconOpen(true)} />
        )}

        <PwaInstallButton isInstalled={isInstalled} onInstall={onTriggerInstall} />

        <GuideCompassButton />

        <div className="h-8 cordel-card-sm inline-flex items-center p-0.5 text-[11px] font-mono select-none shrink-0">
          <button type="button" onClick={() => setLocale('fr')} className={`h-full px-1.5 font-bold flex items-center justify-center cursor-pointer rounded ${locale === 'fr' ? 'bg-theme-wood text-[var(--cordel-on-primary)]' : 'opacity-65 hover:opacity-100'}`}>FR</button>
          <button type="button" onClick={() => setLocale('br')} className={`h-full px-1.5 font-bold flex items-center justify-center cursor-pointer rounded ${locale === 'br' ? 'bg-theme-wood text-[var(--cordel-on-primary)]' : 'opacity-65 hover:opacity-100'}`}>BR</button>
        </div>

        <button type="button" onClick={onToggleTheme} className="h-8 w-8 cordel-card-sm inline-flex items-center justify-center cursor-pointer shrink-0" title={t('themeToggle')}>
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-theme-accent" /> : <Moon className="w-3.5 h-3.5 text-theme-accent" />}
        </button>

        <UserAvatarMenu isInstalled={isInstalled} onInstall={onTriggerInstall} />
      </div>

      {isOrganizadorOpen && <OrganizadorToadaModal isOpen={isOrganizadorOpen} onClose={() => setIsOrganizadorOpen(false)} groupId={groupId} isUserLoggedIn={Boolean(currentUser)} onLogin={loginWithGoogle} />}
      {isLexiconOpen && <ToadaLexiconModal isOpen={isLexiconOpen} onClose={() => setIsLexiconOpen(false)} />}
    </header>
  );
};
