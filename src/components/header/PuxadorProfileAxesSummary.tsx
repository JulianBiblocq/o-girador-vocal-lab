/**
 * PuxadorProfileAxesSummary.tsx
 * Résumé sobre des 4 axes appris sur l'Empreinte vocale du Puxador
 * (Timbre, Attaque & Souffle, Diction, Balanço).
 */
import React from 'react';
import type { PuxadorVocalProfile } from '../../types/puxadorVocalProfile.types';
import { useLanguage } from '../../i18n/LanguageContext';

interface Props {
  profile: PuxadorVocalProfile;
}

const fmtSigned = (n: number, suffix: string, digits = 0): string => {
  const val = digits > 0 ? n.toFixed(digits) : String(Math.round(n));
  return `${n >= 0 ? '+' : ''}${val}${suffix}`;
};

export const VoiceprintSvgIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={className} aria-hidden="true">
    <path d="M4 10v4" />
    <path d="M8 7v10" />
    <path d="M12 4v16" />
    <path d="M16 7v10" />
    <path d="M20 10v4" />
  </svg>
);

export const PuxadorProfileAxesSummary: React.FC<Props> = ({ profile }) => {
  const { t } = useLanguage();
  const neutralLabel = t('puxadorAxisNeutralState');

  const timbreParts: string[] = [];
  if (Math.abs(profile.subharmonicWeightDelta.open_nasal) > 1e-3) {
    timbreParts.push(`nas ${fmtSigned(profile.subharmonicWeightDelta.open_nasal, '', 2)}`);
  }
  if (Math.abs(profile.subharmonicWeightDelta.closed) > 1e-3) {
    timbreParts.push(`fer ${fmtSigned(profile.subharmonicWeightDelta.closed, '', 2)}`);
  }
  if (profile.habitualMidiMin !== null && profile.habitualMidiMax !== null) {
    timbreParts.push(`MIDI ${profile.habitualMidiMin}-${profile.habitualMidiMax}`);
  }

  const attackParts: string[] = [];
  if (Math.abs(profile.attackScoopIgnoreMs - 45) > 0.5) {
    attackParts.push(`scoop ${Math.round(profile.attackScoopIgnoreMs)}ms`);
  }
  if (Math.abs(profile.naturalTuningOffsetCents) > 0.5) {
    attackParts.push(fmtSigned(profile.naturalTuningOffsetCents, 'cts'));
  }
  if (Math.abs(profile.sustainReleaseFloorDbDelta) > 0.1) {
    attackParts.push(fmtSigned(profile.sustainReleaseFloorDbDelta, 'dB', 1));
  }

  const dictionParts = Object.entries(profile.consonantPCenterOffsetsMs)
    .filter(([, ms]) => Math.abs(ms) > 0.5)
    .map(([fam, ms]) => `${fam.slice(0, 3)} ${fmtSigned(ms, 'ms')}`);
  if (Math.abs(profile.elisionMergeSensitivity - 1.0) > 0.01) {
    dictionParts.push(`el ${profile.elisionMergeSensitivity.toFixed(2)}`);
  }

  const grooveText = Math.abs(profile.grooveQuantizeBiasMs) > 0.5
    ? fmtSigned(profile.grooveQuantizeBiasMs, 'ms')
    : neutralLabel;

  const rows = [
    { label: t('puxadorAxisTimbreLabel'), value: timbreParts.join(' · ') || neutralLabel },
    { label: t('puxadorAxisAttackBreathLabel'), value: attackParts.join(' · ') || neutralLabel },
    { label: t('puxadorAxisDictionLabel'), value: dictionParts.join(' · ') || neutralLabel },
    { label: t('puxadorAxisGrooveLabel'), value: grooveText },
  ];

  return (
    <div className="grid grid-cols-1 gap-1 pt-1.5 border-t border-[var(--cordel-border-sub)] text-[11px]">
      {rows.map((row) => (
        <div key={row.label} className="flex items-center justify-between gap-2">
          <span className="opacity-75 font-bold shrink-0">{row.label}</span>
          <span className="truncate text-right font-mono text-[var(--cordel-text)]">{row.value}</span>
        </div>
      ))}
    </div>
  );
};
