// Anniversaires des 90 prochains jours et leurs cadeaux.
import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Cake, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { monthShort, inDays, fullName } from '@/lib/format';
import { cn } from '@/lib/utils';
import { PageHeader, Empty } from '@/components/Layout';
import { Avatar, Linkify, Loading } from '@/components/common';
import { GiftChip } from '@/components/GiftChip';
import { BirthdaySketch } from '@/components/decorations';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useDialogs } from '@/components/dialogs';
import type { GiftEntry, Gift, Christmas } from '@shared/types.ts';

export interface Overview { year: number; christmas: GiftEntry[]; christmas_summary: import('@shared/types.ts').ChristmasSummary; christmases: Christmas[]; birthdays: GiftEntry[] }

/** Filtres communs aux listes de cadeaux par personne. */
export type GiftFilter = 'all' | 'no_idea' | 'with_gift' | 'not_given';
export const GIFT_FILTERS: { value: GiftFilter; label: string }[] = [
  { value: 'all', label: 'Tous' }, { value: 'no_idea', label: 'Sans idée' }, { value: 'with_gift', label: 'Avec cadeau' }, { value: 'not_given', label: 'Pas encore offert' },
];
export const matchesFilter = (current: Gift[], f: GiftFilter) =>
  f === 'all' || (f === 'no_idea' ? current.length === 0 : f === 'with_gift' ? current.length > 0 : !current.some((g) => g.status === 'given'));

export function FilterChips({ value, onChange, counts }: { value: GiftFilter; onChange: (f: GiftFilter) => void; counts: Record<GiftFilter, number> }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Filtrer">
      {GIFT_FILTERS.map((f) => (
        <button key={f.value} role="radio" aria-checked={value === f.value} onClick={() => onChange(f.value)}
          className={cn('rounded-full border border-line px-3 py-1 text-sm', value === f.value ? 'border-ink bg-ink-soft font-bold text-ink' : 'bg-surface text-muted hover:text-graphite')}>
          {f.label} <span className="opacity-70">{counts[f.value]}</span>
        </button>
      ))}
    </div>
  );
}

/** Où en est le cadeau : rien de prévu, une idée, en cours, offert. */
export function BirthdayState({ e }: { e: GiftEntry }) {
  if (!e.contact.gift_birthday) return null;
  const sts = e.current.map((g) => g.status);
  if (sts.includes('given')) return <Badge tone="ok">Offert</Badge>;
  if (sts.some((s) => s !== 'idea')) return <Badge tone="ink">En cours</Badge>;
  if (sts.length) return <Badge tone="warn">Idée</Badge>;
  return <Badge tone="bad">À trouver</Badge>;
}

/** Ce qui aide à choisir : dernier cadeau offert, dernier reçu, centres d'intérêt. */
export function GiftContext({ e }: { e: GiftEntry }) {
  const r = e.received[0];
  if (!e.last_given && !r && !e.contact.interests) return null;
  return (
    <dl className="mt-1.5 grid gap-0.5 text-sm text-muted">
      {e.last_given && <div><dt className="inline">Offert en {e.last_given.year} : </dt><dd className="inline text-graphite">{e.last_given.description}</dd></div>}
      {r && <div><dt className="inline">Reçu en {r.year} : </dt><dd className="inline text-graphite">{r.description}</dd></div>}
      {e.contact.interests && <div><dt className="inline">Aime : </dt><dd className="inline"><Linkify text={e.contact.interests} /></dd></div>}
    </dl>
  );
}

export function Birthdays() {
  const { openGift } = useDialogs();
  const [filter, setFilter] = useState<GiftFilter>('all');
  const { data, isPending } = useQuery({ queryKey: ['overview', new Date().getFullYear()], queryFn: () => api<Overview>(`/api/gifts/overview?year=${new Date().getFullYear()}`) });
  const withGift = (data?.birthdays ?? []).filter((e) => e.contact.gift_birthday);
  const counts = Object.fromEntries(['all', 'no_idea', 'with_gift', 'not_given'].map((f) => [f, withGift.filter((e) => matchesFilter(e.current, f as GiftFilter)).length])) as Record<GiftFilter, number>;
  const list = (data?.birthdays ?? []).filter((e) => (filter === 'all' ? true : e.contact.gift_birthday && matchesFilter(e.current, filter)));

  return (
    <div className="relative isolate">
      <BirthdaySketch />
      <PageHeader title="Anniversaires" sub="Les 90 prochains jours, et ce que tu prévois d’offrir." />
      <div className="relative mb-4"><FilterChips value={filter} onChange={setFilter} counts={counts} /></div>
      {isPending ? <Loading /> : list.length === 0 ? <Empty>Aucun anniversaire ne correspond à ce filtre.</Empty> : (
        <ol className="relative grid gap-3">
          {list.map((e) => {
            const c = e.contact, nb = c.next_birthday!;
            return (
              <li key={c.id} className="flex gap-3 rounded-xl border border-line bg-surface p-3 sm:p-4">
                <div className="w-14 shrink-0 text-center">
                  <div className="font-display text-2xl font-bold leading-none">{c.birth_day}</div>
                  <div className="text-xs text-muted">{monthShort(c.birth_month!)}</div>
                  <div className={cn('mt-1 text-xs font-bold', nb.days <= 7 ? 'text-berry' : 'text-muted')}>{inDays(nb.days)}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Avatar c={c} size="sm" />
                    <Link to={`/contacts/${c.id}`} className="font-bold hover:underline">{fullName(c)}</Link>
                    {nb.turning && <span className="text-sm text-muted"><Cake className="mr-0.5 inline size-3.5 align-[-2px]" />{nb.turning} ans</span>}
                    <BirthdayState e={e} />
                    {!c.gift_birthday && <span className="text-xs text-muted">Pas de cadeau prévu</span>}
                  </div>
                  {c.gift_birthday ? (
                    <>
                      <div className="mt-2 grid gap-1.5">{e.current.map((g) => <GiftChip key={g.id} g={g} forContact={c.id} />)}</div>
                      <Button size="sm" variant="ghost" className="mt-1" onClick={() => openGift({ contactIds: [c.id], occasion: 'birthday', year: nb.year })}><Plus />{e.current.length ? 'Autre idée' : 'Ajouter une idée'}</Button>
                      <GiftContext e={e} />
                    </>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
