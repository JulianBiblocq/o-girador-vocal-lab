/**
 * vocalInfallibilityTestFixtures.ts
 * Générateurs vocaux synthétiques formantiques (dont phrase De Norte a Sul chantée à 94 BPM sur grille 88 BPM)
 * pour la suite `monophonicVocalInfallibility.test.ts` (< 80 lignes).
 */
import type { VocalStepData } from '../../types/vocalPack.types';
import { midiToFrequency } from '../../utils/noteUtils';

export const TEST_SR = 48000;

export function synthFormanticVowel(
  buf: Float32Array, startSec: number, endSec: number, f0Hz: number, amp = 0.22, nasal = false
): void {
  const s0 = Math.max(0, Math.floor(startSec * TEST_SR)), s1 = Math.min(buf.length, Math.floor(endSec * TEST_SR));
  const len = s1 - s0;
  if (len <= 8) return;
  const fade = Math.min(Math.floor(len * 0.18), Math.round(0.010 * TEST_SR));
  for (let i = 0; i < len; i++) {
    const t = i / TEST_SR;
    const env = i < fade ? i / fade : (len - 1 - i < fade ? (len - 1 - i) / fade : 1);
    const sig = nasal
      ? 0.55 * Math.sin(2 * Math.PI * f0Hz * t) + 0.95 * Math.sin(2 * Math.PI * 2 * f0Hz * t + 0.4) + 0.30 * Math.sin(2 * Math.PI * 3 * f0Hz * t)
      : 0.38 * Math.sin(2 * Math.PI * f0Hz * t) + 0.85 * Math.sin(2 * Math.PI * 2 * f0Hz * t) + 0.65 * Math.sin(2 * Math.PI * 3 * f0Hz * t) + 0.40 * Math.sin(2 * Math.PI * 4 * f0Hz * t);
    buf[s0 + i] += amp * env * sig * 0.55;
  }
}

export function makeTestVocalStep(stepIndex: number, active = false, syllable = '', midiNumber = 57, note = 'A3'): VocalStepData {
  return { stepIndex, active, isTie: note === '───', note, midiNumber, syllable, velocity: active ? 100 : 0, decay: 60 / 88 / 4 };
}

/**
 * Synthétise la phrase 1/12 "Negro vem de Luanda Trazendo o baque virado nação" chantée a cappella à `sungBpm` (ex: 94 BPM)
 * sur un projet à `gridBpm` (88 BPM), avec `Ne` aligné à 0 ms d'erreur sur `Ana • T3.2` (`relSub = -7` avant M1•T1) !
 */
export function synthNegroRubato94On88Pcm(totalSec: number, gridT1Sec: number, gridBpm = 88, sungBpm = 94): Float32Array {
  const pcm = new Float32Array(Math.ceil(totalSec * TEST_SR));
  const gridSub = 60 / gridBpm / 4, sungSub = 60 / sungBpm / 4;
  // "Ne" (relSub = -7, Ana•T3.2) démarre exactement à son instant grille ; la suite file à 94 BPM (~300 ms d'avance en fin de phrase)
  const neStartSec = gridT1Sec - 7 * gridSub;
  const events: Array<{ relSub: number; durSub: number; midi: number; nasal?: boolean }> = [
    // Élan • T3 : Ne (-7 = T3.2, B3), gro (-6..-5 = T3.3-4, C4) | Élan • T4 : vem (-4..-3 = T4.1, C4), de (-2 = T4.3, B3), Lu (-1 = T4.4, A3)
    { relSub: -7, durSub: 0.86, midi: 59 }, { relSub: -6, durSub: 1.82, midi: 60 },
    { relSub: -4, durSub: 1.80, midi: 60 }, { relSub: -2, durSub: 0.86, midi: 59 }, { relSub: -1, durSub: 0.86, midi: 57 },
    // M1 • T1 : an (0..1 = T1.1, A3), da (2..3 = T1.3-4, A3) | M1 • T2 : Tra (4..5 = T2.1, E4), zen (6..8 = T2.3..T3.1, A3)
    { relSub: 0, durSub: 1.80, midi: 57 }, { relSub: 2, durSub: 1.80, midi: 57 },
    { relSub: 4, durSub: 1.82, midi: 64 }, { relSub: 6, durSub: 2.80, midi: 57 },
    // M1 • T3 : do (9..10, G3), o (11, G3) | M1 • T4 : ba (12 = T4.1, G3), que (13..14, G3), vi (15 = T4.4, G3)
    { relSub: 9, durSub: 1.80, midi: 55 }, { relSub: 11, durSub: 0.86, midi: 55 },
    { relSub: 12, durSub: 0.86, midi: 55 }, { relSub: 13, durSub: 1.80, midi: 55 }, { relSub: 15, durSub: 0.86, midi: 55 },
    // M2 • T1 : ra (16..17 = M2•T1.1, E4), do (18..19 = M2•T1.3-4, A3) | M2 • T2 : na (20..21 = M2•T2.1, E4), ção (22..25, E4)
    { relSub: 16, durSub: 1.82, midi: 64 }, { relSub: 18, durSub: 1.82, midi: 57 },
    { relSub: 20, durSub: 1.82, midi: 64 }, { relSub: 22, durSub: 3.60, midi: 64, nasal: true },
  ];
  for (const ev of events) {
    const t0 = neStartSec + (ev.relSub - (-7)) * sungSub + 0.008;
    const t1 = neStartSec + (ev.relSub - (-7) + ev.durSub) * sungSub;
    synthFormanticVowel(pcm, t0, t1, midiToFrequency(ev.midi), ev.midi === 64 ? 0.26 : 0.21, ev.nasal);
  }
  return pcm;
}
