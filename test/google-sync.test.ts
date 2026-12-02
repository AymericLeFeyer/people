// Synchro Google avec un faux Google : aucun appel réseau.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let db, google, logic;
const calls: string[] = [];
const events = new Map();

before(async () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'people-google-'));
  db = await import('../server/db.ts');
  google = await import('../server/google.ts');
  logic = await import('../server/logic.ts');

  globalThis.fetch = (async (input: string | URL | Request, opts: RequestInit = {}) => {
    const url = String(input); const method = opts.method || 'GET'; calls.push(`${method} ${url.split('?')[0]}`);
    const json = (o, status = 200) => ({ ok: status < 400, status, json: async () => o, text: async () => JSON.stringify(o) });
    if (url.includes('oauth2.googleapis.com/token')) return json({ access_token: 'AT', expires_in: 3600 });
    if (url.includes('people.googleapis.com')) return json({ connections: [
      { resourceName: 'people/1', names: [{ givenName: 'Alice', familyName: 'Durand' }], emailAddresses: [{ value: 'alice@x.com' }], birthdays: [{ date: { month: 5, day: 17, year: 1990 } }] },
      { resourceName: 'people/2', names: [{ givenName: 'Nouveau', familyName: 'Venu' }], phoneNumbers: [{ value: '0601' }] }] });
    if (url.includes('/calendar/v3/')) return json({ items: [...events.values()] });
    return json({}, 404);
  }) as typeof fetch;
});

test('la synchro importe les contacts et transforme les événements passés en visites, sans écrire dans Google', async () => {
  const { insert, all, get, setSetting } = db;
  const yesterday = logic.addDays(logic.ymd(logic.today()), -1);
  const day = { start: { date: yesterday }, end: { date: logic.addDays(yesterday, 1) } };
  events.set('ext1', { id: 'ext1', status: 'confirmed', summary: 'Café', ...day, attendees: [{ email: 'me@x.com', self: true }, { email: 'alice@x.com' }] });
  events.set('ext2', { id: 'ext2', status: 'confirmed', summary: 'Dîner avec Bob Martin', ...day });
  events.set('ext3', { id: 'ext3', status: 'confirmed', summary: 'Réunion', ...day, attendees: [{ email: 'alice@x.com' }, { email: 'me@x.com', self: true, responseStatus: 'declined' }] });
  events.set('bd1', { id: 'bd1', status: 'confirmed', summary: 'Anniversaire de Bob Martin', ...day });
  events.set('bd2', { id: 'bd2', status: 'confirmed', summary: 'Fête', eventType: 'birthday', ...day, attendees: [{ email: 'alice@x.com' }] });

  setSetting('google', { client_id: 'a', client_secret: 'b', tokens: { access_token: 'AT', refresh_token: 'RT', expires_at: Date.now() + 1e6 } });
  const alice = insert('contacts', { first_name: 'Alice', last_name: 'Durand', email: 'alice@x.com' });
  const bob = insert('contacts', { first_name: 'Bob', last_name: 'Martin', birth_month: 3, birth_day: 2 });
  insert('visits', { contact_id: bob, date: '2026-10-01', note: 'Ciné', source: 'manual' });
  insert('visits', { contact_id: bob, date: yesterday, note: 'Anniversaire de Bob', source: 'google', google_event_id: 'old' });

  const r = await google.syncAll();
  assert.deepEqual(r.errors, []);
  assert.equal(r.contacts.created, 1, 'Alice existe déjà (email) : seul « Nouveau » est créé');
  assert.equal(get('SELECT birth_month AS m FROM contacts WHERE id=?', alice).m, 5);
  const v = all('SELECT * FROM visits ORDER BY id');
  assert.ok(v.find((x) => x.contact_id === alice && x.google_event_id === 'ext1'), 'ext1 : visite Alice (email)');
  assert.ok(v.find((x) => x.contact_id === bob && x.google_event_id === 'ext2'), 'ext2 : visite Bob (nom dans le titre)');
  assert.ok(!v.find((x) => x.google_event_id === 'ext3'), 'ext3 refusé : ignoré');
  assert.ok(!v.find((x) => ['bd1', 'bd2', 'old'].includes(x.google_event_id)), 'un anniversaire n\'est pas une visite (et l\'ancien est nettoyé)');
  assert.ok(!calls.some((c) => /^(POST|PATCH|DELETE) .*calendar/.test(c)), 'aucune écriture dans l\'agenda');
});

test('une deuxième synchro ne crée pas de doublons', async () => {
  const n = db.all('SELECT * FROM visits').length;
  await google.syncAll();
  assert.equal(db.all('SELECT * FROM visits').length, n);
});

test('un événement annulé dans Google supprime la visite correspondante', async () => {
  events.get('ext1').status = 'cancelled';
  await google.syncAll();
  assert.ok(!db.all('SELECT * FROM visits').find((x) => x.google_event_id === 'ext1'));
});
