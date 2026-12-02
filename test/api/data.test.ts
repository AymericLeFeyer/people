import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { type TestServer, startServer, groupId } from '../helpers/server.ts';

// Plus petit PNG valide (1×1 transparent).
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

let s: TestServer;
before(async () => { s = await startServer(); });
after(() => s.stop());

describe('photos', () => {
  test('envoyer, servir puis supprimer la photo d\'un contact', async () => {
    const c = (await s.api('POST', '/api/contacts', { first_name: 'Photo' })).body;
    const r = await s.api('POST', `/api/contacts/${c.id}/photo`, { dataUrl: `data:image/png;base64,${PNG_B64}` });
    assert.equal(r.status, 200);
    assert.match(r.body.photo, /^\/photos\/.+\.png$/);
    const img = await s.raw(r.body.photo);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await img.arrayBuffer()), Buffer.from(PNG_B64, 'base64'));

    assert.equal((await s.api('DELETE', `/api/contacts/${c.id}/photo`)).status, 200);
    assert.equal((await s.api('GET', `/api/contacts/${c.id}`)).body.contact.photo, null);
  });

  test('une image qui n\'est pas en PNG, JPEG ou WebP est refusée', async () => {
    const c = (await s.api('POST', '/api/contacts', { first_name: 'Photo2' })).body;
    const r = await s.api('POST', `/api/contacts/${c.id}/photo`, { dataUrl: 'data:image/svg+xml;base64,PHN2Zy8+' });
    assert.equal(r.status, 400);
  });

  test('une photo pour un contact inexistant renvoie 404', async () => {
    assert.equal((await s.api('POST', '/api/contacts/999999/photo', { dataUrl: `data:image/png;base64,${PNG_B64}` })).status, 404);
  });

  test('une photo inexistante renvoie 404', async () => {
    assert.equal((await s.raw('/photos/absente.png')).status, 404);
  });
});

describe('export et import', () => {
  test('un export réimporté restitue les mêmes données, photos comprises', async () => {
    const amis = await groupId(s, 'Amis');
    const c = (await s.api('POST', '/api/contacts', { first_name: 'Rond', last_name: 'Point', group_id: amis, gift_christmas: true, interests: 'jardin' })).body;
    await s.api('POST', `/api/contacts/${c.id}/photo`, { dataUrl: `data:image/png;base64,${PNG_B64}` });
    await s.api('POST', '/api/visits', { contact_id: c.id, date: '2025-08-08', note: 'Plage', kind: 'news' });
    const x = (await s.api('POST', '/api/christmases', { contact_id: c.id, year: 2025, date: '2025-12-24', label: 'Réveillon' })).body;
    await s.api('POST', '/api/gifts', { contact_id: c.id, occasion: 'christmas', year: 2025, christmas_id: x.id, description: 'Graines', is_group: true, co_givers: 'Sophie', price: 20, my_share: 10 });
    await s.api('PUT', `/api/groups/${amis}`, { days: 75 });

    const exp = await s.api('GET', '/api/export');
    assert.equal(exp.status, 200);
    assert.equal(exp.body.version, 3);

    await s.api('DELETE', `/api/contacts/${c.id}`);
    await s.api('PUT', `/api/groups/${amis}`, { days: 90 });

    const imp = await s.api('POST', '/api/import', exp.body);
    assert.equal(imp.status, 200, JSON.stringify(imp.body));
    assert.equal(imp.body.contacts, exp.body.contacts.length);

    const back = (await s.api('GET', `/api/contacts/${c.id}`)).body;
    assert.equal(back.contact.name, 'Rond Point');
    assert.equal(back.contact.interests, 'jardin');
    assert.equal(back.visits[0].note, 'Plage');
    assert.equal(back.visits[0].kind, 'news');
    const [g] = back.gifts;
    assert.deepEqual([g.description, g.christmas_id, g.co_givers, g.my_share], ['Graines', x.id, 'Sophie', 10]);
    assert.equal((await s.api('GET', `/api/christmases?contact_id=${c.id}`)).body[0].label, 'Réveillon');
    assert.equal((await s.raw(back.contact.photo)).status, 200);
    assert.equal(back.contact.group_id, amis);
    assert.equal((await s.api('GET', '/api/groups')).body.find((k) => k.id === amis).days, 75);
  });

  test('un import remplace toutes les données existantes', async () => {
    await s.api('POST', '/api/contacts', { first_name: 'Avant' });
    const r = await s.api('POST', '/api/import', { contacts: [{ id: 1, first_name: 'Seul' }] });
    assert.equal(r.status, 200);
    const list = (await s.api('GET', '/api/contacts')).body;
    assert.deepEqual(list.map((c) => c.first_name), ['Seul']);
  });

  test('un fichier sans liste de contacts est refusé, sans rien effacer', async () => {
    const before = (await s.api('GET', '/api/contacts')).body.length;
    assert.equal((await s.api('POST', '/api/import', { foo: 1 })).status, 400);
    assert.equal((await s.api('GET', '/api/contacts')).body.length, before);
  });

  test('un import qui échoue en cours de route ne laisse pas de données à moitié écrites', async () => {
    const before = (await s.api('GET', '/api/contacts')).body.map((c) => c.first_name);
    const r = await s.api('POST', '/api/import', { contacts: [{ id: 7, first_name: 'Ok' }, { id: 7, first_name: 'Doublon' }] });
    assert.notEqual(r.status, 200);
    assert.deepEqual((await s.api('GET', '/api/contacts')).body.map((c) => c.first_name), before);
  });
});

describe('serveur', () => {
  test('la page d\'accueil et les fichiers de l\'interface sont servis', async () => {
    const r = await s.raw('/');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type') ?? '', /text\/html/);
    assert.equal((await s.raw('/assets/app.js')).status, 200);
  });

  test("une adresse de page de l'interface renvoie la page d'accueil (navigation côté client)", async () => {
    for (const p of ['/contacts', '/contacts/12', '/cadeaux/noel?annee=2026', '/admin?google=ok']) {
      const r = await s.raw(p);
      assert.equal(r.status, 200, p);
      assert.match(r.headers.get('content-type') ?? '', /text\/html/, p);
      assert.match(await r.text(), /id="root"/, p);
    }
  });

  test("un fichier absent renvoie 404, sans repli sur la page d'accueil", async () => {
    for (const p of ['/assets/absent.js', '/favicon-absent.png', '/photos/absent.jpg', '/auth/nope']) {
      assert.equal((await s.raw(p)).status, 404, p);
    }
  });

  test("les fichiers versionnés de l'interface sont mis en cache longtemps, la page d'accueil jamais", async () => {
    assert.match((await s.raw('/assets/app.js')).headers.get('cache-control') ?? '', /immutable/);
    assert.match((await s.raw('/contacts')).headers.get('cache-control') ?? '', /no-cache/);
  });

  test('on ne peut pas sortir du dossier public', async () => {
    for (const p of ['/../server.js', '/..%2fserver.js', '/%2e%2e/%2e%2e/package.json', '/photos/..%2f..%2fserver.js']) {
      const r = await s.raw(p);
      assert.equal(r.status, 404, p);
    }
  });

  test('une route d\'API inconnue renvoie 404', async () => {
    assert.equal((await s.api('GET', '/api/nope')).status, 404);
    assert.equal((await s.api('PATCH', '/api/contacts/1')).status, 404);
  });

  test('un JSON invalide est refusé en 400', async () => {
    assert.equal((await s.api('POST', '/api/contacts', '{pas du json')).status, 400);
  });

  test('les métadonnées exposent les groupes et leurs seuils', async () => {
    const m = (await s.api('GET', '/api/meta')).body;
    assert.deepEqual(m.groups.map((c) => c.label), ['Famille proche', 'Amis proches', 'Famille', 'Amis', 'Connaissances']);
    assert.equal(m.google_connected, false);
  });
});
