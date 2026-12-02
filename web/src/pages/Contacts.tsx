// Liste des contacts : recherche, filtres, tri, et actions sur une sélection.
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Search, UserPlus, CheckSquare, X, Cake, Gift, TreePine, EyeOff } from 'lucide-react';
import { api } from '@/lib/api';
import { useContacts, useMeta, useAction } from '@/lib/queries';
import { fmtDM, fullName, shownName, plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import { PageHeader, Empty } from '@/components/Layout';
import { Avatar, SeenBadge, RatioBar, Loading } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/field';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '@/components/ui/menu';
import { useConfirm } from '@/components/confirm';
import type { ContactView } from '@shared/types.ts';

const STATUSES = { '': 'Tous', retard: 'À revoir', anniversaire: 'Anniversaire dans 30 j', jamais: 'Jamais vus', masques: 'Masqués' } as const;
type StatusKey = keyof typeof STATUSES;

export function Contacts() {
  const { data: contacts, isPending } = useContacts();
  const { data: meta } = useMeta();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const group = params.get('groupe') ?? '';
  const status = (params.get('statut') ?? '') as StatusKey;
  const sort = params.get('tri') ?? 'nom';
  const set = (k: string, v: string) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Set<number>>(new Set());

  const groupLabel = (id: number | null) => meta?.groups.find((g) => g.id === id)?.label;
  const visible = useMemo(() => {
    const s = q.toLowerCase();
    const list = (contacts ?? []).filter((c) =>
      (status === 'masques' ? c.hidden : !c.hidden)
      && (!s || `${fullName(c)} ${c.nickname ?? ''} ${c.interests ?? ''}`.toLowerCase().includes(s))
      && (!group || (group === 'aucun' ? !c.group_id : c.group_id === Number(group)))
      && (status !== 'retard' || c.overdue) && (status !== 'jamais' || c.days_since === null)
      && (status !== 'anniversaire' || (c.next_birthday && c.next_birthday.days <= 30)));
    if (sort === 'vu') list.sort((a, b) => (b.days_since ?? 1e9) - (a.days_since ?? 1e9));
    if (sort === 'anniversaire') list.sort((a, b) => (a.next_birthday?.days ?? 1e9) - (b.next_birthday?.days ?? 1e9));
    return list;
  }, [contacts, q, group, status, sort]);

  const bulk = useAction(({ action, value }: { action: string; value?: unknown }) => api<{ count: number }>('/api/contacts/bulk', 'POST', { ids: [...sel], action, value }),
    (r) => `${plural(r.count, 'contact modifié', 'contacts modifiés')}`);
  const run = (action: string, value?: unknown) => bulk.mutate({ action, value }, { onSuccess: () => setSel(new Set()) });
  const toggle = (id: number) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <>
      <PageHeader title="Contacts" sub={contacts && `${visible.length} sur ${contacts.length}`}
        actions={<>
          <Button variant={selecting ? 'soft' : 'outline'} onClick={() => { setSelecting(!selecting); setSel(new Set()); }}><CheckSquare />Sélection</Button>
          <Button asChild variant="default"><Link to="/contacts/new"><UserPlus />Contact</Link></Button>
        </>} />

      <div className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]">
        <label className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted" />
          <Input type="search" aria-label="Rechercher" placeholder="Nom, surnom, centre d’intérêt…" value={q} onChange={(e) => set('q', e.target.value)} className="pl-8" />
        </label>
        <Select aria-label="Groupe" value={group} onChange={(e) => set('groupe', e.target.value)}>
          <option value="">Tous les groupes</option>
          {meta?.groups.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
          <option value="aucun">Sans groupe</option>
        </Select>
        <Select aria-label="Statut" value={status} onChange={(e) => set('statut', e.target.value)}>
          {Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select aria-label="Tri" value={sort} onChange={(e) => set('tri', e.target.value === 'nom' ? '' : e.target.value)}>
          <option value="nom">Par nom</option><option value="vu">Pas vus depuis longtemps</option><option value="anniversaire">Prochain anniversaire</option>
        </Select>
      </div>

      {selecting && (
        <div className="sticky top-2 z-30 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-ink/30 bg-ink-soft px-3 py-2">
          <b className="text-ink">{plural(sel.size, 'sélectionné')}</b>
          <Button size="sm" variant="ghost" onClick={() => setSel(new Set(visible.map((c) => c.id)))}>Tout ({visible.length})</Button>
          <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>Aucun</Button>
          <div className="ml-auto flex gap-2">
            <Menu>
              <MenuTrigger asChild><Button size="sm" disabled={!sel.size}>Groupe</Button></MenuTrigger>
              <MenuContent>
                {meta?.groups.map((g) => <MenuItem key={g.id} onSelect={() => run('group', g.id)}>{g.label}</MenuItem>)}
                <MenuSeparator /><MenuItem onSelect={() => run('group', null)}>Sans groupe</MenuItem>
              </MenuContent>
            </Menu>
            <Menu>
              <MenuTrigger asChild><Button size="sm" disabled={!sel.size}>Actions</Button></MenuTrigger>
              <MenuContent>
                <MenuItem onSelect={() => run(status === 'masques' ? 'unhide' : 'hide')}><EyeOff />{status === 'masques' ? 'Réafficher' : 'Masquer'}</MenuItem>
                <MenuSeparator /><MenuLabel>Suivi des visites</MenuLabel>
                <MenuItem onSelect={() => run('track', true)}>Suivre</MenuItem>
                <MenuItem onSelect={() => run('track', false)}>Ne plus suivre</MenuItem>
                <MenuItem onSelect={() => run('freq_days', null)}>Retirer la fréquence perso</MenuItem>
                <MenuSeparator /><MenuLabel>Cadeaux</MenuLabel>
                <MenuItem onSelect={() => run('gift_birthday', true)}><Cake />Anniversaire : oui</MenuItem>
                <MenuItem onSelect={() => run('gift_birthday', false)}><Cake />Anniversaire : non</MenuItem>
                <MenuItem onSelect={() => run('gift_christmas', true)}><TreePine />Noël : oui</MenuItem>
                <MenuItem onSelect={() => run('gift_christmas', false)}><TreePine />Noël : non</MenuItem>
                <MenuSeparator />
                <MenuItem danger onSelect={async () => {
                  if (await confirm({ title: `Supprimer ${plural(sel.size, 'contact')} ?`, body: 'Leurs visites et leurs cadeaux sont supprimés aussi. Pour simplement les écarter, masque-les.', action: 'Supprimer', danger: true })) run('delete');
                }}>Supprimer…</MenuItem>
              </MenuContent>
            </Menu>
            <Button size="icon" variant="ghost" aria-label="Fermer la sélection" onClick={() => { setSelecting(false); setSel(new Set()); }}><X /></Button>
          </div>
        </div>
      )}

      {isPending ? <Loading /> : visible.length === 0 ? <Empty>{contacts?.length ? 'Aucun contact ne correspond.' : 'Ajoute ton premier contact, ou importe tes contacts Google depuis Admin.'}</Empty> : (
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((c) => <ContactCell key={c.id} c={c} group={groupLabel(c.group_id)} selecting={selecting} selected={sel.has(c.id)} onToggle={() => toggle(c.id)} />)}
        </ul>
      )}
    </>
  );
}

function ContactCell({ c, group, selecting, selected, onToggle }: { c: ContactView; group?: string; selecting: boolean; selected: boolean; onToggle: () => void }) {
  const body = (
    <>
      {selecting && <Checkbox checked={selected} tabIndex={-1} aria-hidden className="mt-2.5" />}
      <Avatar c={c} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate font-bold">{shownName(c)}</span>
          {c.hidden ? <Badge>Masqué</Badge> : null}
        </div>
        {c.nickname && <div className="truncate text-sm text-muted">{fullName(c)}</div>}
        <div className="mt-1 flex flex-wrap items-center gap-1.5">{group && <Badge tone="ink">{group}</Badge>}<SeenBadge c={c} /></div>
        <div className="mt-1.5"><RatioBar c={c} /></div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 text-sm text-muted">
          {c.birth_month && c.birth_day && <span className="inline-flex items-center gap-1"><Cake className="size-3.5" />{fmtDM(c.birth_month, c.birth_day)}</span>}
          {c.gift_birthday ? <span title="Cadeau d'anniversaire"><Gift className="size-3.5" /></span> : null}
          {c.gift_christmas ? <span title="Cadeau de Noël"><TreePine className="size-3.5" /></span> : null}
        </div>
      </div>
    </>
  );
  const cls = cn('flex h-full gap-3 rounded-xl border border-line bg-surface p-3.5 text-left hover:border-pencil', selected && 'border-ink bg-ink-soft');
  return (
    <li>
      {selecting
        ? <button type="button" aria-pressed={selected} onClick={onToggle} className={cn(cls, 'w-full')}>{body}</button>
        : <Link to={`/contacts/${c.id}`} className={cls}>{body}</Link>}
    </li>
  );
}
