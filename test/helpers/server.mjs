// Lance le vrai serveur dans un dossier de données temporaire et expose un petit client HTTP.
// Les tests passent par l'API publique uniquement (voir docs/adr/0004-tests-api-boite-noire.md).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

/**
 * Démarre une instance isolée. `env` complète l'environnement (ex. mot de passe).
 * Renvoie { url, dataDir, api, raw, stop }.
 */
export async function startServer({ env = {}, expectFailure = false, dataDir: reuse, keepData = false } = {}) {
  const dataDir = reuse || fs.mkdtempSync(path.join(os.tmpdir(), 'people-test-'));
  const port = await freePort();
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], {
    cwd: ROOT,
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(port), HOST: '127.0.0.1', PUBLIC_URL: '', ...env },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  const exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
  const url = `http://127.0.0.1:${port}`;

  if (expectFailure) {
    const code = await Promise.race([exited, new Promise((r) => setTimeout(() => r('timeout'), 5000))]);
    if (code === 'timeout') { child.kill(); await exited; }
    else if (child.connected) child.disconnect();
    if (!keepData) fs.rmSync(dataDir, { recursive: true, force: true });
    return { code, output };
  }

  const deadline = Date.now() + 10_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`Le serveur s'est arrêté :\n${output}`);
    try { await fetch(url + '/'); break; } catch { /* pas encore prêt */ }
    if (Date.now() > deadline) { child.kill(); throw new Error(`Le serveur ne répond pas :\n${output}`); }
    await new Promise((r) => setTimeout(r, 50));
  }

  let cookie = '';
  /** Requête brute : renvoie la Response fetch. */
  const raw = (pathname, init = {}) => fetch(url + pathname, {
    redirect: 'manual',
    ...init,
    headers: { ...(cookie ? { cookie } : {}), ...(init.headers || {}) },
  });
  /** Appel JSON : renvoie { status, body, headers }. */
  const api = async (method, pathname, body) => {
    const r = await raw(pathname, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await r.text();
    let parsed = text;
    try { parsed = JSON.parse(text); } catch { /* texte brut */ }
    return { status: r.status, body: parsed, headers: r.headers };
  };
  const setCookie = (c) => { cookie = c; };
  /** Se connecte et garde le cookie de session pour les appels suivants. */
  const login = async (password) => {
    const r = await api('POST', '/api/login', { password });
    const c = r.headers.get('set-cookie');
    if (r.status === 200 && c) cookie = c.split(';')[0];
    return r;
  };
  const stop = async () => {
    // couper le canal IPC demande au serveur de s'arrêter proprement (la couverture de code est alors écrite)
    if (child.connected) child.disconnect(); else child.kill();
    const t = setTimeout(() => child.kill(), 5000);
    await exited;
    clearTimeout(t);
    if (!keepData) fs.rmSync(dataDir, { recursive: true, force: true });
  };
  return { url, dataDir, api, raw, stop, setCookie, login, cookie: () => cookie, output: () => output };
}

// ---------- dates relatives, calculées sans passer par le code testé ----------
const pad = (n) => String(n).padStart(2, '0');
export const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const daysFromNow = (n) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d; };
