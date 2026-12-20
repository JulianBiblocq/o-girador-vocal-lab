/**
 * TroupeDiapasonControl.tsx
 * Carte Cordel du diapason de la Toada (`415–466 Hz`), bouton 1-clic Troupe (Afinador)
 * et lanceur SSO discret `Ouvrir Afinador ↗` (< 80 L utiles).
 */
import React from 'react';
import { ExternalLink, Radio } from 'lucide-react';
import { useOrganizadorAuth } from '../../hooks/useOrganizadorAuth';
import { useTroupeDiapason } from '../../hooks/useTroupeDiapason';
import { useLanguage } from '../../i18n/LanguageContext';
import { launchEcosystemAppWithSso } from '../../services/crossAppSsoService';
import {
  DEFAULT_REFERENCE_PITCH_HZ,
  MAX_REFERENCE_PITCH_HZ,
  MIN_REFERENCE_PITCH_HZ,
} from '../../utils/pitchHzContract';
import { NumericDraftInput } from '../ui/NumericDraftInput';

export interface TroupeDiapasonControlProps {
  pitchHz: number;
  onChangePitchHz: (hz: number) => void;
}

function formatHzComma(hz: number): string {
  return hz.toFixed(1).replace('.', ',');
}

export const TroupeDiapasonControl: React.FC<TroupeDiapasonControlProps> = ({
  pitchHz,
  onChangePitchHz,
}) => {
  const { groupId } = useOrganizadorAuth();
  const { troupeReferencePitchHz, referenceBellHz } = useTroupeDiapason(groupId);
  const { t, locale } = useLanguage();
  const isBr = locale === 'br';

  const isAlignedToTroupe =
    troupeReferencePitchHz !== null && Math.abs(pitchHz - troupeReferencePitchHz) <= 0.05;
  const troupeBtnLabel =
    troupeReferencePitchHz !== null
      ? isBr
        ? `Diapasão do Grupo (Afinador): Lá = ${formatHzComma(troupeReferencePitchHz)} Hz`
        : `Diapason Troupe (Afinador) : La = ${formatHzComma(troupeReferencePitchHz)} Hz`
      : '';
  const bellHint =
    referenceBellHz !== null
      ? isBr
        ? `Campana de referência: ${formatHzComma(referenceBellHz)} Hz`
        : `Cloche étalon : ${formatHzComma(referenceBellHz)} Hz`
      : undefined;

  return (
    <div className="cordel-card p-3 flex flex-col gap-2 text-xs font-mono">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold">
          {t('stampDiapasonHzLabel')} ({MIN_REFERENCE_PITCH_HZ}–{MAX_REFERENCE_PITCH_HZ} Hz)
        </span>
        <div className="inline-flex items-center gap-1.5">
          <NumericDraftInput
            min={MIN_REFERENCE_PITCH_HZ}
            max={MAX_REFERENCE_PITCH_HZ}
            value={pitchHz}
            onChange={onChangePitchHz}
            className="w-16 cordel-card-sm text-center font-bold py-1 rounded text-[#0f766e] dark:text-teal-300"
          />
          <button
            type="button"
            onClick={() => onChangePitchHz(DEFAULT_REFERENCE_PITCH_HZ)}
            className="px-2 py-1 cordel-btn rounded text-[11px] font-bold cursor-pointer"
          >
            440 Hz
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {troupeReferencePitchHz !== null && (
          <button
            type="button"
            data-testid="troupe-diapason-apply-btn"
            title={bellHint}
            onClick={() => onChangePitchHz(troupeReferencePitchHz)}
            className={`px-2.5 py-1 rounded text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer border ${
              isAlignedToTroupe
                ? 'bg-[#0f766e] text-white border-[#0f766e]'
                : 'cordel-btn hover:border-teal-500/60'
            }`}
          >
            <Radio className="w-3.5 h-3.5 shrink-0" />
            <span>{troupeBtnLabel}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            void launchEcosystemAppWithSso('afinador', '', { appLabel: 'Afinador' });
          }}
          className="ml-auto px-2 py-1 cordel-card-sm rounded text-[10px] font-bold inline-flex items-center gap-1 hover:opacity-90 cursor-pointer"
        >
          <ExternalLink className="w-3 h-3 shrink-0" />
          <span>{isBr ? 'Abrir Afinador ↗' : 'Ouvrir Afinador ↗'}</span>
        </button>
      </div>
    </div>
  );
};
