import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type TestServer, startServer, ROOT } from '../helpers/server.ts';

const hashOf = (password: string) => {
  const r = spawnSync(process.execPath, ['server/hash-password.ts', password], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

describe('démarrage', () => {
  test('exposée sur le réseau sans mot de passe, l\'app refuse de démarrer', async () => {
    const r = await startServer({ env: { HOST: '0.0.0.0', PEOPLE_PASSWORD: '', PEOPLE_PASSWORD_HASH: '' }, expectFailure: true });
    assert.notEqual(r.code, 0);
    assert.notEqual(r.code, 'timeout');
    assert.match(r.output, /PEOPLE_PASSWORD_HASH/);
  });

  test('en local sans mot de passe, l\'app démarre sans authentification et le signale', async () => {
    const s = await startServer({ env: { PEOPLE_PASSWORD: '', PEOPLE_PASSWORD_HASH: '' } });
    try {
      assert.deepEqual((await s.api('GET', '/api/session')).body, { auth_required: false, authenticated: true });
      assert.equal((await s.api('GET', '/api/contacts')).status, 200);
      assert.match(s.output(), /sans mot de passe/i);
    } finally { await s.stop(); }
  });

  test('l\'outil d\'empreinte ne recopie pas le mot de passe', () => {
    const h = hashOf('correct horse');
    assert.match(h, /^scrypt:[^$\s]+$/, "pas de $ : docker-compose les interpréterait");
    assert.ok(!h.includes('correct horse'));
    assert.notEqual(hashOf('correct horse'), h, 'un sel différent à chaque fois');
  });
});

describe('avec un mot de passe', () => {
  let s: TestServer;
  before(async () => { s = await startServer({ env: { PEOPLE_PASSWORD_HASH: hashOf('s3cret!') } }); });
  after(() => s.stop());

  test('sans session, les données sont fermées mais l\'interface et le contrôle de santé restent accessibles', async () => {
    s.setCookie('');
    assert.equal((await s.api('GET', '/api/contacts')).status, 401);
    assert.equal((await s.api('POST', '/api/contacts', { first_name: 'Intrus' })).status, 401);
    assert.equal((await s.api('GET', '/api/export')).status, 401);
    assert.equal((await s.raw('/photos/1-1.jpg')).status, 401);
    assert.equal((await s.raw('/auth/google/start')).status, 401);
    assert.equal((await s.raw('/auth/google/callback?code=x&state=y')).status, 401);
    assert.equal((await s.raw('/')).status, 200);
    assert.equal((await s.raw('/healthz')).status, 200);
    assert.deepEqual((await s.api('GET', '/api/session')).body, { auth_required: true, authenticated: false });
  });

  test('un mauvais mot de passe est refusé', async () => {
    s.setCookie('');
    const r = await s.login('mauvais');
    assert.equal(r.status, 401);
    assert.equal(r.headers.get('set-cookie'), null);
  });

  test('le bon mot de passe ouvre une session par cookie protégé', async () => {
    s.setCookie('');
    const r = await s.login('s3cret!');
    assert.equal(r.status, 200);
    const c = r.headers.get('set-cookie') ?? '';
    assert.match(c, /HttpOnly/i);
    assert.match(c, /SameSite=Lax/i);
    assert.match(c, /Path=\//i);
    assert.match(c, /Max-Age=2592000/i);
    assert.equal((await s.api('GET', '/api/contacts')).status, 200);
    assert.deepEqual((await s.api('GET', '/api/session')).body, { auth_required: true, authenticated: true });
  });

  test('un cookie inventé ne donne aucun accès', async () => {
    s.setCookie('people_session=' + 'a'.repeat(64));
    assert.equal((await s.api('GET', '/api/contacts')).status, 401);
  });

  test('après déconnexion, l\'ancien cookie ne sert plus à rien', async () => {
    s.setCookie('');
    await s.login('s3cret!');
    const old = s.cookie();
    assert.equal((await s.api('POST', '/api/logout')).status, 200);
    s.setCookie(old);
    assert.equal((await s.api('GET', '/api/contacts')).status, 401);
  });

  test('une requête qui modifie des données depuis un autre site est refusée', async () => {
    s.setCookie('');
    await s.login('s3cret!');
    const r = await s.raw('/api/contacts', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{"first_name":"X"}' });
    assert.equal(r.status, 403);
    const ok = await s.raw('/api/contacts', { method: 'POST', headers: { 'content-type': 'application/json', origin: s.url }, body: '{"first_name":"Y"}' });
    assert.equal(ok.status, 200);
  });
});

test('après 5 échecs, la connexion est temporairement bloquée, même avec le bon mot de passe', async () => {
  const s = await startServer({ env: { PEOPLE_PASSWORD_HASH: hashOf('pw') } });
  try {
    for (let i = 0; i < 5; i++) assert.equal((await s.login('faux')).status, 401);
    const r = await s.login('pw');
    assert.equal(r.status, 429);
    assert.ok(Number(r.headers.get('retry-after')) >= 1);
  } finally { await s.stop(); }
});

test('changer le mot de passe ferme toutes les sessions', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'people-pw-'));
  const a = await startServer({ dataDir, keepData: true, env: { PEOPLE_PASSWORD_HASH: hashOf('ancien') } });
  await a.login('ancien');
  const cookie = a.cookie();
  await a.stop();
  const b = await startServer({ dataDir, env: { PEOPLE_PASSWORD_HASH: hashOf('nouveau') } });
  try {
    b.setCookie(cookie);
    assert.equal((await b.api('GET', '/api/contacts')).status, 401);
  } finally { await b.stop(); }
});

test('la même session reste valable après un redémarrage avec le même mot de passe', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'people-pw-'));
  const hash = hashOf('stable');
  const a = await startServer({ dataDir, keepData: true, env: { PEOPLE_PASSWORD_HASH: hash } });
  await a.login('stable');
  const cookie = a.cookie();
  await a.stop();
  const b = await startServer({ dataDir, env: { PEOPLE_PASSWORD_HASH: hash } });
  try {
    b.setCookie(cookie);
    assert.equal((await b.api('GET', '/api/contacts')).status, 200);
  } finally { await b.stop(); }
});

test('un mot de passe en clair est accepté, avec un avertissement', async () => {
  const s = await startServer({ env: { PEOPLE_PASSWORD: 'clair' } });
  try {
    assert.equal((await s.login('clair')).status, 200);
    assert.match(s.output(), /PEOPLE_PASSWORD_HASH/);
  } finally { await s.stop(); }
});

test('derrière HTTPS, le cookie de session est marqué Secure', async () => {
  const s = await startServer({ env: { PEOPLE_PASSWORD: 'pw', PUBLIC_URL: 'https://people.example' } });
  try {
    assert.match((await s.login('pw')).headers.get('set-cookie') ?? '', /;\s*Secure/i);
  } finally { await s.stop(); }
});
