/**
 * toadaTimingScheduler.ts
 * Horloge métrique dynamique et ordonnanceur temps-réel avec varispeed vocal (< 95 lignes).
 */
import type { ToadaArrangementSlot, ToadaProject, VocalPatternItem } from '../../types/toadaProject.types';
import { DEFAULT_TOADA_BPM } from '../../types/toadaProject.types';
import { getBeatsPerMeasure } from '../../utils/musicalMath';
import { resolvePatternPlaybackBuffer } from '../../utils/patternAudioGeometry';

export interface SlotMeasureLayout {
  slotIndex: number;
  startMeasure: number;
  advanceMeasures: number;
  measuresInSlot: number;
}

export function computeSlotsMeasureLayout(slots: ToadaArrangementSlot[], patterns: VocalPatternItem[]): SlotMeasureLayout[] {
  let currentMeasure = 1;
  return slots.map((slot, slotIndex) => {
    const pux = patterns.find((p) => p.id === slot.puxadorPatternId);
    const coro = patterns.find((p) => p.id === slot.coroPatternId);
    const isSilenceSlot = !pux && !coro;
    const measuresInSlot = isSilenceSlot
      ? Math.max(1, Math.min(8, slot.advanceMeasures ?? 1))
      : Math.max(pux?.measuresCount ?? 1, coro?.measuresCount ?? 1, 1);
    const advanceMeasures = slot.advanceMeasures ?? measuresInSlot;
    const layout = { slotIndex, startMeasure: currentMeasure, advanceMeasures, measuresInSlot };
    currentMeasure += advanceMeasures;
    return layout;
  });
}

export class ToadaTimelineClock {
  private liveBpm: number = 88;
  private anchorMeasure: number = 1;
  private anchorTime: number = 0;
  private beatsPerMeasure: number = 4;

  public init(audioStartTime: number, initialBpm: number, beatsPerMeasure: number, initialMeasure = 1): void {
    this.anchorTime = audioStartTime;
    this.liveBpm = Math.max(30, Math.min(240, initialBpm || 88));
    this.beatsPerMeasure = beatsPerMeasure || 4;
    this.anchorMeasure = initialMeasure;
  }

  public getMeasureAtTime(time: number): number {
    const measureDuration = this.getMeasureDurationSec();
    return this.anchorMeasure + (time - this.anchorTime) / measureDuration;
  }

  public getTimeAtMeasure(measure: number): number {
    const measureDuration = this.getMeasureDurationSec();
    return this.anchorTime + (measure - this.anchorMeasure) * measureDuration;
  }

  public setLiveBpm(newBpm: number, currentTime: number): void {
    const clamped = Math.max(30, Math.min(240, newBpm));
    if (clamped === this.liveBpm) return;
    this.anchorMeasure = this.getMeasureAtTime(currentTime);
    this.anchorTime = currentTime;
    this.liveBpm = clamped;
  }

  public getLiveBpm(): number {
    return this.liveBpm;
  }

  public getMeasureDurationSec(): number {
    return this.beatsPerMeasure * (60 / this.liveBpm);
  }

  public getSpeedRatio(recordedBpm?: number): number {
    const base = recordedBpm && recordedBpm > 20 ? recordedBpm : this.liveBpm;
    return Math.max(0.2, Math.min(4.0, this.liveBpm / base));
  }
}

/**
 * Indique si le premier slot du Conducteur possède réellement de l'audio pré-T1 (`trimStartSec < t1OffsetSec`)
 * nécessitant une mesure préliminaire d'anacrouse avant `M1•T1`.
 */
export function hasSlot0AnacrusisLeadIn(project: ToadaProject): boolean {
  const slot0 = project.slots[0];
  if (!slot0) return false;
  const bpm = project.bpm || DEFAULT_TOADA_BPM;
  const beatsPerMeasure = getBeatsPerMeasure(project.timeSignature);
  const pux0 = project.patterns.find((p) => p.id === slot0.puxadorPatternId);
  const coro0 = project.patterns.find((p) => p.id === slot0.coroPatternId);
  return [pux0, coro0].some((pat) => {
    if (!pat) return false;
    const resolved = resolvePatternPlaybackBuffer(pat, bpm, { beatsPerMeasure, allowCorrected: false });
    if (resolved) {
      return resolved.trimStartSec < resolved.t1OffsetSec - 0.005;
    }
    return pat.hasAnacrusis !== false && Boolean(pat.anacrusisSteps?.some((s) => s.active));
  });
}

/**
 * Calcule la plus grande durée pré-T1 (anacrouse réelle) parmi les slots actifs du Conducteur
 * afin d'ajuster dynamiquement l'horizon lookahead de l'ordonnanceur temps réel.
 */
export function computeMaxPatternPreT1Sec(
  project: ToadaProject,
  layouts: SlotMeasureLayout[],
  liveBpm: number,
  beatsPerMeasure: number
): number {
  let maxPreT1 = 0;
  for (const layout of layouts) {
    const slot = project.slots[layout.slotIndex];
    if (!slot) continue;
    for (const patId of [slot.puxadorPatternId, slot.coroPatternId]) {
      if (!patId) continue;
      const pat = project.patterns.find((p) => p.id === patId);
      if (!pat) continue;
      const resolved = resolvePatternPlaybackBuffer(pat, liveBpm, { beatsPerMeasure, allowCorrected: false });
      if (!resolved || resolved.offsetFromT1Sec >= 0) continue;
      const scale = Math.abs(liveBpm - resolved.recordedBpm) >= 0.25 ? resolved.recordedBpm / liveBpm : 1.0;
      maxPreT1 = Math.max(maxPreT1, -resolved.offsetFromT1Sec * scale);
    }
  }
  return maxPreT1;
}
