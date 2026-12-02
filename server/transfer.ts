// Remplacement des données par celles d'une autre base au même schéma (restauration, import).
import type { DatabaseSync } from 'node:sqlite';
import { db, all, tx } from './db.ts';

/** Tables des données de l'utilisateur, dans l'ordre où elles se remplissent. */
export const DATA_TABLES = ['groups', 'contacts', 'visits', 'christmases', 'christmas_guests', 'gifts', 'gift_people', 'gift_shares'] as const;
/** Tables propres à cette installation, remplacées seulement par une restauration. */
export const LOCAL_TABLES = ['settings', 'ignored_events', 'pending_deletes'] as const;

const columns = (h: DatabaseSync, t: string) => (h.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);

/**
 * Remplace le contenu des tables par celui de `src`, en une transaction.
 * Avec `local`, les réglages et la mémoire de la synchro sont aussi remplacés, sauf les réglages `keepSettings`.
 */
export function replaceData(src: DatabaseSync, { local = true, keepSettings = [] as string[] } = {}): void {
  const tables: string[] = [...DATA_TABLES, ...(local ? LOCAL_TABLES : [])];
  const kept = local && keepSettings.length
    ? all<{ key: string; value: string }>(`SELECT * FROM settings WHERE key IN (${keepSettings.map(() => '?').join(',')})`, ...keepSettings) : [];
  const srcTables = new Set((src.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name));
  tx(() => {
    db.exec('PRAGMA defer_foreign_keys = ON');
    for (const t of [...tables].reverse()) db.exec(`DELETE FROM ${t}`);
    for (const t of tables) {
      if (!srcTables.has(t)) continue;
      const mine = new Set(columns(db, t));
      const cols = columns(src, t).filter((c) => mine.has(c));
      const ins = db.prepare(`INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`);
      for (const r of src.prepare(`SELECT ${cols.join(',')} FROM ${t}`).all()) {
        if (t === 'settings' && keepSettings.includes(String(r.key))) continue;
        ins.run(...cols.map((c) => r[c] as never));
      }
    }
    const put = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
    for (const k of kept) put.run(k.key, k.value);
  });
}
