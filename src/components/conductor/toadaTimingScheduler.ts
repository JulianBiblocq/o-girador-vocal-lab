/**
 * toadaTimingScheduler.ts
 * Horloge métrique dynamique et ordonnanceur temps-réel avec varispeed vocal (< 95 lignes).
 */
import type { ToadaArrangementSlot, ToadaProject, VocalPatternItem } from '../../types/toadaProject.types';
import { DEFAULT_TOADA_BPM } from '../../types/toadaProject.types';
import { getBeatsPerMeasure } from '../../utils/musicalMath';
import { resolvePatternPlaybackBuffer } from '../../utils/patternAudioGeometry';
import { resolveConductorSlotTargetBpm } from '../../utils/slotEffectiveBpmResolver';

export interface SlotMeasureLayout {
  slotIndex: number;
  startMeasure: number;
  advanceMeasures: number;
  measuresInSlot: number;
}

export interface SlotClockSegment {
  startMeasure: number;
  endMeasure: number;
  baseBpm: number;
}

export function buildClockSlotSegments(
  project: ToadaProject,
  layouts: SlotMeasureLayout[],
  projectBpm = project.bpm || DEFAULT_TOADA_BPM
): SlotClockSegment[] {
  return layouts.map((layout) => {
    const slot = project.slots[layout.slotIndex];
    const baseBpm = resolveConductorSlotTargetBpm(slot, project.patterns, projectBpm, projectBpm);
    return {
      startMeasure: layout.startMeasure,
      endMeasure: layout.startMeasure + layout.advanceMeasures,
      baseBpm,
    };
  });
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
  private projectBpm: number = 88;
  private anchorMeasure: number = 1;
  private anchorTime: number = 0;
  private beatsPerMeasure: number = 4;
  private slotSegments: SlotClockSegment[] = [];

  public init(
    audioStartTime: number,
    initialBpm: number,
    beatsPerMeasure: number,
    initialMeasure = 1,
    options?: { projectBpm?: number; slotSegments?: SlotClockSegment[] }
  ): void {
    this.anchorTime = audioStartTime;
    this.liveBpm = Math.max(30, Math.min(240, initialBpm || 88));
    this.projectBpm = Math.max(30, Math.min(240, options?.projectBpm || this.liveBpm));
    this.beatsPerMeasure = beatsPerMeasure || 4;
    this.anchorMeasure = initialMeasure;
    this.slotSegments = options?.slotSegments ?? [];
  }

  private measureToNominalSec(measure: number): number {
    const bpmToDur = (bpm: number) => this.beatsPerMeasure * (60 / Math.max(30, bpm));
    if (this.slotSegments.length === 0) {
      return (measure - 1) * bpmToDur(this.projectBpm);
    }
    if (measure <= 1) {
      return (measure - 1) * bpmToDur(this.slotSegments[0]?.baseBpm ?? this.projectBpm);
    }
    let acc = 0;
    let cursor = 1;
    for (const seg of this.slotSegments) {
      if (measure <= cursor) break;
      if (seg.startMeasure > cursor) {
        const gapEnd = Math.min(measure, seg.startMeasure);
        acc += (gapEnd - cursor) * bpmToDur(this.projectBpm);
        cursor = gapEnd;
        if (measure <= cursor) break;
      }
      if (seg.endMeasure > cursor) {
        const segEnd = Math.min(measure, seg.endMeasure);
        acc += (segEnd - cursor) * bpmToDur(seg.baseBpm);
        cursor = segEnd;
      }
    }
    if (measure > cursor) {
      acc += (measure - cursor) * bpmToDur(this.projectBpm);
    }
    return acc;
  }

  private nominalSecToMeasure(nominalSec: number): number {
    const bpmToDur = (bpm: number) => this.beatsPerMeasure * (60 / Math.max(30, bpm));
    if (this.slotSegments.length === 0) {
      return 1 + nominalSec / bpmToDur(this.projectBpm);
    }
    if (nominalSec <= 0) {
      return 1 + nominalSec / bpmToDur(this.slotSegments[0]?.baseBpm ?? this.projectBpm);
    }
    let rem = nominalSec;
    let cursor = 1;
    for (const seg of this.slotSegments) {
      if (seg.startMeasure > cursor) {
        const gapSpan = seg.startMeasure - cursor;
        const gapDur = gapSpan * bpmToDur(this.projectBpm);
        if (rem <= gapDur) return cursor + rem / bpmToDur(this.projectBpm);
        rem -= gapDur;
        cursor = seg.startMeasure;
      }
      if (seg.endMeasure > cursor) {
        const segSpan = seg.endMeasure - cursor;
        const segDur = segSpan * bpmToDur(seg.baseBpm);
        if (rem <= segDur) return cursor + rem / bpmToDur(seg.baseBpm);
        rem -= segDur;
        cursor = seg.endMeasure;
      }
    }
    return cursor + rem / bpmToDur(this.projectBpm);
  }

  public getMeasureAtTime(time: number): number {
    const liveScale = this.liveBpm / Math.max(30, this.projectBpm);
    const nominalAtAnchor = this.measureToNominalSec(this.anchorMeasure);
    return this.nominalSecToMeasure(nominalAtAnchor + (time - this.anchorTime) * liveScale);
  }

  public getTimeAtMeasure(measure: number): number {
    const liveScale = this.liveBpm / Math.max(30, this.projectBpm);
    const nominalDelta = this.measureToNominalSec(measure) - this.measureToNominalSec(this.anchorMeasure);
    return this.anchorTime + nominalDelta / liveScale;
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

  public getTargetBpmAtMeasure(measure = 1): number {
    const seg =
      measure < 1
        ? this.slotSegments[0]
        : this.slotSegments.find((s) => measure >= s.startMeasure && measure < s.endMeasure);
    const base = seg?.baseBpm ?? this.projectBpm;
    return Math.max(30, Math.min(240, base * (this.liveBpm / Math.max(30, this.projectBpm))));
  }

  public getMeasureDurationSec(measure = 1): number {
    return this.beatsPerMeasure * (60 / this.getTargetBpmAtMeasure(measure));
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
  const projectBpm = project.bpm || DEFAULT_TOADA_BPM;
  const slotBpm = resolveConductorSlotTargetBpm(slot0, project.patterns, projectBpm, projectBpm);
  const beatsPerMeasure = getBeatsPerMeasure(project.timeSignature);
  const pux0 = project.patterns.find((p) => p.id === slot0.puxadorPatternId);
  const coro0 = project.patterns.find((p) => p.id === slot0.coroPatternId);
  return [pux0, coro0].some((pat) => {
    if (!pat) return false;
    const resolved = resolvePatternPlaybackBuffer(pat, slotBpm, { beatsPerMeasure, allowCorrected: false });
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
  const projectBpm = project.bpm || DEFAULT_TOADA_BPM;
  for (const layout of layouts) {
    const slot = project.slots[layout.slotIndex];
    if (!slot) continue;
    const slotTargetBpm = resolveConductorSlotTargetBpm(slot, project.patterns, projectBpm, liveBpm);
    for (const patId of [slot.puxadorPatternId, slot.coroPatternId]) {
      if (!patId) continue;
      const pat = project.patterns.find((p) => p.id === patId);
      if (!pat) continue;
      const resolved = resolvePatternPlaybackBuffer(pat, slotTargetBpm, { beatsPerMeasure, allowCorrected: false });
      if (!resolved || resolved.offsetFromT1Sec >= 0) continue;
      const scale = Math.abs(slotTargetBpm - resolved.recordedBpm) >= 0.25 ? resolved.recordedBpm / slotTargetBpm : 1.0;
      maxPreT1 = Math.max(maxPreT1, -resolved.offsetFromT1Sec * scale);
    }
  }
  return maxPreT1;
}
