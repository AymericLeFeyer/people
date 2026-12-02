// Calendrier : anniversaires (avec l'état du cadeau) et Noëls d'une période.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { type TestServer, startServer } from '../helpers/server.ts';

let s: TestServer;
let a, b, c;
before(async () => {
  s = await startServer();
  const contact = async (body: Record<string, unknown>) => (await s.api('POST', '/api/contacts', body)).body;
  a = await contact({ first_name: 'Ana', birth_month: 3, birth_day: 10, birth_year: 2000, gift_birthday: true });
  b = await contact({ first_name: 'Ben', birth_month: 3, birth_day: 20 });
  c = await contact({ first_name: 'Cid', birth_month: 3, birth_day: 15, gift_birthday: true });
  await s.api('POST', '/api/gifts', { contact_ids: [a.id], occasion: 'birthday', year: 2040, status: 'ordered', description: 'Livre' });
  await s.api('POST', '/api/christmases', { year: 2040, date: '2040-12-24', label: 'Réveillon', guest_ids: [a.id] });
});
after(() => s.stop());

test('les anniversaires de la période, avec l\'âge et l\'état du cadeau', async () => {
  const r = await s.api('GET', '/api/calendar?from=2040-03-01&to=2040-03-31');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.birthdays.map((x) => [x.date, x.name, x.turning, x.gift_state]), [
    ['2040-03-10', 'Ana', 40, 'in_progress'],
    ['2040-03-15', 'Cid', null, 'none'],
    ['2040-03-20', 'Ben', null, 'no_gift'],
  ]);
});

test('une période sur plusieurs années répète les anniversaires', async () => {
  const r = await s.api('GET', '/api/calendar?from=2040-03-12&to=2041-03-12');
  assert.deepEqual(r.body.birthdays.map((x) => x.date), ['2040-03-15', '2040-03-20', '2041-03-10']);
});

test('les Noëls de la période, avec leurs invités', async () => {
  const r = await s.api('GET', '/api/calendar?from=2040-12-01&to=2040-12-31');
  assert.deepEqual(r.body.christmases.map((x) => [x.date, x.label, x.guest_ids]), [['2040-12-24', 'Réveillon', [a.id]]]);
});

test('une période invalide ou trop longue est refusée', async () => {
  for (const q of ['from=2040-03-31&to=2040-03-01', 'from=hier&to=2040-03-01', 'from=2040-01-01&to=2045-01-01']) {
    assert.equal((await s.api('GET', `/api/calendar?${q}`)).status, 400, q);
  }
  assert.equal((await s.api('GET', '/api/calendar')).status, 200, 'le mois en cours par défaut');
});
