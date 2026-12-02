import { all, getSetting } from './db.ts';
import type { CategoryKey, Contact, ContactView, Gift, GiftEntry, GiftInfo, Christmas, ChristmasSummary, NextBirthday, Occasion } from '../shared/types.ts';

export const CATEGORIES: { key: CategoryKey; label: string; default_days: number }[] = [
  { key: 'famille_proche', label: 'Famille proche', default_days: 30 },
  { key: 'amis_proches', label: 'Amis proches', default_days: 30 },
  { key: 'famille', label: 'Famille', default_days: 90 },
  { key: 'amis', label: 'Amis', default_days: 90 },
  { key: 'connaissances', label: 'Connaissances', default_days: 180 },
];

// ---------- dates ----------
export const pad = (n: number): string => String(n).padStart(2, '0');
export const ymd = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s: string): Date => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const today = (): Date => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
export const diffDays = (a: Date, b: Date): number => Math.round((b.getTime() - a.getTime()) / 864e5);
export const addDays = (s: string, n: number): string => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
const isLeap = (y: number): boolean => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

export function nextBirthday(c: { birth_month?: number | null; birth_day?: number | null; birth_year?: number | null }, from: Date = today()): NextBirthday | null {
  if (!c.birth_month || !c.birth_day) return null;
  for (const y of [from.getFullYear(), from.getFullYear() + 1]) {
    const day = c.birth_month === 2 && c.birth_day === 29 && !isLeap(y) ? 28 : c.birth_day;
    const d = new Date(y, c.birth_month - 1, day);
    if (d >= from) {
      return { date: ymd(d), year: y, days: diffDays(from, d), turning: c.birth_year ? y - c.birth_year : null };
    }
  }
  return null;
}

// ---------- seuils ----------
export function thresholds(): Record<CategoryKey, number | null> {
  const s = getSetting<Record<string, number | null>>('thresholds', {}) ?? {};
  return Object.fromEntries(CATEGORIES.map((c) => [c.key, s[c.key] !== undefined ? s[c.key] : c.default_days])) as Record<CategoryKey, number | null>;
}

export function contactRows({ withHidden = false } = {}): ContactView[] {
  const th = thresholds();
  const t = today();
  const rows = all<ContactRow>(`
    SELECT c.*, v.last_visit, v.last_seen, v.last_news, COALESCE(v.visit_count,0) AS visit_count
    FROM contacts c
    LEFT JOIN (SELECT contact_id, MAX(date) AS last_visit, MAX(CASE WHEN kind='visit' THEN date END) AS last_seen, MAX(CASE WHEN kind='news' THEN date END) AS last_news, COUNT(*) AS visit_count FROM visits GROUP BY contact_id) v
      ON v.contact_id = c.id
    ${withHidden ? '' : 'WHERE c.hidden = 0'}
    ORDER BY c.first_name COLLATE NOCASE, c.last_name COLLATE NOCASE`);
  return rows.map((c) => decorate(c, th, t));
}

type ContactRow = Contact & { last_visit: string | null; last_seen: string | null; last_news: string | null; visit_count?: number };

export function decorate(c: ContactRow, th = thresholds(), t: Date = today()): ContactView {
  const catDays = c.category ? th[c.category] : null;
  let threshold: number | null = null, source: ContactView['threshold_source'] = null;
  if (c.freq_days) { threshold = c.freq_days; source = 'override'; }
  else if (catDays) { threshold = catDays; source = 'category'; }
  const days_since = c.last_visit ? diffDays(parseYmd(c.last_visit), t) : null;
  const tracked = !!c.track && !!threshold;
  const overdue = tracked && (days_since === null || days_since > threshold!);
  const ratio = !tracked ? 0 : days_since === null ? 99 : days_since / threshold!;
  return {
    ...c,
    name: [c.first_name, c.last_name].filter(Boolean).join(' '),
    threshold, threshold_source: source, days_since, tracked, overdue, ratio,
    next_birthday: nextBirthday(c, t),
  };
}

// ---------- cadeaux ----------
export function giftInfo(contactId: number, occasion: Occasion, year: number): GiftInfo {
  const given = all<Gift>(`SELECT * FROM gifts WHERE contact_id=? AND direction='given' AND occasion=? ORDER BY year DESC, id DESC`, contactId, occasion);
  const received = all<Gift>(`SELECT * FROM gifts WHERE contact_id=? AND direction='received' ORDER BY year DESC, id DESC LIMIT 3`, contactId);
  const christmases = occasion === 'christmas' ? all<Christmas>('SELECT * FROM christmases WHERE contact_id=? AND year=? ORDER BY date, id', contactId, year) : [];
  return {
    christmases,
    current: given.filter((g) => g.year === year),
    last_given: given.find((g) => g.year < year && g.status === 'given') || null,
    received,
  };
}

export function birthdayGifts(days: number): GiftEntry[] {
  const t = today();
  return contactRows()
    .filter((c) => c.next_birthday && c.next_birthday.days <= days)
    .sort((a, b) => a.next_birthday!.days - b.next_birthday!.days)
    .map((c) => ({ contact: c, ...(c.gift_birthday ? giftInfo(c.id, 'birthday', c.next_birthday!.year) : { christmases: [], current: [], last_given: null, received: [] }) }));
}

const catOrder: Record<string, number> = Object.fromEntries(CATEGORIES.map((c, i) => [c.key, i]));
export function christmasGifts(year: number): GiftEntry[] {
  const withGift = new Set(all<{ contact_id: number }>(`SELECT DISTINCT contact_id FROM gifts WHERE occasion='christmas' AND direction='given' AND year=?`, year).map((r) => r.contact_id));
  for (const r of all<{ contact_id: number }>('SELECT DISTINCT contact_id FROM christmases WHERE year=?', year)) withGift.add(r.contact_id);
  return contactRows()
    .filter((c) => c.gift_christmas || withGift.has(c.id))
    .sort((a, b) => (catOrder[a.category ?? ''] ?? 9) - (catOrder[b.category ?? ''] ?? 9) || a.name.localeCompare(b.name))
    .map((c) => ({ contact: c, ...giftInfo(c.id, 'christmas', year) }));
}

export function christmasSummary(list: GiftEntry[]): ChristmasSummary {
  let total = 0, done = 0, wrapped = 0, received = 0, ordered = 0, idea = 0, none = 0, budget = 0;
  for (const e of list) {
    if (!e.contact.gift_christmas) continue;
    total++;
    const sts = e.current.map((g) => g.status);
    if (sts.includes('given')) done++;
    else if (sts.includes('wrapped')) wrapped++;
    else if (sts.includes('received')) received++;
    else if (sts.includes('ordered')) ordered++;
    else if (sts.includes('idea')) idea++;
    else none++;
  }
  for (const e of list) for (const g of e.current) budget += g.my_share ?? g.price ?? 0;
  return { total, done, wrapped, received, ordered, idea, none, budget };
}
