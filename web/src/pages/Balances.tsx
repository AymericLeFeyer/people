// Soldes des cadeaux groupés : qui me doit quoi, ce que je dois, et rattacher un nom à une fiche.
import { round2 } from '@shared/money.ts';
import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Check, Link2, UserPlus } from 'lucide-react';
import { api } from '@/lib/api';
import { useAction, useContacts } from '@/lib/queries';
import { eur, fullName, plural } from '@/lib/format';
import { PageHeader, Empty } from '@/components/Layout';
import { Loading } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/field';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { Balance } from '@shared/types.ts';

function LinkName({ name }: { name: string }) {
  const { data: contacts = [] } = useContacts();
  const [open, setOpen] = useState(false);
  const [cid, setCid] = useState('');
  const link = useAction((body: object) => api<{ count: number }>('/api/balances/link', 'POST', { name, ...body }), (r) => `${plural(r.count, 'part rattachée', 'parts rattachées')}`);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button size="sm" variant="ghost"><Link2 />Rattacher à une fiche</Button></PopoverTrigger>
      <PopoverContent className="grid w-72 gap-2 p-3" align="end">
        <p className="text-sm">Toutes les parts au nom de « {name} » seront rattachées à :</p>
        <Select aria-label="Fiche" value={cid} onChange={(e) => setCid(e.target.value)}>
          <option value="">Choisir une fiche…</option>
          {contacts.map((c) => <option key={c.id} value={c.id}>{fullName(c)}</option>)}
        </Select>
        <div className="flex justify-between gap-2">
          <Button size="sm" variant="ghost" onClick={() => link.mutate({ create: true }, { onSuccess: () => setOpen(false) })}><UserPlus />Créer « {name} »</Button>
          <Button size="sm" variant="default" disabled={!cid} onClick={() => link.mutate({ contact_id: Number(cid) }, { onSuccess: () => setOpen(false) })}>Rattacher</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function Balances() {
  const { data, isPending } = useQuery({ queryKey: ['balances'], queryFn: () => api<Balance[]>('/api/balances') });
  const paid = useAction((id: number) => api(`/api/shares/${id}`, 'PUT', { paid_back: true }), 'Marqué comme remboursé');
  const owed = (data ?? []).reduce((t, b) => t + b.owes_me, 0), owe = (data ?? []).reduce((t, b) => t + b.i_owe, 0);
  return (
    <>
      <PageHeader title="Soldes" sub={data && (data.length ? `On te doit ${eur(owed) || '0 €'}, tu dois ${eur(owe) || '0 €'}.` : undefined)} />
      <p className="mb-4 max-w-prose text-sm text-muted">Pour les cadeaux groupés dont tu as indiqué qui a payé. Une part remboursée disparaît de la liste.</p>
      {isPending ? <Loading /> : !data?.length ? <Empty>Personne ne te doit rien, et tu ne dois rien à personne.</Empty> : (
        <div className="grid gap-4">
          {data.map((b) => (
            <section key={b.contact_id ?? b.name} className="rounded-xl border border-line bg-surface">
              <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-3">
                <h2 className="flex-1 font-display text-lg font-semibold">{b.contact_id ? <Link to={`/contacts/${b.contact_id}`} className="hover:underline">{b.name}</Link> : b.name}</h2>
                <NetBalance owesMe={b.owes_me} iOwe={b.i_owe} />
                {!b.contact_id && <LinkName name={b.name} />}
              </header>
              <ul>
                {b.entries.map((e) => (
                  <li key={e.share_id} className="flex items-center gap-3 border-t border-line px-4 py-2 first:border-t-0">
                    <span className="min-w-0 flex-1">{e.description} <span className="text-sm text-muted">({e.year})</span></span>
                    <span className={e.direction === 'owes_me' ? 'text-holly' : 'text-berry'}>{e.direction === 'owes_me' ? '+' : '−'}{eur(e.amount)}</span>
                    <Button size="sm" onClick={() => paid.mutate(e.share_id)}><Check />Remboursé</Button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

/** Solde d'une personne : ce qu'elle me doit moins ce que je lui dois, avec le détail s'il y a les deux. */
function NetBalance({ owesMe, iOwe }: { owesMe: number; iOwe: number }) {
  const net = round2(owesMe - iOwe);
  return (
    <span className="text-right">
      {net > 0 && <span className="text-holly">Te doit <b>{eur(net)}</b></span>}
      {net < 0 && <span className="text-berry">Tu lui dois <b>{eur(-net)}</b></span>}
      {net === 0 && <span className="text-muted">Quittes</span>}
      {owesMe > 0 && iOwe > 0 && <span className="block text-xs text-muted">{eur(owesMe)} dus, {eur(iOwe)} à rendre</span>}
    </span>
  );
}
