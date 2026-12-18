// Serveur HTTP : sécurité, session, API, fichiers statiques.
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, PHOTO_EXTS, PHOTO_DIR, DATA_DIR } from './db.ts';
import * as google from './google.ts';
import { configure, createAuth, agentAllowed, bearer, type AuthConfig } from './auth.ts';
import { backupPath, dailyBackup } from './backups.ts';
import { routes, readBody, HttpError, notFound } from './http.ts';
import { PORT, HOST, PUBLIC_URL } from './config.ts';
import './routes/contacts.ts';
import './routes/gifts.ts';
import './routes/admin.ts';

// Interface compilée par Vite (npm run build) ; STATIC_DIR permet aux tests d'en fournir une autre.
const STATIC = path.resolve(process.env.STATIC_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'));

let authConf: AuthConfig;
try { authConf = configure({ host: HOST }); } catch (e) { console.error(`\n  ✖ ${(e as Error).message}\n`); process.exit(1); }
for (const w of authConf.warnings) console.warn(`  ⚠ ${w}`);
const auth = createAuth(authConf, { secure: PUBLIC_URL.startsWith('https://') });

const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; script-src 'self'",
};

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};

/** Une requête qui modifie des données doit venir de l'app elle-même (défense contre le CSRF). */
function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  let host: string;
  try { host = new URL(origin).host; } catch { return false; }
  if (host === req.headers.host) return true;
  try { return !!PUBLIC_URL && host === new URL(PUBLIC_URL).host; } catch { return false; }
}

function sendFile(res: ServerResponse, file: string, cache: string) {
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': cache });
  fs.createReadStream(file).pipe(res);
}

const isFile = (file: string, base: string) => file.startsWith(base + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile();

function serveFile(res: ServerResponse, pathname: string) {
  if (pathname.startsWith('/photos/')) {
    const file = path.join(PHOTO_DIR, path.basename(pathname));
    if (!PHOTO_EXTS.has(path.extname(pathname).slice(1)) || !isFile(file, PHOTO_DIR)) throw notFound();
    return sendFile(res, file, 'no-cache');
  }
  const file = path.join(STATIC, path.normalize(pathname).replace(/^(\.\.[/\\])+/, ''));
  if (pathname !== '/' && isFile(file, STATIC)) {
    // les fichiers de assets/ portent une empreinte dans leur nom : ils ne changent jamais
    return sendFile(res, file, pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
  }
  // une adresse de page (sans extension) est gérée par l'interface : on renvoie la page d'accueil
  if (path.extname(pathname) || /^\/(api|auth|photos)(\/|$)/.test(pathname)) throw notFound();
  const index = path.join(STATIC, 'index.html');
  if (!fs.existsSync(index)) throw new HttpError(503, "Interface non compilée : lance « npm run build ».");
  sendFile(res, index, 'no-cache');
}

async function handle(req: IncomingMessage, res: ServerResponse, url: URL, send: (status: number, data: unknown, headers?: Record<string, string>) => void) {
  const method = req.method || 'GET';
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  if (url.pathname === '/healthz') return send(200, 'ok');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !sameOrigin(req)) throw new HttpError(403, 'Origine refusée');

  // session
  if (url.pathname === '/api/session' && method === 'GET') {
    return send(200, { auth_required: auth.required, authenticated: auth.check(req).ok });
  }
  if (url.pathname === '/api/login' && method === 'POST') {
    const body = await readBody(req);
    const r = auth.login(body.password);
    const headers: Record<string, string> = {};
    if (r.setCookie) headers['set-cookie'] = r.setCookie;
    if (r.retryAfter) headers['retry-after'] = String(r.retryAfter);
    return send(r.status, r.body, headers);
  }
  if (url.pathname === '/api/logout' && method === 'POST') {
    return send(200, { ok: true }, { 'set-cookie': auth.logout(req) });
  }
  // un agent (QG AyLabs) : jeton porteur, seulement les routes de AGENT_ROUTES, sans cookie de session
  const token = bearer(req);
  if (token !== null) {
    if (!auth.agent(token)) throw new HttpError(401, 'Jeton refusé');
    if (!agentAllowed(method, url.pathname)) throw new HttpError(403, 'Interdit aux agents');
  } else if (/^\/(api|auth|photos)\//.test(url.pathname)) {
    const session = auth.check(req);
    if (!session.ok) throw new HttpError(401, 'Connexion requise');
    if (session.setCookie) res.setHeader('set-cookie', session.setCookie);
  }

  const dl = /^\/api\/backups\/([^/]+)\/download$/.exec(url.pathname);
  if (dl && method === 'GET') {
    const file = backupPath(dl[1]);
    if (!file) throw notFound();
    res.writeHead(200, { 'content-type': 'application/vnd.sqlite3', 'content-disposition': `attachment; filename="${dl[1]}"`, 'content-length': fs.statSync(file).size });
    fs.createReadStream(file).pipe(res);
    return;
  }

  // OAuth Google
  if (url.pathname === '/auth/google/start') {
    res.writeHead(302, { location: google.authUrl(PORT) });
    res.end();
    return;
  }
  if (url.pathname === '/auth/google/callback') {
    try {
      const err = url.searchParams.get('error');
      if (err) throw new Error(err);
      await google.handleCallback(PORT, url.searchParams.get('code'), url.searchParams.get('state'));
      res.writeHead(302, { location: '/admin?google=ok' });
    } catch (e) {
      res.writeHead(302, { location: '/admin?google=' + encodeURIComponent((e as Error).message) });
    }
    res.end();
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    for (const r of routes) {
      if (r.method !== method) continue;
      const m = r.re.exec(url.pathname);
      if (!m) continue;
      const body = ['POST', 'PUT', 'PATCH'].includes(method) ? await readBody(req) : {};
      const out = await r.handler({ params: { ...m.groups }, body, query: url.searchParams });
      return send(200, out ?? { ok: true });
    }
    throw notFound();
  }
  serveFile(res, url.pathname);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const send = (status: number, data: unknown, headers: Record<string, string> = {}) => {
    const isStr = typeof data === 'string';
    res.writeHead(status, { 'content-type': isStr ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', ...headers });
    res.end(isStr ? data : JSON.stringify(data));
  };
  try {
    await handle(req, res, url, send);
  } catch (e) {
    // le détail d'une erreur imprévue reste dans les journaux : il ne doit pas fuiter vers le client
    const known = e instanceof HttpError;
    if (!known) console.error(e);
    if (!res.headersSent) send(known ? e.status : 500, { error: known ? e.message : 'Erreur serveur' });
    else res.destroy();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n  People → http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}\n  Données : ${DATA_DIR}\n`);
});

const safely = (label: string, fn: () => void) => { try { fn(); } catch (e) { console.error(`${label}:`, (e as Error).message); } };
safely('sauvegarde', dailyBackup);
const backupTimer = setInterval(() => safely('sauvegarde', dailyBackup), 60 * 60 * 1000);
// synchro auto toutes les 20 minutes si Google est connecté
const syncTimer = setInterval(() => { if (google.isConnected()) google.syncAll().catch((e: Error) => console.error('sync:', e.message)); }, 20 * 60 * 1000);

// Arrêt propre (docker stop, Ctrl+C, ou fin du processus parent qui nous a lancés).
function shutdown() {
  clearInterval(syncTimer); clearInterval(backupTimer);
  server.close();
  server.closeAllConnections?.();
  try { db.close(); } catch { /* déjà fermée */ }
  process.exit(0);
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
if (process.connected) process.once('disconnect', shutdown);
