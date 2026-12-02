// Entrées aléatoires sur toutes les routes : l'API ne doit jamais répondre 500.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { type TestServer, startServer } from '../helpers/server.ts';

let s: TestServer, ids: Record<string, number>;
before(async () => {
  s = await startServer();
  const c = (await s.api('POST', '/api/contacts', { first_name: 'Cible' })).body;
  const [v] = (await s.api('POST', '/api/visits', { contact_id: c.id, date: '2025-01-01' })).body;
  const g = (await s.api('POST', '/api/gifts', { contact_id: c.id, description: 'Cible' })).body;
  const x = (await s.api('POST', '/api/christmases', { contact_id: c.id, year: 2025, date: '2025-12-24' })).body;
  const grp = (await s.api('POST', '/api/groups', { label: 'Cible' })).body;
  const sh = (await s.api('POST', '/api/gifts', { contact_ids: [c.id], description: 'Groupé', price: 10, shares: [{ is_me: true, is_payer: true }, { name: 'Ami' }] })).body;
  ids = { contact: c.id, visit: v, gift: g.id, christmas: x.id, group: grp.id, share: sh.shares[1].id };
});
after(() => s.stop());

// Valeurs piégeuses : types inattendus, chaînes bizarres, nombres limites.
const nasty = fc.oneof(
  fc.constantFrom(null, true, false, 0, -1, 1e308, -1e308, 0.5, '', ' ', '0', '-1', 'NaN', 'Infinity', '2025-02-30', '2025-13-01',
    '9999-12-31', '1/1/2025', 'idea', 'given', 'received', 'christmas', 'birthday', 'news', '__new', 'amis', "'; DROP TABLE contacts; --",
    '<script>', '\u0000', 'x'.repeat(5000), '__proto__', 'constructor'),
  fc.string(), fc.integer(), fc.double(), fc.array(fc.anything(), { maxLength: 3 }), fc.object({ maxDepth: 1 }),
);
const fields = ['id', 'contact_id', 'contact_ids', 'ids', 'action', 'value', 'first_name', 'last_name', 'email', 'birth_month', 'birth_day',
  'birth_year', 'category', 'freq_days', 'track', 'hidden', 'gift_birthday', 'gift_christmas', 'date', 'kind', 'note', 'direction', 'occasion',
  'year', 'status', 'description', 'price', 'my_share', 'is_group', 'co_givers', 'christmas_id', 'label', 'dataUrl', 'client_id', 'client_secret',
  'options', 'contacts', 'visits', 'gifts', 'christmases', 'photos', 'thresholds', 'password', 'famille', 'amis', 'group_id', 'shares', 'guest_ids',
  'to', 'into', 'from_year', 'to_year', 'paid_back', 'name', 'create', 'ordered_at', 'received_at', 'days', 'version', 'schema_version', 'groups',
  'christmas_guests', 'gift_people', 'gift_shares'];
const body = fc.oneof(
  { weight: 6, arbitrary: fc.dictionary(fc.constantFrom(...fields), nasty, { maxKeys: 8 }) },
  { weight: 1, arbitrary: nasty },
  { weight: 1, arbitrary: fc.constantFrom('{', '[1,2', 'null', '"texte"', '[]', '{"a":') },
);
const idSeg = fc.oneof(fc.constantFrom('contact', 'visit', 'gift', 'christmas', 'group', 'share').map((k) => String(ids[k])),
  fc.constantFrom('0', '-1', '999999', 'abc', '1.5', '%00', '1e3', '9'.repeat(30)));

const ROUTES = [
  ['GET', '/api/meta'], ['GET', '/api/contacts'], ['GET', '/api/contacts/:id'], ['POST', '/api/contacts'], ['PUT', '/api/contacts/:id'],
  ['POST', '/api/contacts/bulk'], ['POST', '/api/contacts/:id/photo'], ['POST', '/api/visits'], ['PUT', '/api/visits/:id'],
  ['GET', '/api/gifts'], ['POST', '/api/gifts'], ['PUT', '/api/gifts/:id'], ['GET', '/api/christmases'], ['POST', '/api/christmases'],
  ['PUT', '/api/christmases/:id'], ['GET', '/api/gifts/overview'], ['GET', '/api/dashboard'], ['GET', '/api/settings'],
  ['POST', '/api/import'], ['GET', '/api/groups'], ['POST', '/api/groups'], ['PUT', '/api/groups/:id'], ['PUT', '/api/groups/order'],
  ['GET', '/api/gifts/:id'], ['PUT', '/api/shares/:id'], ['GET', '/api/balances'], ['POST', '/api/balances/link'], ['GET', '/api/christmases/:id'],
  ['POST', '/api/christmases/:id/guests'], ['POST', '/api/christmases/:id/guests/:id/move'], ['POST', '/api/christmases/:id/merge'],
  ['POST', '/api/christmases/copy'], ['GET', '/api/calendar'], ['GET', '/api/export'], ['GET', '/api/google/status'], ['PUT', '/api/google/config'],
  ['POST', '/api/google/sync'], ['GET', '/api/session'], ['POST', '/api/login'],
];
const query = fc.dictionary(fc.constantFrom('year', 'contact_id', 'direction', 'occasion', 'status', 'noel', 'from', 'to'), fc.oneof(fc.string(), fc.constantFrom('abc', '-1', '2025', '1e9', '2025-03-01', '2026-02-30')), { maxKeys: 3 });

test('aucune entrée ne provoque d\'erreur serveur (500)', async () => {
  await fc.assert(fc.asyncProperty(fc.constantFrom(...ROUTES), idSeg, body, query, async ([method, pattern], id, b, q) => {
    const p = pattern.replaceAll(':id', encodeURIComponent(id)) + (Object.keys(q).length ? '?' + new URLSearchParams(q) : '');
    const r = await s.api(method, p, method === 'GET' ? undefined : typeof b === 'string' && /^[{["n]/.test(b) ? b : JSON.stringify(b));
    assert.ok(r.status < 500, `${method} ${p} ${JSON.stringify(b)?.slice(0, 300)} → ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  }), { numRuns: 1500, seed: Number(process.env.FUZZ_SEED) || undefined });
});

test('les suppressions avec des identifiants farfelus ne provoquent pas d\'erreur serveur', async () => {
  for (const route of ['contacts', 'visits', 'gifts', 'christmases', 'groups', 'backups']) {
    for (const id of ['0', '-1', 'abc', '1.5', '%00', '9'.repeat(30)]) {
      const r = await s.api('DELETE', `/api/${route}/${id}`);
      assert.ok(r.status < 500, `DELETE /api/${route}/${id} → ${r.status}`);
    }
  }
});
