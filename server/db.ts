import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(here, '..', 'data'));
export const PHOTO_DIR = path.join(DATA_DIR, 'photos');
fs.mkdirSync(PHOTO_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'people.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT,
  nickname TEXT,
  email TEXT,
  phone TEXT,
  photo TEXT,
  birth_month INTEGER, birth_day INTEGER, birth_year INTEGER,
  category TEXT,
  freq_days INTEGER,
  track INTEGER NOT NULL DEFAULT 1,
  interests TEXT,
  notes TEXT,
  gift_birthday INTEGER NOT NULL DEFAULT 0,
  gift_christmas INTEGER NOT NULL DEFAULT 0,
  google_resource TEXT,
  google_birthday_event TEXT,
  google_birthday_sig TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  note TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  google_event_id TEXT,
  group_key TEXT,
  dirty INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS visits_event ON visits(contact_id, google_event_id) WHERE google_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS visits_contact ON visits(contact_id, date);
CREATE TABLE IF NOT EXISTS gifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('given','received')),
  occasion TEXT NOT NULL DEFAULT 'other',
  year INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'given',
  description TEXT NOT NULL,
  price REAL,
  my_share REAL,
  is_group INTEGER NOT NULL DEFAULT 0,
  co_givers TEXT,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS gifts_contact ON gifts(contact_id, year);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS ignored_events (
  contact_id INTEGER NOT NULL, google_event_id TEXT NOT NULL,
  PRIMARY KEY (contact_id, google_event_id)
);
CREATE TABLE IF NOT EXISTS pending_deletes (event_id TEXT PRIMARY KEY);
`);

if (!db.prepare('PRAGMA table_info(contacts)').all().some((c) => c.name === 'hidden')) {
  db.exec('ALTER TABLE contacts ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0');
}

if (!db.prepare('PRAGMA table_info(visits)').all().some((c) => c.name === 'kind')) {
  // 'visit' = on s'est vus ; 'news' = prise de nouvelles (message, appel). Les visites existantes restent des visites.
  db.exec("ALTER TABLE visits ADD COLUMN kind TEXT NOT NULL DEFAULT 'visit'");
}

db.exec(`CREATE TABLE IF NOT EXISTS christmases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  date TEXT NOT NULL,
  label TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS christmases_contact ON christmases(contact_id, year);`);
if (!db.prepare('PRAGMA table_info(gifts)').all().some((c) => c.name === 'christmas_id')) {
  // quel Noël (quelle date) d'une personne ce cadeau concerne ; NULL = pas encore attribué
  db.exec('ALTER TABLE gifts ADD COLUMN christmas_id INTEGER');
}

db.exec("UPDATE gifts SET status='ordered' WHERE status='bought'");

/** Valeur acceptée en paramètre : node:sqlite refuse `undefined` et les booléens, on les normalise. */
export type Param = SQLInputValue | boolean | undefined;
export const clean = (v: Param): SQLInputValue => (v === undefined ? null : typeof v === 'boolean' ? +v : v);

/** Ligne brute renvoyée par SQLite ; le type précis est donné par l'appelant. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;

export const all = <T = Row>(sql: string, ...p: Param[]): T[] => db.prepare(sql).all(...p.map(clean)) as T[];
export const get = <T = Row>(sql: string, ...p: Param[]): T | undefined => db.prepare(sql).get(...p.map(clean)) as T | undefined;
export const run = (sql: string, ...p: Param[]) => db.prepare(sql).run(...p.map(clean));

export function insert(table: string, obj: Record<string, Param>): number {
  const keys = Object.keys(obj);
  const r = run(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map((k) => obj[k]));
  return Number(r.lastInsertRowid);
}
export function update(table: string, id: Param, obj: Record<string, Param>): void {
  const keys = Object.keys(obj);
  if (!keys.length) return;
  run(`UPDATE ${table} SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`, ...keys.map((k) => obj[k]), id);
}
export function tx<T>(fn: () => T): T {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export function getSetting<T = unknown>(key: string, def: T | null = null): T | null {
  const r = get<{ value: string }>('SELECT value FROM settings WHERE key=?', key);
  if (!r) return def;
  try { return JSON.parse(r.value); } catch { return def; }
}
export function setSetting(key: string, value: unknown): void {
  run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value));
}

/** Extensions de photo acceptées : seules celles-ci sont servies. */
export const PHOTO_EXTS = new Set(['png', 'jpg', 'webp']);

/** Type réel d'une image d'après sa signature binaire, ou null si ce n'est pas une image acceptée. */
export function imageType(buf: unknown): 'png' | 'jpg' | 'webp' | null {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export const photoExists = (p: string | null | undefined): boolean => !!p && PHOTO_EXTS.has(path.extname(p).slice(1)) && fs.existsSync(path.join(PHOTO_DIR, path.basename(p)));

/** Écrit une image vérifiée sous un nom choisi ici ; renvoie son chemin public. */
export function writePhoto(contactId: number | string, buffer: Buffer): string {
  const ext = imageType(buffer);
  if (!ext) throw new Error('Image invalide');
  const file = `${Number(contactId)}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(PHOTO_DIR, file), buffer);
  return `/photos/${file}`;
}

export function savePhoto(contactId: number | string, buffer: Buffer): string {
  const old = get<{ photo: string | null }>('SELECT photo FROM contacts WHERE id=?', contactId)?.photo;
  const photo = writePhoto(contactId, buffer);
  run('UPDATE contacts SET photo=? WHERE id=?', photo, contactId);
  if (old) fs.rm(path.join(PHOTO_DIR, path.basename(old)), () => {});
  return photo;
}
