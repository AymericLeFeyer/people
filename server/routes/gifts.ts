// Cadeaux et dates de Noël.
import { all, get, run, insert, update } from '../db.ts';
import { birthdayGifts, christmasGifts, christmasSummary } from '../logic.ts';
import { route, bad, notFound, fields, parse, type Body } from '../http.ts';
import { giftShape, christmasShape, integer } from '../../shared/schemas.ts';
import type { Gift, Christmas } from '../../shared/types.ts';

const contactExists = (id: unknown) => !!id && !!get('SELECT 1 AS x FROM contacts WHERE id=?', String(id));

/** Vérifie les références d'un cadeau une fois fusionné avec son état actuel. */
function checkGiftRefs(g: { contact_id?: number | null; christmas_id?: number | null }) {
  if (!contactExists(g.contact_id)) throw bad('Contact inconnu');
  if (g.christmas_id) {
    const x = get<{ contact_id: number }>('SELECT contact_id FROM christmases WHERE id=?', g.christmas_id);
    if (!x || x.contact_id !== g.contact_id) throw bad('Noël inconnu pour ce contact');
  }
}

function giftFields(b: Body, partial = false) {
  const out = fields(giftShape, b, partial);
  if ('description' in out && !out.description) throw bad('Décris le cadeau');
  if (out.direction === 'received') out.status = 'given';
  if (out.direction === 'received' || (out.occasion && out.occasion !== 'christmas')) out.christmas_id = null;
  if (out.is_group === 0) { out.co_givers = null; out.my_share = null; }
  return out;
}

const giftById = (id: unknown) => get<Gift>('SELECT * FROM gifts WHERE id=?', String(id));

route('GET', '/api/gifts', ({ query }) => {
  const w: string[] = [], p: string[] = [];
  for (const k of ['contact_id', 'direction', 'occasion', 'year', 'status']) {
    const v = query.get(k);
    if (v) { w.push(`g.${k}=?`); p.push(v); }
  }
  return all(`SELECT g.*, c.first_name, c.last_name, c.photo FROM gifts g JOIN contacts c ON c.id=g.contact_id
    ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY g.year DESC, g.id DESC`, ...p);
});

route('POST', '/api/gifts', ({ body }) => {
  const f = giftFields(body);
  checkGiftRefs(f);
  return giftById(insert('gifts', f));
});

route('PUT', '/api/gifts/:id', ({ params, body }) => {
  const cur = giftById(params.id);
  if (!cur) throw notFound();
  const f = giftFields(body, true);
  checkGiftRefs({ ...cur, ...f });
  update('gifts', cur.id, f);
  return giftById(cur.id);
});

route('DELETE', '/api/gifts/:id', ({ params }) => {
  if (!Number(run('DELETE FROM gifts WHERE id=?', params.id).changes)) throw notFound();
  return { ok: true };
});

// ---------- dates de Noël (une personne peut en avoir plusieurs la même année) ----------
const christmasById = (id: unknown) => get<Christmas>('SELECT * FROM christmases WHERE id=?', String(id));

route('GET', '/api/christmases', ({ query }) => {
  const w: string[] = [], p: string[] = [];
  for (const k of ['contact_id', 'year']) {
    const v = query.get(k);
    if (v) { w.push(`${k}=?`); p.push(v); }
  }
  return all<Christmas>(`SELECT * FROM christmases ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY date, id`, ...p);
});

route('POST', '/api/christmases', ({ body }) => {
  const f = fields(christmasShape, body);
  if (!contactExists(f.contact_id)) throw bad('Contact inconnu');
  return christmasById(insert('christmases', f));
});

route('PUT', '/api/christmases/:id', ({ params, body }) => {
  if (!christmasById(params.id)) throw notFound();
  const f = fields(christmasShape, body, true);
  delete f.contact_id;
  update('christmases', params.id, f);
  return christmasById(params.id);
});

route('DELETE', '/api/christmases/:id', ({ params }) => {
  run('UPDATE gifts SET christmas_id=NULL WHERE christmas_id=?', params.id);
  run('DELETE FROM christmases WHERE id=?', params.id);
  return { ok: true };
});

route('GET', '/api/gifts/overview', ({ query }) => {
  const year = parse(integer, query.get('year')) || new Date().getFullYear();
  const list = christmasGifts(year);
  return { year, christmas: list, christmas_summary: christmasSummary(list), birthdays: birthdayGifts(90) };
});
