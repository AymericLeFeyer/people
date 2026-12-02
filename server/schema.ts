// Schéma de la base et migrations versionnées (PRAGMA user_version).
// Version 1 = schéma historique ; chaque migration fait passer à la version suivante.
import type { DatabaseSync } from 'node:sqlite';

type Handle = DatabaseSync;
type Row = Record<string, unknown>;
const rows = (h: Handle, sql: string, ...p: (string | number | null)[]) => h.prepare(sql).all(...p) as Row[];
const hasColumn = (h: Handle, table: string, col: string) => rows(h, `PRAGMA table_info(${table})`).some((c) => c.name === col);

/** Schéma de la première version (avec ses ajouts successifs), tel que les anciennes bases l'ont. */
export function legacySchema(h: Handle): void {
  h.exec(`
CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT, nickname TEXT, email TEXT, phone TEXT, photo TEXT,
  birth_month INTEGER, birth_day INTEGER, birth_year INTEGER,
  category TEXT,
  freq_days INTEGER,
  track INTEGER NOT NULL DEFAULT 1,
  interests TEXT, notes TEXT,
  gift_birthday INTEGER NOT NULL DEFAULT 0,
  gift_christmas INTEGER NOT NULL DEFAULT 0,
  google_resource TEXT, google_birthday_event TEXT, google_birthday_sig TEXT,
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
  price REAL, my_share REAL,
  is_group INTEGER NOT NULL DEFAULT 0,
  co_givers TEXT, note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS gifts_contact ON gifts(contact_id, year);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS ignored_events (
  contact_id INTEGER NOT NULL, google_event_id TEXT NOT NULL,
  PRIMARY KEY (contact_id, google_event_id)
);
CREATE TABLE IF NOT EXISTS pending_deletes (event_id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS christmases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  date TEXT NOT NULL,
  label TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS christmases_contact ON christmases(contact_id, year);`);
  if (!hasColumn(h, 'contacts', 'hidden')) h.exec('ALTER TABLE contacts ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0');
  if (!hasColumn(h, 'visits', 'kind')) h.exec("ALTER TABLE visits ADD COLUMN kind TEXT NOT NULL DEFAULT 'visit'");
  if (!hasColumn(h, 'gifts', 'christmas_id')) h.exec('ALTER TABLE gifts ADD COLUMN christmas_id INTEGER');
  h.exec("UPDATE gifts SET status='ordered' WHERE status='bought'");
}

/** Groupes de départ : ceux des anciennes catégories fixes. */
const DEFAULT_GROUPS = [
  { key: 'famille_proche', label: 'Famille proche', days: 30 },
  { key: 'amis_proches', label: 'Amis proches', days: 30 },
  { key: 'famille', label: 'Famille', days: 90 },
  { key: 'amis', label: 'Amis', days: 90 },
  { key: 'connaissances', label: 'Connaissances', days: 180 },
];

/** v2 : les catégories fixes deviennent des groupes modifiables, avec leur seuil. */
function groups(h: Handle) {
  h.exec(`CREATE TABLE groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL,
    days INTEGER,
    position INTEGER NOT NULL DEFAULT 0
  );
  ALTER TABLE contacts ADD COLUMN group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL;`);
  let th: Record<string, unknown> = {};
  try { th = JSON.parse(String(rows(h, "SELECT value FROM settings WHERE key='thresholds'")[0]?.value ?? '{}')) ?? {}; } catch { /* réglage illisible : seuils par défaut */ }
  const ins = h.prepare('INSERT INTO groups (label, days, position) VALUES (?, ?, ?)');
  DEFAULT_GROUPS.forEach((g, i) => {
    const v = th[g.key];
    const days = v === undefined ? g.days : typeof v === 'number' && v > 0 ? Math.round(v) : null;
    const id = Number(ins.run(g.label, days, i).lastInsertRowid);
    h.prepare('UPDATE contacts SET group_id=? WHERE category=?').run(id, g.key);
  });
  h.exec("ALTER TABLE contacts DROP COLUMN category; DELETE FROM settings WHERE key='thresholds';");
}

/** v3 : un Noël est un événement (date, libellé) partagé par plusieurs invités. */
function sharedChristmases(h: Handle) {
  h.exec(`CREATE TABLE christmases_v3 (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year INTEGER NOT NULL,
    date TEXT NOT NULL,
    label TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE christmas_guests (
    christmas_id INTEGER NOT NULL REFERENCES christmases(id) ON DELETE CASCADE,
    contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    PRIMARY KEY (christmas_id, contact_id)
  );`);
  const events = rows(h, `SELECT MIN(id) AS id, year, date, label, MIN(created_at) AS created_at FROM christmases
    GROUP BY year, date, IFNULL(label, '') ORDER BY MIN(id)`);
  const insEvent = h.prepare('INSERT INTO christmases_v3 (id, year, date, label, created_at) VALUES (?, ?, ?, ?, ?)');
  const insGuest = h.prepare('INSERT OR IGNORE INTO christmas_guests (christmas_id, contact_id) VALUES (?, ?)');
  const remap = h.prepare('UPDATE gifts SET christmas_id=? WHERE christmas_id=?');
  for (const e of events) {
    insEvent.run(e.id as number, e.year as number, e.date as string, (e.label as string | null) ?? null, e.created_at as string);
    for (const old of rows(h, "SELECT id, contact_id FROM christmases WHERE year=? AND date=? AND IFNULL(label,'')=IFNULL(?, '') AND contact_id IN (SELECT id FROM contacts)", e.year as number, e.date as string, (e.label as string | null) ?? null)) {
      insGuest.run(e.id as number, old.contact_id as number);
      if (old.id !== e.id) remap.run(e.id as number, old.id as number);
    }
  }
  h.exec(`UPDATE gifts SET christmas_id=NULL WHERE christmas_id IS NOT NULL AND christmas_id NOT IN (SELECT id FROM christmases_v3);
  DROP TABLE christmases;
  ALTER TABLE christmases_v3 RENAME TO christmases;
  CREATE UNIQUE INDEX christmases_event ON christmases(year, date, IFNULL(label, ''));
  CREATE INDEX christmas_guests_contact ON christmas_guests(contact_id);`);
}

/** Découpe « Papa, Sophie et Léo » en noms. */
export const splitNames = (s: unknown): string[] =>
  String(s ?? '').split(/[,;&+/]|\bet\b/i).map((x) => x.trim()).filter(Boolean);

const round2 = (n: number) => Math.round(n * 100) / 100;

/** v4 : un cadeau concerne plusieurs personnes ; un cadeau groupé est découpé en parts. */
function giftPeopleAndShares(h: Handle) {
  h.exec(`CREATE TABLE gifts_v4 (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    direction TEXT NOT NULL CHECK (direction IN ('given','received')),
    occasion TEXT NOT NULL DEFAULT 'other',
    year INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'given',
    description TEXT NOT NULL,
    price REAL,
    note TEXT,
    christmas_id INTEGER REFERENCES christmases(id) ON DELETE SET NULL,
    ordered_at TEXT,
    received_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE gift_people (
    gift_id INTEGER NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
    contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    PRIMARY KEY (gift_id, contact_id)
  );
  CREATE TABLE gift_shares (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    gift_id INTEGER NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
    is_me INTEGER NOT NULL DEFAULT 0,
    contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
    name TEXT,
    amount REAL,
    is_payer INTEGER NOT NULL DEFAULT 0,
    paid_back INTEGER NOT NULL DEFAULT 0
  );`);
  h.exec(`INSERT INTO gifts_v4 (id, direction, occasion, year, status, description, price, note, christmas_id, created_at)
    SELECT id, direction, occasion, year, status, description, price, note, christmas_id, created_at FROM gifts;
  INSERT INTO gift_people (gift_id, contact_id) SELECT id, contact_id FROM gifts WHERE contact_id IN (SELECT id FROM contacts);
  DELETE FROM gifts_v4 WHERE id NOT IN (SELECT gift_id FROM gift_people);`);
  const share = h.prepare('INSERT INTO gift_shares (gift_id, is_me, name, amount) VALUES (?, ?, ?, ?)');
  for (const g of rows(h, "SELECT id, price, my_share, co_givers FROM gifts WHERE is_group=1 AND direction='given'")) {
    const names = splitNames(g.co_givers);
    const price = g.price as number | null, mine = g.my_share as number | null;
    share.run(g.id as number, 1, null, mine);
    const each = price != null && mine != null && names.length ? round2(Math.max(0, price - mine) / names.length) : null;
    for (const n of names) share.run(g.id as number, 0, n, each);
  }
  h.exec(`DROP TABLE gifts;
  ALTER TABLE gifts_v4 RENAME TO gifts;
  CREATE INDEX gifts_year ON gifts(year, occasion);
  CREATE INDEX gift_people_contact ON gift_people(contact_id);
  CREATE INDEX gift_shares_gift ON gift_shares(gift_id);
  CREATE INDEX gift_shares_contact ON gift_shares(contact_id);
  CREATE TRIGGER gift_without_people AFTER DELETE ON gift_people
    WHEN NOT EXISTS (SELECT 1 FROM gift_people WHERE gift_id = OLD.gift_id)
    BEGIN DELETE FROM gifts WHERE id = OLD.gift_id; END;`);
}

export const MIGRATIONS: ((h: Handle) => void)[] = [groups, sharedChristmases, giftPeopleAndShares];
export const LATEST = 1 + MIGRATIONS.length;

export const schemaVersion = (h: Handle): number => Number((h.prepare('PRAGMA user_version').get() as Row).user_version);
const hasTables = (h: Handle) => rows(h, "SELECT 1 FROM sqlite_master WHERE type='table' AND name='contacts'").length > 0;

/**
 * Met une base à jour jusqu'à `upTo` (la dernière version par défaut).
 * `before` est appelé une fois, avant la première migration d'une base qui contenait déjà des données.
 */
export function migrate(h: Handle, { upTo = LATEST, before }: { upTo?: number; before?: () => void } = {}): void {
  let v = schemaVersion(h);
  if (v > LATEST) throw new Error(`Base créée par une version plus récente de l'application (schéma ${v})`);
  if (v >= upTo) return;
  if (before && hasTables(h)) before();
  h.exec('PRAGMA foreign_keys = OFF');
  try {
    while (v < upTo) {
      h.exec('BEGIN');
      try {
        if (v === 0) legacySchema(h); else MIGRATIONS[v - 1](h);
        const broken = rows(h, 'PRAGMA foreign_key_check');
        if (broken.length) throw new Error(`Références cassées après la migration vers la version ${v + 1} (table ${broken[0].table})`);
        h.exec(`PRAGMA user_version = ${v + 1}`);
        h.exec('COMMIT');
      } catch (e) { h.exec('ROLLBACK'); throw e; }
      v++;
    }
  } finally { h.exec('PRAGMA foreign_keys = ON'); }
}
