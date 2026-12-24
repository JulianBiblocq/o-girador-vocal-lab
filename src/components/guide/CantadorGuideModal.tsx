/**
 * CantadorGuideModal.tsx
 * Modale interactive Cordel du Guide Cantador : navigation latérale Panorama + Pôles 1 à 5,
 * recherche plein texte instantanée FR/PT-BR, fermeture Escape et médias synchronisés au thème actif.
 */
import React, { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { CANTADOR_GUIDE_POLES, searchCantadorGuideCards } from '../../data/guide';
import { useLanguage } from '../../i18n/LanguageContext';
import { useCantadorGuideStore } from './useCantadorGuideStore';
import { GuideModalHeader, GuideModalSidebar } from './GuideHeaderAndSidebar';
import { GuidePanoramaView } from './GuidePanoramaView';
import { GuideActionCardView } from './GuideActionCardView';

interface Props {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const CantadorGuideModal: React.FC<Props> = ({ theme, onToggleTheme }) => {
  const { locale, setLocale, t } = useLanguage();
  const isFr = locale === 'fr';
  const isOpen = useCantadorGuideStore((s) => s.isOpen);
  const activePoleId = useCantadorGuideStore((s) => s.activePoleId);
  const highlightedCardId = useCantadorGuideStore((s) => s.highlightedCardId);
  const searchQuery = useCantadorGuideStore((s) => s.searchQuery);
  const closeGuide = useCantadorGuideStore((s) => s.closeGuide);
  const setActivePoleId = useCantadorGuideStore((s) => s.setActivePoleId);
  const setSearchQuery = useCantadorGuideStore((s) => s.setSearchQuery);

  useEffect(() => {
    if (!isOpen) return undefined;
    if (highlightedCardId) {
      requestAnimationFrame(() => {
        document
          .getElementById(`guide-card-${highlightedCardId}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeGuide();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, highlightedCardId, closeGuide]);

  const activePole = useMemo(
    () => CANTADOR_GUIDE_POLES.find((p) => p.id === activePoleId) ?? CANTADOR_GUIDE_POLES[0],
    [activePoleId]
  );

  const hasSearch = searchQuery.trim().length > 0;
  const displayedCards = useMemo(
    () => (hasSearch ? searchCantadorGuideCards(searchQuery) : activePole.cards),
    [hasSearch, searchQuery, activePole]
  );

  if (!isOpen || typeof document === 'undefined') return null;

  const isPanoramaActive = !hasSearch && activePole.id === 'panorama';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('guideModalTitle')}
      data-testid="cantador-guide-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeGuide();
      }}
      className="fixed inset-0 z-[100040] bg-black/70 backdrop-blur-xs flex items-center justify-center p-0 sm:p-3 md:p-5"
    >
      <div className="w-full h-full sm:w-[96vw] sm:max-w-7xl sm:h-[92vh] bg-[var(--cordel-bg)] text-theme-ink border-0 sm:border-2 border-[var(--cordel-border-panel)] shadow-2xl rounded-none sm:rounded flex flex-col overflow-hidden">
        <GuideModalHeader
          isFr={isFr}
          theme={theme}
          title={t('guideModalTitle')}
          subtitle={t('guideModalSubtitle')}
          closeTooltip={t('guideCloseTooltip')}
          onSetLocale={setLocale}
          onToggleTheme={onToggleTheme}
          onClose={closeGuide}
        />

        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          <GuideModalSidebar
            poles={CANTADOR_GUIDE_POLES}
            activePoleId={activePole.id}
            searchQuery={searchQuery}
            searchPlaceholder={t('guideSearchPlaceholder')}
            isFr={isFr}
            onSelectPole={setActivePoleId}
            onSearchChange={setSearchQuery}
          />

          <main className="flex-1 min-w-0 min-h-0 overflow-y-auto p-4 sm:p-5 cordel-scrollbar flex flex-col gap-4">
            <div className="border-b border-[var(--cordel-border-panel)] pb-2.5">
              <div className="flex items-center gap-2">
                {!hasSearch && (
                  <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-theme-wood text-[var(--cordel-on-primary)]">
                    {activePole.id === 'panorama'
                      ? '00'
                      : isFr
                        ? `PÔLE ${activePole.num}`
                        : `POLO ${activePole.num}`}
                  </span>
                )}
                <h3 className="font-cactus font-bold text-base sm:text-lg uppercase text-theme-ink">
                  {hasSearch
                    ? isFr
                      ? `Résultats (${displayedCards.length})`
                      : `Resultados (${displayedCards.length})`
                    : isFr
                      ? activePole.title.fr
                      : activePole.title.pt}
                </h3>
              </div>
              {!hasSearch && (
                <p className="text-xs font-mono text-[var(--cordel-secondary-text)] mt-1">
                  {isFr ? activePole.subtitle.fr : activePole.subtitle.pt}
                </p>
              )}
            </div>

            {isPanoramaActive ? (
              <GuidePanoramaView isFr={isFr} poles={CANTADOR_GUIDE_POLES} onSelectPole={setActivePoleId} />
            ) : displayedCards.length === 0 ? (
              <div className="p-8 cordel-card-sm text-center text-xs font-mono text-[var(--cordel-secondary-text)]">
                {t('guideNoResults')}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {displayedCards.map((card) => (
                  <GuideActionCardView
                    key={card.id}
                    card={card}
                    isFr={isFr}
                    theme={theme}
                    isHighlighted={highlightedCardId === card.id}
                  />
                ))}
              </div>
            )}
          </main>
        </div>
      </div>
    </div>,
    document.body
  );
};
