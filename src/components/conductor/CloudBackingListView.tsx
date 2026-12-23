/**
 * CloudBackingListView.tsx
 * Rendu des listes de morceaux Sequenciador (Double Bounce Percussions / Mix) et de boucles d'atelier `/sections`.
 */
import React from 'react';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import type {
  CloudPresetBackingItem,
  CloudSectionBackingItem,
} from '../../services/cloudCabineBackingsFetcher';
import type { BackingTrackStemKind } from '../../utils/backingTrackStorage';

interface CloudBackingListViewProps {
  tab: 'presets' | 'sections';
  isLoading: boolean;
  errorMsg: string | null;
  presets: CloudPresetBackingItem[];
  sections: CloudSectionBackingItem[];
  stemChoices: Record<string, BackingTrackStemKind>;
  onChangeStemChoice: (presetId: string, stem: BackingTrackStemKind) => void;
  activeCloudSourceId?: string | null;
  loadingItemId: string | null;
  onLoadPreset: (item: CloudPresetBackingItem) => void;
  onLoadSection: (item: CloudSectionBackingItem) => void;
}

export const CloudBackingListView: React.FC<CloudBackingListViewProps> = ({
  tab,
  isLoading,
  errorMsg,
  presets,
  sections,
  stemChoices,
  onChangeStemChoice,
  activeCloudSourceId,
  loadingItemId,
  onLoadPreset,
  onLoadSection,
}) => {
  const { t } = useLanguage();

  if (isLoading) {
    return (
      <div className="py-10 flex items-center justify-center gap-2 opacity-75">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>{t('cloudBackingLoading')}</span>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="py-6 text-center text-red-600 dark:text-red-400 font-bold">
        {errorMsg}
      </div>
    );
  }

  if (tab === 'presets') {
    if (presets.length === 0) {
      return <div className="py-8 text-center opacity-70">{t('cloudBackingEmptyPresets')}</div>;
    }
    return (
      <>
        {presets.map((item) => {
          const selectedStem: BackingTrackStemKind = item.baqueAudioUrl
            ? (stemChoices[item.id] ?? 'baque')
            : 'full_mix';
          const isActive = activeCloudSourceId === item.id;
          return (
            <div key={item.id} className="cordel-card-sm rounded p-2 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-bold truncate flex items-center gap-1.5">
                  <span className="truncate">{item.name}</span>
                  {isActive && (
                    <span className="px-1.5 py-0.2 rounded bg-emerald-700 text-white text-[10px]">
                      {t('cloudBackingActiveBadge')}
                    </span>
                  )}
                  {item.hasVocalTracks && (
                    <span className="px-1.5 py-0.2 rounded bg-amber-600/20 text-amber-800 dark:text-amber-300 text-[10px]">
                      {t('cloudBackingVocalBadge')}
                    </span>
                  )}
                </div>
                <div className="text-[10.5px] opacity-75">
                  {item.bpm} BPM • {item.timeSignature} • {Math.round(item.referencePitchHz)} Hz
                </div>
              </div>
              {item.hasBothStems && (
                <div className="inline-flex rounded overflow-hidden border border-[var(--cordel-border-sub)] text-[10px]">
                  <button
                    type="button"
                    onClick={() => onChangeStemChoice(item.id, 'baque')}
                    className={`px-1.5 py-0.5 font-bold cursor-pointer ${
                      selectedStem === 'baque' ? 'bg-emerald-700 text-white' : 'opacity-75'
                    }`}
                  >
                    {t('backingStemBaque')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeStemChoice(item.id, 'full_mix')}
                    className={`px-1.5 py-0.5 font-bold cursor-pointer ${
                      selectedStem === 'full_mix' ? 'bg-theme-wood text-[#f4ecd8]' : 'opacity-75'
                    }`}
                  >
                    {t('backingStemFullMix')}
                  </button>
                </div>
              )}
              <button
                type="button"
                disabled={loadingItemId !== null}
                onClick={() => onLoadPreset(item)}
                className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                {loadingItemId === item.id && <Loader2 className="w-3 h-3 animate-spin" />}
                <span>{t('cloudBackingLoadBtn')}</span>
              </button>
            </div>
          );
        })}
      </>
    );
  }

  if (sections.length === 0) {
    return <div className="py-8 text-center opacity-70">{t('cloudBackingEmptySections')}</div>;
  }

  return (
    <>
      {sections.map((item) => {
        const isActive = activeCloudSourceId === item.id;
        return (
          <div key={item.id} className="cordel-card-sm rounded p-2 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="font-bold truncate flex items-center gap-1.5">
                <span className="truncate">{item.name}</span>
                {isActive && (
                  <span className="px-1.5 py-0.2 rounded bg-emerald-700 text-white text-[10px]">
                    {t('cloudBackingActiveBadge')}
                  </span>
                )}
              </div>
              <div className="text-[10.5px] opacity-75">
                {item.bpm} BPM • {item.measureCount} M • {item.timeSignature}
                {item.musicalDurationSec ? ` • ${item.musicalDurationSec.toFixed(1)}s` : ''}
              </div>
            </div>
            <button
              type="button"
              disabled={loadingItemId !== null}
              onClick={() => onLoadSection(item)}
              className="px-2.5 py-1 rounded bg-theme-wood hover:opacity-90 text-[#f4ecd8] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              {loadingItemId === item.id && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>{t('cloudBackingLoadBtn')}</span>
            </button>
          </div>
        );
      })}
    </>
  );
};
