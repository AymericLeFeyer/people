// Copie autonome d'une base (photos comprises) dans le dossier des sauvegardes.
// Sans dépendance à la base principale : utilisable avant les migrations.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BACKUP_DIR, PHOTO_DIR, PHOTO_EXTS } from './paths.ts';
import type { Backup } from '../shared/types.ts';

export const ORIGINS: Backup['origin'][] = ['daily', 'manual', 'import', 'restore', 'migration'];

let last = '';
export function snapshot(handle: DatabaseSync, origin: Backup['origin']): string {
  if (!ORIGINS.includes(origin)) throw new Error('Origine de sauvegarde inconnue');
  // deux sauvegardes dans la même milliseconde auraient le même nom
  let stamp = new Date().toISOString();
  if (stamp <= last) stamp = new Date(Date.parse(last) + 1).toISOString();
  last = stamp;
  const name = `people-${stamp.replace(/:/g, '-').replace('.', '-')}-${origin}.db`;
  const file = path.join(BACKUP_DIR, name);
  handle.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const b = new DatabaseSync(file);
  try {
    b.exec('DROP TABLE IF EXISTS sessions; DROP TABLE IF EXISTS backup_photos; CREATE TABLE backup_photos (name TEXT PRIMARY KEY, data BLOB NOT NULL)');
    const ins = b.prepare('INSERT INTO backup_photos VALUES (?, ?)');
    for (const f of fs.readdirSync(PHOTO_DIR)) {
      if (PHOTO_EXTS.has(path.extname(f).slice(1))) ins.run(f, fs.readFileSync(path.join(PHOTO_DIR, f)));
    }
    b.exec('VACUUM');
  } finally { b.close(); }
  return name;
}
