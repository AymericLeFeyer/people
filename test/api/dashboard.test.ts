import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { type TestServer, startServer, isoDay, daysFromNow, groupId } from '../helpers/server.ts';

let s: TestServer;
before(async () => { s = await startServer(); });
after(() => s.stop());

const contact = async (body: Record<string, unknown>) => (await s.api('POST', '/api/contacts', body)).body;
const gift = async (body: Record<string, unknown>) => {
  const r = await s.api('POST', '/api/gifts', body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const bdayIn = (n: number, age: number) => { const d = daysFromNow(n); return { birth_month: d.getMonth() + 1, birth_day: d.getDate(), birth_year: d.getFullYear() - age }; };
const YEAR = new Date().getFullYear();

describe('tableau de bord', () => {
  let proche, loin, masque;
  before(async () => {
    proche = await contact({ first_name: 'Proche', ...bdayIn(5, 30), gift_birthday: true });
    const proches = await groupId(s, 'Famille proche');
    loin = await contact({ first_name: 'Loin', ...bdayIn(45, 40), group_id: proches });
    masque = await contact({ first_name: 'Masqué', ...bdayIn(3, 20), hidden: true, group_id: proches });
    await s.api('POST', '/api/visits', { contact_id: loin.id, date: isoDay(daysFromNow(-60)) });
    await s.api('POST', '/api/visits', { contact_id: proche.id, date: isoDay(daysFromNow(-2)) });
    await gift({ contact_id: proche.id, occasion: 'birthday', year: daysFromNow(5).getFullYear(), status: 'idea', description: 'Carnet' });
  });

  test('les compteurs ignorent les contacts masqués', async () => {
    const d = (await s.api('GET', '/api/dashboard')).body;
    assert.equal(d.today, isoDay(daysFromNow(0)));
    assert.equal(d.stats.contacts, 2);
    assert.equal(d.stats.overdue, 1);
    assert.equal(d.stats.birthdays30, 1);
    assert.equal(d.stats.seen30, 1);
  });

  test('« à revoir » liste les contacts en retard', async () => {
    const d = (await s.api('GET', '/api/dashboard')).body;
    assert.deepEqual(d.overdue.map((c) => c.first_name), ['Loin']);
    assert.equal(d.overdue_total, 1);
  });

  test('les anniversaires à 30 jours montrent l\'âge et le cadeau prévu', async () => {
    const d = (await s.api('GET', '/api/dashboard')).body;
    assert.equal(d.birthdays.length, 1);
    const b = d.birthdays[0];
    assert.equal(b.contact.first_name, 'Proche');
    assert.equal(b.contact.next_birthday.days, 5);
    assert.equal(b.contact.next_birthday.turning, 30);
    assert.deepEqual(b.current.map((g) => g.description), ['Carnet']);
  });

  test('la vue d\'ensemble des cadeaux couvre les anniversaires à 90 jours', async () => {
    const o = (await s.api('GET', '/api/gifts/overview')).body;
    assert.deepEqual(o.birthdays.map((e) => e.contact.first_name), ['Proche', 'Loin']);
    assert.ok(masque.id);
  });
});

describe('Noël', () => {
  let a, b, c, d, horsListe;
  before(async () => {
    a = await contact({ first_name: 'Xa', gift_christmas: true, group_id: await groupId(s, 'Famille') });
    b = await contact({ first_name: 'Xb', gift_christmas: true, group_id: await groupId(s, 'Famille proche') });
    c = await contact({ first_name: 'Xc', gift_christmas: true });
    d = await contact({ first_name: 'Xd', gift_christmas: true });
    horsListe = await contact({ first_name: 'Xe' });
    await gift({ contact_id: a.id, occasion: 'christmas', year: YEAR, status: 'given', description: 'Offert', price: 40 });
    await gift({ contact_id: a.id, occasion: 'christmas', year: YEAR, status: 'idea', description: 'Idée en plus', price: 5 });
    await gift({ contact_id: b.id, occasion: 'christmas', year: YEAR, status: 'ordered', description: 'Groupé', price: 90, is_group: true, my_share: 30 });
    await gift({ contact_id: c.id, occasion: 'christmas', year: YEAR, status: 'idea', description: 'Peut-être' });
    await gift({ contact_id: d.id, occasion: 'christmas', year: YEAR - 1, status: 'given', description: 'L\'an dernier' });
    await s.api('POST', '/api/christmases', { contact_id: horsListe.id, year: YEAR, date: `${YEAR}-12-24` });
  });

  test('le résumé compte chaque contact attendu une fois, selon son cadeau le plus avancé', async () => {
    const x = (await s.api('GET', '/api/dashboard?noel=1')).body.christmas;
    assert.equal(x.year, YEAR);
    assert.deepEqual(
      { total: x.summary.total, done: x.summary.done, ordered: x.summary.ordered, idea: x.summary.idea, none: x.summary.none },
      { total: 4, done: 1, ordered: 1, idea: 1, none: 1 },
    );
  });

  test('le budget compte ma part pour un cadeau groupé et le prix sinon', async () => {
    const x = (await s.api('GET', '/api/dashboard?noel=1')).body.christmas;
    assert.equal(x.summary.budget, 40 + 5 + 30);
  });

  test('un contact non coché mais avec une date de Noël apparaît, hors liste, et n\'est pas compté', async () => {
    const x = (await s.api('GET', '/api/dashboard?noel=1')).body.christmas;
    const e = x.list.find((y) => y.contact.id === horsListe.id);
    assert.ok(e);
    assert.equal(e.contact.gift_christmas, 0);
    assert.equal(e.christmases.length, 1);
  });

  test('la liste est triée par groupe, puis par nom', async () => {
    const x = (await s.api('GET', '/api/dashboard?noel=1')).body.christmas;
    const names = x.list.map((e) => e.contact.first_name);
    assert.deepEqual(names.filter((n) => n.startsWith('X')), ['Xb', 'Xa', 'Xc', 'Xd', 'Xe']);
  });

  test('le dernier cadeau offert les années précédentes est rappelé', async () => {
    const o = (await s.api('GET', `/api/gifts/overview?year=${YEAR}`)).body;
    assert.equal(o.christmas.find((e) => e.contact.id === d.id).last_given.description, 'L\'an dernier');
  });
});

describe('indicateurs de Noël', () => {
  const Y = 2045;
  let p1, p2, p3, main: TestServer;
  // base à part : les autres contacts de ce fichier fausseraient les comptes
  before(async () => { main = s; s = await startServer(); });
  after(async () => { await s.stop(); s = main; });
  before(async () => {
    p1 = await contact({ first_name: 'I1', gift_christmas: true });
    p2 = await contact({ first_name: 'I2', gift_christmas: true });
    p3 = await contact({ first_name: 'I3', gift_christmas: true });
    await s.api('POST', '/api/christmases', { year: Y, date: `${Y}-12-24`, guest_ids: [p1.id, p2.id] });
    await s.api('POST', '/api/christmases', { year: Y, date: `${Y}-12-25`, guest_ids: [p3.id] });
    // un cadeau commun aux deux premiers, commandé, à 3 : ma part 20 sur 60
    await gift({ contact_ids: [p1.id, p2.id], occasion: 'christmas', year: Y, status: 'ordered', description: 'Commun', price: 60, shares: [{ is_me: true }, { name: 'A' }, { name: 'B' }] });
    await gift({ contact_ids: [p1.id], occasion: 'christmas', year: Y, status: 'idea', description: 'Idée chiffrée', price: 15 });
    await gift({ contact_ids: [p1.id], occasion: 'christmas', year: Y, status: 'idea', description: 'Idée sans prix' });
  });

  test('chaque cadeau compte une fois, même pour plusieurs personnes', async () => {
    const o = (await s.api('GET', `/api/gifts/overview?year=${Y}`)).body;
    const sm = o.christmas_summary;
    assert.deepEqual(
      [sm.noels, sm.without_idea, sm.cost_for_me, sm.spent, sm.remaining, sm.total_price],
      [2, 1, 35, 20, 15, 75],
    );
    assert.equal(sm.to_do, sm.total);
    assert.equal(o.christmases.length, 2);
  });
});
