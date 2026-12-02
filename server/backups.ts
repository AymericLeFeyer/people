// Sauvegardes : un fichier SQLite autonome par sauvegarde, photos comprises.
// Origines : daily (quotidienne, 7 gardées), manual, import, restore, migration (jamais supprimées automatiquement).
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { db, all, tx, DATA_DIR, PHOTO_DIR, PHOTO_EXTS } from './db.ts';
import type { Backup } from '../shared/types.ts';

export const BACKUP_DIR = path.join(DATA_DIR, 'backups');
fs.mkdirSync(BACKUP_DIR, { recursive: true });

export const ORIGINS: Backup['origin'][] = ['daily', 'manual', 'import', 'restore', 'migration'];
const NAME_RE = new RegExp(`^people-(\\d{4}-\\d{2}-\\d{2})T(\\d{2})-(\\d{2})-(\\d{2})-(\\d{3})Z-(${ORIGINS.join('|')})\\.db$`);
const KEEP_DAILY = 7;
// Tables restaurées ; les sessions ne le sont pas (restaurer ne déconnecte pas).
const TABLES = ['contacts', 'visits', 'christmases', 'gifts', 'settings', 'ignored_events', 'pending_deletes'];
const KEEP_SETTINGS = ['session_key'];

function describe(name: string): Backup | null {
  const m = NAME_RE.exec(name);
  if (!m) return null;
  const file = path.join(BACKUP_DIR, name);
  let size = 0;
  try { size = fs.statSync(file).size; } catch { return null; }
  return { name, origin: m[6] as Backup['origin'], created_at: `${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`, size };
}

export function listBackups(): Backup[] {
  return fs.readdirSync(BACKUP_DIR).map(describe).filter((b): b is Backup => !!b).sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** Chemin d'une sauvegarde existante, ou null (le nom doit être exactement celui d'une sauvegarde). */
export function backupPath(name: unknown): string | null {
  return typeof name === 'string' && describe(name) ? path.join(BACKUP_DIR, name) : null;
}

let last = '';
export function createBackup(origin: Backup['origin']): Backup {
  if (!ORIGINS.includes(origin)) throw new Error('Origine de sauvegarde inconnue');
  // deux sauvegardes dans la même milliseconde auraient le même nom
  let stamp = new Date().toISOString();
  if (stamp <= last) stamp = new Date(Date.parse(last) + 1).toISOString();
  last = stamp;
  const name = `people-${stamp.replace(/:/g, '-').replace('.', '-')}-${origin}.db`;
  const file = path.join(BACKUP_DIR, name);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const b = new DatabaseSync(file);
  try {
    b.exec('DROP TABLE IF EXISTS sessions; CREATE TABLE backup_photos (name TEXT PRIMARY KEY, data BLOB NOT NULL)');
    const ins = b.prepare('INSERT INTO backup_photos VALUES (?, ?)');
    for (const f of fs.readdirSync(PHOTO_DIR)) {
      if (PHOTO_EXTS.has(path.extname(f).slice(1))) ins.run(f, fs.readFileSync(path.join(PHOTO_DIR, f)));
    }
    b.exec('VACUUM');
  } finally { b.close(); }
  return describe(name)!;
}

export function deleteBackup(name: unknown): boolean {
  const file = backupPath(name);
  if (!file) return false;
  fs.rmSync(file, { force: true });
  return true;
}

export function deleteAllBackups() {
  for (const b of listBackups()) fs.rmSync(path.join(BACKUP_DIR, b.name), { force: true });
}

/** Remplace les données par celles d'une sauvegarde (après avoir sauvegardé l'état actuel). */
export function restoreBackup(name: unknown): boolean {
  const file = backupPath(name);
  if (!file) return false;
  createBackup('restore');
  const src = new DatabaseSync(file, { readOnly: true });
  try {
    const srcTables = new Set((src.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name));
    const photos = srcTables.has('backup_photos') ? src.prepare('SELECT name, data FROM backup_photos').all() as { name: string; data: Uint8Array }[] : [];
    const kept = all<{ key: string; value: string }>(`SELECT * FROM settings WHERE key IN (${KEEP_SETTINGS.map(() => '?').join(',')})`, ...KEEP_SETTINGS);
    tx(() => {
      db.exec('PRAGMA defer_foreign_keys = ON');
      for (const t of [...TABLES].reverse()) db.exec(`DELETE FROM ${t}`);
      for (const t of TABLES) {
        if (!srcTables.has(t)) continue;
        // seules les colonnes communes sont copiées : une sauvegarde plus ancienne garde les valeurs par défaut
        const mine = new Set(all(`PRAGMA table_info(${t})`).map((c) => c.name));
        const cols = (src.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name).filter((c) => mine.has(c));
        const ins = db.prepare(`INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`);
        for (const r of src.prepare(`SELECT ${cols.join(',')} FROM ${t}`).all()) {
          if (t === 'settings' && KEEP_SETTINGS.includes(String(r.key))) continue;
          ins.run(...cols.map((c) => r[c]));
        }
      }
      const put = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
      for (const k of kept) put.run(k.key, k.value);
    });
    for (const p of photos) {
      const n = path.basename(p.name);
      if (PHOTO_EXTS.has(path.extname(n).slice(1))) fs.writeFileSync(path.join(PHOTO_DIR, n), p.data);
    }
  } finally { src.close(); }
  return true;
}

/** Fait la sauvegarde quotidienne si elle manque, puis ne garde que les 7 plus récentes. */
export function dailyBackup(): void {
  const today = new Date().toISOString().slice(0, 10);
  let daily = listBackups().filter((b) => b.origin === 'daily');
  if (!daily.some((b) => b.created_at.startsWith(today))) { createBackup('daily'); daily = listBackups().filter((b) => b.origin === 'daily'); }
  for (const b of daily.slice(KEEP_DAILY)) fs.rmSync(path.join(BACKUP_DIR, b.name), { force: true });
}
