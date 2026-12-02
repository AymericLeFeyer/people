// Tableau de bord, réglages, export/import, sauvegardes et Google.
import fs from 'node:fs';
import path from 'node:path';
import { all, run, insert, tx, getSetting, setSetting, writePhoto, imageType, photoExists, PHOTO_DIR, type Param } from '../db.ts';
import { CATEGORIES, thresholds, contactRows, birthdayGifts, christmasGifts, christmasSummary, ymd, today, diffDays } from '../logic.ts';
import { route, bad, notFound, parse, isPlainObject } from '../http.ts';
import { positiveInt, flag, integer } from '../../shared/schemas.ts';
import { listBackups, backupPath, createBackup, deleteBackup, deleteAllBackups, restoreBackup } from '../backups.ts';
import * as google from '../google.ts';
import { PORT } from '../config.ts';
import type { Contact } from '../../shared/types.ts';

const categoriesWithDays = () => CATEGORIES.map((c) => ({ ...c, days: thresholds()[c.key] }));

route('GET', '/api/meta', () => ({ categories: categoriesWithDays(), today: ymd(today()), google_connected: google.isConnected() }));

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

// ---------- réglages ----------
route('GET', '/api/settings', () => ({ categories: categoriesWithDays() }));
route('PUT', '/api/settings/thresholds', ({ body }) => {
  const out: Record<string, number | null> = {};
  for (const c of CATEGORIES) if (c.key in body) out[c.key] = parse(positiveInt, body[c.key], c.key);
  setSetting('thresholds', { ...getSetting<Record<string, number | null>>('thresholds', {}), ...out });
  return { ok: true };
});

// ---------- export / import ----------
route('GET', '/api/export', () => {
  const contacts = all<Contact>('SELECT * FROM contacts');
  // les photos voyagent avec l'export (base64), sinon elles seraient perdues en changeant de machine
  const photos: Record<string, string> = {};
  for (const c of contacts) {
    if (c.photo && photoExists(c.photo)) photos[path.basename(c.photo)] = fs.readFileSync(path.join(PHOTO_DIR, path.basename(c.photo))).toString('base64');
  }
  return {
    version: 2, exported_at: new Date().toISOString(), contacts,
    visits: all('SELECT * FROM visits'), gifts: all('SELECT * FROM gifts'), christmases: all('SELECT * FROM christmases'),
    photos, thresholds: getSetting('thresholds', {}),
  };
});

const IMPORT_TABLES = ['contacts', 'visits', 'christmases', 'gifts'] as const;
type ImportTable = (typeof IMPORT_TABLES)[number];
const COLUMNS = Object.fromEntries(IMPORT_TABLES.map((t) => [t, new Set(all<{ name: string }>(`PRAGMA table_info(${t})`).map((c) => c.name))])) as Record<ImportTable, Set<string>>;
type ImportRow = Record<string, Param>;

/** Vérifie qu'une table du fichier ne contient que des colonnes connues et des valeurs simples. */
function importRows(table: ImportTable, rows: unknown): ImportRow[] {
  if (rows === undefined || rows === null) return [];
  if (!Array.isArray(rows)) throw bad(`Fichier invalide : « ${table} » doit être une liste`);
  return rows.map((r, i) => {
    if (!isPlainObject(r)) throw bad(`Fichier invalide : ${table}[${i}] n'est pas un objet`);
    for (const [k, v] of Object.entries(r)) {
      if (!COLUMNS[table].has(k)) throw bad(`Fichier invalide : colonne inconnue « ${k} » dans ${table}`);
      if (v !== null && !['string', 'number', 'boolean'].includes(typeof v)) throw bad(`Fichier invalide : valeur non simple pour ${table}[${i}].${k}`);
    }
    return { ...(r as ImportRow) };
  });
}

route('POST', '/api/import', ({ body }) => {
  if (!Array.isArray(body.contacts)) throw bad('Fichier invalide');
  const data = Object.fromEntries(IMPORT_TABLES.map((t) => [t, importRows(t, body[t])])) as Record<ImportTable, ImportRow[]>;
  const photos = body.photos ?? {};
  if (!isPlainObject(photos) || Object.values(photos).some((v) => typeof v !== 'string')) throw bad('Fichier invalide : photos');
  if (body.thresholds !== undefined && !isPlainObject(body.thresholds)) throw bad('Fichier invalide : seuils');

  // Les photos sont vérifiées avant d'effacer quoi que ce soit, et enregistrées sous un nom choisi ici.
  const written: string[] = [];
  const cleanup = () => { for (const f of written) fs.rmSync(path.join(PHOTO_DIR, path.basename(f)), { force: true }); };
  for (const c of data.contacts) {
    c.google_birthday_event = null; c.google_birthday_sig = null;
    if (!c.photo) continue;
    const b64 = (photos as Record<string, string>)[path.basename(String(c.photo))];
    if (b64 !== undefined) {
      const buf = Buffer.from(b64, 'base64');
      if (!imageType(buf)) { cleanup(); throw bad(`Photo invalide pour ${c.first_name || 'un contact'}`); }
      c.photo = writePhoto(String(c.id ?? 'import'), buf);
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
    cleanup();
    throw bad(`Import impossible : ${(e as Error).message}`);
  }
  return { ok: true, contacts: data.contacts.length };
});

// ---------- sauvegardes ----------
route('GET', '/api/backups', () => listBackups());
route('POST', '/api/backups', () => createBackup('manual'));
route('DELETE', '/api/backups', () => { deleteAllBackups(); return { ok: true }; });
route('DELETE', '/api/backups/:name', ({ params }) => { if (!deleteBackup(params.name)) throw notFound(); return { ok: true }; });
route('POST', '/api/backups/:name/restore', ({ params }) => {
  if (!restoreBackup(params.name)) throw notFound();
  return { ok: true };
});

// ---------- Google ----------
route('GET', '/api/google/status', () => google.status(PORT));
route('PUT', '/api/google/config', ({ body }) => {
  if (body.options !== undefined && !isPlainObject(body.options)) throw bad('Options invalides');
  for (const k of ['client_id', 'client_secret']) if (body[k] != null && typeof body[k] !== 'string') throw bad(`${k} invalide`);
  const o: Partial<google.GoogleOptions> = {};
  for (const [k, v] of Object.entries((body.options as Record<string, unknown>) || {})) {
    if (!(k in google.DEFAULT_OPTIONS)) continue;
    const key = k as keyof google.GoogleOptions;
    const def = google.DEFAULT_OPTIONS[key];
    (o as Record<string, unknown>)[key] = typeof def === 'boolean' ? parse(flag, v) === 1 : Math.max(1, parse(integer, v, k) || def);
  }
  google.saveCredentials({ client_id: (body.client_id as string | null) ?? undefined, client_secret: (body.client_secret as string) || undefined, options: o });
  return google.status(PORT);
});
route('POST', '/api/google/disconnect', () => { google.disconnect(); return google.status(PORT); });
route('POST', '/api/google/sync', async () => {
  if (!google.isConnected()) throw bad('Google non connecté');
  return google.syncAll();
});
