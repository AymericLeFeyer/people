// Sauvegardes : un fichier SQLite autonome par sauvegarde, photos comprises.
// Origines : daily (quotidienne, 7 gardées), manual, import, restore, migration (jamais supprimées automatiquement).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from './schema.ts';
import { db } from './db.ts';
import { BACKUP_DIR, PHOTO_DIR, PHOTO_EXTS } from './paths.ts';
import { snapshot, ORIGINS } from './snapshot.ts';
import { replaceData } from './transfer.ts';
import type { Backup } from '../shared/types.ts';

export { BACKUP_DIR, ORIGINS };
const NAME_RE = new RegExp(`^people-(\\d{4}-\\d{2}-\\d{2})T(\\d{2})-(\\d{2})-(\\d{2})-(\\d{3})Z-(${ORIGINS.join('|')})\\.db$`);
const KEEP_DAILY = 7;
// Les sessions ne sont pas restaurées (restaurer ne déconnecte pas), ni la clé qui les signe.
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

export function createBackup(origin: Backup['origin']): Backup {
  return describe(snapshot(db, origin))!;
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
  // la sauvegarde est copiée puis mise au schéma actuel avant de remplacer les données
  const tmp = path.join(os.tmpdir(), `people-restore-${process.pid}-${Date.now()}.db`);
  fs.copyFileSync(file, tmp);
  const src = new DatabaseSync(tmp);
  try {
    migrate(src);
    const photos = src.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='backup_photos'").get()
      ? src.prepare('SELECT name, data FROM backup_photos').all() as { name: string; data: Uint8Array }[] : [];
    createBackup('restore');
    replaceData(src, { keepSettings: KEEP_SETTINGS });
    for (const p of photos) {
      const n = path.basename(p.name);
      if (PHOTO_EXTS.has(path.extname(n).slice(1))) fs.writeFileSync(path.join(PHOTO_DIR, n), p.data);
    }
  } finally { src.close(); fs.rmSync(tmp, { force: true }); }
  return true;
}

/** Fait la sauvegarde quotidienne si elle manque, puis ne garde que les 7 plus récentes. */
export function dailyBackup(): void {
  // « aujourd'hui » au sens du fuseau du serveur (TZ), pas en UTC
  const day = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const today = day(new Date());
  let daily = listBackups().filter((b) => b.origin === 'daily');
  if (!daily.some((b) => day(new Date(b.created_at)) === today)) { createBackup('daily'); daily = listBackups().filter((b) => b.origin === 'daily'); }
  for (const b of daily.slice(KEEP_DAILY)) fs.rmSync(path.join(BACKUP_DIR, b.name), { force: true });
}
