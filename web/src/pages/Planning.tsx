// Planning de Noël : une colonne de cartes par date. Glisser un cadeau sur une date le rattache à ce jour
// (la personne y est invitée si besoin) ; sur « Sans date », il est détaché.
import { useState } from 'react';
import { Link } from 'react-router';
import { Plus, CalendarDays, HelpCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { useAction } from '@/lib/queries';
import { eur, fmtDay, daysUntil, plural, fullName } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Empty } from '@/components/Layout';
import { Avatar } from '@/components/common';
import { GiftChip, drag } from '@/components/GiftChip';
import { Button } from '@/components/ui/button';
import { useDialogs } from '@/components/dialogs';
import type { Christmas as Xmas, Gift, GiftEntry } from '@shared/types.ts';

interface Card { e: GiftEntry; x?: Xmas; gifts: Gift[] }

function Lane({ laneKey, title, sub, cards, year, xs, loose, onDrop }: {
  laneKey: string; title: string; sub: string; cards: Card[]; year: number; xs: Xmas[]; loose?: boolean; onDrop: (g: Gift, laneKey: string, xs: Xmas[]) => void;
}) {
  const { openGift } = useDialogs();
  const [over, setOver] = useState(false);
  const n = cards.reduce((t, c) => t + c.gifts.length, 0);
  const cost = cards.reduce((t, c) => t + c.gifts.reduce((s, g) => s + (g.cost_for_me ?? g.price ?? 0), 0), 0);
  return (
    <section
      onDragOver={(ev) => { if (!drag.gift) return; ev.preventDefault(); setOver(true); }}
      onDragLeave={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget as Node)) setOver(false); }}
      onDrop={(ev) => { ev.preventDefault(); setOver(false); const g = drag.gift; drag.gift = null; if (g) onDrop(g, laneKey, xs); }}
      className={cn('overflow-hidden rounded-xl border border-l-4 border-line bg-surface', loose ? 'border-l-ochre' : 'border-l-holly', over && 'outline-2 -outline-offset-2 outline-dashed outline-holly')}>
      <header className={cn('flex items-center justify-between gap-3 px-4 py-3', loose ? 'bg-ochre-soft' : 'bg-holly-soft')}>
        <div>
          <h3 className="flex items-center gap-2 font-display text-lg font-semibold capitalize-first">{loose ? <HelpCircle className="size-5 text-ochre" /> : <CalendarDays className="size-5 text-holly" />}{title}</h3>
          <p className="text-sm text-muted">{sub}</p>
        </div>
        <p className="text-right text-sm text-muted">{plural(n, 'cadeau', 'cadeaux')}{cost ? <><br />{eur(cost)}</> : null}</p>
      </header>
      <div className="flex flex-col gap-3 p-3 sm:flex-row sm:overflow-x-auto">
        {cards.map(({ e, x, gifts }) => (
          <div key={`${e.contact.id}-${x?.id ?? 0}`} className="flex flex-col gap-2 rounded-xl border border-line bg-paper p-2.5 sm:w-72 sm:shrink-0">
            <Link to={`/contacts/${e.contact.id}`} className="flex items-center gap-2 hover:underline">
              <Avatar c={e.contact} size="sm" />
              <span className="min-w-0"><b>{fullName(e.contact)}</b>{x?.label && <span className="block text-xs text-muted">📍 {x.label}</span>}</span>
            </Link>
            <div className="grid gap-1.5">
              {gifts.map((g) => <GiftChip key={g.id} g={g} forContact={e.contact.id} draggable />)}
              {!gifts.length && <span className="text-sm text-muted">Aucun cadeau prévu</span>}
            </div>
            <Button size="sm" variant="ghost" className="-ml-1 self-start" onClick={() => openGift({ contactIds: [e.contact.id], occasion: 'christmas', year, christmasId: x?.id })}><Plus />Cadeau</Button>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Planning({ list, christmases, year }: { list: GiftEntry[]; christmases: Xmas[]; year: number }) {
  const entries = new Map(list.map((e) => [e.contact.id, e]));
  const ids = new Set(christmases.map((x) => x.id));

  const move = useAction(async ({ g, laneKey, xs }: { g: Gift; laneKey: string; xs: Xmas[] }) => {
    if (!laneKey) return api(`/api/gifts/${g.id}`, 'PUT', { christmas_id: null });
    if (g.christmas_id && xs.some((x) => x.id === g.christmas_id)) return null;
    // Le Noël de la date où tous les bénéficiaires sont déjà invités, sinon le premier ; on y invite les autres.
    const target = xs.find((x) => g.contact_ids.every((id) => x.guest_ids.includes(id))) ?? xs[0];
    const missing = g.contact_ids.filter((id) => !target.guest_ids.includes(id));
    if (missing.length) await api(`/api/christmases/${target.id}/guests`, 'POST', { contact_ids: missing });
    return api(`/api/gifts/${g.id}`, 'PUT', { christmas_id: target.id });
  }, 'Cadeau déplacé');

  const dates = [...new Set(christmases.map((x) => x.date))].sort();
  const lanes = dates.map((date) => {
    const xs = christmases.filter((x) => x.date === date);
    const cards: Card[] = xs.flatMap((x) => x.guest_ids.map((id) => entries.get(id)).filter((e): e is GiftEntry => !!e)
      .map((e) => ({ e, x, gifts: e.current.filter((g) => g.christmas_id === x.id) })));
    const n = daysUntil(date);
    const labels = [...new Set(xs.map((x) => x.label).filter(Boolean))];
    return { date, xs, cards, sub: `${n > 0 ? `J-${n}` : n === 0 ? "Aujourd'hui" : 'Passé'}${labels.length ? ` · ${labels.join(' / ')}` : ''}` };
  });
  const loose: Card[] = list.flatMap((e) => {
    const free = e.current.filter((g) => !g.christmas_id || !ids.has(g.christmas_id));
    const unplaced = e.contact.gift_christmas && !e.christmases.length;
    return free.length || unplaced ? [{ e, gifts: free }] : [];
  });

  if (!lanes.length && !loose.length) return <Empty>Aucun Noël prévu. Ajoute une date avec le bouton « Noël ».</Empty>;
  return (
    <div className="grid gap-4">
      {lanes.map((l) => <Lane key={l.date} laneKey={l.date} title={fmtDay(l.date)} sub={l.sub} cards={l.cards} year={year} xs={l.xs} onDrop={(g, k, xs) => move.mutate({ g, laneKey: k, xs })} />)}
      {loose.length > 0 && <Lane laneKey="" title="Sans date" sub="À attribuer à un Noël : glisse un cadeau sur une date" cards={loose} year={year} xs={[]} loose onDrop={(g, k, xs) => move.mutate({ g, laneKey: k, xs })} />}
    </div>
  );
}
