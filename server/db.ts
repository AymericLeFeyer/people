// Accès à la base SQLite : ouverture, migrations, petites aides de requête.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, PHOTO_DIR, PHOTO_EXTS } from './paths.ts';
import { migrate } from './schema.ts';
import { snapshot } from './snapshot.ts';

export { DATA_DIR, PHOTO_DIR, PHOTO_EXTS };

export const db = new DatabaseSync(path.join(DATA_DIR, 'people.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
// une base existante est sauvegardée avant d'être migrée
migrate(db, { before: () => snapshot(db, 'migration') });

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
