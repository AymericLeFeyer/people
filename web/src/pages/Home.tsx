// Accueil : qui revoir, les anniversaires qui arrivent, et Noël quand il approche (thème Legacy ; Vibe Design : Control).
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Handshake, MessageCircle, UserPlus, Cake, TreePine, ChevronRight } from 'lucide-react';
import { api } from '@/lib/api';
import { useAction } from '@/lib/queries';
import { fmtDate, fmtDM, inDays, eur, plural, todayStr, fullName, de } from '@/lib/format';
import { PageHeader, Section, Empty } from '@/components/Layout';
import { Avatar, RatioBar, Loading } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useDialogs } from '@/components/dialogs';
import { BirthdayState } from './Birthdays';
import type { ContactView, GiftEntry, ChristmasSummary } from '@shared/types.ts';
import { useDesign } from 'vibe-design';
import { Control } from './Control';

export interface Dashboard {
  today: string;
  stats: { contacts: number; tracked: number; overdue: number; birthdays30: number; seen30: number };
  birthdays: GiftEntry[];
  overdue: ContactView[];
  overdue_total: number;
  christmas: { year: number; days_left: number; summary: ChristmasSummary } | null;
}

function ChristmasStrip({ x }: { x: NonNullable<Dashboard['christmas']> }) {
  const s = x.summary;
  return (
    <Link to="/cadeaux/noel" className="group mb-6 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-holly/40 bg-holly-soft px-4 py-3 text-holly sm:px-5">
      <span className="flex items-center gap-2 font-display text-xl font-bold"><TreePine className="size-6" />Noël {x.days_left >= 0 ? `dans ${plural(x.days_left, 'jour')}` : 'est passé'}</span>
      <span className="text-graphite">{plural(s.noels, 'Noël', 'Noëls')} prévus, {plural(s.to_do, 'cadeau')} à faire{s.without_idea ? `, dont ${s.without_idea} sans idée` : ''}</span>
      {s.cost_for_me > 0 && <span className="text-sm text-muted">Déjà dépensé {eur(s.spent)}, reste {eur(s.remaining)}</span>}
      <ChevronRight className="ml-auto size-5 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

function OverdueRow({ c }: { c: ContactView }) {
  const seen = useAction((kind: 'visit' | 'news') => api('/api/visits', 'POST', { contact_ids: [c.id], date: todayStr(), kind }), 'C’est noté');
  const late = c.days_since === null ? null : c.days_since - (c.threshold ?? 0);
  return (
    <li className="flex items-center gap-3 border-t border-line py-3 first:border-t-0">
      <Link to={`/contacts/${c.id}`}><Avatar c={c} /></Link>
      <div className="min-w-0 flex-1">
        <Link to={`/contacts/${c.id}`} className="font-bold hover:underline">{fullName(c)}</Link>
        <p className="text-sm text-muted">{late === null ? 'Jamais vu' : `${plural(late, 'jour')} de retard`} sur {c.threshold} j</p>
        <RatioBar c={c} />
      </div>
      <div className="flex gap-1">
        <Button size="icon" title="Vu aujourd'hui" aria-label={`Vu ${fullName(c)} aujourd'hui`} onClick={() => seen.mutate('visit')}><Handshake /></Button>
        <Button size="icon" title="Nouvelles aujourd'hui" aria-label={`Nouvelles ${de(fullName(c))} aujourd'hui`} onClick={() => seen.mutate('news')}><MessageCircle /></Button>
      </div>
    </li>
  );
}

export function Home() {
  return useDesign().design === 'legacy' ? <LegacyHome /> : <Control />;
}

function LegacyHome() {
  const { openVisit } = useDialogs();
  const noel = new URLSearchParams(location.search).get('noel') === '1';
  const { data: d, isPending } = useQuery({ queryKey: ['dashboard', noel], queryFn: () => api<Dashboard>(`/api/dashboard${noel ? '?noel=1' : ''}`) });
  const hour = new Date().getHours();
  return (
    <>
      <PageHeader title={hour < 18 ? 'Bonjour' : 'Bonsoir'} sub={d ? `${fmtDate(d.today)}. ${d.stats.overdue ? `${plural(d.stats.overdue, 'personne')} à revoir` : 'Tout le monde est à jour'}, ${plural(d.stats.seen30, 'personne vue', 'personnes vues')} ces 30 derniers jours.` : undefined}
        actions={<>
          <Button variant="default" onClick={() => openVisit()}><Handshake />Visite</Button>
          <Button onClick={() => openVisit({ kind: 'news' })}><MessageCircle />Nouvelles</Button>
          <Button asChild variant="ghost"><Link to="/contacts/new"><UserPlus />Contact</Link></Button>
        </>} />
      {isPending || !d ? <Loading /> : (
        <>
          {d.christmas && <ChristmasStrip x={d.christmas} />}
          <div className="grid gap-5 lg:grid-cols-[1.25fr_1fr]">
            <Section title="À revoir" aside={d.overdue_total > d.overdue.length && <Link to="/contacts?statut=retard" className="text-sm text-ink">Voir les {d.overdue_total}</Link>}>
              {d.overdue.length ? <ul>{d.overdue.map((c) => <OverdueRow key={c.id} c={c} />)}</ul> : <Empty>Personne n'attend de nouvelles de ta part.</Empty>}
            </Section>
            <Section title="Anniversaires des 30 jours" aside={<Link to="/cadeaux/anniversaires" className="text-sm text-ink">Cadeaux</Link>}>
              {d.birthdays.length ? (
                <ul>
                  {d.birthdays.map((e) => (
                    <li key={e.contact.id} className="flex items-center gap-3 border-t border-line py-2.5 first:border-t-0">
                      <Avatar c={e.contact} size="sm" />
                      <div className="min-w-0 flex-1">
                        <Link to={`/contacts/${e.contact.id}`} className="font-bold hover:underline">{fullName(e.contact)}</Link>
                        <p className="text-sm text-muted"><Cake className="mr-1 inline size-3.5 align-[-2px]" />{fmtDM(e.contact.birth_month!, e.contact.birth_day!)}{e.contact.next_birthday?.turning ? `, ${e.contact.next_birthday.turning} ans` : ''}</p>
                      </div>
                      <BirthdayState e={e} />
                      <Badge tone={e.contact.next_birthday!.days <= 7 ? 'bad' : 'neutral'}>{inDays(e.contact.next_birthday!.days)}</Badge>
                    </li>
                  ))}
                </ul>
              ) : <Empty>Aucun anniversaire dans les 30 prochains jours.</Empty>}
            </Section>
          </div>
        </>
      )}
    </>
  );
}
