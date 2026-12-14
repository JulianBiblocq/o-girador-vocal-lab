/**
 * palierBSsoAndStorageMetadata.test.ts
 * Tests unitaires du Palier B pour Cantador :
 * 1. Émetteur SSO sortant (`getCrossAppAuthToken`) et repli gracieux invité / erreur.
 * 2. Métadonnées Storage `vocalRecordings/*` (`ownerId`, `groupId`) pour `storage.rules` v1.2.0.
 * 3. Neutralité multi-univers (0 adhérence `samambaia` dans src/ hors tests) & compatibilité casse legacy.
 * 4. Manifeste PWA & `<title>` Cantador.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSsoTargetUrl, launchCrossAppWithSso } from '../../services/crossAppSsoService';
import { buildVocalRecordingUploadMetadata } from '../../services/toadaPublishHelpers';
import { buildGroupCandidates } from '../../services/activeTenantResolver';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');
const SRC_ROOT = path.join(REPO_ROOT, 'src');

function walkNonTestSrcFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue;
      walkNonTestSrcFiles(full, acc);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

describe('Palier B — Cantador SSO sortant, Storage customMetadata & Neutralité multi-univers', () => {
  it('1. injecte ssoToken si connecté et replie gracieusement vers l URL directe en mode invité ou erreur', async () => {
    assert.equal(
      buildSsoTargetUrl('https://sequenciador.o-girador.com/?loadPreset=p1', 'tok_xyz'),
      'https://sequenciador.o-girador.com/?loadPreset=p1&ssoToken=tok_xyz'
    );
    assert.equal(
      buildSsoTargetUrl('https://organizador.o-girador.com', null),
      'https://organizador.o-girador.com'
    );

    const tab = { closed: false, location: { href: 'about:blank' } };
    const authedUrl = await launchCrossAppWithSso('https://organizador.o-girador.com', {
      appKey: 'organizador',
      deps: {
        isAuthenticated: () => true,
        isOnline: () => true,
        requestToken: async () => 'jwt_mestre_99',
        openWindow: () => tab as unknown as Window,
      },
    });
    assert.equal(authedUrl, 'https://organizador.o-girador.com/?ssoToken=jwt_mestre_99');
    assert.equal(tab.location.href, 'https://organizador.o-girador.com/?ssoToken=jwt_mestre_99');

    // Repli en erreur callable
    const errTab = { closed: false, location: { href: 'about:blank' } };
    const errUrl = await launchCrossAppWithSso('https://sequenciador.o-girador.com/?loadPreset=p2', {
      appKey: 'sequenciador',
      deps: {
        isAuthenticated: () => true,
        isOnline: () => true,
        requestToken: async () => {
          throw new Error('network');
        },
        openWindow: () => errTab as unknown as Window,
      },
    });
    assert.equal(errUrl, 'https://sequenciador.o-girador.com/?loadPreset=p2');
    assert.equal(errTab.location.href, 'https://sequenciador.o-girador.com/?loadPreset=p2');

    // Mode invité non connecté -> pas d appel callable
    let called = false;
    const opened: string[] = [];
    const guestUrl = await launchCrossAppWithSso('https://organizador.o-girador.com', {
      appKey: 'organizador',
      deps: {
        isAuthenticated: () => false,
        isOnline: () => true,
        requestToken: async () => {
          called = true;
          return 'nope';
        },
        openWindow: (url) => {
          opened.push(url);
          return {} as Window;
        },
      },
    });
    assert.equal(called, false);
    assert.equal(guestUrl, 'https://organizador.o-girador.com');
    assert.deepEqual(opened, ['https://organizador.o-girador.com']);
  });

  it('2. renseigne customMetadata ownerId + groupId (minuscule) pour vocalRecordings/*', () => {
    const meta = buildVocalRecordingUploadMetadata('uid_mestre_42', 'Nacao-Norte');
    assert.equal(meta.contentType, 'audio/wav');
    assert.deepEqual(meta.customMetadata, { ownerId: 'uid_mestre_42', groupId: 'nacao-norte' });

    const ownerOnly = buildVocalRecordingUploadMetadata('uid_solo_7', '');
    assert.deepEqual(ownerOnly.customMetadata, { ownerId: 'uid_solo_7' });

    const empty = buildVocalRecordingUploadMetadata(null, null);
    assert.equal(empty.customMetadata, undefined);
  });

  it('3. garantit 0 adhérence pilote dans src/ (hors tests) et la rétrocompatibilité de casse générique', () => {
    const prodFiles = walkNonTestSrcFiles(SRC_ROOT);
    const matches: string[] = [];
    for (const file of prodFiles) {
      const content = fs.readFileSync(file, 'utf8');
      if (/samambaia/i.test(content)) {
        matches.push(path.relative(SRC_ROOT, file));
      }
    }
    assert.deepEqual(matches, [], `Occurrences résiduelles détectées dans src/: ${matches.join(', ')}`);

    assert.deepEqual(buildGroupCandidates('bantu'), ['bantu', 'Bantu', 'BANTU']);
    assert.deepEqual(buildGroupCandidates('Nacao-Sol'), ['Nacao-Sol', 'nacao-sol', 'Nacao-sol', 'NACAO-SOL']);
  });

  it('4. certifie le titre HTML, le manifeste PWA Cantador et la langue', () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
    assert.ok(html.includes('<title>O Girador — Cantador</title>'));
    assert.ok(html.includes('property="og:title"'));

    const manifest = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'public/manifest.webmanifest'), 'utf8')
    ) as { name: string; short_name: string; lang?: string };
    assert.equal(manifest.name, 'O Girador — Cantador');
    assert.equal(manifest.short_name, 'Cantador');
    assert.equal(manifest.lang, 'fr');
  });
});
