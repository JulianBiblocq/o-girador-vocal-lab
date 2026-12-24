/**
 * lot5bGuideMediaAssets.vitest.test.ts
 * Contrat de non-régression Lot 5B : vérifie l'alignement 1:1 entre les 16 fiches
 * `CANTADOR_ALL_GUIDE_CARDS` (`ca-01`..`ca-16`) et les 32 fichiers médias physiques dans `public/guide/`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { CANTADOR_ALL_GUIDE_CARDS } from '../guide';

const REPO_ROOT = process.cwd();
const EXPECTED_VIDEO_IDS = new Set(['ca-02', 'ca-03', 'ca-04', 'ca-08', 'ca-09']);

function hasValidWebpHeader(buf: Buffer): boolean {
  return buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
}

function hasValidWebmHeader(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
}

describe('Lot 5B — Intégrité des 32 médias HD du Guide Interactif (public/guide/)', () => {
  it('aligne exactement 5 boucles vidéo (.webm) et 11 images fixes (.webp) sur ca-01..ca-16', () => {
    expect(CANTADOR_ALL_GUIDE_CARDS).toHaveLength(16);

    const videoCards = CANTADOR_ALL_GUIDE_CARDS.filter((c) => c.media.kind === 'video');
    const imageCards = CANTADOR_ALL_GUIDE_CARDS.filter((c) => c.media.kind === 'image');
    expect(videoCards).toHaveLength(5);
    expect(imageCards).toHaveLength(11);

    for (const card of CANTADOR_ALL_GUIDE_CARDS) {
      const expectVideo = EXPECTED_VIDEO_IDS.has(card.id);
      expect(card.media.kind).toBe(expectVideo ? 'video' : 'image');
      const ext = expectVideo ? 'webm' : 'webp';
      expect(card.media.urlLight).toBe(`/guide/${card.id}-light.${ext}`);
      expect(card.media.urlDark).toBe(`/guide/${card.id}-dark.${ext}`);
    }
  });

  it('vérifie la présence physique (> 1024 octets) et les en-têtes binaires des 32 fichiers public/guide/', () => {
    let checkedFiles = 0;

    for (const card of CANTADOR_ALL_GUIDE_CARDS) {
      for (const relUrl of [card.media.urlLight, card.media.urlDark]) {
        const diskPath = path.join(REPO_ROOT, 'public', relUrl.replace(/^\//, ''));
        expect(fs.existsSync(diskPath), `Fichier manquant : ${diskPath}`).toBe(true);

        const stat = fs.statSync(diskPath);
        expect(stat.size, `Fichier trop léger : ${relUrl}`).toBeGreaterThan(1024);

        const header = Buffer.alloc(12);
        const fd = fs.openSync(diskPath, 'r');
        try {
          fs.readSync(fd, header, 0, 12, 0);
        } finally {
          fs.closeSync(fd);
        }

        if (card.media.kind === 'video') {
          expect(hasValidWebmHeader(header), `En-tête WebM/EBML invalide : ${relUrl}`).toBe(true);
        } else {
          expect(hasValidWebpHeader(header), `En-tête RIFF/WEBP invalide : ${relUrl}`).toBe(true);
        }
        checkedFiles++;
      }
    }

    expect(checkedFiles).toBe(32);
  });
});
