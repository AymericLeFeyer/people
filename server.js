import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, all, get, run, insert, update, tx, getSetting, setSetting, savePhoto, writePhoto, imageType, photoExists, PHOTO_EXTS, PHOTO_DIR, DATA_DIR } from './db.js';
import {
  CATEGORIES, thresholds, contactRows, decorate, birthdayGifts, christmasGifts, christmasSummary,
  ymd, today, diffDays, parseYmd,
} from './logic.js';
import * as google from './google.js';
import { configure, createAuth } from './auth.js';
import { listBackups, backupPath, createBackup, deleteBackup, deleteAllBackups, restoreBackup, dailyBackup } from './backups.js';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1'; // 0.0.0.0 dans Docker
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const PUBLIC_URL = (process.env.PUBLIC_URL || '').trim();

let authConf;
try { authConf = configure({ host: HOST }); } catch (e) { console.error(`
  ✖ ${e.message}
`); process.exit(1); }
for (const w of authConf.warnings) console.warn(`  ⚠ ${w}`);
const auth = createAuth(authConf, { secure: PUBLIC_URL.startsWith('https://') });

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; script-src 'self'",
};

/** Une requête qui modifie des données doit venir de l'app elle-même (défense contre le CSRF). */
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  let host;
  try { host = new URL(origin).host; } catch { return false; }
  if (host === req.headers.host) return true;
  try { return !!PUBLIC_URL && host === new URL(PUBLIC_URL).host; } catch { return false; }
}

// ---------- mini routeur ----------
const routes = [];
const route = (method, pattern, handler) =>
  routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), handler });
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg) => new HttpError(400, msg);
const notFound = () => new HttpError(404, 'Introuvable');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('error', reject);
    req.on('data', (c) => { size += c.length; if (size > 15e6) { reject(new HttpError(413, 'Corps trop gros')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      let v;
      try { v = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}; } catch { return reject(bad('JSON invalide')); }
      if (v === null || typeof v !== 'object' || Array.isArray(v)) return reject(bad('Le corps doit être un objet JSON'));
      resolve(v);
    });
  });
}

// ---------- validation ----------
// Seuls les nombres et les chaînes sont acceptés comme valeurs simples ; un objet ou une liste est une erreur.
const scalar = (v) => {
  if (v !== null && typeof v === 'object') throw bad('Valeur invalide');
  return v;
};
const num = (v) => {
  v = scalar(v);
  if (v === '' || v === null || v === undefined || typeof v === 'boolean') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return n;
};
const int = (v) => { const n = num(v); return n === null || Math.abs(n) > Number.MAX_SAFE_INTEGER ? null : Math.round(n); };
const str = (v) => { v = scalar(v); const s = (v ?? '').toString().trim(); return s === '' ? null : s; };
const bool = (v) => (v === true || v === 1 || v === '1' || v === 'on' || v === 'true' ? 1 : 0);
const daysInMonth = (y, m) => new Date(y, m, 0).getDate();
/** Une vraie date du calendrier au format AAAA-MM-JJ. */
const isDate = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof s === 'string' ? s : '');
  if (!m) return false;
  const [y, mo, d] = m.slice(1).map(Number);
  return mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
};
const CAT_KEYS = new Set(CATEGORIES.map((c) => c.key));

function contactFields(b, partial = false) {
  const out = {};
  const set = (k, v) => { if (!partial || k in b) out[k] = v(b[k]); };
  set('first_name', (v) => str(v) || ''); set('last_name', str); set('nickname', str);
  set('email', str); set('phone', str); set('interests', str); set('notes', str);
  set('birth_month', int); set('birth_day', int); set('birth_year', int);
  set('category', (v) => (CAT_KEYS.has(v) ? v : null));
  set('freq_days', (v) => { const n = int(v); return n && n > 0 ? n : null; });
  set('track', (v) => (v === undefined ? 1 : bool(v)));
  set('gift_birthday', bool); set('gift_christmas', bool); set('hidden', bool);
  if (out.birth_month != null && (out.birth_month < 1 || out.birth_month > 12)) throw bad('Mois invalide');
  if (out.birth_day != null && (out.birth_day < 1 || out.birth_day > 31)) throw bad('Jour invalide');
  if (out.birth_month && out.birth_day && out.birth_day > daysInMonth(2000, out.birth_month)) throw bad('Jour invalide pour ce mois');
  if (out.birth_year != null && (out.birth_year < 1850 || out.birth_year > new Date().getFullYear())) throw bad('Année de naissance invalide');
  if ((out.birth_month == null) !== (out.birth_day == null) && !partial) { out.birth_month = null; out.birth_day = null; out.birth_year = null; }
  return out;
}

// ---------- API : méta ----------
route('GET', '/api/meta', () => ({
  categories: CATEGORIES.map((c) => ({ ...c, days: thresholds()[c.key] })),
  today: ymd(today()),
  google_connected: google.isConnected(),
}));

// ---------- API : contacts ----------
route('GET', '/api/contacts', () => contactRows({ withHidden: true }));

route('GET', '/api/contacts/:id', ({ params }) => {
  const row = get('SELECT * FROM contacts WHERE id=?', params.id);
  if (!row) throw notFound();
  const l = get(`SELECT MAX(date) AS d, MAX(CASE WHEN kind='visit' THEN date END) AS s, MAX(CASE WHEN kind='news' THEN date END) AS n FROM visits WHERE contact_id=?`, row.id);
  const c = decorate({ ...row, last_visit: l.d, last_seen: l.s, last_news: l.n });
  const visits = all('SELECT * FROM visits WHERE contact_id=? ORDER BY date DESC, id DESC', row.id);
  const gifts = all('SELECT * FROM gifts WHERE contact_id=? ORDER BY year DESC, id DESC', row.id);
  return { contact: c, visits, gifts };
});

route('POST', '/api/contacts', ({ body }) => {
  const f = contactFields(body);
  if (!f.first_name) throw bad('Le prénom est obligatoire');
  const id = insert('contacts', f);
  return get('SELECT * FROM contacts WHERE id=?', id);
});

route('PUT', '/api/contacts/:id', ({ params, body }) => {
  if (!get('SELECT 1 AS x FROM contacts WHERE id=?', params.id)) throw notFound();
  const f = contactFields(body, true);
  if ('first_name' in f && !f.first_name) throw bad('Le prénom est obligatoire');
  update('contacts', params.id, f);
  return get('SELECT * FROM contacts WHERE id=?', params.id);
});

function deleteContact(id) {
  const c = get('SELECT * FROM contacts WHERE id=?', id);
  if (!c) return false;
  run('DELETE FROM contacts WHERE id=?', c.id);
  if (c.photo) fs.rm(path.join(PHOTO_DIR, path.basename(c.photo)), () => {});
  return true;
}

route('DELETE', '/api/contacts/:id', ({ params }) => {
  if (!deleteContact(params.id)) throw notFound();
  return { ok: true };
});

// actions de masse
route('POST', '/api/contacts/bulk', ({ body }) => {
  if (body.ids !== undefined && !Array.isArray(body.ids)) throw bad('Sélection invalide');
  const ids = [...new Set((body.ids || []).map(int).filter(Boolean))];
  if (!ids.length) throw bad('Aucun contact sélectionné');
  const { action, value } = body;
  const flag = { hide: ['hidden', 1], unhide: ['hidden', 0] };
  let patch;
  if (flag[action]) patch = { [flag[action][0]]: flag[action][1] };
  else if (action === 'category') patch = { category: CAT_KEYS.has(value) ? value : null };
  else if (['track', 'gift_birthday', 'gift_christmas'].includes(action)) patch = { [action]: bool(value) };
  else if (action === 'freq_days') { const n = int(value); patch = { freq_days: n && n > 0 ? n : null }; }
  else if (action !== 'delete') throw bad('Action inconnue');
  tx(() => { for (const id of ids) action === 'delete' ? deleteContact(id) : update('contacts', id, patch); });
  return { ok: true, count: ids.length };
});

route('POST', '/api/contacts/:id/photo', ({ params, body }) => {
  const m = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/.exec(body.dataUrl || '');
  if (!m) throw bad('Image invalide');
  if (!get('SELECT 1 AS x FROM contacts WHERE id=?', params.id)) throw notFound();
  const buf = Buffer.from(m[2], 'base64');
  if (!imageType(buf)) throw bad('Image invalide');
  return { photo: savePhoto(params.id, buf) };
});

route('DELETE', '/api/contacts/:id/photo', ({ params }) => {
  const c = get('SELECT photo FROM contacts WHERE id=?', params.id);
  if (c?.photo) fs.rm(path.join(PHOTO_DIR, path.basename(c.photo)), () => {});
  run('UPDATE contacts SET photo=NULL WHERE id=?', params.id);
  return { ok: true };
});

// ---------- API : visites ----------
route('POST', '/api/visits', ({ body }) => {
  const ids = (Array.isArray(body.contact_ids) ? body.contact_ids : [body.contact_id]).map(int).filter(Boolean);
  if (!ids.length) throw bad('Choisis au moins un contact');
  const date = isDate(body.date) ? body.date : ymd(today());
  const key = ids.length > 1 ? crypto.randomUUID() : null;
  return tx(() => ids.map((cid) => {
    if (!get('SELECT 1 AS x FROM contacts WHERE id=?', cid)) throw bad('Contact inconnu');
    return insert('visits', { contact_id: cid, date, kind: body.kind === 'news' ? 'news' : 'visit', note: str(body.note), source: 'manual', group_key: key });
  }));
});

route('PUT', '/api/visits/:id', ({ params, body }) => {
  const v = get('SELECT * FROM visits WHERE id=?', params.id);
  if (!v) throw notFound();
  const patch = {};
  if (body.date !== undefined) { if (!isDate(body.date)) throw bad('Date invalide'); patch.date = body.date; }
  if (body.note !== undefined) patch.note = str(body.note);
  if (body.kind !== undefined) patch.kind = body.kind === 'news' ? 'news' : 'visit';
  if (v.google_event_id && v.source === 'manual') patch.dirty = 1;
  update('visits', v.id, patch);
  // un événement partagé reste cohérent pour tous les contacts du groupe
  if (v.google_event_id && v.source === 'manual') run('UPDATE visits SET date=?, dirty=1 WHERE google_event_id=?', patch.date ?? v.date, v.google_event_id);
  return { ok: true };
});

route('DELETE', '/api/visits/:id', ({ params }) => {
  const v = get('SELECT * FROM visits WHERE id=?', params.id);
  if (!v) throw notFound();
  run('DELETE FROM visits WHERE id=?', v.id);
  if (v.google_event_id) {
    if (v.source === 'google') run('INSERT OR IGNORE INTO ignored_events VALUES(?,?)', v.contact_id, v.google_event_id);
  }
  return { ok: true };
});

// ---------- API : cadeaux ----------
/** Un montant positif ou nul, ou rien. */
const amount = (v) => { const n = num(v); if (n !== null && n < 0) throw bad('Un montant ne peut pas être négatif'); return n; };
/** Une année plausible ; l'année en cours par défaut. */
const year = (v) => { const n = int(v); if (n === null) return new Date().getFullYear(); if (n < 1900 || n > 2200) throw bad('Année invalide'); return n; };
const contactExists = (id) => !!id && !!get('SELECT 1 AS x FROM contacts WHERE id=?', id);

/** Vérifie les références d'un cadeau une fois fusionné avec son état actuel. */
function checkGiftRefs(g) {
  if (!contactExists(g.contact_id)) throw bad('Contact inconnu');
  if (g.christmas_id) {
    const x = get('SELECT contact_id FROM christmases WHERE id=?', g.christmas_id);
    if (!x || x.contact_id !== g.contact_id) throw bad('Noël inconnu pour ce contact');
  }
}

function giftFields(b, partial = false) {
  const out = {};
  const set = (k, v) => { if (!partial || k in b) out[k] = v(b[k]); };
  set('contact_id', int); set('direction', (v) => (v === 'received' ? 'received' : 'given'));
  set('occasion', (v) => (['birthday', 'christmas'].includes(v) ? v : 'other'));
  set('year', year);
  set('status', (v) => (v === 'bought' ? 'ordered' : ['idea', 'ordered', 'received', 'wrapped', 'given'].includes(v) ? v : 'given'));
  set('description', (v) => str(v)); set('price', amount); set('my_share', amount);
  set('christmas_id', (v) => int(v) || null);
  set('is_group', bool); set('co_givers', str); set('note', str);
  if ('description' in out && !out.description) throw bad('Décris le cadeau');
  if (out.direction === 'received') out.status = 'given';
  if (out.direction === 'received' || (out.occasion && out.occasion !== 'christmas')) out.christmas_id = null;
  if (out.is_group === 0) { out.co_givers = null; out.my_share = null; }
  return out;
}

route('GET', '/api/gifts', ({ query }) => {
  const w = [], p = [];
  for (const k of ['contact_id', 'direction', 'occasion', 'year', 'status']) if (query.get(k)) { w.push(`g.${k}=?`); p.push(query.get(k)); }
  return all(`SELECT g.*, c.first_name, c.last_name, c.photo FROM gifts g JOIN contacts c ON c.id=g.contact_id
    ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY g.year DESC, g.id DESC`, ...p);
});

route('POST', '/api/gifts', ({ body }) => {
  const f = giftFields(body);
  checkGiftRefs(f);
  return get('SELECT * FROM gifts WHERE id=?', insert('gifts', f));
});

route('PUT', '/api/gifts/:id', ({ params, body }) => {
  const cur = get('SELECT * FROM gifts WHERE id=?', params.id);
  if (!cur) throw notFound();
  const f = giftFields(body, true);
  checkGiftRefs({ ...cur, ...f });
  update('gifts', cur.id, f);
  return get('SELECT * FROM gifts WHERE id=?', params.id);
});

route('DELETE', '/api/gifts/:id', ({ params }) => {
  if (!Number(run('DELETE FROM gifts WHERE id=?', params.id).changes)) throw notFound();
  return { ok: true };
});

// ---------- API : Noëls (une personne peut avoir plusieurs dates la même année) ----------
function christmasFields(b, partial = false) {
  const out = {};
  const set = (k, v) => { if (!partial || k in b) out[k] = v(b[k]); };
  set('contact_id', int); set('year', year);
  set('date', (v) => { const s = str(v); if (!isDate(s)) throw bad('Date invalide'); return s; });
  set('label', str);
  if (partial && !('contact_id' in b)) delete out.contact_id;
  return out;
}
route('GET', '/api/christmases', ({ query }) => {
  const w = [], p = [];
  for (const k of ['contact_id', 'year']) if (query.get(k)) { w.push(`${k}=?`); p.push(query.get(k)); }
  return all(`SELECT * FROM christmases ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY date, id`, ...p);
});
route('POST', '/api/christmases', ({ body }) => {
  const f = christmasFields(body);
  if (!f.contact_id || !get('SELECT 1 AS x FROM contacts WHERE id=?', f.contact_id)) throw bad('Contact inconnu');
  return get('SELECT * FROM christmases WHERE id=?', insert('christmases', f));
});
route('PUT', '/api/christmases/:id', ({ params, body }) => {
  if (!get('SELECT 1 AS x FROM christmases WHERE id=?', params.id)) throw notFound();
  const f = christmasFields(body, true); delete f.contact_id;
  update('christmases', params.id, f);
  return get('SELECT * FROM christmases WHERE id=?', params.id);
});
route('DELETE', '/api/christmases/:id', ({ params }) => {
  run('UPDATE gifts SET christmas_id=NULL WHERE christmas_id=?', params.id);
  run('DELETE FROM christmases WHERE id=?', params.id);
  return { ok: true };
});

route('GET', '/api/gifts/overview', ({ query }) => {
  const year = int(query.get('year')) || new Date().getFullYear();
  const list = christmasGifts(year);
  return { year, christmas: list, christmas_summary: christmasSummary(list), birthdays: birthdayGifts(90) };
});

// ---------- API : dashboard ----------
route('GET', '/api/dashboard', ({ query }) => {
  const t = today();
  const contacts = contactRows();
  const showChristmas = t.getMonth() >= 10 || query.get('noel') === '1';
  const overdue = contacts.filter((c) => c.overdue).sort((a, b) => b.ratio - a.ratio);
  const birthdays = birthdayGifts(30);
  const year = t.getFullYear();
  const xmas = showChristmas ? christmasGifts(year) : null;
  return {
    today: ymd(t),
    stats: {
      contacts: contacts.length,
      tracked: contacts.filter((c) => c.tracked).length,
      overdue: overdue.length,
      birthdays30: birthdays.length,
      seen30: contacts.filter((c) => c.days_since !== null && c.days_since <= 30).length,
    },
    birthdays,
    overdue: overdue.slice(0, 40),
    overdue_total: overdue.length,
    christmas: xmas && { year, days_left: diffDays(t, new Date(year, 11, 25)), list: xmas, summary: christmasSummary(xmas) },
  };
});

// ---------- API : admin / réglages ----------
route('GET', '/api/settings', () => ({ categories: CATEGORIES.map((c) => ({ ...c, days: thresholds()[c.key] })) }));
route('PUT', '/api/settings/thresholds', ({ body }) => {
  const out = {};
  for (const c of CATEGORIES) if (c.key in body) { const n = int(body[c.key]); out[c.key] = n && n > 0 ? n : null; }
  setSetting('thresholds', { ...getSetting('thresholds', {}), ...out });
  return { ok: true };
});

route('GET', '/api/export', () => {
  const contacts = all('SELECT * FROM contacts');
  // les photos voyagent avec l'export (base64), sinon elles seraient perdues en changeant de machine
  const photos = {};
  for (const c of contacts) {
    if (c.photo && photoExists(c.photo)) photos[path.basename(c.photo)] = fs.readFileSync(path.join(PHOTO_DIR, path.basename(c.photo))).toString('base64');
  }
  return { version: 2, exported_at: new Date().toISOString(), contacts, visits: all('SELECT * FROM visits'), gifts: all('SELECT * FROM gifts'), christmases: all('SELECT * FROM christmases'), photos, thresholds: getSetting('thresholds', {}) };
});

const IMPORT_TABLES = ['contacts', 'visits', 'christmases', 'gifts'];
const COLUMNS = Object.fromEntries(IMPORT_TABLES.map((t) => [t, new Set(all(`PRAGMA table_info(${t})`).map((c) => c.name))]));
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Vérifie qu'une table du fichier ne contient que des colonnes connues et des valeurs simples. */
function importRows(table, rows) {
  if (rows === undefined || rows === null) return [];
  if (!Array.isArray(rows)) throw bad(`Fichier invalide : « ${table} » doit être une liste`);
  return rows.map((r, i) => {
    if (!isPlainObject(r)) throw bad(`Fichier invalide : ${table}[${i}] n'est pas un objet`);
    for (const [k, v] of Object.entries(r)) {
      if (!COLUMNS[table].has(k)) throw bad(`Fichier invalide : colonne inconnue « ${k} » dans ${table}`);
      if (v !== null && !['string', 'number', 'boolean'].includes(typeof v)) throw bad(`Fichier invalide : valeur non simple pour ${table}[${i}].${k}`);
    }
    return { ...r };
  });
}

route('POST', '/api/import', ({ body }) => {
  if (!isPlainObject(body) || !Array.isArray(body.contacts)) throw bad('Fichier invalide');
  const data = Object.fromEntries(IMPORT_TABLES.map((t) => [t, importRows(t, body[t])]));
  const photos = body.photos ?? {};
  if (!isPlainObject(photos) || Object.values(photos).some((v) => typeof v !== 'string')) throw bad('Fichier invalide : photos');
  if (body.thresholds !== undefined && !isPlainObject(body.thresholds)) throw bad('Fichier invalide : seuils');

  // Les photos sont vérifiées avant d'effacer quoi que ce soit, et enregistrées sous un nom choisi ici.
  const written = [];
  for (const c of data.contacts) {
    c.google_birthday_event = null; c.google_birthday_sig = null;
    if (!c.photo) continue;
    const b64 = photos[path.basename(String(c.photo))];
    if (b64 !== undefined) {
      const buf = Buffer.from(b64, 'base64');
      if (!imageType(buf)) { for (const f of written) fs.rmSync(path.join(PHOTO_DIR, path.basename(f)), { force: true }); throw bad(`Photo invalide pour ${c.first_name || 'un contact'}`); }
      c.photo = writePhoto(c.id ?? 'import', buf);
      written.push(c.photo);
    } else if (!photoExists(String(c.photo))) c.photo = null; // fichier absent : la synchro Google le retélécharge
    else c.photo = `/photos/${path.basename(String(c.photo))}`;
  }
  for (const v of data.visits) { v.google_event_id = null; v.dirty = 0; }
  createBackup('import');
  try {
    tx(() => {
      run('DELETE FROM christmases'); run('DELETE FROM gifts'); run('DELETE FROM visits'); run('DELETE FROM contacts');
      for (const t of IMPORT_TABLES) for (const r of data[t]) insert(t, r);
      if (body.thresholds) setSetting('thresholds', body.thresholds);
    });
  } catch (e) {
    for (const f of written) fs.rmSync(path.join(PHOTO_DIR, path.basename(f)), { force: true });
    throw bad(`Import impossible : ${e.message}`);
  }
  return { ok: true, contacts: data.contacts.length };
});

// ---------- API : sauvegardes ----------
route('GET', '/api/backups', () => listBackups());
route('POST', '/api/backups', () => createBackup('manual'));
route('DELETE', '/api/backups', () => { deleteAllBackups(); return { ok: true }; });
route('DELETE', '/api/backups/:name', ({ params }) => { if (!deleteBackup(params.name)) throw notFound(); return { ok: true }; });
route('POST', '/api/backups/:name/restore', ({ params }) => {
  if (!backupPath(params.name)) throw notFound();
  restoreBackup(params.name);
  return { ok: true };
});

// ---------- API : Google ----------
route('GET', '/api/google/status', () => google.status(PORT));
route('PUT', '/api/google/config', ({ body }) => {
  const o = {};
  if (body.options) {
    for (const [k, v] of Object.entries(body.options)) {
      if (!(k in google.DEFAULT_OPTIONS)) continue;
      o[k] = typeof google.DEFAULT_OPTIONS[k] === 'boolean' ? bool(v) === 1 : Math.max(1, int(v) || google.DEFAULT_OPTIONS[k]);
    }
  }
  if (body.options !== undefined && (body.options === null || typeof body.options !== 'object' || Array.isArray(body.options))) throw bad('Options invalides');
  for (const k of ['client_id', 'client_secret']) if (body[k] != null && typeof body[k] !== 'string') throw bad(`${k} invalide`);
  google.saveCredentials({ client_id: body.client_id ?? undefined, client_secret: body.client_secret || undefined, options: o });
  return google.status(PORT);
});
route('POST', '/api/google/disconnect', () => { google.disconnect(); return google.status(PORT); });
route('POST', '/api/google/sync', async () => {
  if (!google.isConnected()) throw bad('Google non connecté');
  return google.syncAll();
});

// ---------- HTTP ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const send = (status, data, headers = {}) => {
    const isStr = typeof data === 'string' || Buffer.isBuffer(data);
    res.writeHead(status, { 'content-type': isStr ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', ...headers });
    res.end(isStr ? data : JSON.stringify(data));
  };
  try {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    if (url.pathname === '/healthz') return send(200, 'ok');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !sameOrigin(req)) throw new HttpError(403, 'Origine refusée');

    // session
    if (url.pathname === '/api/session' && req.method === 'GET') {
      return send(200, { auth_required: auth.required, authenticated: auth.check(req).ok });
    }
    if (url.pathname === '/api/login' && req.method === 'POST') {
      const body = await readBody(req);
      const r = auth.login(body?.password);
      const headers = {};
      if (r.setCookie) headers['set-cookie'] = r.setCookie;
      if (r.retryAfter) headers['retry-after'] = String(r.retryAfter);
      return send(r.status, r.body, headers);
    }
    if (url.pathname === '/api/logout' && req.method === 'POST') {
      return send(200, { ok: true }, { 'set-cookie': auth.logout(req) });
    }
    if (/^\/(api|auth|photos)\//.test(url.pathname)) {
      const session = auth.check(req);
      if (!session.ok) throw new HttpError(401, 'Connexion requise');
      if (session.setCookie) res.setHeader('set-cookie', session.setCookie);
    }

    const dl = /^\/api\/backups\/([^/]+)\/download$/.exec(url.pathname);
    if (dl && req.method === 'GET') {
      const file = backupPath(dl[1]);
      if (!file) throw notFound();
      res.writeHead(200, { 'content-type': 'application/vnd.sqlite3', 'content-disposition': `attachment; filename="${dl[1]}"`, 'content-length': fs.statSync(file).size });
      return fs.createReadStream(file).pipe(res);
    }

    // OAuth Google
    if (url.pathname === '/auth/google/start') {
      res.writeHead(302, { location: google.authUrl(PORT) }); return res.end();
    }
    if (url.pathname === '/auth/google/callback') {
      try {
        if (url.searchParams.get('error')) throw new Error(url.searchParams.get('error'));
        await google.handleCallback(PORT, url.searchParams.get('code'), url.searchParams.get('state'));
        res.writeHead(302, { location: '/#/admin?google=ok' });
      } catch (e) {
        res.writeHead(302, { location: '/#/admin?google=' + encodeURIComponent(e.message) });
      }
      return res.end();
    }
    if (url.pathname.startsWith('/api/')) {
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.re.exec(url.pathname);
        if (!m) continue;
        const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : {};
        const out = await r.handler({ params: m.groups || {}, body, query: url.searchParams });
        return send(200, out ?? { ok: true });
      }
      throw notFound();
    }
    // fichiers
    let file;
    if (url.pathname.startsWith('/photos/')) {
      if (!PHOTO_EXTS.has(path.extname(url.pathname).slice(1))) throw notFound();
      file = path.join(PHOTO_DIR, path.basename(url.pathname));
    }
    else file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname).replace(/^(\.\.[/\\])+/, ''));
    const base = url.pathname.startsWith('/photos/') ? PHOTO_DIR : PUBLIC;
    if (!file.startsWith(base) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) throw notFound();
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    send(e.status || 500, { error: e.message || 'Erreur serveur' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n  People → http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}\n  Données : ${DATA_DIR}\n`);
});

// synchro auto toutes les 20 minutes si Google est connecté
try { dailyBackup(); } catch (e) { console.error('sauvegarde:', e.message); }
const backupTimer = setInterval(() => { try { dailyBackup(); } catch (e) { console.error('sauvegarde:', e.message); } }, 60 * 60 * 1000);
const syncTimer = setInterval(() => { if (google.isConnected()) google.syncAll().catch((e) => console.error('sync:', e.message)); }, 20 * 60 * 1000);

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
