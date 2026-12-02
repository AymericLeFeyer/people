// Contacts, photos et visites.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { all, get, run, insert, update, tx, savePhoto, imageType, PHOTO_DIR } from '../db.ts';
import { contactRows, decorate, ymd, today } from '../logic.ts';
import { personGifts } from '../gifts.ts';
import { route, bad, notFound, fields, parse, type Body } from '../http.ts';
import { contactShape, visitCreate, visitUpdate, integer, positiveInt, flag, daysInMonth } from '../../shared/schemas.ts';
import type { Contact, Visit } from '../../shared/types.ts';

const checkGroup = (id: number | null | undefined) => { if (id && !get('SELECT 1 AS x FROM groups WHERE id=?', id)) throw bad('Groupe inconnu'); };

function contactFields(b: Body, partial = false) {
  const out = fields(contactShape, b, partial);
  checkGroup(out.group_id);
  if (out.birth_month && out.birth_day && out.birth_day > daysInMonth(2000, out.birth_month)) throw bad('Jour invalide pour ce mois');
  // un anniversaire incomplet est effacé à la création
  if (!partial && (out.birth_month == null) !== (out.birth_day == null)) { out.birth_month = null; out.birth_day = null; out.birth_year = null; }
  return out;
}

const contactById = (id: unknown) => get<Contact>('SELECT * FROM contacts WHERE id=?', String(id));

route('GET', '/api/contacts', () => contactRows({ withHidden: true }));

route('GET', '/api/contacts/:id', ({ params }) => {
  const row = contactById(params.id);
  if (!row) throw notFound();
  const l = get<{ d: string | null; s: string | null; n: string | null }>(`SELECT MAX(date) AS d, MAX(CASE WHEN kind='visit' THEN date END) AS s, MAX(CASE WHEN kind='news' THEN date END) AS n FROM visits WHERE contact_id=?`, row.id)!;
  const contact = decorate({ ...row, last_visit: l.d, last_seen: l.s, last_news: l.n });
  const visits = all<Visit>('SELECT * FROM visits WHERE contact_id=? ORDER BY date DESC, id DESC', row.id);
  const gifts = personGifts(row.id);
  return { contact, visits, gifts };
});

route('POST', '/api/contacts', ({ body }) => {
  const f = contactFields(body);
  if (!f.first_name) throw bad('Le prénom est obligatoire');
  return contactById(insert('contacts', f));
});

route('PUT', '/api/contacts/:id', ({ params, body }) => {
  if (!contactById(params.id)) throw notFound();
  const f = contactFields(body, true);
  if ('first_name' in f && !f.first_name) throw bad('Le prénom est obligatoire');
  update('contacts', params.id, f);
  return contactById(params.id);
});

function deleteContact(id: unknown): boolean {
  const c = contactById(id);
  if (!c) return false;
  run('DELETE FROM contacts WHERE id=?', c.id);
  if (c.photo) fs.rm(path.join(PHOTO_DIR, path.basename(c.photo)), () => {});
  return true;
}

route('DELETE', '/api/contacts/:id', ({ params }) => {
  if (!deleteContact(params.id)) throw notFound();
  return { ok: true };
});

route('POST', '/api/contacts/bulk', ({ body }) => {
  if (body.ids !== undefined && !Array.isArray(body.ids)) throw bad('Sélection invalide');
  const ids = [...new Set(((body.ids as unknown[]) || []).map((v) => parse(integer, v, 'ids')).filter((n): n is number => !!n))];
  if (!ids.length) throw bad('Aucun contact sélectionné');
  const { action, value } = body;
  let patch: Record<string, string | number | null> | null = null;
  if (action === 'hide' || action === 'unhide') patch = { hidden: action === 'hide' ? 1 : 0 };
  else if (action === 'group') { const g = parse(integer, value, 'value') || null; checkGroup(g); patch = { group_id: g }; }
  else if (action === 'track' || action === 'gift_birthday' || action === 'gift_christmas') patch = { [action]: parse(flag, value) };
  else if (action === 'freq_days') patch = { freq_days: parse(positiveInt, value, 'value') };
  else if (action !== 'delete') throw bad('Action inconnue');
  tx(() => { for (const id of ids) { if (action === 'delete') deleteContact(id); else update('contacts', id, patch!); } });
  return { ok: true, count: ids.length };
});

route('POST', '/api/contacts/:id/photo', ({ params, body }) => {
  const m = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/.exec(typeof body.dataUrl === 'string' ? body.dataUrl : '');
  if (!m) throw bad('Image invalide');
  if (!contactById(params.id)) throw notFound();
  const buf = Buffer.from(m[2], 'base64');
  if (!imageType(buf)) throw bad('Image invalide');
  return { photo: savePhoto(params.id, buf) };
});

route('DELETE', '/api/contacts/:id/photo', ({ params }) => {
  const c = contactById(params.id);
  if (c?.photo) fs.rm(path.join(PHOTO_DIR, path.basename(c.photo)), () => {});
  run('UPDATE contacts SET photo=NULL WHERE id=?', params.id);
  return { ok: true };
});

// ---------- visites ----------
route('POST', '/api/visits', ({ body }) => {
  const b = fields(visitCreate, body) as { date: string | null; kind: 'visit' | 'news'; note: string | null };
  const raw = Array.isArray(body.contact_ids) ? body.contact_ids : [body.contact_id];
  const ids = raw.map((v) => parse(integer, v, 'contact_ids')).filter((n): n is number => !!n);
  if (!ids.length) throw bad('Choisis au moins un contact');
  const date = b.date ?? ymd(today());
  const key = ids.length > 1 ? crypto.randomUUID() : null;
  return tx(() => ids.map((cid) => {
    if (!contactById(cid)) throw bad('Contact inconnu');
    return insert('visits', { contact_id: cid, date, kind: b.kind, note: b.note, source: 'manual', group_key: key });
  }));
});

route('PUT', '/api/visits/:id', ({ params, body }) => {
  const v = get<Visit>('SELECT * FROM visits WHERE id=?', params.id);
  if (!v) throw notFound();
  const patch: Record<string, string | number | null> = { ...fields(visitUpdate, body, true) };
  const shared = v.google_event_id && v.source === 'manual';
  if (shared) patch.dirty = 1;
  update('visits', v.id, patch);
  // un événement partagé reste cohérent pour tous les contacts du groupe
  if (shared) run('UPDATE visits SET date=?, dirty=1 WHERE google_event_id=?', patch.date ?? v.date, v.google_event_id);
  return { ok: true };
});

route('DELETE', '/api/visits/:id', ({ params }) => {
  const v = get<Visit>('SELECT * FROM visits WHERE id=?', params.id);
  if (!v) throw notFound();
  run('DELETE FROM visits WHERE id=?', v.id);
  if (v.google_event_id && v.source === 'google') run('INSERT OR IGNORE INTO ignored_events VALUES(?,?)', v.contact_id, v.google_event_id);
  return { ok: true };
});
