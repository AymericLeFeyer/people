// Calendrier du mois : anniversaires (avec l'état du cadeau) et Noëls. Grille sur grand écran, liste sur mobile.
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Cake, TreePine } from 'lucide-react';
import { api } from '@/lib/api';
import { ymd, parseYmd, todayStr, fmtDay, plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import { PageHeader, Empty } from '@/components/Layout';
import { Loading } from '@/components/common';
import { Button } from '@/components/ui/button';
import type { BirthdayGiftState, Christmas } from '@shared/types.ts';

interface Day { date: string; contact_id: number; name: string; photo: string | null; turning: number | null; gift_state: BirthdayGiftState }
interface CalXmas extends Christmas { gifts: number; given: number; ideas: number }
interface Cal { from: string; to: string; birthdays: Day[]; christmases: CalXmas[] }

const GIFT: Record<BirthdayGiftState, [string, string]> = {
  no_gift: ['', 'text-muted'], none: ['À trouver', 'text-berry'], idea: ['Idée', 'text-ochre'], in_progress: ['En cours', 'text-ink'], given: ['Offert', 'text-holly'],
};
const WEEK = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];

function BirthdayItem({ b, compact }: { b: Day; compact?: boolean }) {
  const [label, tone] = GIFT[b.gift_state];
  return (
    <Link to={`/contacts/${b.contact_id}`} className={cn('flex items-start gap-1.5 rounded px-1 py-0.5 hover:bg-sunken', compact ? 'text-xs' : '')}>
      <Cake className={cn('mt-0.5 size-3.5 shrink-0', tone)} />
      <span className="min-w-0">
        <span className="font-bold">{b.name}</span>{b.turning ? <span className="text-muted"> {b.turning} ans</span> : null}
        {label && <span className={cn('block', tone)}>{label}</span>}
      </span>
    </Link>
  );
}

function XmasItem({ x, compact }: { x: CalXmas; compact?: boolean }) {
  return (
    <Link to={`/cadeaux/noel?annee=${x.year}`} className={cn('flex items-start gap-1.5 rounded bg-holly-soft px-1 py-0.5 text-holly', compact && 'text-xs')}>
      <TreePine className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0"><span className="font-bold">{x.label || 'Noël'}</span>
        <span className="block text-graphite/80">{plural(x.guest_ids.length, 'invité')}, {x.given}/{x.gifts} offerts{x.ideas ? `, ${x.ideas} en idée` : ''}</span></span>
    </Link>
  );
}

export function Calendar() {
  const [params, setParams] = useSearchParams();
  const now = new Date();
  const [y, m] = (params.get('mois') ?? `${now.getFullYear()}-${now.getMonth() + 1}`).split('-').map(Number);
  const month = new Date(y || now.getFullYear(), (m || now.getMonth() + 1) - 1, 1);
  const first = new Date(month.getFullYear(), month.getMonth(), 1 - ((month.getDay() + 6) % 7));
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + (6 - ((last.getDay() + 6) % 7)));
  const { data, isPending } = useQuery({ queryKey: ['calendar', ymd(first), ymd(end)], queryFn: () => api<Cal>(`/api/calendar?from=${ymd(first)}&to=${ymd(end)}`) });
  const go = (delta: number) => { const d = new Date(month.getFullYear(), month.getMonth() + delta, 1); setParams({ mois: `${d.getFullYear()}-${d.getMonth() + 1}` }, { replace: true }); };

  const days: Date[] = [];
  for (let d = new Date(first); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) days.push(d);
  const on = (s: string) => ({ b: data?.birthdays.filter((x) => x.date === s) ?? [], x: data?.christmases.filter((x) => x.date === s) ?? [] });
  const today = todayStr();
  const title = month.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  const inMonth = days.filter((d) => d.getMonth() === month.getMonth()).map(ymd).filter((s) => on(s).b.length || on(s).x.length);

  return (
    <>
      <PageHeader title={<span className="capitalize-first block">{title}</span>}
        actions={<div className="flex gap-1">
          <Button size="icon" aria-label="Mois précédent" onClick={() => go(-1)}><ChevronLeft /></Button>
          <Button onClick={() => setParams({}, { replace: true })}>Aujourd’hui</Button>
          <Button size="icon" aria-label="Mois suivant" onClick={() => go(1)}><ChevronRight /></Button>
        </div>} />
      {isPending ? <Loading /> : (
        <>
          <div className="hidden overflow-hidden rounded-xl border border-line md:block">
            <div className="grid grid-cols-7 border-b border-line bg-sunken text-center text-xs text-muted">{WEEK.map((w) => <div key={w} className="py-1.5">{w}</div>)}</div>
            <div className="grid grid-cols-7 gap-px bg-line">
              {days.map((d) => {
                const s = ymd(d), { b, x } = on(s), other = d.getMonth() !== month.getMonth();
                return (
                  <div key={s} className={cn('min-h-28 bg-surface p-1.5', other && 'bg-paper text-muted')}>
                    <div className={cn('mb-1 grid size-6 place-items-center rounded-full text-xs', s === today && 'bg-ink font-bold text-ink-fg')}>{d.getDate()}</div>
                    <div className="grid gap-1">{x.map((e) => <XmasItem key={e.id} x={e} compact />)}{b.map((e) => <BirthdayItem key={e.contact_id} b={e} compact />)}</div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="md:hidden">
            {inMonth.length === 0 ? <Empty>Rien de prévu ce mois-ci.</Empty> : (
              <ol className="grid gap-3">
                {inMonth.map((s) => (
                  <li key={s} className={cn('rounded-xl border border-line bg-surface p-3', s === today && 'border-ink')}>
                    <h2 className="mb-1.5 font-display font-semibold capitalize-first">{fmtDay(s)}{parseYmd(s) < parseYmd(today) && <span className="font-normal text-muted"> (passé)</span>}</h2>
                    <div className="grid gap-1.5">{on(s).x.map((e) => <XmasItem key={e.id} x={e} />)}{on(s).b.map((e) => <BirthdayItem key={e.contact_id} b={e} />)}</div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </>
      )}
    </>
  );
}
