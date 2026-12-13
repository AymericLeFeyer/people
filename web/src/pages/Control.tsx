// Accueil du thème Vibe Design : centre de contrôle, sur le modèle de Health. À gauche le scan de l'entourage ;
// à droite « En bref » (une pastille par sujet) et les indices.
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Activity, Cake, Handshake, MessageCircle, TreePine, UserPlus } from 'lucide-react';
import { BriefTag, Indices, type IndexItem, HudPop, HudStat, PageHeader, Panel, longDate, useDismiss, useMedia, cx, type HudTone } from 'vibe-design';
import { api } from '@/lib/api';
import { useContacts, useMeta } from '@/lib/queries';
import { eur, fmtDM, fullName, inDays, plural } from '@/lib/format';
import { Avatar, Loading } from '@/components/common';
import { useDialogs } from '@/components/dialogs';
import { BirthdayState } from './Birthdays';
import { EntourageScan, LEVEL, levelOf, type Highlight } from '@/components/Radar';
import type { Dashboard } from './Home';
import type { ChristmasSummary, GiftEntry } from '@shared/types.ts';

/** Cadeau d'anniversaire déjà en route (commandé, reçu, emballé ou offert). */
const prepared = (e: GiftEntry) => e.current.some((g) => g.status !== 'idea');
const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : null);
const names = (list: { first_name: string }[], n = 2) =>
  list.length <= n ? list.map((c) => c.first_name).join(' et ') : `${list.slice(0, n).map((c) => c.first_name).join(', ')} et ${list.length - n} autre${list.length - n > 1 ? 's' : ''}`;

/** Où en sont les cadeaux de Noël : chaque cadeau compte une fois, à sa dernière étape. */
const steps = (x: ChristmasSummary): [string, number][] => [
  ['sans idée', x.none], ['à acheter', x.idea], ['à recevoir', x.ordered], ['à emballer', x.received], ['à offrir', x.wrapped],
];

type BriefKey = 'overdue' | 'birthdays' | 'christmas' | 'rhythm';

export function Control() {
  const { openVisit } = useDialogs();
  const noel = new URLSearchParams(location.search).get('noel') === '1';
  const { data: d } = useQuery({ queryKey: ['dashboard', noel], queryFn: () => api<Dashboard>(`/api/dashboard${noel ? '?noel=1' : ''}`) });
  const { data: contacts } = useContacts();
  const { data: meta } = useMeta();
  const gauge = useMedia('(min-width: 640px)') ? 104 : 92;
  // « En bref » : survol → aperçu sur le scan ; clic → la pastille s'ouvre en fenêtre (et le scan garde le sujet en avant)
  const [preview, setPreview] = useState<Highlight>(null);
  const [open, setOpen] = useState<BriefKey | null>(null);
  const brief = useDismiss<HTMLDivElement>(open !== null, () => setOpen(null));
  const [pick, setPick] = useState<{ id: number; n: number } | null>(null);
  const look = (id: number) => { setOpen(null); setPick({ id, n: Date.now() }); document.getElementById('scan')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const zone = (k: BriefKey): Highlight => (k === 'overdue' ? 'bad' : k === 'birthdays' ? 'birthday' : null);
  const highlight = preview ?? (open ? zone(open) : null);

  const items = useMemo(() => {
    if (!d) return [];
    const s = d.stats;
    const bdays = d.birthdays.filter((e) => e.contact.gift_birthday);
    const toFind = bdays.filter((e) => !prepared(e));
    const next = d.birthdays[0];
    const x = d.christmas;
    const rhythm = pct(s.seen30, s.tracked);
    const list: { key: BriefKey; label: string; icon: typeof Cake; color: string; tone: HudTone; word?: string; text: string }[] = [
      { key: 'overdue', label: 'À revoir', icon: Handshake, color: 'var(--hud)',
        tone: !s.tracked ? 'none' : s.overdue === 0 ? 'good' : s.overdue <= 2 ? 'warn' : 'bad', word: s.overdue ? `${s.overdue} en retard` : 'À jour',
        text: s.overdue ? `${names(d.overdue)} ${s.overdue > 1 ? 'attendent' : 'attend'} de tes nouvelles.` : 'Tout le monde a eu de tes nouvelles à temps.' },
      { key: 'birthdays', label: 'Anniversaires', icon: Cake, color: 'var(--ochre)',
        tone: !d.birthdays.length ? 'none' : toFind.some((e) => e.contact.next_birthday!.days <= 7) ? 'bad' : toFind.length ? 'warn' : 'good',
        word: !d.birthdays.length ? 'Aucun' : toFind.length ? `${toFind.length} à trouver` : 'Prêts',
        text: next ? `${fullName(next.contact)} ${inDays(next.contact.next_birthday!.days).toLowerCase()}${next.contact.next_birthday!.turning ? ` (${next.contact.next_birthday!.turning} ans)` : ''}${next.contact.gift_birthday && !prepared(next) ? ', cadeau à trouver' : ''}.` : 'Aucun anniversaire dans les 30 prochains jours.' },
      ...(x ? [{ key: 'christmas' as const, label: 'Noël', icon: TreePine, color: 'var(--holly)',
        tone: (x.summary.without_idea && x.days_left <= 14 ? 'bad' : x.summary.total - x.summary.done - x.summary.wrapped > 0 ? 'warn' : 'good') as HudTone,
        word: x.days_left >= 0 ? `J-${x.days_left}` : 'Passé',
        text: steps(x.summary).filter(([, n]) => n).map(([w, n]) => `${n} ${w}`).join(' · ') || 'Tous les cadeaux sont offerts.' }] : []),
      { key: 'rhythm', label: 'Rythme', icon: Activity, color: 'var(--good)',
        tone: rhythm === null ? 'none' : rhythm >= 60 ? 'good' : rhythm >= 30 ? 'ok' : 'warn',
        text: `${plural(s.seen30, 'personne vue', 'personnes vues')} ou ${s.seen30 > 1 ? 'contactées' : 'contactée'} ces 30 derniers jours${rhythm !== null ? `, ${rhythm} % de ton entourage suivi` : ''}.` },
    ];
    return list;
  }, [d]);

  const body = (k: BriefKey) => {
    if (!d) return null;
    if (k === 'overdue') return d.overdue.length ? (
      <ul className="space-y-0.5">
        {d.overdue.slice(0, 8).map((c) => {
          const late = c.days_since === null ? null : c.days_since - (c.threshold ?? 0);
          return (
            <li key={c.id}><button type="button" onClick={() => look(c.id)} className="flex w-full items-center gap-2.5 rounded px-1.5 py-1 text-left text-[12.5px] hover:bg-panel-2">
              <Avatar c={c} size="sm" /><span className="min-w-0 flex-1 truncate text-text">{fullName(c)}</span>
              <span className="num text-[11.5px]" style={{ color: LEVEL[levelOf(c)].color }}>{late === null ? 'jamais vu' : `+${late} j`}</span>
            </button></li>
          );
        })}
      </ul>
    ) : <p className="text-sm text-muted">Personne n'attend de nouvelles de ta part.</p>;
    if (k === 'birthdays') return d.birthdays.length ? (
      <ul className="space-y-1">
        {d.birthdays.map((e) => (
          <li key={e.contact.id} className="flex items-center gap-2.5 text-[12.5px]">
            <Avatar c={e.contact} size="sm" />
            <span className="min-w-0 flex-1"><span className="block truncate text-text">{fullName(e.contact)}</span>
              <span className="text-[11px] text-muted">{fmtDM(e.contact.birth_month!, e.contact.birth_day!)}{e.contact.next_birthday?.turning ? ` · ${e.contact.next_birthday.turning} ans` : ''}</span></span>
            <span className="flex flex-col items-end gap-1"><span className="num text-[11.5px]">{inDays(e.contact.next_birthday!.days)}</span><BirthdayState e={e} /></span>
          </li>
        ))}
      </ul>
    ) : <p className="text-sm text-muted">Aucun anniversaire dans les 30 prochains jours.</p>;
    if (k === 'christmas' && d.christmas) {
      const s = d.christmas.summary;
      return <>
        <div className="mb-3 grid grid-cols-3 gap-2">
          {steps(s).map(([w, n]) => <HudStat key={w} label={w} value={n} color={n ? 'var(--holly)' : undefined} />)}
          <HudStat label="offerts" value={s.done} />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <HudStat label="Dépensé" value={eur(s.spent)} />
          <HudStat label="Reste" value={eur(s.remaining)} />
          <HudStat label="Noëls" value={s.noels} />
        </div>
        <Link to="/cadeaux/noel" className="label mt-3 inline-block hover:text-hud" style={{ color: 'var(--holly)' }}>détails →</Link>
      </>;
    }
    return <>
      <div className="mb-3 grid grid-cols-3 gap-2">
        <HudStat label="Vus · 30 j" value={d.stats.seen30} color="var(--good)" />
        <HudStat label="Suivis" value={d.stats.tracked} />
        <HudStat label="Contacts" value={d.stats.contacts} />
      </div>
      <p className="text-[12.5px] text-muted">Une visite ou des nouvelles comptent toutes les deux. Note-les avec « Visite » ou « Nouvelles ».</p>
    </>;
  };

  const s = d?.stats;
  const indices = useMemo<IndexItem[]>(() => {
    if (!d) return [];
    const t = d.stats, x = d.christmas?.summary;
    const bd = d.birthdays.filter((e) => e.contact.gift_birthday), ready = bd.filter(prepared).length;
    const list: IndexItem[] = [
      { key: 'lien', label: 'Lien', value: pct(t.tracked - t.overdue, t.tracked), color: 'var(--hud)', title: 'Indice de lien',
        explain: <><p>La part des contacts suivis qui ont eu de tes nouvelles avant leur seuil (celui de leur groupe, ou le leur).</p>
          <p><b>{t.tracked - t.overdue}</b> à jour sur <b>{t.tracked}</b> suivis, soit <b>{pct(t.tracked - t.overdue, t.tracked) ?? '—'} %</b>. Les {t.overdue} en retard sont les points rouges du scan.</p></> },
      { key: 'rythme', label: 'Rythme', value: pct(t.seen30, t.tracked), color: 'var(--good)', title: 'Indice de rythme',
        explain: <><p>Combien de personnes tu as vues ou dont tu as eu des nouvelles ces 30 derniers jours, rapporté au nombre de contacts suivis (une visite et des nouvelles comptent pareil, 100 au plus).</p>
          <p><b>{t.seen30}</b> personnes sur <b>{t.tracked}</b> suivies, soit <b>{pct(t.seen30, t.tracked) ?? '—'} %</b>.</p></> },
      { key: 'anniv', label: 'Anniv.', value: pct(ready, bd.length), color: 'var(--ochre)', title: 'Indice anniversaires',
        explain: bd.length ? <><p>Parmi les anniversaires des 30 prochains jours pour lesquels tu offres un cadeau, la part dont le cadeau est déjà en route (commandé, reçu, emballé ou offert ; une simple idée ne compte pas).</p>
          <p><b>{ready}</b> prêts sur <b>{bd.length}</b>, soit <b>{pct(ready, bd.length)} %</b>.</p></>
          : <p>Aucun anniversaire avec cadeau dans les 30 prochains jours : l'indice attend le prochain.</p> },
    ];
    if (x) {
      const bought = x.done + x.wrapped + x.received + x.ordered;
      list.push(
        { key: 'idees', label: 'Idées', value: pct(x.total - x.none, x.total), color: 'var(--holly)', title: 'Noël · idées',
          explain: <><p>La part des cadeaux de Noël prévus qui ont au moins une idée.</p><p><b>{x.total - x.none}</b> sur <b>{x.total}</b> ; {x.none} encore sans idée.</p></> },
        { key: 'achats', label: 'Achats', value: pct(bought, x.total), color: 'var(--holly)', title: 'Noël · achats',
          explain: <><p>La part des cadeaux de Noël déjà achetés (commandés, reçus, emballés ou offerts).</p><p><b>{bought}</b> sur <b>{x.total}</b> ; {x.idea} à acheter.</p></> },
        { key: 'budget', label: 'Budget', value: x.cost_for_me ? Math.round((x.spent / x.cost_for_me) * 100) : null, color: 'var(--holly)', title: 'Noël · budget',
          explain: <><p>La part de ce que te coûtent les cadeaux de Noël (ta part des cadeaux groupés comprise) déjà dépensée.</p><p><b>{eur(x.spent)}</b> dépensés sur <b>{eur(x.cost_for_me)}</b> ; reste {eur(x.remaining)}.</p></> },
      );
    }
    return list;
  }, [d]);
  // la première pastille prend toute la largeur, et la dernière aussi quand elle resterait seule sur sa ligne
  const wide = (n: number) => n === 0 || (n === items.length - 1 && n % 2 === 1);

  return (
    <div className="space-y-5 lg:space-y-4">
      <PageHeader kicker="Centre de contrôle" title={d ? <h1 className="truncate text-2xl font-semibold capitalize-first text-text md:text-3xl">{longDate(d.today)}</h1> : 'Centre de contrôle'}
        right={<div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" onClick={() => openVisit()}><Handshake size={14} />Visite</button>
          <button type="button" className="btn" onClick={() => openVisit({ kind: 'news' })}><MessageCircle size={14} />Nouvelles</button>
          <Link to="/contacts/new" className="btn"><UserPlus size={14} />Contact</Link>
        </div>} />

      {!d || !contacts || !meta || !s ? <Loading /> : (
        <div className="grid gap-5 lg:grid-cols-[1.45fr_1fr] lg:gap-4 [&>*]:min-w-0">
          {/* Gauche : le scan de l'entourage, à la hauteur de la colonne de droite */}
          <div id="scan" className="scroll-mt-20">
            <Panel className="h-full overflow-hidden !p-0">
              <EntourageScan contacts={contacts} groups={meta.groups} highlight={highlight} pick={pick} onPick={() => setPick(null)} />
            </Panel>
          </div>

          {/* Droite : « En bref », puis les indices */}
          <div className="flex flex-col gap-5 lg:gap-4">
            <Panel title="En bref" accent="var(--hud)" className="flex-1">
              <div ref={brief} className="grid gap-2.5 sm:grid-cols-2">
                {items.map((it, n) => open === it.key ? (
                  <HudPop key={it.key} title={it.label} color={it.color} tone={it.tone} word={it.word} icon={it.icon} onClose={() => setOpen(null)}
                    className={cx('w-full max-w-none', wide(n) && 'sm:col-span-2')}>
                    {body(it.key)}
                  </HudPop>
                ) : (
                  <BriefTag key={it.key} icon={it.icon} label={it.label} tone={it.tone} word={it.word} text={it.text} color={it.color} wide={wide(n)}
                    on={highlight !== null && zone(it.key) === highlight}
                    onClick={() => setOpen(it.key)} onMouseEnter={() => setPreview(zone(it.key))} onMouseLeave={() => setPreview(null)} />
                ))}
              </div>
            </Panel>

            <Panel title="Indices" accent="var(--hud)">
              <Indices size={gauge} items={indices} />
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
