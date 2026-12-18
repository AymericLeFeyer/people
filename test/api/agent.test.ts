import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { type TestServer, startServer } from '../helpers/server.ts';

// Le jeton des agents du QG : lire les proches, ajouter ou modifier une visite, rien d'autre.
const TOKEN = 'jeton-des-agents-de-test-0123456789abcdef';
const HASH = crypto.createHash('sha256').update(TOKEN).digest('hex');

let s: TestServer, alice: { id: number };
before(async () => {
  s = await startServer({ env: { PEOPLE_PASSWORD: 'secret', PEOPLE_AGENT_TOKEN_HASH: HASH } });
  await s.login('secret');
  alice = (await s.api('POST', '/api/contacts', { first_name: 'Alice' })).body;
  s.setCookie('');
});
after(() => s.stop());

const asAgent = async (method: string, pathname: string, body?: unknown, token = TOKEN) => {
  const r = await s.raw(pathname, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let parsed: unknown = text;
  try { parsed = JSON.parse(text); } catch { /* texte brut */ }
  return { status: r.status, body: parsed as any };
};

test('sans session ni jeton, l\'API reste fermée', async () => {
  assert.equal((await s.api('GET', '/api/contacts')).status, 401);
});

test('un mauvais jeton est refusé', async () => {
  assert.equal((await asAgent('GET', '/api/contacts', undefined, 'faux')).status, 401);
});

test('avec le jeton, un agent lit les proches et la fiche d\'un proche', async () => {
  const list = await asAgent('GET', '/api/contacts');
  assert.equal(list.status, 200);
  assert.ok(list.body.some((c: { first_name: string }) => c.first_name === 'Alice'));
  const one = await asAgent('GET', `/api/contacts/${alice.id}`);
  assert.equal(one.status, 200);
  assert.equal(one.body.contact.first_name, 'Alice');
});

test('un agent ajoute puis modifie une visite', async () => {
  const add = await asAgent('POST', '/api/visits', { contact_id: alice.id, date: '2026-12-20', note: 'Café' });
  assert.equal(add.status, 200);
  const id = add.body[0];
  const put = await asAgent('PUT', `/api/visits/${typeof id === 'object' ? id.id : id}`, { note: 'Café en terrasse' });
  assert.equal(put.status, 200);
  const visits = (await asAgent('GET', `/api/contacts/${alice.id}`)).body.visits;
  assert.ok(visits.some((v: { note: string }) => v.note === 'Café en terrasse'));
});

test('un agent ne supprime rien et n\'accède ni à l\'administration ni à l\'écriture des contacts', async () => {
  const visits = (await asAgent('GET', `/api/contacts/${alice.id}`)).body.visits;
  assert.equal((await asAgent('DELETE', `/api/visits/${visits[0].id}`)).status, 403);
  assert.equal((await asAgent('DELETE', `/api/contacts/${alice.id}`)).status, 403);
  assert.equal((await asAgent('PUT', `/api/contacts/${alice.id}`, { first_name: 'Eve' })).status, 403);
  assert.equal((await asAgent('POST', '/api/contacts', { first_name: 'Mallory' })).status, 403);
  assert.equal((await asAgent('GET', '/api/backups')).status, 403);
  assert.equal((await asAgent('GET', '/api/export')).status, 403);
});

test('sans PEOPLE_AGENT_TOKEN_HASH, aucun jeton n\'ouvre l\'API', async () => {
  const off = await startServer({ env: { PEOPLE_PASSWORD: 'secret', PEOPLE_AGENT_TOKEN_HASH: '' } });
  try {
    const r = await off.raw('/api/contacts', { headers: { authorization: `Bearer ${TOKEN}` } });
    assert.equal(r.status, 401);
  } finally { await off.stop(); }
});

test('une empreinte mal formée empêche le démarrage', async () => {
  const r = await startServer({ env: { PEOPLE_PASSWORD: 'secret', PEOPLE_AGENT_TOKEN_HASH: 'pas-une-empreinte' }, expectFailure: true });
  assert.notEqual(r.code, 0);
  assert.match(r.output, /PEOPLE_AGENT_TOKEN_HASH/);
});
