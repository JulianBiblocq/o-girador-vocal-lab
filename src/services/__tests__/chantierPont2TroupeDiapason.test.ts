import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createFreshProjectWithTroupeDiapason,
  getTroupeDiapasonCacheKey,
  loadCachedTroupeDiapason,
  parseBatuqueTuningDiapason,
  saveCachedTroupeDiapason,
  shouldApplyTroupeDiapasonToProject,
  subscribeTroupeDiapason,
} from '../troupeDiapasonSync';
import { measureH23ToH1Ratio } from '../../utils/vocalLearning/autoSnapshotAcoustics';
import { createDefaultToadaProject } from '../../utils/toadaProjectDefaults';
import { extractPatternMelodicData } from '../../audio/melodicExtractionHelper';

const memStore = new Map<string, string>();
if (typeof globalThis.localStorage === 'undefined') {
  (globalThis as any).localStorage = {
    getItem: (k: string) => memStore.get(k) ?? null,
    setItem: (k: string, v: string) => { memStore.set(k, v); },
    removeItem: (k: string) => { memStore.delete(k); },
  };
}

describe('Chantier Pont 2 — Diapason de Troupe (Afinador) -> Cantador', () => {
  beforeEach(() => {
    memStore.clear();
  });

  it('parses and caches batuqueTuning.referencePitchHz bounded to [415, 466] Hz with fallback to association', async () => {
    expect(parseBatuqueTuningDiapason('troupe-a', { referencePitchHz: 400 })).toBeNull();
    expect(parseBatuqueTuningDiapason('troupe-a', { referencePitchHz: 470 })).toBeNull();

    const parsed = parseBatuqueTuningDiapason('  Troupe-A ', {
      groupName: 'Troupe A',
      referencePitchHz: 435.8,
      sections: [
        { id: 'gongue', bells: [{ id: 'g', label: 'Aigu', targetHz: 412.5, isReference: true }] },
      ],
    });
    expect(parsed).toEqual({
      groupId: 'troupe-a',
      groupName: 'Troupe A',
      referencePitchHz: 435.8,
      referenceBellHz: 412.5,
      source: 'batuqueTuning',
    });

    saveCachedTroupeDiapason('Troupe-A', parsed!);
    expect(globalThis.localStorage.getItem(getTroupeDiapasonCacheKey('troupe-a'))).not.toBeNull();
    expect(loadCachedTroupeDiapason('troupe-a')?.source).toBe('cache');
    expect(loadCachedTroupeDiapason('troupe-a')?.referencePitchHz).toBe(435.8);

    const emitted: any[] = [];
    const docFn = vi.fn((_db: any, ...segs: string[]) => ({ path: segs.join('/') }));
    const getDocFn = vi.fn(async (ref: { path: string }): Promise<{ exists: () => boolean; data?: () => Record<string, unknown> }> => {
      if (ref.path === 'associations/troupe-b') {
        return { exists: () => true, data: () => ({ nom: 'Troupe B', referencePitchHz: 432 }) };
      }
      return { exists: () => false };
    });
    const onSnapshotFn = vi.fn((_ref: any, cb: (snap: any) => void) => {
      cb({ exists: () => false });
      return () => undefined;
    });
    const unsub = subscribeTroupeDiapason('troupe-b', (info) => emitted.push(info), {
      db: {} as any,
      docFn: docFn as any,
      getDocFn: getDocFn as any,
      onSnapshotFn: onSnapshotFn as any,
    });
    await new Promise((r) => setTimeout(r, 10));
    unsub();
    expect(emitted.at(-1)).toMatchObject({ groupId: 'troupe-b', referencePitchHz: 432, source: 'association' });
  });

  it('auto-initializes blank projects to troupeReferencePitchHz without touching existing projects or referencePitch: string', () => {
    const fresh = createFreshProjectWithTroupeDiapason(435.8);
    expect(fresh.referencePitchHz).toBe(435.8);
    expect(fresh.patterns[0].referencePitch).toBe('C4');

    const blank = createDefaultToadaProject();
    expect(shouldApplyTroupeDiapasonToProject(blank, 435.8)).toBe(true);

    const withExplicitPitch = { ...createDefaultToadaProject(), referencePitchHz: 440 };
    expect(shouldApplyTroupeDiapasonToProject(withExplicitPitch, 435.8)).toBe(false);

    const withLyrics = createDefaultToadaProject();
    withLyrics.patterns[0].assignedLyricsText = 'Ô lê lê';
    expect(shouldApplyTroupeDiapasonToProject(withLyrics, 435.8)).toBe(false);

    const fromOrganizador = { ...createDefaultToadaProject(), source: 'organizador' as const };
    expect(shouldApplyTroupeDiapasonToProject(fromOrganizador, 435.8)).toBe(false);
  });

  it('measures H2-H3/H1 accurately at non-440 referencePitchHz (435.8 Hz) and propagates through melodic extraction', () => {
    const sr = 48000;
    const f0 = 435.8;
    const n = Math.round(sr * 0.2);
    const pcm = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      pcm[i] = 1.0 * Math.sin(2 * Math.PI * f0 * t) + 0.5 * Math.sin(2 * Math.PI * 2 * f0 * t) + 0.25 * Math.sin(2 * Math.PI * 3 * f0 * t);
    }

    const ratioAt4358 = measureH23ToH1Ratio(pcm, sr, 0.02, 0.18, 69, 435.8);
    expect(ratioAt4358).toBeGreaterThan(0.65);
    expect(ratioAt4358).toBeLessThan(0.85);

    const extracted = extractPatternMelodicData({
      rawPCM: pcm,
      sampleRate: sr,
      bpm: 100,
      timeSignature: '4/4',
      measuresCount: 1,
      beatsPerMeasure: 4,
      beatResolutions: [4, 4, 4, 4],
      hasAnacrusis: false,
      referencePitch: 'C4',
      referencePitchHz: 435.8,
      enablePhaseLock: false,
    });
    expect(extracted.pack.metadata.referencePitchHz).toBe(435.8);
    expect(extracted.pack.metadata.referencePitch).toBe('C4');
  });

  it('wires referencePitchHz in LivretCalage and enforces FR/PT-BR parity & Rule 0 in TroupeDiapasonControl', () => {
    const calageSrc = readFileSync(resolve(__dirname, '../../components/livret-calage/LivretCalage.tsx'), 'utf8');
    expect(calageSrc).toContain('referencePitchHz: projectReferencePitchHz');

    const ctrlSrc = readFileSync(resolve(__dirname, '../../components/livret-reglages/TroupeDiapasonControl.tsx'), 'utf8');
    expect(ctrlSrc).toContain('Diapason Troupe (Afinador) : La =');
    expect(ctrlSrc).toContain('Diapasão do Grupo (Afinador): Lá =');
    expect(ctrlSrc).toContain('Ouvrir Afinador ↗');
    expect(ctrlSrc).toContain('Abrir Afinador ↗');
    expect(ctrlSrc).not.toMatch(/['’]Or/);
    expect(ctrlSrc).not.toMatch(/\bIA\b/);
  });
});
