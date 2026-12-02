import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type TestServer, startServer } from '../helpers/server.ts';

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const list = async (s: TestServer) => (await s.api('GET', '/api/backups')).body;
const names = async (s: TestServer) => (await s.api('GET', '/api/contacts')).body.map((c) => c.first_name).sort();

describe('sauvegardes', () => {
  test('au démarrage, une sauvegarde quotidienne est faite', async () => {
    const s = await startServer();
    try {
      const b = await list(s);
      assert.equal(b.filter((x) => x.origin === 'daily').length, 1);
      assert.ok(b[0].size > 0);
      assert.ok(!Number.isNaN(Date.parse(b[0].created_at)));
    } finally { await s.stop(); }
  });

  test('seules les 7 sauvegardes quotidiennes les plus récentes sont gardées ; les autres ne sont pas touchées', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'people-bak-'));
    const dir = path.join(dataDir, 'backups');
    fs.mkdirSync(dir, { recursive: true });
    for (let d = 1; d <= 9; d++) fs.writeFileSync(path.join(dir, `people-2020-01-0${d}T03-00-00-000Z-daily.db`), 'x');
    fs.writeFileSync(path.join(dir, 'people-2019-06-01T03-00-00-000Z-import.db'), 'x');
    const s = await startServer({ dataDir });
    try {
      const b = await list(s);
      const daily = b.filter((x) => x.origin === 'daily');
      assert.equal(daily.length, 7);
      assert.ok(!daily.some((x) => x.name.includes('2020-01-01') || x.name.includes('2020-01-02') || x.name.includes('2020-01-03')));
      assert.ok(b.some((x) => x.origin === 'import'), 'une sauvegarde d\'import n\'est jamais supprimée automatiquement');
    } finally { await s.stop(); }
  });

  test('un import est précédé d\'une sauvegarde, qui permet de revenir en arrière', async () => {
    const s = await startServer();
    try {
      const c = (await s.api('POST', '/api/contacts', { first_name: 'Avant' })).body;
      await s.api('POST', `/api/contacts/${c.id}/photo`, { dataUrl: `data:image/png;base64,${PNG_B64}` });
      await s.api('POST', '/api/gifts', { contact_id: c.id, description: 'Gardé' });
      await s.api('POST', '/api/import', { contacts: [{ id: 50, first_name: 'Après' }] });
      assert.deepEqual(await names(s), ['Après']);

      const [bak] = (await list(s)).filter((x) => x.origin === 'import');
      assert.ok(bak);
      const r = await s.api('POST', `/api/backups/${bak.name}/restore`);
      assert.equal(r.status, 200);
      assert.deepEqual(await names(s), ['Avant']);
      const back = (await s.api('GET', `/api/contacts/${c.id}`)).body;
      assert.equal(back.gifts[0].description, 'Gardé');
      assert.equal((await s.raw(back.contact.photo)).status, 200, 'la photo revient aussi');
      assert.ok((await list(s)).some((x) => x.origin === 'restore'), 'l\'état d\'avant la restauration est sauvegardé');
    } finally { await s.stop(); }
  });

  test('restaurer ne déconnecte pas', async () => {
    const s = await startServer({ env: { PEOPLE_PASSWORD: 'pw' } });
    try {
      await s.login('pw');
      const [bak] = await list(s);
      assert.equal((await s.api('POST', `/api/backups/${bak.name}/restore`)).status, 200);
      assert.equal((await s.api('GET', '/api/contacts')).status, 200);
    } finally { await s.stop(); }
  });

  test('sauvegarder à la demande, télécharger, supprimer une ou toutes les sauvegardes', async () => {
    const s = await startServer();
    try {
      const made = await s.api('POST', '/api/backups');
      assert.equal(made.status, 200);
      assert.equal(made.body.origin, 'manual');
      const dl = await s.raw(`/api/backups/${made.body.name}/download`);
      assert.equal(dl.status, 200);
      assert.match(dl.headers.get('content-disposition') ?? '', /attachment/);
      assert.equal(Buffer.from(await dl.arrayBuffer()).subarray(0, 15).toString(), 'SQLite format 3');

      assert.equal((await s.api('DELETE', `/api/backups/${made.body.name}`)).status, 200);
      assert.ok(!(await list(s)).some((x) => x.name === made.body.name));
      assert.equal((await s.api('DELETE', `/api/backups/${made.body.name}`)).status, 404);

      await s.api('POST', '/api/backups');
      assert.equal((await s.api('DELETE', '/api/backups')).status, 200);
      assert.deepEqual(await list(s), []);
    } finally { await s.stop(); }
  });

  test('un nom de sauvegarde ne permet pas de sortir du dossier des sauvegardes', async () => {
    const s = await startServer();
    try {
      for (const n of ['..%2Fpeople.db', '..%5C..%5Cserver.js', 'people.db', 'nope.db']) {
        assert.equal((await s.raw(`/api/backups/${n}/download`)).status, 404, n);
        assert.equal((await s.api('POST', `/api/backups/${n}/restore`)).status, 404, n);
        assert.equal((await s.api('DELETE', `/api/backups/${n}`)).status, 404, n);
      }
    } finally { await s.stop(); }
  });

  test('sans session, les sauvegardes sont inaccessibles', async () => {
    const s = await startServer({ env: { PEOPLE_PASSWORD: 'pw' } });
    try {
      assert.equal((await s.api('GET', '/api/backups')).status, 401);
    } finally { await s.stop(); }
  });
});
