import { all } from './db.ts';
import { round2 } from '../shared/money.ts';
import { giftsWhere, personGifts } from './gifts.ts';
import type { Contact, ContactView, Gift, GiftEntry, GiftInfo, Group, Christmas, ChristmasSummary, NextBirthday, Occasion, BirthdayGiftState } from '../shared/types.ts';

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

// ---------- groupes ----------
export const groupList = (): Group[] => all<Group>(`SELECT g.*, (SELECT COUNT(*) FROM contacts c WHERE c.group_id = g.id) AS count
  FROM groups g ORDER BY g.position, g.id`);
const groupMap = () => new Map(groupList().map((g) => [g.id, g]));

export function contactRows({ withHidden = false } = {}): ContactView[] {
  const th = groupMap();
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

export function decorate(c: ContactRow, groups = groupMap(), t: Date = today()): ContactView {
  const groupDays = c.group_id ? groups.get(c.group_id)?.days : null;
  let threshold: number | null = null, source: ContactView['threshold_source'] = null;
  if (c.freq_days) { threshold = c.freq_days; source = 'override'; }
  else if (groupDays) { threshold = groupDays; source = 'group'; }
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
export const christmasesWhere = (where: string, ...p: (string | number)[]): Christmas[] => {
  const xs = all<Omit<Christmas, 'guest_ids'>>(`SELECT x.* FROM christmases x WHERE ${where} ORDER BY x.date, x.id`, ...p);
  if (!xs.length) return [];
  const guests = new Map<number, number[]>();
  for (const g of all<{ christmas_id: number; contact_id: number }>(`SELECT christmas_id, contact_id FROM christmas_guests
    WHERE christmas_id IN (${xs.map(() => '?').join(',')}) ORDER BY contact_id`, ...xs.map((x) => x.id))) {
    if (!guests.has(g.christmas_id)) guests.set(g.christmas_id, []);
    guests.get(g.christmas_id)!.push(g.contact_id);
  }
  return xs.map((x) => ({ ...x, guest_ids: guests.get(x.id) || [] }));
};

export function giftInfo(contactId: number, occasion: Occasion, year: number): GiftInfo {
  const given = personGifts(contactId, "g.direction='given' AND g.occasion=?", occasion);
  const received = personGifts(contactId, "g.direction='received'").slice(0, 3);
  const christmases = occasion === 'christmas'
    ? christmasesWhere('x.year=? AND x.id IN (SELECT christmas_id FROM christmas_guests WHERE contact_id=?)', year, contactId) : [];
  return {
    christmases,
    current: given.filter((g) => g.year === year),
    last_given: given.find((g) => g.year < year && g.status === 'given') || null,
    received,
  };
}

const EMPTY_INFO: GiftInfo = { christmases: [], current: [], last_given: null, received: [] };

export function birthdayGifts(days: number): GiftEntry[] {
  return contactRows()
    .filter((c) => c.next_birthday && c.next_birthday.days <= days)
    .sort((a, b) => a.next_birthday!.days - b.next_birthday!.days)
    .map((c) => ({ contact: c, ...(c.gift_birthday ? giftInfo(c.id, 'birthday', c.next_birthday!.year) : EMPTY_INFO) }));
}

export function christmasGifts(year: number): GiftEntry[] {
  const involved = new Set(all<{ id: number }>(`SELECT gp.contact_id AS id FROM gift_people gp JOIN gifts g ON g.id = gp.gift_id
      WHERE g.occasion='christmas' AND g.direction='given' AND g.year=?
    UNION SELECT cg.contact_id FROM christmas_guests cg JOIN christmases x ON x.id = cg.christmas_id WHERE x.year=?`, year, year).map((r) => r.id));
  const order = new Map(groupList().map((g, i) => [g.id, i]));
  const rank = (c: ContactView) => (c.group_id != null ? order.get(c.group_id) ?? 99 : 99);
  return contactRows()
    .filter((c) => c.gift_christmas || involved.has(c.id))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
    .map((c) => ({ contact: c, ...giftInfo(c.id, 'christmas', year) }));
}

/** Indicateurs de Noël ; un cadeau pour plusieurs personnes n'est compté qu'une fois. */
export function christmasSummary(list: GiftEntry[], year: number): ChristmasSummary {
  let total = 0, done = 0, wrapped = 0, received = 0, ordered = 0, idea = 0, none = 0;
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
  const gifts = new Map<number, Gift>();
  for (const e of list) for (const g of e.current) gifts.set(g.id, g);
  let cost = 0, spent = 0, remaining = 0, price = 0;
  for (const g of gifts.values()) {
    const c = g.cost_for_me ?? 0;
    cost += c; price += g.price ?? 0;
    if (g.status === 'idea') remaining += c; else spent += c;
  }
  const noels = all<{ n: number }>('SELECT COUNT(*) AS n FROM christmases WHERE year=?', year)[0].n;
  return {
    total, done, wrapped, received, ordered, idea, none, budget: round2(cost),
    noels, to_do: total, without_idea: none, cost_for_me: round2(cost), spent: round2(spent), remaining: round2(remaining), total_price: round2(price),
  };
}

/** Où en est le cadeau d'anniversaire d'une personne pour une année donnée. */
export function birthdayGiftState(c: Pick<Contact, 'id' | 'gift_birthday'>, year: number, gifts?: Gift[]): BirthdayGiftState {
  if (!c.gift_birthday) return 'no_gift';
  const list = gifts ?? giftsWhere("g.direction='given' AND g.occasion='birthday' AND g.year=? AND g.id IN (SELECT gift_id FROM gift_people WHERE contact_id=?)", year, c.id);
  if (!list.length) return 'none';
  if (list.some((g) => g.status === 'given')) return 'given';
  if (list.some((g) => g.status !== 'idea')) return 'in_progress';
  return 'idea';
}
