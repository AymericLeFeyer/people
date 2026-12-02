// Cadeaux, parts et soldes, Noëls partagés, calendrier.
import { round2 } from '../../shared/money.ts';
import { all, get, run, insert, update, tx } from '../db.ts';
import { hydrate, giftsWhere } from '../gifts.ts';
import { birthdayGifts, christmasGifts, christmasSummary, christmasesWhere, birthdayGiftState, contactRows, nextBirthday, ymd, today, parseYmd } from '../logic.ts';
import { splitNames } from '../schema.ts';
import { route, bad, notFound, fields, parse, isPlainObject, HttpError, type Body } from '../http.ts';
import { giftShape, legacyGroupShape, shareShape, christmasShape, contactShape, integer, flag, text, isDate, GIFT_STATUSES } from '../../shared/schemas.ts';
import type { GiftRow, Christmas, Balance, BalanceEntry, Contact, BirthdayGiftState } from '../../shared/types.ts';

const MAX_PEOPLE = 100;
const contactExists = (id: unknown) => !!id && !!get('SELECT 1 AS x FROM contacts WHERE id=?', Number(id));

/** Liste d'identifiants de contacts existants, sans doublon. */
function contactIds(v: unknown, field: string): number[] {
  if (!Array.isArray(v)) throw bad(`Valeur invalide : ${field}`);
  if (v.length > MAX_PEOPLE) throw bad(`Trop de personnes : ${field}`);
  const ids = [...new Set(v.map((x) => parse(integer, x, field)).filter((n): n is number => !!n))];
  for (const id of ids) if (!contactExists(id)) throw bad('Contact inconnu');
  return ids;
}

// ---------- cadeaux ----------
type ShareInput = { is_me: 0 | 1; contact_id: number | null; name: string | null; amount: number | null; is_payer: 0 | 1; paid_back: 0 | 1 };

function parseShares(v: unknown): ShareInput[] {
  if (!Array.isArray(v)) throw bad('Valeur invalide : shares');
  if (v.length > MAX_PEOPLE) throw bad('Trop de parts');
  const out = v.map((s) => {
    if (!isPlainObject(s)) throw bad('Valeur invalide : shares');
    const f = fields(shareShape, s) as ShareInput;
    if (f.is_me) { f.contact_id = null; f.name = null; }
    else if (f.contact_id) { if (!contactExists(f.contact_id)) throw bad('Contact inconnu'); f.name = null; }
    else if (!f.name) throw bad('Chaque part doit avoir une personne');
    return f;
  });
  if (out.filter((s) => s.is_me).length > 1) throw bad('Une seule part peut être la mienne');
  if (out.filter((s) => s.is_payer).length > 1) throw bad('Un seul payeur par cadeau');
  return out;
}

/** Ancienne description d'un cadeau groupé : ma part + noms des co-donateurs, le reste à parts égales. */
export function legacyShares(price: number | null, mine: number | null, coGivers: string | null): ShareInput[] {
  const names = splitNames(coGivers);
  const each = price != null && mine != null && names.length ? Math.round((Math.max(0, price - mine) / names.length) * 100) / 100 : null;
  const base = { contact_id: null, is_payer: 0, paid_back: 0 } as const;
  return [{ ...base, is_me: 1, name: null, amount: mine }, ...names.map((n) => ({ ...base, is_me: 0 as const, name: n, amount: each }))];
}

const rank = (s: string | null | undefined) => GIFT_STATUSES.indexOf((s ?? 'idea') as (typeof GIFT_STATUSES)[number]);

function saveGift(cur: GiftRow | undefined, body: Body): number {
  const f = fields(giftShape, body, !!cur) as Partial<GiftRow>;
  if ('description' in f && !f.description) throw bad('Décris le cadeau');
  const merged = { ...cur, ...f } as GiftRow;

  let people: number[] | undefined;
  if ('contact_ids' in body) people = contactIds(body.contact_ids, 'contact_ids');
  else if ('contact_id' in body) people = contactIds([body.contact_id], 'contact_id');
  if (!cur && !people?.length) throw bad('Contact inconnu');
  if (people && !people.length) throw bad('Choisis au moins une personne');
  const finalPeople = people ?? all<{ contact_id: number }>('SELECT contact_id FROM gift_people WHERE gift_id=?', cur!.id).map((r) => r.contact_id);

  let shares: ShareInput[] | undefined;
  if ('shares' in body) shares = parseShares(body.shares);
  else if (['is_group', 'co_givers', 'my_share'].some((k) => k in body)) {
    const l = fields(legacyGroupShape, body);
    shares = l.is_group ? legacyShares(merged.price, l.my_share ?? null, l.co_givers ?? null) : [];
  }

  if (merged.direction === 'received') {
    merged.status = 'given'; merged.christmas_id = null; merged.ordered_at = null; merged.received_at = null;
    shares = [];
  }
  if (merged.occasion !== 'christmas') merged.christmas_id = null;
  const finalShares = shares ?? (cur ? all<ShareInput>('SELECT is_me, amount FROM gift_shares WHERE gift_id=?', cur.id) : []);
  const fixed = finalShares.reduce((t, s) => t + (s.amount ?? 0), 0);
  if (merged.price != null && fixed > merged.price + 0.005) throw bad('Les parts dépassent le prix du cadeau');

  if (merged.christmas_id) {
    const guests = new Set(all<{ contact_id: number }>('SELECT contact_id FROM christmas_guests WHERE christmas_id=?', merged.christmas_id).map((r) => r.contact_id));
    if (!get('SELECT 1 AS x FROM christmases WHERE id=?', merged.christmas_id) || !finalPeople.every((id) => guests.has(id))) {
      throw bad('Noël inconnu pour ce contact : chaque bénéficiaire doit y être invité');
    }
  }

  // dates de commande et de réception : posées quand le statut avance, effacées s'il recule
  if (merged.direction === 'given' && (!cur || cur.status !== merged.status || 'status' in f)) {
    const r = rank(merged.status), stamp = ymd(today());
    const historical = !cur && merged.status === 'given';
    for (const [key, stage] of [['ordered_at', 1], ['received_at', 2]] as const) {
      if (key in f && f[key]) continue;
      if (r < stage) merged[key] = null;
      else if (!merged[key] && !historical && (!cur || rank(cur.status) < stage)) merged[key] = stamp;
    }
  }

  const row = {
    direction: merged.direction, occasion: merged.occasion, year: merged.year, status: merged.status, description: merged.description,
    price: merged.price, note: merged.note, christmas_id: merged.christmas_id, ordered_at: merged.ordered_at ?? null, received_at: merged.received_at ?? null,
  };
  return tx(() => {
    let id: number;
    if (cur) { id = cur.id; update('gifts', id, row); } else id = insert('gifts', row);
    if (people) {
      // ajout avant retrait : un cadeau sans personne serait supprimé
      for (const c of people) run('INSERT OR IGNORE INTO gift_people (gift_id, contact_id) VALUES (?, ?)', id, c);
      run(`DELETE FROM gift_people WHERE gift_id=? AND contact_id NOT IN (${people.map(() => '?').join(',')})`, id, ...people);
    }
    if (shares) {
      run('DELETE FROM gift_shares WHERE gift_id=?', id);
      for (const s of shares) insert('gift_shares', { gift_id: id, ...s });
    }
    return id;
  });
}

const giftRow = (id: unknown) => get<GiftRow>('SELECT * FROM gifts WHERE id=?', Number(id) || 0);
const giftById = (id: unknown) => { const r = giftRow(id); return r ? hydrate([r])[0] : undefined; };

route('GET', '/api/gifts', ({ query }) => {
  const w: string[] = ['1=1'], p: (string | number)[] = [];
  for (const k of ['direction', 'occasion', 'year', 'status']) {
    const v = query.get(k);
    if (v) { w.push(`g.${k}=?`); p.push(v); }
  }
  const cid = query.get('contact_id');
  if (cid) { w.push('g.id IN (SELECT gift_id FROM gift_people WHERE contact_id=?)'); p.push(cid); }
  return giftsWhere(w.join(' AND '), ...p).map((g) => {
    const first = g.people[0];
    return { ...g, first_name: first?.first_name ?? '', last_name: first?.last_name ?? null, photo: first?.photo ?? null };
  });
});

route('GET', '/api/gifts/overview', ({ query }) => {
  const year = parse(integer, query.get('year') ?? undefined) || new Date().getFullYear();
  const list = christmasGifts(year);
  return { year, christmas: list, christmas_summary: christmasSummary(list, year), christmases: christmasesWhere('x.year=?', year), birthdays: birthdayGifts(90) };
});

route('GET', '/api/gifts/:id', ({ params }) => {
  const g = giftById(params.id);
  if (!g) throw notFound();
  return g;
});

route('POST', '/api/gifts', ({ body }) => giftById(saveGift(undefined, body)));

route('PUT', '/api/gifts/:id', ({ params, body }) => {
  const cur = giftRow(params.id);
  if (!cur) throw notFound();
  return giftById(saveGift(cur, body));
});

route('DELETE', '/api/gifts/:id', ({ params }) => {
  if (!Number(run('DELETE FROM gifts WHERE id=?', Number(params.id) || 0).changes)) throw notFound();
  return { ok: true };
});

// ---------- soldes ----------
route('PUT', '/api/shares/:id', ({ params, body }) => {
  const s = get<{ id: number }>('SELECT id FROM gift_shares WHERE id=?', Number(params.id) || 0);
  if (!s) throw notFound();
  run('UPDATE gift_shares SET paid_back=? WHERE id=?', parse(flag, body.paid_back), s.id);
  return { ok: true };
});

/** Ce qui reste à rembourser, par personne : ce qu'on me doit, ce que je dois. */
route('GET', '/api/balances', () => {
  const gifts = giftsWhere("g.direction='given' AND g.id IN (SELECT gift_id FROM gift_shares WHERE is_payer=1)");
  const people = new Map<string, Balance>();
  const add = (e: BalanceEntry) => {
    const key = e.contact_id ? `c${e.contact_id}` : `n${e.name.trim().toLowerCase()}`;
    if (!people.has(key)) people.set(key, { contact_id: e.contact_id, name: e.name, owes_me: 0, i_owe: 0, entries: [] });
    const b = people.get(key)!;
    b.entries.push(e);
    b[e.direction] = round2(b[e.direction] + e.amount);
  };
  for (const g of gifts) {
    const payer = g.shares.find((s) => s.is_payer)!;
    const base = { gift_id: g.id, description: g.description, year: g.year };
    if (payer.is_me) {
      for (const s of g.shares) {
        if (s.is_me || s.paid_back || !s.due) continue;
        add({ ...base, share_id: s.id, amount: s.due, direction: 'owes_me', contact_id: s.contact_id, name: s.display_name });
      }
    } else {
      const me = g.shares.find((s) => s.is_me);
      if (me && !me.paid_back && me.due) add({ ...base, share_id: me.id, amount: me.due, direction: 'i_owe', contact_id: payer.contact_id, name: payer.display_name });
    }
  }
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name));
});

/** Rattache un nom libre à une fiche (existante ou créée pour l'occasion). */
route('POST', '/api/balances/link', ({ body }) => {
  const name = parse(text, body.name, 'name');
  if (!name) throw bad('Nom manquant');
  let contactId: number;
  if (body.create) {
    contactId = insert('contacts', { ...fields(contactShape, { first_name: name }) });
  } else {
    contactId = parse(integer, body.contact_id, 'contact_id') ?? 0;
    if (!contactExists(contactId)) throw bad('Contact inconnu');
  }
  const r = run('UPDATE gift_shares SET contact_id=?, name=NULL WHERE contact_id IS NULL AND is_me=0 AND lower(trim(name))=lower(?)', contactId, name);
  return { contact_id: contactId, count: Number(r.changes) };
});

// ---------- Noëls (événements partagés par plusieurs invités) ----------
const christmasById = (id: unknown): Christmas | undefined => christmasesWhere('x.id=?', Number(id) || 0)[0];
/** Un Noël tombe dans son année, ou au plus tard en janvier suivant (fêté en retard). */
function checkYear(year: number, date: string) {
  const [y, m] = date.split('-').map(Number);
  if (y !== year && !(y === year + 1 && m === 1)) throw bad('La date ne correspond pas à l’année de ce Noël');
}
const sameEvent = (year: number, date: string, label: string | null, except = 0) =>
  get<{ id: number }>("SELECT id FROM christmases WHERE year=? AND date=? AND IFNULL(label,'')=IFNULL(?,'') AND id<>?", year, date, label, except);
const conflict = () => new HttpError(409, 'Ce Noël existe déjà (même année, date et libellé)');
const addGuest = (xid: number, cid: number) => run('INSERT OR IGNORE INTO christmas_guests (christmas_id, contact_id) VALUES (?, ?)', xid, cid);

/** Retire un invité ; ses cadeaux pour ce Noël n'y sont plus rattachés. */
function removeGuest(xid: number, cid: number, moveTo: number | null = null) {
  run('DELETE FROM christmas_guests WHERE christmas_id=? AND contact_id=?', xid, cid);
  for (const g of all<{ id: number }>('SELECT g.id FROM gifts g JOIN gift_people gp ON gp.gift_id = g.id WHERE g.christmas_id=? AND gp.contact_id=?', xid, cid)) {
    const okThere = moveTo && !get('SELECT 1 AS x FROM gift_people gp WHERE gp.gift_id=? AND gp.contact_id NOT IN (SELECT contact_id FROM christmas_guests WHERE christmas_id=?)', g.id, moveTo);
    run('UPDATE gifts SET christmas_id=? WHERE id=?', okThere ? moveTo : null, g.id);
  }
}

route('GET', '/api/christmases', ({ query }) => {
  const w: string[] = ['1=1'], p: (string | number)[] = [];
  const year = parse(integer, query.get('year') ?? undefined, 'year');
  if (year) { w.push('x.year=?'); p.push(year); }
  const cid = parse(integer, query.get('contact_id') ?? undefined, 'contact_id');
  if (cid) { w.push('x.id IN (SELECT christmas_id FROM christmas_guests WHERE contact_id=?)'); p.push(cid); }
  // compatibilité : l'ancienne interface lit le contact sur chaque date
  return christmasesWhere(w.join(' AND '), ...p).map((x) => (cid ? { ...x, contact_id: cid } : x));
});

route('GET', '/api/christmases/:id', ({ params }) => christmasById(params.id) ?? (() => { throw notFound(); })());

route('POST', '/api/christmases', ({ body }) => {
  const f = fields(christmasShape, body) as { year: number; date: string; label: string | null };
  checkYear(f.year, f.date);
  const guests = 'guest_ids' in body ? contactIds(body.guest_ids, 'guest_ids') : [];
  if ('contact_id' in body) {
    // compatibilité : ajoute la personne au Noël existant, ou le crée
    const cid = parse(integer, body.contact_id, 'contact_id');
    if (!contactExists(cid)) throw bad('Contact inconnu');
    return tx(() => {
      const id = sameEvent(f.year, f.date, f.label)?.id ?? insert('christmases', f);
      addGuest(id, cid!);
      for (const g of guests) addGuest(id, g);
      return christmasById(id);
    });
  }
  if (sameEvent(f.year, f.date, f.label)) throw conflict();
  return tx(() => {
    const id = insert('christmases', f);
    for (const g of guests) addGuest(id, g);
    return christmasById(id);
  });
});

route('PUT', '/api/christmases/:id', ({ params, body }) => {
  const cur = christmasById(params.id);
  if (!cur) throw notFound();
  const f = fields(christmasShape, body, true);
  const next = { ...cur, ...f };
  checkYear(next.year, next.date);
  if (sameEvent(next.year, next.date, next.label, cur.id)) throw conflict();
  update('christmases', cur.id, f);
  return christmasById(cur.id);
});

route('DELETE', '/api/christmases/:id', ({ params }) => {
  if (!Number(run('DELETE FROM christmases WHERE id=?', Number(params.id) || 0).changes)) throw notFound();
  return { ok: true };
});

route('POST', '/api/christmases/:id/guests', ({ params, body }) => {
  const x = christmasById(params.id);
  if (!x) throw notFound();
  tx(() => { for (const c of contactIds('contact_ids' in body ? body.contact_ids : [body.contact_id], 'contact_ids')) addGuest(x.id, c); });
  return christmasById(x.id);
});

route('DELETE', '/api/christmases/:id/guests/:contact', ({ params }) => {
  const x = christmasById(params.id);
  if (!x) throw notFound();
  tx(() => removeGuest(x.id, Number(params.contact) || 0));
  return christmasById(x.id);
});

/** Déplace un invité vers un autre Noël, avec ses cadeaux quand c'est possible. */
route('POST', '/api/christmases/:id/guests/:contact/move', ({ params, body }) => {
  const x = christmasById(params.id);
  const cid = Number(params.contact) || 0;
  if (!x || !x.guest_ids.includes(cid)) throw notFound();
  const to = christmasById(parse(integer, body.to, 'to'));
  if (!to) throw bad('Noël de destination inconnu');
  if (to.id === x.id) return x;
  tx(() => { addGuest(to.id, cid); removeGuest(x.id, cid, to.id); });
  return { from: christmasById(x.id), to: christmasById(to.id) };
});

/** Fusionne deux Noëls : invités et cadeaux passent dans `into`. */
route('POST', '/api/christmases/:id/merge', ({ params, body }) => {
  const x = christmasById(params.id);
  if (!x) throw notFound();
  const into = christmasById(parse(integer, body.into, 'into'));
  if (!into || into.id === x.id) throw bad('Noël de destination invalide');
  tx(() => {
    for (const c of x.guest_ids) addGuest(into.id, c);
    run('UPDATE gifts SET christmas_id=? WHERE christmas_id=?', into.id, x.id);
    run('DELETE FROM christmases WHERE id=?', x.id);
  });
  return christmasById(into.id);
});

/** Reprend les Noëls d'une année (dates décalées d'autant d'années, mêmes invités). */
route('POST', '/api/christmases/copy', ({ body }) => {
  const from = parse(integer, body.from_year, 'from_year'), to = parse(integer, body.to_year, 'to_year');
  if (!from || !to || from === to || to < 1900 || to > 2200) throw bad('Années invalides');
  if (christmasesWhere('x.year=?', to).length) throw new HttpError(409, `Il y a déjà des Noëls en ${to}`);
  const src = christmasesWhere('x.year=?', from);
  return tx(() => src.map((x) => {
    const d = parseYmd(x.date);
    const y = d.getFullYear() + (to - from);
    let date = `${y}${x.date.slice(4)}`;
    if (!isDate(date)) date = `${y}-02-28`;
    const id = insert('christmases', { year: to, date, label: x.label });
    for (const c of x.guest_ids) addGuest(id, c);
    return christmasById(id);
  }));
});

// ---------- calendrier ----------
route('GET', '/api/calendar', ({ query }) => {
  const t = today();
  const from = query.get('from') ?? ymd(new Date(t.getFullYear(), t.getMonth(), 1));
  const to = query.get('to') ?? ymd(new Date(t.getFullYear(), t.getMonth() + 1, 0));
  if (!isDate(from) || !isDate(to) || to < from) throw bad('Période invalide');
  if ((parseYmd(to).getTime() - parseYmd(from).getTime()) / 864e5 > 400) throw bad('Période trop longue');
  const start = parseYmd(from);
  const birthdays: { date: string; contact_id: number; name: string; photo: string | null; turning: number | null; gift_state: BirthdayGiftState }[] = [];
  for (const c of contactRows()) {
    let d = start;
    for (;;) {
      const nb = nextBirthday(c, d);
      if (!nb || nb.date > to) break;
      birthdays.push({ date: nb.date, contact_id: c.id, name: c.name, photo: c.photo, turning: nb.turning, gift_state: birthdayGiftState(c as Contact, nb.year) });
      d = new Date(nb.year + 1, 0, 1);
    }
  }
  birthdays.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  const christmases = christmasesWhere('x.date BETWEEN ? AND ?', from, to).map((x) => {
    const gifts = giftsWhere('g.christmas_id=?', x.id);
    return { ...x, gifts: gifts.length, given: gifts.filter((g) => g.status === 'given').length, ideas: gifts.filter((g) => g.status === 'idea').length };
  });
  return { from, to, birthdays, christmases };
});
