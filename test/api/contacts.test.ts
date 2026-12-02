import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { type TestServer, startServer, isoDay, daysFromNow, groupId } from '../helpers/server.ts';

let s: TestServer;
before(async () => { s = await startServer(); });
after(() => s.stop());

const create = async (body: Record<string, unknown>) => {
  const r = await s.api('POST', '/api/contacts', body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};

describe('création d\'un contact', () => {
  test('un contact créé avec un prénom a des valeurs par défaut sûres', async () => {
    const c = await create({ first_name: '  Alice  ', last_name: 'Durand' });
    assert.equal(c.first_name, 'Alice');
    assert.equal(c.last_name, 'Durand');
    assert.equal(c.track, 1);
    assert.equal(c.hidden, 0);
    assert.equal(c.gift_birthday, 0);
    assert.equal(c.gift_christmas, 0);
  });

  test('le prénom est obligatoire', async () => {
    const r = await s.api('POST', '/api/contacts', { first_name: '   ', last_name: 'X' });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /prénom/i);
  });

  test('un groupe inconnu est refusé', async () => {
    const r = await s.api('POST', '/api/contacts', { first_name: 'Bob', group_id: 999999 });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /groupe/i);
    assert.equal((await create({ first_name: 'Bob', group_id: null })).group_id, null);
  });

  test('un mois ou un jour de naissance hors bornes est refusé', async () => {
    assert.equal((await s.api('POST', '/api/contacts', { first_name: 'X', birth_month: 13, birth_day: 1 })).status, 400);
    assert.equal((await s.api('POST', '/api/contacts', { first_name: 'X', birth_month: 1, birth_day: 32 })).status, 400);
  });

  test('un anniversaire incomplet (mois sans jour) est effacé', async () => {
    const c = await create({ first_name: 'Inès', birth_month: 4, birth_year: 1990 });
    assert.equal(c.birth_month, null);
    assert.equal(c.birth_day, null);
    assert.equal(c.birth_year, null);
  });

  test('un seuil perso nul ou négatif est ignoré', async () => {
    assert.equal((await create({ first_name: 'Zoé', freq_days: -5 })).freq_days, null);
    assert.equal((await create({ first_name: 'Zoé', freq_days: 0 })).freq_days, null);
    assert.equal((await create({ first_name: 'Zoé', freq_days: 45 })).freq_days, 45);
  });

  test('un corps JSON qui n\'est pas un objet est refusé en 400', async () => {
    const r = await s.api('POST', '/api/contacts', 'null');
    assert.equal(r.status, 400);
  });

  test('un 31 février est refusé', async () => {
    const r = await s.api('POST', '/api/contacts', { first_name: 'X', birth_month: 2, birth_day: 31 });
    assert.equal(r.status, 400);
  });
});

describe('lecture d\'un contact', () => {
  test('la fiche renvoie le contact, ses visites et ses cadeaux', async () => {
    const c = await create({ first_name: 'Paul', last_name: 'Petit' });
    await s.api('POST', '/api/visits', { contact_id: c.id, date: '2025-01-10' });
    await s.api('POST', '/api/gifts', { contact_id: c.id, description: 'Livre', year: 2025 });
    const r = await s.api('GET', `/api/contacts/${c.id}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.contact.name, 'Paul Petit');
    assert.equal(r.body.visits.length, 1);
    assert.equal(r.body.gifts.length, 1);
  });

  test('un contact inexistant renvoie 404', async () => {
    assert.equal((await s.api('GET', '/api/contacts/999999')).status, 404);
    assert.equal((await s.api('GET', '/api/contacts/abc')).status, 404);
  });

  test('la liste contient aussi les contacts masqués', async () => {
    const c = await create({ first_name: 'Caché', hidden: true });
    const list = (await s.api('GET', '/api/contacts')).body;
    assert.ok(list.some((x) => x.id === c.id && x.hidden === 1));
  });
});

describe('modification et suppression', () => {
  test('une modification partielle ne touche que les champs envoyés', async () => {
    const c = await create({ first_name: 'Léa', last_name: 'Roux', interests: 'escalade' });
    const r = await s.api('PUT', `/api/contacts/${c.id}`, { last_name: 'Rousseau' });
    assert.equal(r.status, 200);
    assert.equal(r.body.last_name, 'Rousseau');
    assert.equal(r.body.first_name, 'Léa');
    assert.equal(r.body.interests, 'escalade');
  });

  test('vider le prénom est refusé', async () => {
    const c = await create({ first_name: 'Léo' });
    assert.equal((await s.api('PUT', `/api/contacts/${c.id}`, { first_name: '' })).status, 400);
  });

  test('modifier un contact inexistant renvoie 404', async () => {
    assert.equal((await s.api('PUT', '/api/contacts/999999', { first_name: 'X' })).status, 404);
  });

  test('supprimer un contact supprime ses visites et ses cadeaux', async () => {
    const c = await create({ first_name: 'Éphémère' });
    await s.api('POST', '/api/visits', { contact_id: c.id, date: '2025-02-01' });
    await s.api('POST', '/api/gifts', { contact_id: c.id, description: 'Fleurs', year: 2025 });
    assert.equal((await s.api('DELETE', `/api/contacts/${c.id}`)).status, 200);
    assert.equal((await s.api('GET', `/api/contacts/${c.id}`)).status, 404);
    const gifts = (await s.api('GET', `/api/gifts?contact_id=${c.id}`)).body;
    assert.deepEqual(gifts, []);
  });

  test('supprimer un contact inexistant renvoie 404', async () => {
    assert.equal((await s.api('DELETE', '/api/contacts/999999')).status, 404);
  });
});

describe('actions groupées', () => {
  test('masquer, démasquer, changer de groupe, de suivi et de seuil en masse', async () => {
    const a = await create({ first_name: 'A' });
    const b = await create({ first_name: 'B' });
    const ids = [a.id, b.id];
    const one = async (action: string, value?: unknown) => {
      const r = await s.api('POST', '/api/contacts/bulk', { ids, action, value });
      assert.equal(r.status, 200);
      assert.equal(r.body.count, 2);
      return (await s.api('GET', `/api/contacts/${b.id}`)).body.contact;
    };
    assert.equal((await one('hide')).hidden, 1);
    assert.equal((await one('unhide')).hidden, 0);
    const amis = await groupId(s, 'Amis');
    assert.equal((await one('group', amis)).group_id, amis);
    assert.equal((await one('group', null)).group_id, null);
    assert.equal((await s.api('POST', '/api/contacts/bulk', { ids, action: 'group', value: 999999 })).status, 400);
    assert.equal((await one('track', false)).track, 0);
    assert.equal((await one('gift_christmas', true)).gift_christmas, 1);
    assert.equal((await one('freq_days', 20)).freq_days, 20);
    assert.equal((await one('freq_days', -1)).freq_days, null);
  });

  test('supprimer en masse', async () => {
    const a = await create({ first_name: 'A' });
    const b = await create({ first_name: 'B' });
    const r = await s.api('POST', '/api/contacts/bulk', { ids: [a.id, b.id, a.id], action: 'delete' });
    assert.equal(r.status, 200);
    assert.equal(r.body.count, 2);
    assert.equal((await s.api('GET', `/api/contacts/${a.id}`)).status, 404);
  });

  test('une sélection vide ou une action inconnue est refusée', async () => {
    assert.equal((await s.api('POST', '/api/contacts/bulk', { ids: [], action: 'hide' })).status, 400);
    const a = await create({ first_name: 'A' });
    assert.equal((await s.api('POST', '/api/contacts/bulk', { ids: [a.id], action: 'explode' })).status, 400);
  });
});

describe('à revoir (seuils)', () => {
  const ago = (n: number) => isoDay(daysFromNow(-n));

  test('un contact dont la dernière visite dépasse le seuil de son groupe est à revoir', async () => {
    const c = await create({ first_name: 'Loin', group_id: await groupId(s, 'Famille proche') }); // 30 j par défaut
    await s.api('POST', '/api/visits', { contact_id: c.id, date: ago(40) });
    const got = (await s.api('GET', `/api/contacts/${c.id}`)).body.contact;
    assert.equal(got.threshold, 30);
    assert.equal(got.threshold_source, 'group');
    assert.equal(got.days_since, 40);
    assert.equal(got.overdue, true);
  });

  test('une prise de nouvelles compte comme un contact', async () => {
    const c = await create({ first_name: 'Appel', group_id: await groupId(s, 'Famille proche') });
    await s.api('POST', '/api/visits', { contact_id: c.id, date: ago(40) });
    await s.api('POST', '/api/visits', { contact_id: c.id, date: ago(3), kind: 'news' });
    const got = (await s.api('GET', `/api/contacts/${c.id}`)).body.contact;
    assert.equal(got.days_since, 3);
    assert.equal(got.overdue, false);
    assert.equal(got.last_seen, ago(40));
    assert.equal(got.last_news, ago(3));
  });

  test('le seuil perso remplace celui du groupe', async () => {
    const c = await create({ first_name: 'Perso', group_id: await groupId(s, 'Famille proche'), freq_days: 60 });
    await s.api('POST', '/api/visits', { contact_id: c.id, date: ago(40) });
    const got = (await s.api('GET', `/api/contacts/${c.id}`)).body.contact;
    assert.equal(got.threshold, 60);
    assert.equal(got.threshold_source, 'override');
    assert.equal(got.overdue, false);
  });

  test('un contact jamais vu mais suivi est à revoir ; un contact non suivi ne l\'est jamais', async () => {
    const amis = await groupId(s, 'Amis');
    const jamais = await create({ first_name: 'Jamais', group_id: amis });
    const libre = await create({ first_name: 'Libre', group_id: amis, track: false });
    const sansGroupe = await create({ first_name: 'SansGroupe' });
    const get = async (c) => (await s.api('GET', `/api/contacts/${c.id}`)).body.contact;
    assert.equal((await get(jamais)).overdue, true);
    assert.equal((await get(libre)).overdue, false);
    assert.equal((await get(sansGroupe)).overdue, false);
  });

  test('modifier le seuil d\'un groupe change qui est à revoir', async () => {
    const g = await groupId(s, 'Connaissances');
    const c = await create({ first_name: 'Seuil', group_id: g }); // 180 j par défaut
    await s.api('POST', '/api/visits', { contact_id: c.id, date: ago(100) });
    assert.equal((await s.api('GET', `/api/contacts/${c.id}`)).body.contact.overdue, false);
    assert.equal((await s.api('PUT', `/api/groups/${g}`, { days: 90 })).status, 200);
    assert.equal((await s.api('GET', `/api/contacts/${c.id}`)).body.contact.overdue, true);
    await s.api('PUT', `/api/groups/${g}`, { days: 180 });
  });
});
