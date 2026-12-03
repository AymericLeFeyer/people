// Un cadeau en une ligne : statut (cliquable pour avancer), description, personnes, montant.
import { Lightbulb, ShoppingCart, Package, Ribbon, Gift as GiftIcon, Users, CalendarDays, Pencil, ArrowDownLeft } from 'lucide-react';
import { useAction } from '@/lib/queries';
import { api } from '@/lib/api';
import { STATUS, NEXT_STATUS, eur, fmtShort } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useDialogs } from './dialogs';
import type { Gift, GiftStatus, Christmas } from '@shared/types.ts';

export const STATUS_ICON: Record<GiftStatus, typeof Lightbulb> = { idea: Lightbulb, ordered: ShoppingCart, received: Package, wrapped: Ribbon, given: GiftIcon };
export const STATUS_TONE: Record<GiftStatus, string> = {
  idea: 'bg-ochre-soft text-ochre', ordered: 'bg-ink-soft text-ink', received: 'bg-ink-soft text-ink', wrapped: 'bg-berry-soft text-berry', given: 'bg-holly-soft text-holly',
};

/** Ce que me coûte le cadeau, et le prix total s'il est partagé. */
export function GiftMoney({ g }: { g: Gift }) {
  if (g.direction === 'received') return null;
  if (g.is_group) return <span className="text-sm text-muted">{eur(g.cost_for_me) || '—'}<span className="text-xs"> / {eur(g.price) || '?'}</span></span>;
  return g.price != null ? <span className="text-sm text-muted">{eur(g.price)}</span> : null;
}

export function StatusButton({ g }: { g: Gift }) {
  const next = useAction(() => api(`/api/gifts/${g.id}`, 'PUT', { status: NEXT_STATUS[g.status] }));
  const Icon = STATUS_ICON[g.status];
  return (
    <button type="button" onClick={() => next.mutate()} disabled={next.isPending} title={`${STATUS[g.status]} — passer à « ${STATUS[NEXT_STATUS[g.status]]} »`}
      className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold', STATUS_TONE[g.status])}>
      <Icon className="size-3.5" />{STATUS[g.status]}
    </button>
  );
}

/** Cadeau en cours de glisser-déposer (page Planning). */
export const drag: { gift: Gift | null } = { gift: null };

export function GiftChip({ g, christmases, showPeople, forContact, draggable }: { g: Gift; christmases?: Christmas[]; showPeople?: boolean; forContact?: number; draggable?: boolean }) {
  const { openGift } = useDialogs();
  const x = g.christmas_id && christmases?.find((c) => c.id === g.christmas_id);
  const others = forContact ? g.people.filter((p) => p.id !== forContact) : g.people;
  return (
    <div className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-line bg-surface px-2.5 py-1.5', draggable && 'cursor-grab active:cursor-grabbing')}
      draggable={draggable || undefined}
      onDragStart={draggable ? (e) => { drag.gift = g; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(g.id)); (e.currentTarget as HTMLElement).style.opacity = '.4'; } : undefined}
      onDragEnd={draggable ? (e) => { drag.gift = null; (e.currentTarget as HTMLElement).style.opacity = ''; } : undefined}>
      {g.direction === 'given' ? <StatusButton g={g} /> : <span className="inline-flex items-center gap-1 rounded-full bg-sunken px-2 py-0.5 text-xs font-bold text-muted"><ArrowDownLeft className="size-3.5" />Reçu</span>}
      <span className="min-w-0 font-bold">{g.description}</span>
      {(showPeople || forContact) && others.length > 0 && (
        <span className="text-sm text-muted">{forContact ? 'avec ' : 'pour '}{others.map((p) => p.name).join(', ')}</span>
      )}
      {x && <span className="inline-flex items-center gap-1 text-xs text-muted" title={x.label ?? undefined}><CalendarDays className="size-3.5" />{fmtShort(x.date)}</span>}
      {g.is_group === 1 && <span className="inline-flex items-center gap-1 text-xs text-muted" title={`Partagé avec ${g.co_givers ?? '?'}`}><Users className="size-3.5" />{g.shares.length}</span>}
      <GiftMoney g={g} />
      <button type="button" onClick={() => openGift({ gift: g })} aria-label={`Modifier ${g.description}`} className="ml-auto rounded p-1 text-muted hover:bg-sunken hover:text-graphite">
        <Pencil className="size-3.5" />
      </button>
    </div>
  );
}
