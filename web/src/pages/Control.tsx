// Accueil du thème Vibe Design : centre de contrôle. Le scan de l'entourage au centre, les signaux à suivre à côté
// (à revoir, anniversaires, Noël). Le thème Legacy garde son accueil (Home).
import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Cake, ChevronRight, Handshake, MessageCircle, Radar as RadarIcon, TreePine, UserPlus } from 'lucide-react';
import { PageHeader, Stat } from 'vibe-design';
import { api } from '@/lib/api';
import { useContacts, useMeta } from '@/lib/queries';
import { eur, fmtDate, fmtDM, fullName, inDays, plural } from '@/lib/format';
import { Avatar, Loading } from '@/components/common';
import { useDialogs } from '@/components/dialogs';
import { BirthdayState } from './Birthdays';
import { Radar, LEVEL, levelOf } from '@/components/Radar';
import type { Dashboard } from './Home';

function Panel({ title, aside, children, className }: { title: string; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`panel p-4 ${className ?? ''}`}>
      <div className="mb-3 flex items-center gap-2">
        <h2 className="label !text-[10.5px] !text-text/80">// {title}</h2>
        <div className="ml-auto text-[11px]">{aside}</div>
      </div>
      {children}
    </section>
  );
}

export function Control() {
  const { openVisit } = useDialogs();
  const noel = new URLSearchParams(location.search).get('noel') === '1';
  const { data: d } = useQuery({ queryKey: ['dashboard', noel], queryFn: () => api<Dashboard>(`/api/dashboard${noel ? '?noel=1' : ''}`) });
  const { data: contacts } = useContacts();
  const { data: meta } = useMeta();
  const [focus, setFocus] = useState<number | null>(null);
  const hour = new Date().getHours();
  const look = (id: number) => { setFocus(id); document.getElementById('scan')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); };

  return (
    <div className="space-y-5">
      <PageHeader kicker="Centre de contrôle" title={hour < 18 ? 'Bonjour' : 'Bonsoir'}
        right={<div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" onClick={() => openVisit()}><Handshake size={14} />Visite</button>
          <button type="button" className="btn" onClick={() => openVisit({ kind: 'news' })}><MessageCircle size={14} />Nouvelles</button>
          <Link to="/contacts/new" className="btn"><UserPlus size={14} />Contact</Link>
        </div>} />
      {d && <p className="-mt-3 text-[12.5px] text-muted">{fmtDate(d.today)}</p>}

      {!d || !contacts || !meta ? <Loading /> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Suivis" value={d.stats.tracked} sub={`sur ${plural(d.stats.contacts, 'contact')}`} color="var(--hud)" />
            <Stat label="À revoir" value={d.stats.overdue} sub={d.stats.overdue ? 'au-delà du seuil' : 'tout le monde est à jour'} color={LEVEL.bad.color} />
            <Stat label="Vus · 30 j" value={d.stats.seen30} sub="visites ou nouvelles" color={LEVEL.good.color} />
            <Stat label="Anniv. · 30 j" value={d.stats.birthdays30} sub={d.birthdays[0] ? `prochain : ${d.birthdays[0].contact.first_name}` : 'aucun'} color="var(--ochre)" />
          </div>

          {d.christmas && (
            <Link to="/cadeaux/noel" className="panel group flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3">
              <span className="flex items-center gap-2 font-display text-lg font-semibold text-holly"><TreePine size={20} />
                Noël {d.christmas.days_left >= 0 ? <>dans <span className="num">{d.christmas.days_left}</span> j</> : 'est passé'}</span>
              <span className="text-[13px] text-text">{plural(d.christmas.summary.to_do, 'cadeau')} à faire{d.christmas.summary.without_idea ? `, dont ${d.christmas.summary.without_idea} sans idée` : ''}</span>
              {d.christmas.summary.cost_for_me > 0 && <span className="text-[12px] text-muted">dépensé {eur(d.christmas.summary.spent)} · reste {eur(d.christmas.summary.remaining)}</span>}
              <ChevronRight size={18} className="ml-auto text-muted transition group-hover:translate-x-0.5 group-hover:text-hud" />
            </Link>
          )}

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <Panel title="Scan de l'entourage" aside={<span className="flex items-center gap-1.5 text-hud"><RadarIcon size={13} className="pulse" />balayage actif</span>}>
              <div id="scan" className="relative">
                <Radar contacts={contacts} groups={meta.groups} focus={focus} onFocus={setFocus} />
              </div>
              <p className="mt-2 text-center text-[11px] text-faint">Plus un point est loin du centre, plus ça fait longtemps. Touche un point pour voir la fiche.</p>
            </Panel>

            <div className="grid content-start gap-5">
              <Panel title="Signaux · à revoir" aside={d.overdue_total > 6 && <Link to="/contacts?statut=retard" className="text-hud">Voir les {d.overdue_total}</Link>}>
                {d.overdue.length ? (
                  <ul className="grid gap-1">
                    {d.overdue.slice(0, 6).map((c) => {
                      const late = c.days_since === null ? null : c.days_since - (c.threshold ?? 0);
                      return (
                        <li key={c.id}>
                          <button type="button" onClick={() => look(c.id)} className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition hover:bg-panel-2">
                            <Avatar c={c} size="sm" />
                            <span className="min-w-0 flex-1 truncate text-[13px] text-text">{fullName(c)}</span>
                            <span className="num text-[12px]" style={{ color: LEVEL[levelOf(c)].color }}>{late === null ? 'jamais vu' : `+${late} j`}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : <p className="text-[13px] text-muted">Personne n'attend de nouvelles de ta part.</p>}
              </Panel>

              <Panel title="Anniversaires · 30 j" aside={<Link to="/cadeaux/anniversaires" className="text-hud">Cadeaux</Link>}>
                {d.birthdays.length ? (
                  <ul className="grid gap-1">
                    {d.birthdays.slice(0, 6).map((e) => (
                      <li key={e.contact.id} className="flex items-center gap-3 px-2 py-1.5">
                        <Avatar c={e.contact} size="sm" />
                        <div className="min-w-0 flex-1">
                          <Link to={`/contacts/${e.contact.id}`} className="block truncate text-[13px] text-text hover:text-hud">{fullName(e.contact)}</Link>
                          <span className="flex items-center gap-1 truncate whitespace-nowrap text-[11px] text-muted"><Cake size={11} className="shrink-0" />{fmtDM(e.contact.birth_month!, e.contact.birth_day!)}{e.contact.next_birthday?.turning ? ` · ${e.contact.next_birthday.turning} ans` : ''}</span>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span className="num text-[12px]" style={{ color: e.contact.next_birthday!.days <= 7 ? 'var(--bad)' : 'var(--muted)' }}>{inDays(e.contact.next_birthday!.days)}</span>
                          <BirthdayState e={e} />
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-[13px] text-muted">Aucun anniversaire dans les 30 prochains jours.</p>}
              </Panel>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
