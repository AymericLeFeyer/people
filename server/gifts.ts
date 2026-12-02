// Cadeaux : lecture avec bénéficiaires et parts, calcul de ce que coûte un cadeau pour moi.
import { all } from './db.ts';
import type { Gift, GiftRow, GiftShare, GiftPerson } from '../shared/types.ts';

const round2 = (n: number) => Math.round(n * 100) / 100;
const fullName = (c: { first_name?: string | null; last_name?: string | null }) => [c.first_name, c.last_name].filter(Boolean).join(' ');

type ShareRow = Omit<GiftShare, 'due' | 'display_name'> & { first_name: string | null; last_name: string | null };

/** Montant dû par chaque part : les parts sans montant se partagent également le reste du prix. */
export function shareDues(price: number | null, shares: { amount: number | null }[]): (number | null)[] {
  const fixed = shares.reduce((t, s) => t + (s.amount ?? 0), 0);
  const open = shares.filter((s) => s.amount == null).length;
  const each = price == null || !open ? null : round2(Math.max(0, price - fixed) / open);
  return shares.map((s) => s.amount ?? each);
}

/** Ce que le cadeau me coûte : rien s'il est reçu, ma part s'il est groupé, sinon son prix. */
export function costForMe(g: Pick<GiftRow, 'direction' | 'price'>, shares: Pick<GiftShare, 'is_me' | 'due'>[]): number | null {
  if (g.direction === 'received') return 0;
  if (!shares.length) return g.price;
  const me = shares.find((s) => s.is_me);
  return me ? me.due : 0;
}

/** Complète des lignes de cadeaux avec leurs personnes et leurs parts. */
export function hydrate(rows: GiftRow[]): Gift[] {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const ph = ids.map(() => '?').join(',');
  const people = new Map<number, GiftPerson[]>();
  for (const p of all<{ gift_id: number; id: number; first_name: string; last_name: string | null; photo: string | null }>(
    `SELECT gp.gift_id, c.id, c.first_name, c.last_name, c.photo FROM gift_people gp JOIN contacts c ON c.id = gp.contact_id
     WHERE gp.gift_id IN (${ph}) ORDER BY c.first_name COLLATE NOCASE, c.id`, ...ids)) {
    if (!people.has(p.gift_id)) people.set(p.gift_id, []);
    people.get(p.gift_id)!.push({ id: p.id, name: fullName(p), photo: p.photo });
  }
  const shares = new Map<number, ShareRow[]>();
  for (const s of all<ShareRow>(`SELECT s.*, c.first_name, c.last_name FROM gift_shares s LEFT JOIN contacts c ON c.id = s.contact_id
     WHERE s.gift_id IN (${ph}) ORDER BY s.is_me DESC, s.id`, ...ids)) {
    if (!shares.has(s.gift_id)) shares.set(s.gift_id, []);
    shares.get(s.gift_id)!.push(s);
  }
  return rows.map((g) => {
    const raw = shares.get(g.id) || [];
    const dues = shareDues(g.price, raw);
    const sh: GiftShare[] = raw.map(({ first_name, last_name, ...s }, i) => ({
      ...s, due: dues[i], display_name: s.is_me ? 'Moi' : s.contact_id ? fullName({ first_name, last_name }) : s.name || '?',
    }));
    const ppl = people.get(g.id) || [];
    const me = sh.find((s) => s.is_me);
    const others = sh.filter((s) => !s.is_me).map((s) => s.display_name);
    return {
      ...g, contact_ids: ppl.map((p) => p.id), people: ppl, shares: sh,
      is_group: sh.length ? 1 : 0, my_share: me ? me.due : null, cost_for_me: costForMe(g, sh),
      contact_id: ppl[0]?.id ?? 0, co_givers: others.length ? others.join(', ') : null,
    };
  });
}

/** Cadeaux selon une condition SQL sur `g` (la table des cadeaux). */
export const giftsWhere = (where: string, ...p: (string | number)[]): Gift[] =>
  hydrate(all<GiftRow>(`SELECT g.* FROM gifts g WHERE ${where} ORDER BY g.year DESC, g.id DESC`, ...p));

/** Cadeaux d'une personne (bénéficiaire ou donateur). */
export const personGifts = (contactId: number, extra = '1=1', ...p: (string | number)[]): Gift[] =>
  giftsWhere(`g.id IN (SELECT gift_id FROM gift_people WHERE contact_id=?) AND ${extra}`, contactId, ...p);
