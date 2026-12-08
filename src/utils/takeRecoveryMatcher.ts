/**
 * takeRecoveryMatcher.ts
 * Appariement pur prises Cloud ➔ patterns du chant ouvert, SANS jamais se fier à un index : priorité
 * `patternId` ➔ rôle + paroles normalisées + cardIndex ➔ rôle + paroles (réutilisation autorisée pour strophes répétées)
 * ➔ durée (suggestion seulement). Prend en compte la mesure complète d'élan (`hasAnacrusis` -> pré-T1 ≈ `measureDur`)
 * et la queue `+1T + 0.25s` des `cleanPCM` afin d'éviter tout faux positif `'À vérifier'`.
 */
import { normalizeSongTitle } from './varalSongFilter';
import { normalizeLyricsForComparison } from './sheetSlotBuilder';
import type {
  MatcherContext,
  MatcherPattern,
  RecoveryInventory,
  RecoveryProposal,
  RecoveryReason,
  RecoveryTake,
  RecoveryWarning,
  TimingChecks,
} from './takeRecoveryTypes';

const DURATION_OK_PCT = 12;
const DURATION_FAR_PCT = 30;
const T1_MAX_SEC = 0.25;
const T1_SNAP_SEC = 0.01;
const CANONICAL_POST_ROLL_SEC = 0.25;

export function isPackTitleMatching(
  packTitle: string | undefined,
  packDocId: string | undefined,
  ctx: MatcherContext
): boolean {
  const a = normalizeSongTitle(packTitle);
  const b = normalizeSongTitle(ctx.projectTitle);
  if (a && b && a === b) return true;
  return Boolean(packDocId && ctx.projectDocumentId && packDocId === ctx.projectDocumentId);
}

/**
 * Calcule la durée attendue d'une prise vocale en tenant compte :
 * - De la mesure d'élan complète (`measureDur`) et de la queue canonique `+1T + 0.25s` lorsque `hasAnacrusis` est actif,
 * - Des mesures corps + queue `+1T` si `hasTailBeat` ou `exitBeat === 1` sinon.
 */
export function expectedTakeDurationSec(
  p: MatcherPattern,
  ctx: MatcherContext,
  takeBpm?: number
): number {
  const bpm = Math.max(30, takeBpm || ctx.bpm || 88);
  const beatDur = 60 / bpm;
  const beatsPerMeasure = Math.max(1, ctx.beatsPerMeasure || 4);
  const bodyBeats = (p.measuresCount || 1) * beatsPerMeasure;

  if (p.hasAnacrusis) {
    return (beatsPerMeasure + bodyBeats + 1) * beatDur + CANONICAL_POST_ROLL_SEC;
  }

  const tailBeats = p.hasTailBeat || p.exitBeat === 1 ? 1 : 0;
  return (bodyBeats + tailBeats) * beatDur;
}

function resolveBestExpectedDurationSec(
  p: MatcherPattern,
  take: RecoveryTake,
  ctx: MatcherContext
): number {
  const nominalSec = expectedTakeDurationSec(p, ctx, take.recordedBpm);
  if (!p.hasAnacrusis) {
    return nominalSec;
  }
  const bpm = Math.max(30, take.recordedBpm || ctx.bpm || 88);
  const beatDur = 60 / bpm;
  const beatsPerMeasure = Math.max(1, ctx.beatsPerMeasure || 4);
  const bodyBeats = (p.measuresCount || 1) * beatsPerMeasure;
  const pickupBeats = p.anacrusisBeats ?? 2;
  const tailBeats = p.hasTailBeat || p.exitBeat === 1 ? 1 : 0;
  const candidates = [
    nominalSec,
    (bodyBeats + pickupBeats + 1) * beatDur + CANONICAL_POST_ROLL_SEC,
    (bodyBeats + pickupBeats + tailBeats) * beatDur,
  ];
  let best = candidates[0];
  let bestErr = Math.abs(take.durationSec - best);
  for (let i = 1; i < candidates.length; i++) {
    const err = Math.abs(take.durationSec - candidates[i]);
    if (err < bestErr) {
      bestErr = err;
      best = candidates[i];
    }
  }
  return best;
}

export function computeTimingChecks(
  p: MatcherPattern,
  take: RecoveryTake,
  ctx: MatcherContext
): TimingChecks {
  const expectedSec = resolveBestExpectedDurationSec(p, take, ctx);
  const deltaPct = expectedSec > 0 ? ((take.durationSec - expectedSec) / expectedSec) * 100 : 0;
  const t1 = take.t1OffsetSec ?? 0;
  return {
    expectedSec,
    deltaPct,
    normalizedT1: Math.abs(t1) < T1_SNAP_SEC ? 0 : t1,
    trimStartSec: take.trimStartSec ?? 0,
  };
}

function buildProposal(
  p: MatcherPattern,
  take: RecoveryTake,
  reason: RecoveryReason,
  ctx: MatcherContext,
  packTrusted: boolean,
  reused: boolean
): RecoveryProposal {
  const checks = computeTimingChecks(p, take, ctx);
  const warnings: RecoveryWarning[] = [];
  if (!packTrusted && take.source === 'pack') warnings.push('title-mismatch');
  if ((take.transpositionSemitones ?? 0) !== 0) warnings.push('transposed');

  const absDeltaPct = Math.abs(checks.deltaPct);
  if (absDeltaPct > DURATION_FAR_PCT) warnings.push('duration-far');
  else if (absDeltaPct > DURATION_OK_PCT) warnings.push('duration-off');

  const bpm = Math.max(30, take.recordedBpm || ctx.bpm || 88);
  const measureDur = Math.max(1, ctx.beatsPerMeasure || 4) * (60 / bpm);
  const maxAllowedT1 = p.hasAnacrusis ? measureDur + T1_MAX_SEC : T1_MAX_SEC;
  if (checks.normalizedT1 < -T1_MAX_SEC || checks.normalizedT1 > maxAllowedT1) {
    warnings.push('t1-off');
  }
  if (checks.trimStartSec > T1_SNAP_SEC) warnings.push('trim-start');
  if (reused) warnings.push('reused');

  const blocking = warnings.some((w) => w === 'title-mismatch' || w === 'transposed' || w === 'duration-far');
  return {
    patternId: p.id,
    take,
    reason,
    warnings,
    checks,
    confidence: reason === 'duration' || blocking ? 'suggest' : 'high',
  };
}

export function matchTakesToPatterns(ctx: MatcherContext, inv: RecoveryInventory): RecoveryProposal[] {
  const packTrusted = inv.pack ? isPackTitleMatching(inv.pack.title, inv.pack.documentId, ctx) : false;
  const takes = inv.packTakes;
  const used = new Map<string, number>();
  const out = new Map<string, RecoveryProposal>();
  const lyricsKey = (s?: string) => normalizeLyricsForComparison(s || '');
  const assign = (p: MatcherPattern, t: RecoveryTake, reason: RecoveryReason, reused: boolean) => {
    used.set(t.key, (used.get(t.key) ?? 0) + 1);
    out.set(p.id, buildProposal(p, t, reason, ctx, packTrusted, reused));
  };

  for (const p of ctx.patterns) {
    const t = takes.find((c) => c.patternId === p.id && (!c.role || c.role === p.role) && !used.has(c.key));
    if (t) assign(p, t, 'patternId', false);
  }
  for (const p of ctx.patterns) {
    if (out.has(p.id) || p.cardIndex === undefined) continue;
    const k = lyricsKey(p.assignedLyricsText);
    const exact = k
      ? takes.find((c) => c.role === p.role && c.cardIndex === p.cardIndex && lyricsKey(c.lyrics) === k && !used.has(c.key))
      : undefined;
    if (exact) assign(p, exact, 'role+lyrics+card', false);
  }
  for (const p of ctx.patterns) {
    if (out.has(p.id)) continue;
    const k = lyricsKey(p.assignedLyricsText);
    if (!k) continue;
    const same = takes.filter((c) => c.role === p.role && lyricsKey(c.lyrics) === k);
    const free = same.filter((c) => !used.has(c.key));
    if (free[0]) assign(p, free[0], 'role+lyrics', false);
    else if (same.length) assign(p, [...same].sort((a, b) => (used.get(a.key) ?? 0) - (used.get(b.key) ?? 0))[0], 'role+lyrics(repeat)', true);
  }
  for (const p of ctx.patterns) {
    if (out.has(p.id)) continue;
    const ranked = rankTakesForPattern(p, takes.filter((c) => c.role === p.role && !used.has(c.key)), ctx)[0];
    if (ranked && Math.abs(ranked.deltaPct) <= DURATION_OK_PCT) assign(p, ranked.take, 'duration', false);
  }
  return ctx.patterns.map((p) => out.get(p.id)).filter((x): x is RecoveryProposal => Boolean(x));
}

/** Classe des prises (pack ou orphelines) par proximité de durée avec le pattern : aide à l'association manuelle. */
export function rankTakesForPattern(
  p: MatcherPattern,
  candidates: RecoveryTake[],
  ctx: MatcherContext
): Array<{ take: RecoveryTake; deltaPct: number }> {
  return candidates
    .map((take) => ({ take, deltaPct: computeTimingChecks(p, take, ctx).deltaPct }))
    .sort((a, b) => Math.abs(a.deltaPct) - Math.abs(b.deltaPct));
}
