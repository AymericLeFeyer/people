import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { type TestServer, startServer } from '../helpers/server.ts';

let s: TestServer, alice: any, bob: any;
before(async () => {
  s = await startServer();
  alice = (await s.api('POST', '/api/contacts', { first_name: 'Alice', gift_christmas: true })).body;
  bob = (await s.api('POST', '/api/contacts', { first_name: 'Bob' })).body;
});
after(() => s.stop());

const newGift = async (body: Record<string, unknown>) => {
  const r = await s.api('POST', '/api/gifts', body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};

describe('création d\'un cadeau', () => {
  test('un cadeau offert garde son occasion, son année, son statut et son prix', async () => {
    const g = await newGift({ contact_id: alice.id, occasion: 'birthday', year: 2025, status: 'idea', description: 'Puzzle', price: 25.5 });
    assert.deepEqual([g.direction, g.occasion, g.year, g.status, g.description, g.price], ['given', 'birthday', 2025, 'idea', 'Puzzle', 25.5]);
  });

  test('un cadeau doit être décrit', async () => {
    assert.equal((await s.api('POST', '/api/gifts', { contact_id: alice.id, description: '  ' })).status, 400);
  });

  test('un cadeau pour un contact inconnu est refusé', async () => {
    assert.equal((await s.api('POST', '/api/gifts', { contact_id: 999999, description: 'X' })).status, 400);
    assert.equal((await s.api('POST', '/api/gifts', { description: 'X' })).status, 400);
  });

  test('une occasion ou un statut inconnus prennent une valeur par défaut', async () => {
    const g = await newGift({ contact_id: alice.id, occasion: 'pâques', status: 'volé', description: 'Œuf' });
    assert.equal(g.occasion, 'other');
    assert.equal(g.status, 'given');
  });

  test('l\'ancien statut « acheté » devient « commandé »', async () => {
    assert.equal((await newGift({ contact_id: alice.id, status: 'bought', description: 'Vieux' })).status, 'ordered');
  });

  test('un cadeau reçu est toujours au statut offert et n\'est rattaché à aucun Noël', async () => {
    const g = await newGift({ contact_id: bob.id, direction: 'received', occasion: 'christmas', status: 'idea', christmas_id: 12, description: 'Écharpe' });
    assert.equal(g.direction, 'received');
    assert.equal(g.status, 'given');
    assert.equal(g.christmas_id, null);
  });

  test('un cadeau non groupé n\'a ni co-donateurs ni part', async () => {
    const g = await newGift({ contact_id: alice.id, description: 'Seul', is_group: false, co_givers: 'Papa', my_share: 10, price: 30 });
    assert.equal(g.is_group, 0);
    assert.equal(g.co_givers, null);
    assert.equal(g.my_share, null);
  });

  test('un cadeau groupé garde ses co-donateurs et ma part', async () => {
    const g = await newGift({ contact_id: alice.id, description: 'Vélo', is_group: true, co_givers: 'Papa, Sophie', price: 300, my_share: 100 });
    assert.deepEqual([g.is_group, g.co_givers, g.price, g.my_share], [1, 'Papa, Sophie', 300, 100]);
  });

  test('un prix négatif est refusé', async () => {
    assert.equal((await s.api('POST', '/api/gifts', { contact_id: alice.id, description: 'X', price: -5 })).status, 400);
  });
});

describe('modification, filtres et suppression', () => {
  test('faire avancer le statut d\'un cadeau', async () => {
    const g = await newGift({ contact_id: alice.id, status: 'idea', description: 'Lampe' });
    for (const st of ['ordered', 'received', 'wrapped', 'given']) {
      const r = await s.api('PUT', `/api/gifts/${g.id}`, { status: st });
      assert.equal(r.status, 200);
      assert.equal(r.body.status, st);
    }
  });

  test('modifier un cadeau inexistant renvoie 404', async () => {
    assert.equal((await s.api('PUT', '/api/gifts/999999', { status: 'given' })).status, 404);
  });

  test('filtrer les cadeaux par contact, sens, occasion et année', async () => {
    await newGift({ contact_id: bob.id, direction: 'given', occasion: 'christmas', year: 2023, description: 'Filtre-1' });
    await newGift({ contact_id: bob.id, direction: 'given', occasion: 'birthday', year: 2023, description: 'Filtre-2' });
    const r = await s.api('GET', `/api/gifts?contact_id=${bob.id}&direction=given&occasion=christmas&year=2023`);
    assert.deepEqual(r.body.map((g) => g.description), ['Filtre-1']);
    assert.equal(r.body[0].first_name, 'Bob');
  });

  test("le prénom composé d'un bénéficiaire n'est pas coupé dans la liste des cadeaux", async () => {
    const jp = (await s.api('POST', '/api/contacts', { first_name: 'Jean Pierre', last_name: 'Martin' })).body;
    await newGift({ contact_id: jp.id, description: 'Prénom composé' });
    const [g] = (await s.api('GET', `/api/gifts?contact_id=${jp.id}`)).body;
    assert.deepEqual([g.first_name, g.last_name], ['Jean Pierre', 'Martin']);
  });

  test('supprimer un cadeau', async () => {
    const g = await newGift({ contact_id: alice.id, description: 'À jeter' });
    assert.equal((await s.api('DELETE', `/api/gifts/${g.id}`)).status, 200);
    assert.ok(!(await s.api('GET', `/api/gifts?contact_id=${alice.id}`)).body.some((x) => x.id === g.id));
  });

  test('supprimer un cadeau inexistant renvoie 404', async () => {
    assert.equal((await s.api('DELETE', '/api/gifts/999999')).status, 404);
  });

  test('rattacher un cadeau à un contact inexistant est refusé en 400', async () => {
    const g = await newGift({ contact_id: alice.id, description: 'Orphelin' });
    assert.equal((await s.api('PUT', `/api/gifts/${g.id}`, { contact_id: 999999 })).status, 400);
  });
});

describe('dates de Noël', () => {
  test('un contact peut avoir plusieurs Noëls la même année, et un cadeau est rattaché à l\'un d\'eux', async () => {
    const x1 = (await s.api('POST', '/api/christmases', { contact_id: alice.id, year: 2026, date: '2026-12-24', label: 'Réveillon' })).body;
    const x2 = (await s.api('POST', '/api/christmases', { contact_id: alice.id, year: 2026, date: '2026-12-25', label: 'Déjeuner' })).body;
    const listed = (await s.api('GET', `/api/christmases?contact_id=${alice.id}&year=2026`)).body;
    assert.deepEqual(listed.map((x) => x.label), ['Réveillon', 'Déjeuner']);
    const g = await newGift({ contact_id: alice.id, occasion: 'christmas', year: 2026, christmas_id: x2.id, description: 'Pull' });
    assert.equal(g.christmas_id, x2.id);
    assert.ok(x1.id);
  });

  test('une date de Noël invalide est refusée', async () => {
    assert.equal((await s.api('POST', '/api/christmases', { contact_id: alice.id, year: 2026, date: '25/12/2026' })).status, 400);
  });

  test('modifier une date de Noël ; une date inexistante renvoie 404', async () => {
    const x = (await s.api('POST', '/api/christmases', { contact_id: bob.id, year: 2026, date: '2026-12-24' })).body;
    const r = await s.api('PUT', `/api/christmases/${x.id}`, { date: '2026-12-26', label: 'Lendemain' });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.date, r.body.label, r.body.guest_ids], ['2026-12-26', 'Lendemain', [bob.id]]);
    assert.equal((await s.api('PUT', '/api/christmases/999999', { date: '2026-12-26' })).status, 404);
  });

  test('supprimer une date de Noël conserve ses cadeaux, sans date', async () => {
    const x = (await s.api('POST', '/api/christmases', { contact_id: alice.id, year: 2027, date: '2027-12-24' })).body;
    const g = await newGift({ contact_id: alice.id, occasion: 'christmas', year: 2027, christmas_id: x.id, description: 'Gardé' });
    assert.equal((await s.api('DELETE', `/api/christmases/${x.id}`)).status, 200);
    const after = (await s.api('GET', `/api/gifts?contact_id=${alice.id}&year=2027`)).body.find((y) => y.id === g.id);
    assert.equal(after.christmas_id, null);
  });

  test('une date de Noël pour un contact inconnu est refusée en 400', async () => {
    assert.equal((await s.api('POST', '/api/christmases', { contact_id: 999999, year: 2026, date: '2026-12-24' })).status, 400);
  });
});
