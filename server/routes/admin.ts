// Tableau de bord, réglages, export/import, sauvegardes et Google.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { all, get, run, insert, update, tx, writePhoto, imageType, photoExists, PHOTO_DIR, type Param } from '../db.ts';
import { groupList, contactRows, birthdayGifts, christmasGifts, christmasSummary, ymd, today, diffDays } from '../logic.ts';
import { route, bad, notFound, parse, fields, isPlainObject } from '../http.ts';
import { flag, integer, groupShape } from '../../shared/schemas.ts';
import { migrate, LATEST } from '../schema.ts';
import { replaceData, DATA_TABLES } from '../transfer.ts';
import { listBackups, backupPath, createBackup, deleteBackup, deleteAllBackups, restoreBackup } from '../backups.ts';
import * as google from '../google.ts';
import { PORT } from '../config.ts';
import type { Contact } from '../../shared/types.ts';

route('GET', '/api/meta', () => ({ groups: groupList(), today: ymd(today()), google_connected: google.isConnected() }));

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
    christmas: xmas && { year, days_left: diffDays(t, new Date(year, 11, 25)), list: xmas, summary: christmasSummary(xmas, year) },
  };
});

// ---------- groupes ----------
route('GET', '/api/groups', () => groupList());
route('GET', '/api/settings', () => ({ groups: groupList() }));

route('POST', '/api/groups', ({ body }) => {
  const f = fields(groupShape, body);
  if (!f.label) throw bad('Nomme le groupe');
  const pos = get<{ p: number | null }>('SELECT MAX(position) AS p FROM groups')!.p ?? -1;
  const id = insert('groups', { ...f, position: pos + 1 });
  return groupList().find((g) => g.id === id);
});

/** Nouvel ordre des groupes : la liste complète de leurs identifiants. */
route('PUT', '/api/groups/order', ({ body }) => {
  if (!Array.isArray(body.ids)) throw bad('Valeur invalide : ids');
  const ids = body.ids.map((v) => parse(integer, v, 'ids'));
  const current = groupList().map((g) => g.id);
  if (ids.length !== current.length || new Set(ids).size !== ids.length || !ids.every((id) => current.includes(id!))) throw bad('Il faut tous les groupes, une fois chacun');
  tx(() => ids.forEach((id, i) => run('UPDATE groups SET position=? WHERE id=?', i, id)));
  return groupList();
});

route('PUT', '/api/groups/:id', ({ params, body }) => {
  const id = Number(params.id) || 0;
  if (!get('SELECT 1 AS x FROM groups WHERE id=?', id)) throw notFound();
  const f = fields(groupShape, body, true);
  if ('label' in f && !f.label) throw bad('Nomme le groupe');
  update('groups', id, f);
  return groupList().find((g) => g.id === id);
});

/** Supprimer un groupe laisse ses contacts sans groupe. */
route('DELETE', '/api/groups/:id', ({ params }) => {
  if (!Number(run('DELETE FROM groups WHERE id=?', Number(params.id) || 0).changes)) throw notFound();
  return { ok: true };
});

// ---------- export / import ----------
route('GET', '/api/export', () => {
  const contacts = all<{ photo: string | null }>('SELECT * FROM contacts');
  // les photos voyagent avec l'export (base64), sinon elles seraient perdues en changeant de machine
  const photos: Record<string, string> = {};
  for (const c of contacts) {
    if (c.photo && photoExists(c.photo)) photos[path.basename(c.photo)] = fs.readFileSync(path.join(PHOTO_DIR, path.basename(c.photo))).toString('base64');
  }
  const out: Record<string, unknown> = { version: 3, schema_version: LATEST, exported_at: new Date().toISOString() };
  for (const t of DATA_TABLES) out[t] = t === 'contacts' ? contacts : all(`SELECT * FROM ${t}`);
  out.photos = photos;
  return out;
});

type ImportRow = Record<string, Param>;

/** Vérifie qu'une table du fichier ne contient que des colonnes connues et des valeurs simples. */
function importRows(table: string, rows: unknown, columns: Set<string>): ImportRow[] {
  if (rows === undefined || rows === null) return [];
  if (!Array.isArray(rows)) throw bad(`Fichier invalide : « ${table} » doit être une liste`);
  return rows.map((r, i) => {
    if (!isPlainObject(r)) throw bad(`Fichier invalide : ${table}[${i}] n'est pas un objet`);
    for (const [k, v] of Object.entries(r)) {
      if (!columns.has(k)) throw bad(`Fichier invalide : colonne inconnue « ${k} » dans ${table}`);
      if (v !== null && !['string', 'number', 'boolean'].includes(typeof v)) throw bad(`Fichier invalide : valeur non simple pour ${table}[${i}].${k}`);
    }
    return { ...(r as ImportRow) };
  });
}

/**
 * Import d'un export (format 2 : ancien schéma ; format 3 : schéma indiqué par `schema_version`).
 * Les données passent par une base temporaire au schéma du fichier, mise à jour, puis remplacent les données actuelles.
 */
route('POST', '/api/import', ({ body }) => {
  if (!Array.isArray(body.contacts)) throw bad('Fichier invalide');
  const legacy = body.version === undefined || body.version === 1 || body.version === 2;
  const sv = legacy ? 1 : parse(integer, body.schema_version, 'schema_version');
  if (!legacy && (body.version !== 3 || !sv || sv < 1 || sv > LATEST)) throw bad('Fichier invalide : version inconnue');
  const tables = legacy ? ['contacts', 'visits', 'christmases', 'gifts'] : [...DATA_TABLES];
  const photos = body.photos ?? {};
  if (!isPlainObject(photos) || Object.values(photos).some((v) => typeof v !== 'string')) throw bad('Fichier invalide : photos');
  if (body.thresholds !== undefined && body.thresholds !== null && !isPlainObject(body.thresholds)) throw bad('Fichier invalide : seuils');

  const mem = new DatabaseSync(':memory:');
  const written: string[] = [];
  const cleanup = () => { for (const f of written) fs.rmSync(path.join(PHOTO_DIR, path.basename(f)), { force: true }); };
  try {
    mem.exec('PRAGMA foreign_keys = ON');
    migrate(mem, { upTo: sv! });
    const cols = (t: string) => new Set((mem.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name));
    const data = Object.fromEntries(tables.map((t) => [t, importRows(t, body[t], cols(t))]));

    // Les photos sont vérifiées avant d'effacer quoi que ce soit, et enregistrées sous un nom choisi ici.
    for (const c of data.contacts) {
      c.google_birthday_event = null; c.google_birthday_sig = null;
      if (!c.photo) continue;
      const b64 = (photos as Record<string, string>)[path.basename(String(c.photo))];
      if (b64 !== undefined) {
        const buf = Buffer.from(b64, 'base64');
        if (!imageType(buf)) throw bad(`Photo invalide pour ${c.first_name || 'un contact'}`);
        c.photo = writePhoto(String(c.id ?? 'import'), buf);
        written.push(c.photo);
      } else if (!photoExists(String(c.photo))) c.photo = null; // fichier absent : la synchro Google le retélécharge
      else c.photo = `/photos/${path.basename(String(c.photo))}`;
    }
    for (const v of data.visits) { v.google_event_id = null; v.dirty = 0; }

    try {
      mem.exec('BEGIN');
      // la base temporaire part vide (sans les groupes de départ) : le fichier dit tout
      for (const t of [...tables].reverse()) mem.exec(`DELETE FROM ${t}`);
      for (const t of tables) {
        for (const r of data[t]) {
          const keys = Object.keys(r);
          mem.prepare(`INSERT INTO ${t} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
            .run(...keys.map((k) => (typeof r[k] === 'boolean' ? +r[k]! : r[k] ?? null)) as never[]);
        }
      }
      if (legacy && body.thresholds) mem.prepare("INSERT INTO settings (key, value) VALUES ('thresholds', ?)").run(JSON.stringify(body.thresholds));
      mem.exec('COMMIT');
      migrate(mem);
    } catch (e) {
      if (mem.isTransaction) mem.exec('ROLLBACK');
      throw bad(`Import impossible : ${(e as Error).message}`);
    }
    createBackup('import');
    replaceData(mem, { local: false });
  } catch (e) {
    cleanup();
    throw e;
  } finally { mem.close(); }
  return { ok: true, contacts: (body.contacts as unknown[]).length };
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
