/**
 * deNorteASulDemo.ts
 * Point d'entrée du preset de démonstration 1-clic « De Norte a Sul » (100 % hors-ligne).
 * Assemble les 12 créneaux alternés Puxador → Coro, la grille d'accords et les métadonnées culturelles.
 */
import type { ToadaProject, ToadaArrangementSlot } from '../../types/toadaProject.types';
import { DEMO_TOADA_ID, isDemoSessionActive, setDemoSessionActive, hasDemoUrlParam, getInMemoryDemoVocalProfile } from './demoSessionState';
import { DE_NORTE_A_SUL_BLOCKS } from './deNorteASulBlocks';
import {
  DE_NORTE_A_SUL_GLOBAL_HARMONY,
  DE_NORTE_A_SUL_HARMONY_CONFIG,
  DE_NORTE_A_SUL_META,
} from './deNorteASulMeta';
import {
  buildDemoPatternFromBlueprint,
  DEMO_TOADA_BPM,
  DEMO_REFERENCE_PITCH_HZ,
} from './demoPatternBuilder';

export {
  DEMO_TOADA_ID,
  DEMO_TOADA_BPM,
  DEMO_REFERENCE_PITCH_HZ,
  isDemoSessionActive,
  setDemoSessionActive,
  hasDemoUrlParam,
  getInMemoryDemoVocalProfile,
};

/** Vérifie si un projet correspond au preset de démonstration isolé. */
export function isDemoToadaProject(project?: Pick<ToadaProject, 'id'> | null): boolean {
  return project?.id === DEMO_TOADA_ID;
}

/**
 * Construit de manière synchrone la Toada de démonstration « De Norte a Sul » (`88 BPM`, Ré Mineur)
 * avec 12 créneaux alternés Question (Puxador) → Réponse (Coro) et audio PCM formantique en RAM.
 */
export function createDeNorteASulDemoProject(): ToadaProject {
  const patterns = DE_NORTE_A_SUL_BLOCKS.map(buildDemoPatternFromBlueprint);
  const slots: ToadaArrangementSlot[] = patterns.map((pat, idx) => ({
    slotId: `demo-slot-${idx + 1}`,
    puxadorPatternId: pat.role === 'puxador' ? pat.id : null,
    coroPatternId: pat.role === 'coro' ? pat.id : null,
  }));

  return {
    id: DEMO_TOADA_ID,
    title: 'De Norte a Sul',
    source: 'local',
    bpm: DEMO_TOADA_BPM,
    timeSignature: '4/4',
    patterns,
    slots,
    activePatternId: patterns[0].id,
    toadaMeta: { ...DE_NORTE_A_SUL_META },
    sheetLines: DE_NORTE_A_SUL_BLOCKS.map((b) => ({
      role: b.role,
      text: b.assignedLyricsText,
      phoneticText: b.assignedPhoneticText,
    })),
    harmonyConfig: { ...DE_NORTE_A_SUL_HARMONY_CONFIG },
    globalHarmonyGrid: DE_NORTE_A_SUL_GLOBAL_HARMONY,
    sungScaleRoot: 'D',
    sungScaleMode: 'minor',
    troupeScaleRoot: 'D',
    transpositionSemitones: 0,
    vocalTuningCents: 0,
    scaleLockEnabled: true,
    pendingScaleConfirmation: false,
    pendingScaleSuggestion: null,
    grammarVersion: 2,
    referencePitchHz: DEMO_REFERENCE_PITCH_HZ,
    recordedAtPitchHz: DEMO_REFERENCE_PITCH_HZ,
    voiceTuningRenderMode: 'natural_synth_match',
    sequenciadorExportMode: 'full_notes',
  };
}
