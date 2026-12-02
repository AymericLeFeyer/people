// Cadeaux à plusieurs bénéficiaires, parts d'un cadeau groupé, soldes et dates de suivi.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { type TestServer, startServer, isoDay, daysFromNow } from '../helpers/server.ts';

let s: TestServer;
let papa, maman, sophie;
before(async () => {
  s = await startServer();
  const c = async (first_name: string) => (await s.api('POST', '/api/contacts', { first_name, gift_christmas: true })).body;
  papa = await c('Papa'); maman = await c('Maman'); sophie = await c('Sophie');
});
after(() => s.stop());

const gift = async (body: Record<string, unknown>) => {
  const r = await s.api('POST', '/api/gifts', { occasion: 'christmas', year: 2030, description: 'Cadeau', ...body });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const TODAY = isoDay(daysFromNow(0));

describe('bénéficiaires', () => {
  test('un cadeau peut être pour plusieurs personnes, et apparaît chez chacune', async () => {
    const g = await gift({ contact_ids: [papa.id, maman.id], description: 'Week-end' });
    assert.deepEqual(g.contact_ids.sort(), [papa.id, maman.id].sort());
    for (const c of [papa, maman]) {
      assert.ok((await s.api('GET', `/api/contacts/${c.id}`)).body.gifts.some((x) => x.id === g.id));
      assert.ok((await s.api('GET', `/api/gifts?contact_id=${c.id}`)).body.some((x) => x.id === g.id));
    }
  });

  test('il faut au moins un bénéficiaire existant', async () => {
    assert.equal((await s.api('POST', '/api/gifts', { contact_ids: [], description: 'X' })).status, 400);
    assert.equal((await s.api('POST', '/api/gifts', { contact_ids: [999999], description: 'X' })).status, 400);
    const g = await gift({ contact_ids: [papa.id] });
    assert.equal((await s.api('PUT', `/api/gifts/${g.id}`, { contact_ids: [] })).status, 400);
  });

  test('supprimer un bénéficiaire garde le cadeau tant qu\'il reste quelqu\'un', async () => {
    const tmp = (await s.api('POST', '/api/contacts', { first_name: 'Temp' })).body;
    const shared = await gift({ contact_ids: [tmp.id, papa.id] });
    const alone = await gift({ contact_ids: [tmp.id] });
    await s.api('DELETE', `/api/contacts/${tmp.id}`);
    assert.deepEqual((await s.api('GET', `/api/gifts/${shared.id}`)).body.contact_ids, [papa.id]);
    assert.equal((await s.api('GET', `/api/gifts/${alone.id}`)).status, 404);
  });

  test('changer les bénéficiaires remplace la liste', async () => {
    const g = await gift({ contact_ids: [papa.id] });
    const u = (await s.api('PUT', `/api/gifts/${g.id}`, { contact_ids: [maman.id, sophie.id] })).body;
    assert.deepEqual(u.contact_ids.sort(), [maman.id, sophie.id].sort());
  });
});

describe('parts d\'un cadeau groupé', () => {
  test('les parts sans montant se partagent le reste du prix', async () => {
    const g = await gift({
      contact_ids: [maman.id], price: 100,
      shares: [{ is_me: true }, { contact_id: sophie.id, amount: 40 }, { name: 'Oncle Paul' }],
    });
    assert.equal(g.is_group, 1);
    const due = Object.fromEntries(g.shares.map((x) => [x.display_name, x.due]));
    assert.deepEqual(due, { Moi: 30, Sophie: 40, 'Oncle Paul': 30 });
    assert.equal(g.cost_for_me, 30);
    assert.equal(g.my_share, 30);
  });

  test("un prix qui ne se divise pas juste est réparti au centime près, sans perte", async () => {
    const g = await gift({ contact_ids: [maman.id], price: 100, shares: [{ is_me: true }, { name: 'A' }, { name: 'B' }] });
    const dues = g.shares.map((x) => x.due);
    assert.equal(Math.round(dues.reduce((t, d) => t + d, 0) * 100), 10000);
    assert.deepEqual([...dues].sort(), [33.33, 33.33, 33.34]);
    assert.equal(g.cost_for_me, g.shares.find((x) => x.is_me).due);
  });

  test('un cadeau non groupé me coûte son prix ; un cadeau reçu ne me coûte rien', async () => {
    assert.equal((await gift({ contact_ids: [papa.id], price: 25 })).cost_for_me, 25);
    const r = await gift({ contact_ids: [papa.id], direction: 'received', price: 25, shares: [{ is_me: true }] });
    assert.equal(r.cost_for_me, 0);
    assert.deepEqual(r.shares, []);
  });

  test('des parts incohérentes sont refusées', async () => {
    const bad = async (shares: unknown, price = 50) => (await s.api('POST', '/api/gifts', { contact_ids: [papa.id], description: 'X', price, shares })).status;
    assert.equal(await bad([{ is_me: true }, { is_me: true }]), 400);
    assert.equal(await bad([{ is_me: true, is_payer: true }, { name: 'A', is_payer: true }]), 400);
    assert.equal(await bad([{ amount: 10 }]), 400, 'une part sans personne');
    assert.equal(await bad([{ contact_id: 999999 }]), 400);
    assert.equal(await bad([{ is_me: true, amount: 40 }, { name: 'A', amount: 20 }]), 400, 'plus que le prix');
    assert.equal(await bad('moi'), 400);
    assert.equal(await bad(['moi']), 400);
  });

  test('l\'ancienne saisie (groupé, co-donateurs, ma part) reste acceptée', async () => {
    const g = await gift({ contact_ids: [papa.id], price: 90, is_group: true, co_givers: 'Maman et Sophie', my_share: 30 });
    assert.deepEqual(g.shares.map((x) => [x.display_name, x.due]), [['Moi', 30], ['Maman', 30], ['Sophie', 30]]);
    const u = (await s.api('PUT', `/api/gifts/${g.id}`, { is_group: false })).body;
    assert.deepEqual([u.is_group, u.shares.length, u.cost_for_me], [0, 0, 90]);
  });
});

describe('soldes', () => {
  let papaPaid, iPaid;
  before(async () => {
    // Papa a payé ; je lui dois ma part
    papaPaid = await gift({ contact_ids: [maman.id], description: 'Robot', price: 120, shares: [{ is_me: true }, { contact_id: papa.id, is_payer: true }, { name: 'Léo' }] });
    // j'ai payé ; Sophie et « Tata Jo » me doivent leur part
    iPaid = await gift({ contact_ids: [papa.id], description: 'Montre', price: 90, shares: [{ is_me: true, is_payer: true }, { contact_id: sophie.id }, { name: 'Tata Jo' }] });
    await gift({ contact_ids: [papa.id], description: 'Sans payeur', price: 60, shares: [{ is_me: true }, { name: 'Tata Jo' }] });
  });

  test('on voit ce que je dois et ce qu\'on me doit, par personne', async () => {
    const b = (await s.api('GET', '/api/balances')).body;
    const by = Object.fromEntries(b.map((x) => [x.name, [x.owes_me, x.i_owe]]));
    assert.deepEqual(by, { Papa: [0, 40], Sophie: [30, 0], 'Tata Jo': [30, 0] });
  });

  test('une part remboursée disparaît des soldes', async () => {
    const sophieShare = iPaid.shares.find((x) => x.contact_id === sophie.id);
    assert.equal((await s.api('PUT', `/api/shares/${sophieShare.id}`, { paid_back: true })).status, 200);
    const mine = papaPaid.shares.find((x) => x.is_me);
    await s.api('PUT', `/api/shares/${mine.id}`, { paid_back: true });
    const names = (await s.api('GET', '/api/balances')).body.map((x) => x.name);
    assert.deepEqual(names, ['Tata Jo']);
    assert.equal((await s.api('PUT', '/api/shares/999999', { paid_back: true })).status, 404);
  });

  test('un nom peut être rattaché à une fiche existante, même créée après coup', async () => {
    const tata = (await s.api('POST', '/api/contacts', { first_name: 'Jo', last_name: 'Tata' })).body;
    const r = await s.api('POST', '/api/balances/link', { name: 'tata jo ', contact_id: tata.id });
    assert.deepEqual(r.body, { contact_id: tata.id, count: 2 });
    const [b] = (await s.api('GET', '/api/balances')).body;
    assert.deepEqual([b.contact_id, b.name, b.owes_me], [tata.id, 'Jo Tata', 30]);
  });

  test('un nom peut aussi devenir une nouvelle fiche', async () => {
    const r = await s.api('POST', '/api/balances/link', { name: 'Léo', create: true });
    assert.equal(r.body.count, 1);
    assert.equal((await s.api('GET', `/api/contacts/${r.body.contact_id}`)).body.contact.first_name, 'Léo');
    assert.equal((await s.api('POST', '/api/balances/link', { name: 'Léo', contact_id: 999999 })).status, 400);
    assert.equal((await s.api('POST', '/api/balances/link', { name: ' ', create: true })).status, 400);
  });
});

describe('dates de commande et de réception', () => {
  test('elles se posent quand le statut avance et s\'effacent s\'il recule', async () => {
    const g = await gift({ contact_ids: [papa.id], status: 'idea' });
    assert.deepEqual([g.ordered_at, g.received_at], [null, null]);
    const o = (await s.api('PUT', `/api/gifts/${g.id}`, { status: 'ordered' })).body;
    assert.deepEqual([o.ordered_at, o.received_at], [TODAY, null]);
    const w = (await s.api('PUT', `/api/gifts/${g.id}`, { status: 'wrapped' })).body;
    assert.deepEqual([w.ordered_at, w.received_at], [TODAY, TODAY]);
    const back = (await s.api('PUT', `/api/gifts/${g.id}`, { status: 'idea' })).body;
    assert.deepEqual([back.ordered_at, back.received_at], [null, null]);
  });

  test('elles restent modifiables à la main', async () => {
    const g = await gift({ contact_ids: [papa.id], status: 'ordered', ordered_at: '2030-11-02' });
    assert.equal(g.ordered_at, '2030-11-02');
    const u = (await s.api('PUT', `/api/gifts/${g.id}`, { received_at: '2030-11-20' })).body;
    assert.equal(u.received_at, '2030-11-20');
    assert.equal((await s.api('PUT', `/api/gifts/${g.id}`, { ordered_at: '2030-02-30' })).status, 400);
  });

  test('un cadeau déjà offert, saisi après coup, n\'a pas de dates inventées', async () => {
    const g = await gift({ contact_ids: [papa.id], status: 'given', year: 2020 });
    assert.deepEqual([g.ordered_at, g.received_at], [null, null]);
  });
});
