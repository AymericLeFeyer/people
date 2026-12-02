import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { type TestServer, startServer } from '../helpers/server.ts';

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const HTML_B64 = Buffer.from('<script>alert(document.cookie)</script>').toString('base64');

let s: TestServer;
before(async () => { s = await startServer(); });
after(() => s.stop());

const names = async () => (await s.api('GET', '/api/contacts')).body.map((c) => c.first_name).sort();

describe('import', () => {
  test('une colonne inconnue dans le fichier est refusée, sans rien effacer', async () => {
    await s.api('POST', '/api/import', { contacts: [{ id: 1, first_name: 'Témoin' }] });
    const evil = { contacts: [{ id: 2, first_name: 'x', "first_name) VALUES ('pwn'); DROP TABLE gifts; --": 1 }] };
    const r = await s.api('POST', '/api/import', evil);
    assert.equal(r.status, 400);
    assert.deepEqual(await names(), ['Témoin']);
    assert.equal((await s.api('GET', '/api/gifts')).status, 200, 'la table des cadeaux existe toujours');
  });

  test('une valeur qui n\'est pas simple (objet, liste) est refusée en 400', async () => {
    const r = await s.api('POST', '/api/import', { contacts: [{ id: 3, first_name: { $gt: '' } }] });
    assert.equal(r.status, 400);
  });

  test('une ligne qui n\'est pas un objet est refusée en 400', async () => {
    assert.equal((await s.api('POST', '/api/import', { contacts: ['Alice'] })).status, 400);
    assert.equal((await s.api('POST', '/api/import', { contacts: [], visits: 'nope' })).status, 400);
  });

  test('une « photo » qui n\'est pas une image est refusée', async () => {
    const r = await s.api('POST', '/api/import', {
      contacts: [{ id: 4, first_name: 'Piège', photo: '/photos/x.html' }],
      photos: { 'x.html': HTML_B64 },
    });
    assert.equal(r.status, 400);
    assert.equal((await s.raw('/photos/x.html')).status, 404);
    assert.deepEqual(await names(), ['Témoin']);
  });

  test('une photo importée est enregistrée sous un nom choisi par le serveur', async () => {
    const r = await s.api('POST', '/api/import', {
      contacts: [{ id: 5, first_name: 'Image', photo: '/photos/../../evil.svg' }],
      photos: { 'evil.svg': PNG_B64 },
    });
    assert.equal(r.status, 200);
    const c = (await s.api('GET', '/api/contacts/5')).body.contact;
    assert.match(c.photo, /^\/photos\/5-[\w-]+\.png$/);
    const img = await s.raw(c.photo);
    assert.equal(img.headers.get('content-type'), 'image/png');
  });
});

describe('photos', () => {
  test('un fichier présenté comme PNG mais qui n\'en est pas un est refusé', async () => {
    const c = (await s.api('POST', '/api/contacts', { first_name: 'Faux' })).body;
    const r = await s.api('POST', `/api/contacts/${c.id}/photo`, { dataUrl: `data:image/png;base64,${HTML_B64}` });
    assert.equal(r.status, 400);
  });

  test('les photos sont servies sans possibilité de deviner un autre type', async () => {
    const c = (await s.api('POST', '/api/contacts', { first_name: 'Vraie' })).body;
    const { photo } = (await s.api('POST', `/api/contacts/${c.id}/photo`, { dataUrl: `data:image/png;base64,${PNG_B64}` })).body;
    assert.equal((await s.raw(photo)).headers.get('x-content-type-options'), 'nosniff');
  });
});

describe('en-têtes de sécurité', () => {
  test('les pages et l\'API interdisent l\'intégration et le reniflage de type', async () => {
    for (const p of ['/', '/api/meta']) {
      const h = (await s.raw(p)).headers;
      assert.equal(h.get('x-content-type-options'), 'nosniff', p);
      assert.match(h.get('content-security-policy') || '', /frame-ancestors 'none'/, p);
      assert.match(h.get('content-security-policy') || '', /script-src 'self'(;|$)/, p);
      assert.equal(h.get('referrer-policy'), 'same-origin', p);
    }
  });
});
