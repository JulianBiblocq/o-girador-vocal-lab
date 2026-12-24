/**
 * lot3And4DemoAndGuide.vitest.test.ts
 * Suite Vitest de validation des Lots 3 (Preset Démo « De Norte a Sul ») et 4 (Guide Interactif Cantador),
 * ainsi que la préservation stricte des exports attendus par `syncCantadorCarnet.mjs`.
 */
import { describe, it, expect, afterEach } from 'vitest';
import {
  createDeNorteASulDemoProject,
  DEMO_TOADA_ID,
  DEMO_TOADA_BPM,
  DEMO_REFERENCE_PITCH_HZ,
  setDemoSessionActive,
  getInMemoryDemoVocalProfile,
} from '../demo/deNorteASulDemo';
import {
  CANTADOR_GUIDE_POLES,
  CANTADOR_ALL_GUIDE_CARDS,
  CANTADOR_PANORAMA,
  resolveGuideMediaUrl,
  mapLivretToGuidePole,
  searchCantadorGuideCards,
} from '../guide';
import { PORTUGUESE_SOUND_CARDS, countMatchingWordsInLines } from '../portugueseSoundCards';
import { VOCAL_GRAMMAR_VERSION } from '../../utils/vocalGrammarV2';
import { ORIXAS_YORUBA_LEXICON } from '../../i18n/lexicon/orixasYorubaLexicon';
import { MARACATU_YORUBA_LEXICON } from '../../i18n/lexicon/maracatuYorubaLexicon';
import { NORDESTE_RITMO_LEXICON } from '../../i18n/lexicon/nordesteRitmoLexicon';
import { INSTRUMENTS_VOZ_LEXICON } from '../../i18n/lexicon/instrumentsVozLexicon';
import { TECHNICAL_VOCAL_LEXICON } from '../../i18n/lexicon/technicalVocalLexicon';
import { demoAndGuideTranslationsFr } from '../../i18n/demoAndGuideTranslationsFr';
import { demoAndGuideTranslationsBr } from '../../i18n/demoAndGuideTranslationsBr';

const RULE0_FORBIDDEN_RE =
  /(?:'Or|O\s+Girador\s+IA|\bIA\b|Intelligence\s+Artificielle|Inteligência\s+Artificial|\bBateria\b|Dancador|Orquestr'Or|Organiz'Or|Sequenci'Or)/i;

describe('Lot 3 — Preset Démo 1-Clic « De Norte a Sul » (100 % hors-ligne)', () => {
  afterEach(() => {
    setDemoSessionActive(false);
  });

  it('construit un projet complet à 88 BPM en Ré Mineur avec 12 créneaux alternés Puxador → Coro', () => {
    const project = createDeNorteASulDemoProject();

    expect(project.id).toBe(DEMO_TOADA_ID);
    expect(project.title).toBe('De Norte a Sul');
    expect(project.bpm).toBe(DEMO_TOADA_BPM);
    expect(project.timeSignature).toBe('4/4');
    expect(project.sungScaleRoot).toBe('D');
    expect(project.sungScaleMode).toBe('minor');
    expect(project.troupeScaleRoot).toBe('D');
    expect(project.referencePitchHz).toBe(DEMO_REFERENCE_PITCH_HZ);
    expect(project.grammarVersion).toBe(2);

    expect(project.patterns).toHaveLength(12);
    expect(project.slots).toHaveLength(12);
    project.slots.forEach((slot, idx) => {
      if (idx % 2 === 0) {
        expect(slot.puxadorPatternId).toBe(project.patterns[idx].id);
        expect(slot.coroPatternId).toBeNull();
      } else {
        expect(slot.puxadorPatternId).toBeNull();
        expect(slot.coroPatternId).toBe(project.patterns[idx].id);
      }
    });
  });

  it('génère des buffers PCM et des courbes F0 valides sans NaN sur les 12 patterns', () => {
    const project = createDeNorteASulDemoProject();

    for (const pat of project.patterns) {
      expect(pat.recordedBpm).toBe(88);
      expect(pat.rawAudioSamples).toBeInstanceOf(Float32Array);
      expect(pat.rawAudioSamples!.length).toBeGreaterThan(10000);
      expect(pat.recordingResult?.pcm).toBeInstanceOf(Float32Array);
      expect(pat.recordingResult!.recordedBpm).toBe(88);
      expect(pat.trimEndSec).toBeGreaterThan(pat.trimStartSec);
      expect(Number.isFinite(pat.t1OffsetSec)).toBe(true);
      expect(pat.pack).toBeTruthy();

      let maxAbs = 0;
      for (let i = 0; i < pat.rawAudioSamples!.length; i += 17) {
        const s = pat.rawAudioSamples![i];
        expect(Number.isFinite(s)).toBe(true);
        maxAbs = Math.max(maxAbs, Math.abs(s));
      }
      expect(maxAbs).toBeGreaterThan(0.05);

      expect(pat.rawPitchCurve && pat.rawPitchCurve.length).toBeGreaterThan(20);
      expect(pat.pitchCurve.length).toBe(pat.rawPitchCurve!.length);
      for (const pt of pat.rawPitchCurve!) {
        expect(Number.isFinite(pt.timeSec)).toBe(true);
        expect(Number.isFinite(pt.midiFloat)).toBe(true);
      }
    }
  });

  it('couvre la Grammaire Vocale v2, les accords, le lexique, les QCM, les 6 sons PT-BR et zéro donnée personnelle', () => {
    const project = createDeNorteASulDemoProject();
    const meta = project.toadaMeta!;

    expect(meta.groupId).toBeUndefined();
    expect(meta.parolesOriginales).toContain('<u>');
    expect(meta.rawTxtCode).toContain('0');
    expect(meta.rawTxtCode).toContain('_');
    expect(meta.rawTxtCode).toContain("'");
    expect(meta.traduction?.length).toBeGreaterThan(30);
    expect(meta.anecdote?.length).toBeGreaterThan(30);
    expect(meta.notesLexique!.length).toBeGreaterThanOrEqual(5);
    expect(meta.questionsQcm!.length).toBeGreaterThanOrEqual(3);
    expect(project.globalHarmonyGrid?.measures[0].chordsByBeat[0]).toBe('Dm');
    expect(project.globalHarmonyGrid?.measures[1].chordsByBeat[0]).toBe('A7');

    // Vérification de la présence de triolets, tenues, mélismes et des 6 cartes phonétiques PT-BR
    const allSteps = project.patterns.flatMap((p) => [...p.anacrusisSteps, ...p.mainSteps]);
    expect(allSteps.some((s) => s.tripletSlot === 1)).toBe(true);
    expect(allSteps.some((s) => s.isMelisma && s.syllable === '_')).toBe(true);
    expect(allSteps.some((s) => (s.syllable || '').includes('-'))).toBe(true);

    const lyricLines = project.patterns.map((p) => p.assignedLyricsText || '');
    for (const card of PORTUGUESE_SOUND_CARDS) {
      expect(countMatchingWordsInLines(lyricLines, card.id)).toBeGreaterThan(0);
    }

    // Zéro donnée personnelle ni adhérence pilote ni violation Règle 0
    const serialized = JSON.stringify({ title: project.title, meta });
    expect(serialized).not.toMatch(/samambaia|@|gmail|\buid\b|\bownerId\b/i);
    expect(serialized).not.toMatch(RULE0_FORBIDDEN_RE);
  });

  it('fournit un profil ambitus démo uniquement en mémoire lorsque ?demo=1 est actif', () => {
    setDemoSessionActive(false);
    expect(getInMemoryDemoVocalProfile()).toBeNull();
    setDemoSessionActive(true);
    const prof = getInMemoryDemoVocalProfile();
    expect(prof).not.toBeNull();
    expect(prof!.vocalProfile.lowestSolidNote).toBe('D3');
    expect(prof!.vocalProfile.highestSolidNote).toBe('D4');
  });
});

describe('Lot 4 — Guide Interactif Cantador (Panorama + Pôles 1 à 5, ca-01..ca-16)', () => {
  it('expose exactement Panorama + 5 Pôles et les 16 fiches canoniques ca-01 à ca-16 en parité 1:1 FR | PT-BR', () => {
    expect(CANTADOR_GUIDE_POLES).toHaveLength(6);
    expect(CANTADOR_GUIDE_POLES.map((p) => p.id)).toEqual([
      'panorama', 'pole-1', 'pole-2', 'pole-3', 'pole-4', 'pole-5',
    ]);
    expect(CANTADOR_PANORAMA.pillars).toHaveLength(4);
    expect(CANTADOR_PANORAMA.tracks).toHaveLength(2);
    expect(CANTADOR_ALL_GUIDE_CARDS).toHaveLength(16);

    const expectedIds = Array.from({ length: 16 }, (_, i) => `ca-${String(i + 1).padStart(2, '0')}`);
    expect(CANTADOR_ALL_GUIDE_CARDS.map((c) => c.id)).toEqual(expectedIds);

    for (const card of CANTADOR_ALL_GUIDE_CARDS) {
      expect(card.title.fr.trim().length).toBeGreaterThan(5);
      expect(card.title.pt.trim().length).toBeGreaterThan(5);
      expect(card.goal.fr.trim().length).toBeGreaterThan(10);
      expect(card.goal.pt.trim().length).toBeGreaterThan(10);
      expect(card.context.fr.trim().length).toBeGreaterThan(10);
      expect(card.context.pt.trim().length).toBeGreaterThan(10);
      expect(card.tip.fr.trim().length).toBeGreaterThan(10);
      expect(card.tip.pt.trim().length).toBeGreaterThan(10);
      expect(card.steps.fr.length).toBeGreaterThanOrEqual(3);
      expect(card.steps.fr.length).toBeLessThanOrEqual(5);
      expect(card.steps.pt.length).toBe(card.steps.fr.length);

      expect(card.media.urlLight).toMatch(new RegExp(`^/guide/${card.id}-light\\.(webp|webm)$`));
      expect(card.media.urlDark).toMatch(new RegExp(`^/guide/${card.id}-dark\\.(webp|webm)$`));
      expect(resolveGuideMediaUrl(card.media, 'light')).toBe(card.media.urlLight);
      expect(resolveGuideMediaUrl(card.media, 'dark')).toBe(card.media.urlDark);
    }
  });

  it('porte les 4 identifiants de ponts canoniques dans le Pôle 5 et respecte strictement la Règle 0', () => {
    const pole5 = CANTADOR_GUIDE_POLES.find((p) => p.id === 'pole-5')!;
    expect(pole5.cards.map((c) => c.id)).toEqual(['ca-13', 'ca-14', 'ca-15', 'ca-16']);
    expect(pole5.cards.map((c) => c.bridgeId)).toEqual([
      'pont-organizador-cantador',
      'pont-afinador-cantador',
      'pont-sequenciador-cantador',
      'pont-orquestrador-sso',
    ]);
    expect(pole5.cards[2].bridgeAlias).toBe('pont-cantador-sequenciador');
    expect(pole5.cards[3].bridgeAlias).toBe('pont-orquestrador-sso-axe');

    expect(mapLivretToGuidePole('structure', false)).toBe('pole-1');
    expect(mapLivretToGuidePole('melodia', false)).toBe('pole-2');
    expect(mapLivretToGuidePole('treino', false)).toBe('pole-3');
    expect(mapLivretToGuidePole('structure', true)).toBe('pole-3');
    expect(searchCantadorGuideCards('referencePitchHz').length).toBeGreaterThanOrEqual(2);

    const fullText = JSON.stringify({
      panorama: CANTADOR_PANORAMA,
      poles: CANTADOR_GUIDE_POLES,
      trFr: demoAndGuideTranslationsFr,
      trBr: demoAndGuideTranslationsBr,
    });
    expect(fullText).not.toMatch(RULE0_FORBIDDEN_RE);
  });

  it('préserve intactes les exportations exigées par syncCantadorCarnet.mjs', () => {
    expect(PORTUGUESE_SOUND_CARDS).toHaveLength(6);
    expect(VOCAL_GRAMMAR_VERSION).toBe(2);

    const uniqueMap = new Map<string, unknown>();
    for (const item of [
      ...ORIXAS_YORUBA_LEXICON,
      ...MARACATU_YORUBA_LEXICON,
      ...NORDESTE_RITMO_LEXICON,
      ...INSTRUMENTS_VOZ_LEXICON,
      ...TECHNICAL_VOCAL_LEXICON,
    ]) {
      if (item?.id && !uniqueMap.has(item.id)) uniqueMap.set(item.id, item);
    }
    expect(uniqueMap.size).toBe(31);
    expect(Object.keys(demoAndGuideTranslationsFr).sort()).toEqual(
      Object.keys(demoAndGuideTranslationsBr).sort()
    );
  });
});
