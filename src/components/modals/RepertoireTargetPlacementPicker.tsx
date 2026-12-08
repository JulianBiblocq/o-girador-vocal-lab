/**
 * RepertoireTargetPlacementPicker.tsx
 * Sélecteur compact bilingue FR/PT-BR de politique de placement vocal (Scénarios B / C)
 * lors de l'envoi vers un morceau existant non vierge de Sequenciador (< 95 L utiles).
 */
import React from 'react';
import { AlertTriangle, FolderKanban } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import {
  isMeasureTempoCompatibleWithVocal,
  type VocalPlacementMode,
} from '../../utils/sequenciadorVocalPlacementHelper';

export type SelectablePlacementMode = Exclude<VocalPlacementMode, 'auto'>;

interface Props {
  hasPlacedVocal: boolean;
  placementMode: SelectablePlacementMode;
  onChangeMode: (mode: SelectablePlacementMode) => void;
  m1Bpm: number;
  recordedBpm: number;
}

export const RepertoireTargetPlacementPicker: React.FC<Props> = ({
  hasPlacedVocal,
  placementMode,
  onChangeMode,
  m1Bpm,
  recordedBpm,
}) => {
  const { t } = useLanguage();
  const hasM1Mismatch = !hasPlacedVocal && !isMeasureTempoCompatibleWithVocal(m1Bpm, recordedBpm);
  const mismatchPct = recordedBpm > 0 ? Math.round((Math.abs(m1Bpm - recordedBpm) / recordedBpm) * 100) : 0;

  const options: Array<{ mode: SelectablePlacementMode; label: string; isDefault: boolean }> = hasPlacedVocal
    ? [
        { mode: 'preserve_existing', label: t('exportPlacementPreserveExisting'), isDefault: true },
        { mode: 'bank_only', label: t('exportPlacementResetBankOnly'), isDefault: false },
      ]
    : [
        { mode: 'bank_only', label: t('exportPlacementBankOnly'), isDefault: true },
        { mode: 'deploy_m1', label: t('exportPlacementDeployM1'), isDefault: false },
      ];

  return (
    <div className="p-2 rounded bg-[var(--cordel-subcard-bg)] border border-[var(--cordel-border-sub)] flex flex-col gap-1.5 text-[11px]">
      <div className="flex items-center gap-1.5 font-bold opacity-90">
        <FolderKanban className="w-3.5 h-3.5 text-theme-accent shrink-0" />
        <span>{t('exportPlacementSectionLabel')}</span>
      </div>
      <div className="flex flex-col gap-1">
        {options.map((opt) => {
          const active = placementMode === opt.mode;
          return (
            <label
              key={opt.mode}
              className={`flex items-start gap-2 px-2 py-1 rounded border cursor-pointer transition-colors ${
                active
                  ? 'bg-amber-500/15 border-amber-500 font-bold'
                  : 'bg-[var(--cordel-surface)] border-[var(--cordel-border-sub)] hover:border-amber-500/50'
              }`}
            >
              <input
                type="radio"
                name="cantador-vocal-placement-mode"
                checked={active}
                onChange={() => onChangeMode(opt.mode)}
                className="mt-0.5 accent-[#9a3412] cursor-pointer"
              />
              <span className="flex-1 leading-snug">{opt.label}</span>
              {opt.isDefault && (
                <span className="px-1.5 py-0.2 rounded bg-emerald-600/20 text-emerald-800 dark:text-emerald-300 text-[10px] shrink-0">
                  {t('exportPlacementDefaultBadge')}
                </span>
              )}
            </label>
          );
        })}
      </div>
      {hasM1Mismatch && (
        <div
          className={`flex items-start gap-1.5 px-2 py-1 rounded border text-[10.5px] leading-snug ${
            placementMode === 'deploy_m1'
              ? 'bg-amber-500/20 border-amber-600 text-[#9a3412] dark:text-amber-200 font-bold'
              : 'bg-amber-500/10 border-amber-500/40 opacity-85'
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{t('exportPlacementM1TempoWarn', { pct: mismatchPct, recBpm: recordedBpm, m1Bpm: Math.round(m1Bpm) })}</span>
        </div>
      )}
    </div>
  );
};
