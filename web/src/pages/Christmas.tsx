// Noël d'une année : indicateurs, les Noëls prévus avec leurs invités, et les cadeaux par personne.
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Plus, MoreHorizontal, Pencil, Copy, Merge, ArrowRightLeft, UserMinus, Users, CalendarDays } from 'lucide-react';
import { api } from '@/lib/api';
import { useAction } from '@/lib/queries';
import { eur, fmtDay, daysUntil, plural, fullName } from '@/lib/format';
import { cn } from '@/lib/utils';
import { PageHeader, Empty } from '@/components/Layout';
import { Avatar, Loading } from '@/components/common';
import { GiftChip } from '@/components/GiftChip';
import { ChristmasSketch } from '@/components/decorations';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/field';
import { Badge } from '@/components/ui/badge';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '@/components/ui/menu';
import { useDialogs } from '@/components/dialogs';
import { useConfirm } from '@/components/confirm';
import { Planning } from './Planning';
import { FilterChips, GiftContext, matchesFilter, type GiftFilter, type Overview } from './Birthdays';
import type { Christmas as Xmas, GiftEntry, ChristmasSummary } from '@shared/types.ts';

function Indicators({ s }: { s: ChristmasSummary }) {
  const items: [string, string | number, string?][] = [
    ['Noëls', s.noels], ['Cadeaux à faire', s.to_do], ['Sans idée', s.without_idea, s.without_idea ? 'text-berry' : undefined],
    ['Coût pour moi', eur(s.cost_for_me) || '0 €'], ['Déjà dépensé', eur(s.spent) || '0 €'], ['Reste à dépenser', eur(s.remaining) || '0 €'],
  ];
  return (
    <dl className="relative mb-5 grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-6">
      {items.map(([label, v, tone]) => (
        <div key={label} className="bg-surface px-3 py-2.5">
          <dt className="text-xs text-muted">{label}</dt>
          <dd className={cn('font-display text-xl font-bold', tone)}>{v}</dd>
        </div>
      ))}
      {s.total_price !== s.cost_for_me && <p className="col-span-full bg-surface px-3 pb-2 text-xs text-muted">Prix total des cadeaux, partages compris : {eur(s.total_price)}.</p>}
    </dl>
  );
}

/** Progression des cadeaux attendus : offert, emballé, reçu, commandé, idée. */
function Progress({ s }: { s: ChristmasSummary }) {
  const tot = s.total || 1;
  const parts: [number, string, string][] = [[s.done, 'bg-holly', 'offerts'], [s.wrapped, 'bg-berry', 'emballés'], [s.received, 'bg-ink', 'reçus'], [s.ordered, 'bg-ink/50', 'commandés'], [s.idea, 'bg-ochre', 'en idée']];
  return (
    <div className="relative mb-6">
      <div className="flex h-2 overflow-hidden rounded-full bg-sunken" role="img" aria-label={`${s.done} offerts sur ${s.total}`}>
        {parts.map(([n, cls, l]) => n > 0 && <div key={l} className={cls} style={{ width: `${(n / tot) * 100}%` }} />)}
      </div>
      <p className="mt-1.5 text-sm text-muted">{s.done} offerts sur {s.total}{parts.slice(1).filter(([n]) => n).map(([n, , l]) => `, ${n} ${l}`).join('')}.</p>
    </div>
  );
}

function EventMenu({ x, all, year }: { x: Xmas; all: Xmas[]; year: number }) {
  const { openChristmas } = useDialogs();
  const confirm = useConfirm();
  const merge = useAction((into: number) => api(`/api/christmases/${x.id}/merge`, 'POST', { into }), 'Noëls fusionnés');
  const others = all.filter((o) => o.id !== x.id && o.year === year);
  return (
    <Menu>
      <MenuTrigger asChild><Button size="icon" variant="ghost" aria-label="Actions sur ce Noël"><MoreHorizontal /></Button></MenuTrigger>
      <MenuContent>
        <MenuItem onSelect={() => openChristmas({ christmas: x })}><Pencil />Modifier, inviter</MenuItem>
        {others.length > 0 && <><MenuSeparator /><MenuLabel>Fusionner avec…</MenuLabel></>}
        {others.map((o) => (
          <MenuItem key={o.id} onSelect={async () => { if (await confirm({ title: 'Fusionner ces Noëls ?', body: `Les invités et cadeaux de ce Noël rejoignent celui du ${fmtDay(o.date)}${o.label ? ` (${o.label})` : ''}.`, action: 'Fusionner' })) merge.mutate(o.id); }}>
            <Merge />{fmtDay(o.date)}{o.label ? `, ${o.label}` : ''}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

function GuestMenu({ x, cid, all }: { x: Xmas; cid: number; all: Xmas[] }) {
  const move = useAction((to: number) => api(`/api/christmases/${x.id}/guests/${cid}/move`, 'POST', { to }), 'Invité déplacé');
  const remove = useAction(() => api(`/api/christmases/${x.id}/guests/${cid}`, 'DELETE'), 'Invité retiré');
  const others = all.filter((o) => o.id !== x.id);
  return (
    <Menu>
      <MenuTrigger asChild><Button size="icon-sm" variant="ghost" aria-label="Actions sur cet invité"><MoreHorizontal /></Button></MenuTrigger>
      <MenuContent>
        {others.length > 0 && <MenuLabel>Déplacer vers…</MenuLabel>}
        {others.map((o) => <MenuItem key={o.id} onSelect={() => move.mutate(o.id)}><ArrowRightLeft />{fmtDay(o.date)}{o.label ? `, ${o.label}` : ''}</MenuItem>)}
        {others.length > 0 && <MenuSeparator />}
        <MenuItem danger onSelect={() => remove.mutate()}><UserMinus />Retirer de ce Noël</MenuItem>
      </MenuContent>
    </Menu>
  );
}

/** Un Noël : ses invités et ce qui est prévu pour chacun. */
function EventBlock({ x, entries, all, year }: { x: Xmas; entries: Map<number, GiftEntry>; all: Xmas[]; year: number }) {
  const { openGift, openChristmas } = useDialogs();
  const n = daysUntil(x.date);
  const guests = x.guest_ids.map((id) => entries.get(id)).filter((e): e is GiftEntry => !!e);
  const gifts = new Map(guests.flatMap((e) => e.current.filter((g) => g.christmas_id === x.id)).map((g) => [g.id, g]));
  const cost = [...gifts.values()].reduce((t, g) => t + (g.cost_for_me ?? 0), 0);
  return (
    <section className="rounded-xl border border-line bg-surface">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-3">
        <CalendarDays className="size-5 text-holly" />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-lg font-semibold capitalize-first">{fmtDay(x.date)}{x.label && <span className="font-normal text-muted">, {x.label}</span>}</h3>
          <p className="text-sm text-muted">{n > 0 ? `Dans ${plural(n, 'jour')}` : n === 0 ? "Aujourd'hui" : 'Passé'}, {plural(guests.length, 'invité')}, {plural(gifts.size, 'cadeau')}{cost ? `, ${eur(cost)} pour moi` : ''}</p>
        </div>
        <EventMenu x={x} all={all} year={year} />
      </header>
      <ul>
        {guests.map((e) => {
          const mine = e.current.filter((g) => g.christmas_id === x.id);
          return (
            <li key={e.contact.id} className="flex gap-3 border-t border-line px-4 py-3 first:border-t-0">
              <Avatar c={e.contact} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Link to={`/contacts/${e.contact.id}`} className="font-bold hover:underline">{fullName(e.contact)}</Link>
                  {!e.contact.gift_christmas && <span className="text-xs text-muted">Pas de cadeau prévu</span>}
                </div>
                <div className="mt-1.5 grid gap-1.5">{mine.map((g) => <GiftChip key={g.id} g={g} forContact={e.contact.id} />)}</div>
                <Button size="sm" variant="ghost" className="-ml-2 mt-0.5" onClick={() => openGift({ contactIds: [e.contact.id], occasion: 'christmas', year, christmasId: x.id })}><Plus />Cadeau</Button>
              </div>
              <GuestMenu x={x} cid={e.contact.id} all={all} />
            </li>
          );
        })}
        {!guests.length && <li className="px-4 py-3"><Button size="sm" variant="ghost" onClick={() => openChristmas({ christmas: x })}><Users />Inviter des personnes</Button></li>}
      </ul>
    </section>
  );
}

function ByPerson({ list, christmases, year }: { list: GiftEntry[]; christmases: Xmas[]; year: number }) {
  const { openGift } = useDialogs();
  const [filter, setFilter] = useState<GiftFilter>('all');
  const expected = list.filter((e) => e.contact.gift_christmas);
  const counts = Object.fromEntries(['all', 'no_idea', 'with_gift', 'not_given'].map((f) => [f, expected.filter((e) => matchesFilter(e.current, f as GiftFilter)).length])) as Record<GiftFilter, number>;
  const shown = list.filter((e) => (filter === 'all' ? true : e.contact.gift_christmas && matchesFilter(e.current, filter)));
  return (
    <>
      <div className="mb-3"><FilterChips value={filter} onChange={setFilter} counts={counts} /></div>
      {shown.length === 0 ? <Empty>Personne ne correspond à ce filtre. Coche « J’offre un cadeau de Noël » sur les fiches concernées.</Empty> : (
        <ul className="rounded-xl border border-line bg-surface">
          {shown.map((e) => (
            <li key={e.contact.id} className="flex gap-3 border-t border-line px-4 py-3 first:border-t-0">
              <Avatar c={e.contact} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/contacts/${e.contact.id}`} className="font-bold hover:underline">{fullName(e.contact)}</Link>
                  {!e.contact.gift_christmas && <Badge>Invité, sans cadeau prévu</Badge>}
                  {e.christmases.map((x) => <span key={x.id} className="text-xs text-muted">{fmtDay(x.date)}{x.label ? `, ${x.label}` : ''}</span>)}
                </div>
                <div className="mt-1.5 grid gap-1.5">{e.current.map((g) => <GiftChip key={g.id} g={g} christmases={christmases} forContact={e.contact.id} />)}</div>
                <Button size="sm" variant="ghost" className="-ml-2 mt-0.5" onClick={() => openGift({ contactIds: [e.contact.id], occasion: 'christmas', year, christmasId: e.christmases.length === 1 ? e.christmases[0].id : undefined })}><Plus />{e.current.length ? 'Autre idée' : 'Ajouter une idée'}</Button>
                <GiftContext e={e} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function Christmas() {
  const [params, setParams] = useSearchParams();
  const now = new Date().getFullYear();
  const year = Number(params.get('annee')) || now;
  const saved = (() => { try { return localStorage.getItem('xmasView'); } catch { return null; } })();
  const vue = params.get('vue') ?? saved;
  const view = vue === 'personnes' ? 'people' : vue === 'planning' ? 'planning' : 'events';
  const set = (k: string, v: string) => {
    if (k === 'vue') try { localStorage.setItem('xmasView', v); } catch { /* choix non mémorisé */ }
    const p = new URLSearchParams(params); p.set(k, v); setParams(p, { replace: true });
  };
  const { openChristmas } = useDialogs();
  const copy = useAction(() => api('/api/christmases/copy', 'POST', { from_year: year - 1, to_year: year }), 'Noëls repris de l’an dernier');
  const { data, isPending } = useQuery({ queryKey: ['overview', year], queryFn: () => api<Overview>(`/api/gifts/overview?year=${year}`) });
  const entries = new Map((data?.christmas ?? []).map((e) => [e.contact.id, e]));
  const loose = (data?.christmas ?? []).filter((e) => e.contact.gift_christmas && !e.christmases.length);

  return (
    <div className="relative isolate">
      <ChristmasSketch />
      <PageHeader title={`Noël ${year}`} sub={year === now ? `Dans ${plural(daysUntil(`${year}-12-25`), 'jour')}.` : undefined}
        actions={<>
          <Select aria-label="Année" value={year} onChange={(e) => set('annee', e.target.value)} className="w-24">
            {[now + 1, now, now - 1, now - 2, now - 3].map((y) => <option key={y}>{y}</option>)}
          </Select>
          <Button variant="default" onClick={() => openChristmas({ year })}><Plus />Noël</Button>
        </>} />
      {isPending || !data ? <Loading /> : (
        <>
          <Indicators s={data.christmas_summary} />
          <Progress s={data.christmas_summary} />
          <div className="relative mb-4 flex rounded-lg bg-sunken p-1 sm:w-fit" role="tablist">
            {([['events', 'Par Noël'], ['planning', 'Planning'], ['people', 'Par personne']] as const).map(([v, l]) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => set('vue', v === 'people' ? 'personnes' : v === 'planning' ? 'planning' : 'noels')}
                className={cn('flex-1 whitespace-nowrap rounded-md px-4 py-1.5 text-sm text-muted', view === v && 'bg-surface font-bold text-graphite shadow-sm')}>{l}</button>
            ))}
          </div>
          {view === 'planning' ? <Planning list={data.christmas} christmases={data.christmases} year={year} /> : view === 'people' ? <ByPerson list={data.christmas} christmases={data.christmases} year={year} /> : (
            <div className="grid gap-4">
              {data.christmases.length === 0 && (
                <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center">
                  <p className="mb-3 text-muted">Aucun Noël prévu en {year}.</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button variant="default" onClick={() => openChristmas({ year })}><Plus />Prévoir un Noël</Button>
                    <Button onClick={() => copy.mutate()} disabled={copy.isPending}><Copy />Reprendre ceux de {year - 1}</Button>
                  </div>
                </div>
              )}
              {data.christmases.map((x) => <EventBlock key={x.id} x={x} entries={entries} all={data.christmases} year={year} />)}
              {loose.length > 0 && (
                <section className="rounded-xl border border-dashed border-line px-4 py-3">
                  <h3 className="font-display font-semibold">Sans Noël choisi</h3>
                  <p className="mb-2 text-sm text-muted">Ces personnes attendent un cadeau, mais ne sont invitées à aucun Noël en {year}.</p>
                  <div className="flex flex-wrap gap-2">
                    {loose.map((e) => <span key={e.contact.id} className="inline-flex items-center gap-1.5 rounded-full bg-sunken py-0.5 pl-0.5 pr-2.5 text-sm"><Avatar c={e.contact} size="sm" className="size-6" />{fullName(e.contact)}</span>)}
                  </div>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
