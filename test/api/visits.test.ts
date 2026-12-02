import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { type TestServer, startServer, isoDay, daysFromNow } from '../helpers/server.ts';

let s: TestServer, alice: any, bob: any;
before(async () => {
  s = await startServer();
  alice = (await s.api('POST', '/api/contacts', { first_name: 'Alice' })).body;
  bob = (await s.api('POST', '/api/contacts', { first_name: 'Bob' })).body;
});
after(() => s.stop());

const visitsOf = async (c: { id: number }): Promise<any[]> => (await s.api('GET', `/api/contacts/${c.id}`)).body.visits;

test('une visite avec plusieurs contacts crée une visite par contact, partageant un même groupe', async () => {
  const r = await s.api('POST', '/api/visits', { contact_ids: [alice.id, bob.id], date: '2025-03-15', note: 'Pique-nique' });
  assert.equal(r.status, 200);
  assert.equal(r.body.length, 2);
  const [va] = (await visitsOf(alice)).filter((v) => v.note === 'Pique-nique');
  const [vb] = (await visitsOf(bob)).filter((v) => v.note === 'Pique-nique');
  assert.equal(va.date, '2025-03-15');
  assert.equal(va.kind, 'visit');
  assert.ok(va.group_key);
  assert.equal(va.group_key, vb.group_key);
});

test('une visite sans date valide est datée d\'aujourd\'hui', async () => {
  await s.api('POST', '/api/visits', { contact_id: alice.id, date: 'hier', note: 'sans date' });
  const v = (await visitsOf(alice)).find((x) => x.note === 'sans date');
  assert.equal(v.date, isoDay(daysFromNow(0)));
});

test('une prise de nouvelles est enregistrée comme telle', async () => {
  await s.api('POST', '/api/visits', { contact_id: bob.id, date: '2025-04-01', kind: 'news', note: 'SMS' });
  assert.equal((await visitsOf(bob)).find((x) => x.note === 'SMS').kind, 'news');
});

test('une visite sans contact ou avec un contact inconnu est refusée, sans rien enregistrer', async () => {
  assert.equal((await s.api('POST', '/api/visits', { contact_ids: [] })).status, 400);
  const before = (await visitsOf(alice)).length;
  const r = await s.api('POST', '/api/visits', { contact_ids: [alice.id, 999999], date: '2025-05-05' });
  assert.equal(r.status, 400);
  assert.equal((await visitsOf(alice)).length, before, 'aucune visite partielle');
});

test('modifier une visite : date, note, type', async () => {
  const [id] = (await s.api('POST', '/api/visits', { contact_id: alice.id, date: '2025-06-01' })).body;
  const r = await s.api('PUT', `/api/visits/${id}`, { date: '2025-06-02', note: 'Resto', kind: 'news' });
  assert.equal(r.status, 200);
  const v = (await visitsOf(alice)).find((x) => x.id === id);
  assert.deepEqual([v.date, v.note, v.kind], ['2025-06-02', 'Resto', 'news']);
});

test('une date invalide en modification est refusée', async () => {
  const [id] = (await s.api('POST', '/api/visits', { contact_id: alice.id, date: '2025-06-01' })).body;
  assert.equal((await s.api('PUT', `/api/visits/${id}`, { date: '01/06/2025' })).status, 400);
});

test('modifier ou supprimer une visite inexistante renvoie 404', async () => {
  assert.equal((await s.api('PUT', '/api/visits/999999', { note: 'x' })).status, 404);
  assert.equal((await s.api('DELETE', '/api/visits/999999')).status, 404);
});

test('supprimer une visite', async () => {
  const [id] = (await s.api('POST', '/api/visits', { contact_id: bob.id, date: '2025-07-01', note: 'à effacer' })).body;
  assert.equal((await s.api('DELETE', `/api/visits/${id}`)).status, 200);
  assert.ok(!(await visitsOf(bob)).some((x) => x.id === id));
});

test('une date de visite impossible (2025-02-30) est refusée', async () => {
  const [id] = (await s.api('POST', '/api/visits', { contact_id: alice.id, date: '2025-06-01' })).body;
  assert.equal((await s.api('PUT', `/api/visits/${id}`, { date: '2025-02-30' })).status, 400);
});
