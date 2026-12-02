// Historique de tous les cadeaux, offerts et reçus.
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Search, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { OCCASION } from '@/lib/format';
import { PageHeader, Empty } from '@/components/Layout';
import { Linkify, Loading } from '@/components/common';
import { GiftChip } from '@/components/GiftChip';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/field';
import { useDialogs } from '@/components/dialogs';
import type { Gift } from '@shared/types.ts';

export function History() {
  const { openGift } = useDialogs();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '', dir = params.get('sens') ?? '', occ = params.get('occasion') ?? '';
  const set = (k: string, v: string) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };
  const { data, isPending } = useQuery({ queryKey: ['gifts'], queryFn: () => api<Gift[]>('/api/gifts') });
  const rows = useMemo(() => (data ?? []).filter((g) => (!dir || g.direction === dir) && (!occ || g.occasion === occ)
    && (!q || `${g.description} ${g.people.map((p) => p.name).join(' ')} ${g.co_givers ?? ''} ${g.note ?? ''}`.toLowerCase().includes(q.toLowerCase()))), [data, q, dir, occ]);
  const byYear = useMemo(() => {
    const m = new Map<number, Gift[]>();
    for (const g of rows) { if (!m.has(g.year)) m.set(g.year, []); m.get(g.year)!.push(g); }
    return [...m.entries()];
  }, [rows]);

  return (
    <>
      <PageHeader title="Historique" sub="Tout ce que tu as offert et reçu, année par année." actions={<Button variant="default" onClick={() => openGift()}><Plus />Cadeau</Button>} />
      <div className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <label className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted" />
          <Input type="search" aria-label="Rechercher" placeholder="Cadeau, personne, note…" value={q} onChange={(e) => set('q', e.target.value)} className="pl-8" />
        </label>
        <Select aria-label="Sens" value={dir} onChange={(e) => set('sens', e.target.value)}><option value="">Offerts et reçus</option><option value="given">Offerts</option><option value="received">Reçus</option></Select>
        <Select aria-label="Occasion" value={occ} onChange={(e) => set('occasion', e.target.value)}><option value="">Toutes les occasions</option>{Object.entries(OCCASION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      </div>
      {isPending ? <Loading /> : byYear.length === 0 ? <Empty>Aucun cadeau ne correspond.</Empty> : byYear.map(([year, gifts]) => (
        <section key={year} className="mb-6">
          <h2 className="mb-2 font-display text-2xl font-bold">{year}</h2>
          <ul className="grid gap-2">
            {gifts.map((g) => (
              <li key={g.id} className="grid gap-1 sm:grid-cols-[180px_1fr] sm:gap-3">
                <div className="pt-1.5 text-sm">
                  {g.people.map((p, i) => <span key={p.id}>{i > 0 && ', '}<Link to={`/contacts/${p.id}`} className="font-bold hover:underline">{p.name}</Link></span>)}
                  <span className="block text-xs text-muted">{OCCASION[g.occasion]}, {g.direction === 'given' ? 'offert' : 'reçu'}</span>
                </div>
                <div>
                  <GiftChip g={g} />
                  {g.note && <p className="mt-1 pl-1 text-sm text-muted"><Linkify text={g.note} /></p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
