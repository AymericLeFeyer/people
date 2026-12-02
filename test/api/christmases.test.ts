// Noëls partagés : un événement (année, date, libellé) et ses invités.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { type TestServer, startServer } from '../helpers/server.ts';

let s: TestServer;
let anne, bruno, chloe;
before(async () => {
  s = await startServer();
  const c = async (first_name: string) => (await s.api('POST', '/api/contacts', { first_name, gift_christmas: true })).body;
  anne = await c('Anne'); bruno = await c('Bruno'); chloe = await c('Chloé');
});
after(() => s.stop());

const xmas = async (body: Record<string, unknown>) => {
  const r = await s.api('POST', '/api/christmases', body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const gift = async (body: Record<string, unknown>) => (await s.api('POST', '/api/gifts', { occasion: 'christmas', year: 2030, description: 'Cadeau', ...body }));

describe('créer et modifier un Noël', () => {
  test('un Noël a des invités', async () => {
    const x = await xmas({ year: 2030, date: '2030-12-24', label: 'Réveillon', guest_ids: [anne.id, bruno.id, anne.id] });
    assert.deepEqual(x.guest_ids, [anne.id, bruno.id].sort((a, b) => a - b));
    assert.deepEqual((await s.api('GET', `/api/christmases?year=2030&contact_id=${bruno.id}`)).body.map((y) => y.id), [x.id]);
  });

  test('deux Noëls identiques (année, date, libellé) sont refusés en 409', async () => {
    await xmas({ year: 2031, date: '2031-12-24', label: 'Chez Mamie' });
    assert.equal((await s.api('POST', '/api/christmases', { year: 2031, date: '2031-12-24', label: 'Chez Mamie' })).status, 409);
    const other = await xmas({ year: 2031, date: '2031-12-25', label: 'Chez Mamie' });
    assert.equal((await s.api('PUT', `/api/christmases/${other.id}`, { date: '2031-12-24' })).status, 409);
  });

  test("la date d'un Noël doit tomber dans son année (ou début janvier suivant)", async () => {
    assert.equal((await s.api('POST', '/api/christmases', { year: 2032, date: '2035-12-24' })).status, 400);
    const late = await xmas({ year: 2032, date: '2033-01-04', label: 'En retard' });
    assert.equal((await s.api('PUT', `/api/christmases/${late.id}`, { year: 2040 })).status, 400);
    assert.equal((await s.api('PUT', `/api/christmases/${late.id}`, { date: '2032-06-01' })).status, 200);
  });

  test('un invité inconnu est refusé', async () => {
    assert.equal((await s.api('POST', '/api/christmases', { year: 2032, date: '2032-12-24', guest_ids: [999999] })).status, 400);
    assert.equal((await s.api('POST', '/api/christmases', { year: 2032, date: '2032-12-24', guest_ids: 'tous' })).status, 400);
  });

  test('compatibilité : créer « pour un contact » rejoint le Noël identique s\'il existe', async () => {
    const a = await xmas({ contact_id: anne.id, year: 2033, date: '2033-12-24' });
    const b = await xmas({ contact_id: chloe.id, year: 2033, date: '2033-12-24' });
    assert.equal(a.id, b.id);
    assert.deepEqual(b.guest_ids, [anne.id, chloe.id]);
  });
});

describe('invités et cadeaux', () => {
  test('un cadeau ne se rattache qu\'à un Noël où tous ses bénéficiaires sont invités', async () => {
    const x = await xmas({ year: 2030, date: '2030-12-25', guest_ids: [anne.id] });
    assert.equal((await gift({ contact_ids: [anne.id], christmas_id: x.id })).status, 200);
    assert.equal((await gift({ contact_ids: [anne.id, chloe.id], christmas_id: x.id })).status, 400);
    assert.equal((await gift({ contact_ids: [anne.id], christmas_id: 999999 })).status, 400);
  });

  test('ajouter puis retirer un invité ; ses cadeaux sont détachés de ce Noël', async () => {
    const x = await xmas({ year: 2030, date: '2030-12-26', guest_ids: [anne.id] });
    const r = await s.api('POST', `/api/christmases/${x.id}/guests`, { contact_ids: [bruno.id] });
    assert.deepEqual(r.body.guest_ids, [anne.id, bruno.id]);
    const g = (await gift({ contact_ids: [bruno.id], christmas_id: x.id })).body;
    const d = await s.api('DELETE', `/api/christmases/${x.id}/guests/${bruno.id}`);
    assert.deepEqual(d.body.guest_ids, [anne.id]);
    assert.equal((await s.api('GET', `/api/gifts/${g.id}`)).body.christmas_id, null);
  });

  test('déplacer un invité emmène ses cadeaux vers l\'autre Noël', async () => {
    const from = await xmas({ year: 2034, date: '2034-12-24', guest_ids: [anne.id, bruno.id] });
    const to = await xmas({ year: 2034, date: '2034-12-25', guest_ids: [chloe.id] });
    const solo = (await gift({ year: 2034, contact_ids: [bruno.id], christmas_id: from.id })).body;
    const shared = (await gift({ year: 2034, contact_ids: [anne.id, bruno.id], christmas_id: from.id })).body;
    const r = await s.api('POST', `/api/christmases/${from.id}/guests/${bruno.id}/move`, { to: to.id });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.from.guest_ids, [anne.id]);
    assert.deepEqual(r.body.to.guest_ids, [bruno.id, chloe.id]);
    assert.equal((await s.api('GET', `/api/gifts/${solo.id}`)).body.christmas_id, to.id);
    assert.equal((await s.api('GET', `/api/gifts/${shared.id}`)).body.christmas_id, null, 'Anne n\'est pas invitée à l\'autre Noël');
    assert.equal((await s.api('POST', `/api/christmases/${from.id}/guests/${chloe.id}/move`, { to: to.id })).status, 404);
    assert.equal((await s.api('POST', `/api/christmases/${from.id}/guests/${anne.id}/move`, { to: 999999 })).status, 400);
  });

  test('fusionner deux Noëls réunit invités et cadeaux', async () => {
    const a = await xmas({ year: 2035, date: '2035-12-24', label: 'A', guest_ids: [anne.id] });
    const b = await xmas({ year: 2035, date: '2035-12-24', label: 'B', guest_ids: [bruno.id] });
    const g = (await gift({ year: 2035, contact_ids: [bruno.id], christmas_id: b.id })).body;
    const r = await s.api('POST', `/api/christmases/${b.id}/merge`, { into: a.id });
    assert.deepEqual(r.body.guest_ids, [anne.id, bruno.id]);
    assert.equal((await s.api('GET', `/api/gifts/${g.id}`)).body.christmas_id, a.id);
    assert.equal((await s.api('GET', `/api/christmases/${b.id}`)).status, 404);
    assert.equal((await s.api('POST', `/api/christmases/${a.id}/merge`, { into: a.id })).status, 400);
  });

  test('supprimer un Noël garde ses cadeaux, sans Noël', async () => {
    const x = await xmas({ year: 2036, date: '2036-12-24', guest_ids: [anne.id] });
    const g = (await gift({ year: 2036, contact_ids: [anne.id], christmas_id: x.id })).body;
    assert.equal((await s.api('DELETE', `/api/christmases/${x.id}`)).status, 200);
    assert.equal((await s.api('GET', `/api/gifts/${g.id}`)).body.christmas_id, null);
    assert.equal((await s.api('DELETE', `/api/christmases/${x.id}`)).status, 404);
  });
});

describe('reprendre les Noëls d\'une année', () => {
  test('les Noëls sont copiés avec leurs invités, dates décalées', async () => {
    await xmas({ year: 2040, date: '2040-12-24', label: 'Réveillon', guest_ids: [anne.id, bruno.id] });
    await xmas({ year: 2040, date: '2041-01-02', label: 'En retard', guest_ids: [chloe.id] });
    const r = await s.api('POST', '/api/christmases/copy', { from_year: 2040, to_year: 2041 });
    assert.equal(r.status, 200);
    const xs = (await s.api('GET', '/api/christmases?year=2041')).body;
    assert.deepEqual(xs.map((x) => [x.date, x.label, x.guest_ids]), [
      ['2041-12-24', 'Réveillon', [anne.id, bruno.id]],
      ['2042-01-02', 'En retard', [chloe.id]],
    ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
  });

  test('copier vers une année qui a déjà des Noëls est refusé en 409', async () => {
    assert.equal((await s.api('POST', '/api/christmases/copy', { from_year: 2040, to_year: 2041 })).status, 409);
    assert.equal((await s.api('POST', '/api/christmases/copy', { from_year: 2040, to_year: 2040 })).status, 400);
    assert.equal((await s.api('POST', '/api/christmases/copy', { from_year: 'x', to_year: 2050 })).status, 400);
  });
});
