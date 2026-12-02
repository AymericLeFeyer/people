// Données de démonstration (utiliser avec DATA_DIR=./data-demo, voir `npm run demo`).
import { insert, run, get } from './db.ts';
import { ymd, today } from './logic.ts';

const t = today();
const dAgo = (n: number): string => { const d = new Date(t); d.setDate(d.getDate() - n); return ymd(d); };
const bday = (inDays: number) => { const d = new Date(t); d.setDate(d.getDate() + inDays); return { birth_month: d.getMonth() + 1, birth_day: d.getDate() }; };
const Y = t.getFullYear();

run('DELETE FROM contacts'); run('DELETE FROM christmases');
const group = (label: string) => get<{ id: number }>('SELECT id FROM groups WHERE label=?', label)?.id ?? null;
const people = [
  { first_name: 'Camille', last_name: 'Martin', group_id: group('Amis proches'), ...bday(3), birth_year: 1991, interests: 'escalade, café de spécialité, BD', gift_birthday: 1, gift_christmas: 1, seen: [12, 70] },
  { first_name: 'Maman', last_name: '', group_id: group('Famille proche'), ...bday(40), birth_year: 1962, interests: 'jardinage, polars', gift_birthday: 1, gift_christmas: 1, seen: [45] },
  { first_name: 'Thomas', last_name: 'Bernard', group_id: group('Amis proches'), ...bday(11), birth_year: 1989, interests: 'vélo, bière artisanale', gift_birthday: 1, gift_christmas: 0, seen: [20] },
  { first_name: 'Julie', last_name: 'Dubois', group_id: group('Amis'), ...bday(25), interests: 'yoga, voyages', gift_birthday: 0, gift_christmas: 1, seen: [150] },
  { first_name: 'Antoine', last_name: 'Leroy', group_id: group('Amis'), ...bday(120), birth_year: 1988, interests: 'jeux de société', gift_birthday: 1, gift_christmas: 1, seen: [] },
  { first_name: 'Papa', last_name: '', group_id: group('Famille proche'), ...bday(200), birth_year: 1960, interests: 'bricolage, pêche', gift_birthday: 1, gift_christmas: 1, seen: [9] },
  { first_name: 'Sophie', last_name: 'Petit', group_id: group('Famille'), ...bday(18), interests: 'cuisine, cinéma', gift_birthday: 1, gift_christmas: 1, seen: [100], freq_days: 45 },
  { first_name: 'Marc', last_name: 'Roux', group_id: group('Connaissances'), ...bday(80), seen: [300] },
  { first_name: 'Léa', last_name: 'Moreau', group_id: group('Amis'), seen: [30] },
  { first_name: 'Hugo', last_name: 'Fournier', group_id: group('Amis proches'), seen: [] },
];
const ids: Record<string, number> = {};
for (const { seen, ...p } of people) {
  const id = insert('contacts', p); ids[p.first_name] = id;
  for (const n of seen) insert('visits', { contact_id: id, date: dAgo(n), note: n % 2 ? 'Dîner' : 'Verre en ville', source: 'manual' });
}
type Share = { name?: string; who?: string; me?: boolean; amount?: number; payer?: boolean };
const gift = (n: string | string[], g: Record<string, string | number>, shares: Share[] = []) => {
  const id = insert('gifts', { status: 'given', ...g });
  for (const p of [n].flat()) insert('gift_people', { gift_id: id, contact_id: ids[p] });
  for (const s of shares) insert('gift_shares', { gift_id: id, is_me: s.me ? 1 : 0, contact_id: s.who ? ids[s.who] : null, name: s.name ?? null, amount: s.amount ?? null, is_payer: s.payer ? 1 : 0 });
  return id;
};
const reveillon = insert('christmases', { year: Y, date: `${Y}-12-24`, label: 'Réveillon chez Maman' });
for (const n of ['Maman', 'Papa', 'Sophie']) insert('christmas_guests', { christmas_id: reveillon, contact_id: ids[n] });
const amis = insert('christmases', { year: Y, date: `${Y}-12-20`, label: 'Noël entre amis' });
for (const n of ['Camille', 'Julie', 'Antoine']) insert('christmas_guests', { christmas_id: amis, contact_id: ids[n] });
gift('Camille', { direction: 'given', occasion: 'birthday', year: Y - 1, description: 'Moulin à café manuel', price: 45 });
gift('Camille', { direction: 'given', occasion: 'christmas', year: Y - 1, description: 'BD « Blacksad » intégrale', price: 35 });
gift('Camille', { direction: 'received', occasion: 'christmas', year: Y - 1, description: 'Livre de photos de montagne' });
gift('Camille', { direction: 'given', occasion: 'christmas', year: Y, description: 'Abonnement torréfacteur', price: 30, status: 'idea', christmas_id: amis });
gift('Maman', { direction: 'given', occasion: 'christmas', year: Y - 1, description: 'Set d’outils de jardin', price: 80 }, [{ me: true, amount: 30 }, { who: 'Papa', amount: 25 }, { who: 'Sophie', amount: 25 }]);
gift('Maman', { direction: 'given', occasion: 'christmas', year: Y, description: 'Tablier + cours de cuisine', price: 90, status: 'ordered', ordered_at: dAgo(5), christmas_id: reveillon }, [{ me: true, payer: true }, { who: 'Sophie' }]);
gift(['Papa', 'Maman'], { direction: 'given', occasion: 'christmas', year: Y, description: 'Week-end en amoureux', price: 240, status: 'idea', christmas_id: reveillon }, [{ me: true }, { who: 'Sophie' }, { name: 'Oncle Paul', payer: true }]);
gift('Maman', { direction: 'received', occasion: 'christmas', year: Y - 1, description: 'Pull en laine' });
gift('Thomas', { direction: 'given', occasion: 'birthday', year: Y - 1, description: 'Pack de 6 bières', price: 20 });
gift('Papa', { direction: 'given', occasion: 'christmas', year: Y - 1, description: 'Canne à pêche télescopique', price: 60 });
gift('Sophie', { direction: 'received', occasion: 'birthday', year: Y - 1, description: 'Bougie parfumée' });
console.log('Démo prête :', people.length, 'contacts');
