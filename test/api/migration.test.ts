// Une base de l'ancienne version (Noëls par contact, catégories fixes, co-donateurs en texte) est migrée au démarrage.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { type TestServer, startServer } from '../helpers/server.ts';
import { legacySchema } from '../../server/schema.ts';

let s: TestServer, dataDir: string;
const ids: Record<string, number> = {};

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'people-mig-'));
  const h = new DatabaseSync(path.join(dataDir, 'people.db'));
  legacySchema(h);
  const ins = (sql: string, ...p: (string | number | null)[]) => Number(h.prepare(sql).run(...p).lastInsertRowid);
  ids.anne = ins("INSERT INTO contacts (first_name, category, gift_christmas) VALUES ('Anne', 'famille_proche', 1)");
  ids.bruno = ins("INSERT INTO contacts (first_name, category) VALUES ('Bruno', 'amis')");
  ids.chloe = ins("INSERT INTO contacts (first_name) VALUES ('Chloé')");
  h.prepare("INSERT INTO settings (key, value) VALUES ('thresholds', ?)").run(JSON.stringify({ amis: 75 }));
  const a24 = ins("INSERT INTO christmases (contact_id, year, date, label) VALUES (?, 2026, '2026-12-24', 'Réveillon')", ids.anne);
  ins("INSERT INTO christmases (contact_id, year, date, label) VALUES (?, 2026, '2026-12-24', 'Réveillon')", ids.bruno);
  ins("INSERT INTO christmases (contact_id, year, date, label) VALUES (?, 2026, '2026-12-25', NULL)", ids.anne);
  ins("INSERT INTO christmases (contact_id, year, date, label) VALUES (?, 2026, '2026-12-25', NULL)", ids.chloe);
  ids.g1 = ins("INSERT INTO gifts (contact_id, direction, occasion, year, status, description, price, christmas_id) VALUES (?, 'given', 'christmas', 2026, 'idea', 'Livre', 20, ?)", ids.anne, a24);
  ids.g2 = ins("INSERT INTO gifts (contact_id, direction, occasion, year, status, description, price, is_group, co_givers, my_share) VALUES (?, 'given', 'birthday', 2026, 'ordered', 'Vélo', 90, 1, 'Papa, Sophie', 30)", ids.bruno);
  ids.g3 = ins("INSERT INTO gifts (contact_id, direction, occasion, year, description) VALUES (?, 'received', 'christmas', 2025, 'Écharpe')", ids.anne);
  h.close();
  s = await startServer({ dataDir, keepData: true });
});
after(async () => { await s.stop(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test('les catégories deviennent des groupes modifiables, avec leurs seuils', async () => {
  const groups = (await s.api('GET', '/api/groups')).body;
  assert.deepEqual(groups.map((g: any) => g.label), ['Famille proche', 'Amis proches', 'Famille', 'Amis', 'Connaissances']);
  assert.equal(groups.find((g: any) => g.label === 'Amis').days, 75);
  assert.equal(groups.find((g: any) => g.label === 'Famille').days, 90);
  const anne = (await s.api('GET', `/api/contacts/${ids.anne}`)).body.contact;
  assert.equal(anne.group_id, groups[0].id);
  assert.equal((await s.api('GET', `/api/contacts/${ids.chloe}`)).body.contact.group_id, null);
});

test('les dates de Noël identiques deviennent un même Noël partagé', async () => {
  const xs = (await s.api('GET', '/api/christmases?year=2026')).body;
  assert.equal(xs.length, 2);
  const rev = xs.find((x: any) => x.label === 'Réveillon');
  const d25 = xs.find((x: any) => x.date === '2026-12-25');
  assert.deepEqual(rev.guest_ids.sort(), [ids.anne, ids.bruno].sort());
  assert.deepEqual(d25.guest_ids.sort(), [ids.anne, ids.chloe].sort());
  const g1 = (await s.api('GET', `/api/gifts/${ids.g1}`)).body;
  assert.equal(g1.christmas_id, rev.id);
});

test('un cadeau a désormais une liste de bénéficiaires (ou de donateurs)', async () => {
  assert.deepEqual((await s.api('GET', `/api/gifts/${ids.g1}`)).body.contact_ids, [ids.anne]);
  assert.deepEqual((await s.api('GET', `/api/gifts/${ids.g3}`)).body.contact_ids, [ids.anne]);
});

test('les co-donateurs en texte deviennent des parts, à parts égales pour le reste', async () => {
  const g2 = (await s.api('GET', `/api/gifts/${ids.g2}`)).body;
  const byName = Object.fromEntries(g2.shares.map((x: any) => [x.is_me ? 'moi' : x.name, x]));
  assert.deepEqual(Object.keys(byName).sort(), ['Papa', 'Sophie', 'moi']);
  assert.equal(byName.moi.amount, 30);
  assert.equal(byName.Papa.amount, 30);
  assert.equal(byName.Sophie.amount, 30);
  assert.ok(!g2.shares.some((x: any) => x.is_payer), 'le payeur n\'était pas connu');
  assert.equal(g2.cost_for_me, 30);
});

test('une sauvegarde est faite avant la migration, et une seule fois', async () => {
  const b = (await s.api('GET', '/api/backups')).body;
  assert.equal(b.filter((x: any) => x.origin === 'migration').length, 1);
  await s.stop();
  s = await startServer({ dataDir, keepData: true });
  assert.equal((await s.api('GET', '/api/backups')).body.filter((x: any) => x.origin === 'migration').length, 1);
});

test('restaurer une sauvegarde d\'avant la migration redonne des données au format actuel', async () => {
  const [old] = (await s.api('GET', '/api/backups')).body.filter((x: any) => x.origin === 'migration');
  await s.api('DELETE', `/api/contacts/${ids.bruno}`);
  const r = await s.api('POST', `/api/backups/${old.name}/restore`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await s.api('GET', '/api/groups')).body.length, 5);
  const rev = (await s.api('GET', '/api/christmases?year=2026')).body.find((x: any) => x.label === 'Réveillon');
  assert.deepEqual(rev.guest_ids.sort(), [ids.anne, ids.bruno].sort());
  assert.equal((await s.api('GET', `/api/gifts/${ids.g2}`)).body.shares.length, 3);
});

test('un export de l\'ancienne version (format 2) s\'importe et est migré', async () => {
  const r = await s.api('POST', '/api/import', {
    version: 2,
    contacts: [{ id: 1, first_name: 'Vieux', category: 'amis' }, { id: 2, first_name: 'Copain', category: 'amis' }],
    christmases: [
      { id: 7, contact_id: 1, year: 2020, date: '2020-12-24', label: null },
      { id: 8, contact_id: 2, year: 2020, date: '2020-12-24', label: null },
    ],
    gifts: [{ id: 3, contact_id: 2, direction: 'given', occasion: 'christmas', year: 2020, description: 'Jeu', price: 30, is_group: 1, co_givers: 'Vieux', my_share: 10, christmas_id: 8 }],
    thresholds: { amis: 45 },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const amis = (await s.api('GET', '/api/groups')).body.find((g: any) => g.label === 'Amis');
  assert.equal(amis.days, 45);
  assert.equal((await s.api('GET', '/api/contacts/1')).body.contact.group_id, amis.id);
  const [x] = (await s.api('GET', '/api/christmases?year=2020')).body;
  assert.deepEqual(x.guest_ids, [1, 2]);
  const g = (await s.api('GET', '/api/gifts/3')).body;
  assert.equal(g.christmas_id, x.id);
  assert.deepEqual(g.shares.map((y: any) => [y.display_name, y.due]), [['Moi', 10], ['Vieux', 20]]);
});

test('un fichier d\'une version inconnue est refusé', async () => {
  assert.equal((await s.api('POST', '/api/import', { version: 3, schema_version: 99, contacts: [] })).status, 400);
  assert.equal((await s.api('POST', '/api/import', { version: 9, contacts: [] })).status, 400);
  assert.equal((await s.api('POST', '/api/import', { version: 2, contacts: [{ first_name: 'X', group_id: 1 }] })).status, 400, 'colonne d\'un autre format');
});
