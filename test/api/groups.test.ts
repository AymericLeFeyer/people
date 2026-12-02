// Groupes de contacts : modifiables, ordonnables, avec leur seuil.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { type TestServer, startServer } from '../helpers/server.ts';

let s: TestServer;
before(async () => { s = await startServer(); });
after(() => s.stop());

const groups = async () => (await s.api('GET', '/api/groups')).body;

test('une base neuve a les groupes de départ, dans l\'ordre, avec leur seuil', async () => {
  const g = await groups();
  assert.deepEqual(g.map((x) => [x.label, x.days, x.count]), [
    ['Famille proche', 30, 0], ['Amis proches', 30, 0], ['Famille', 90, 0], ['Amis', 90, 0], ['Connaissances', 180, 0],
  ]);
});

test('créer, renommer et régler un groupe', async () => {
  const r = await s.api('POST', '/api/groups', { label: '  Collègues ', days: 60 });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.label, r.body.days], ['Collègues', 60]);
  assert.equal((await groups()).at(-1).id, r.body.id, 'un nouveau groupe arrive en dernier');
  const u = await s.api('PUT', `/api/groups/${r.body.id}`, { label: 'Boulot', days: null });
  assert.deepEqual([u.body.label, u.body.days], ['Boulot', null]);
});

test('un groupe doit avoir un nom ; un groupe inconnu renvoie 404', async () => {
  assert.equal((await s.api('POST', '/api/groups', { label: '  ' })).status, 400);
  const [g] = await groups();
  assert.equal((await s.api('PUT', `/api/groups/${g.id}`, { label: '' })).status, 400);
  assert.equal((await s.api('PUT', '/api/groups/999999', { label: 'X' })).status, 404);
  assert.equal((await s.api('DELETE', '/api/groups/999999')).status, 404);
});

test('réordonner les groupes demande la liste complète', async () => {
  const ids = (await groups()).map((g) => g.id);
  const reversed = [...ids].reverse();
  const r = await s.api('PUT', '/api/groups/order', { ids: reversed });
  assert.equal(r.status, 200);
  assert.deepEqual((await groups()).map((g) => g.id), reversed);
  assert.equal((await s.api('PUT', '/api/groups/order', { ids: reversed.slice(1) })).status, 400);
  assert.equal((await s.api('PUT', '/api/groups/order', { ids: [...reversed.slice(1), reversed[1]] })).status, 400);
  assert.equal((await s.api('PUT', '/api/groups/order', { ids: 'tous' })).status, 400);
  await s.api('PUT', '/api/groups/order', { ids });
});

test('supprimer un groupe laisse ses contacts sans groupe', async () => {
  const g = (await s.api('POST', '/api/groups', { label: 'Éphémère', days: 10 })).body;
  const c = (await s.api('POST', '/api/contacts', { first_name: 'Zoé', group_id: g.id })).body;
  assert.equal((await groups()).find((x) => x.id === g.id).count, 1);
  assert.equal((await s.api('DELETE', `/api/groups/${g.id}`)).status, 200);
  const after = (await s.api('GET', `/api/contacts/${c.id}`)).body.contact;
  assert.equal(after.group_id, null);
  assert.equal(after.threshold, null);
});
