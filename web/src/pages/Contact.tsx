// Fiche d'un contact : ses informations, l'historique des visites et ses cadeaux.
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, Handshake, MessageCircle, MoreHorizontal, Trash2, Camera, ImageOff, Pencil, Plus, Users, CalendarCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useMeta, useRefresh, useAction } from '@/lib/queries';
import { MONTHS, OCCASION, fmtDate, fullName, plural } from '@/lib/format';
import { PageHeader, Section, Empty } from '@/components/Layout';
import { Avatar, SeenBadge, Linkify, Loading } from '@/components/common';
import { GiftChip } from '@/components/GiftChip';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { Badge } from '@/components/ui/badge';
import { CheckRow } from '@/components/ui/checkbox';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/menu';
import { useDialogs } from '@/components/dialogs';
import { useConfirm } from '@/components/confirm';
import type { ContactView, Visit, Gift } from '@shared/types.ts';

interface Detail { contact: ContactView; visits: Visit[]; gifts: Gift[] }

type Form = Record<'first_name' | 'last_name' | 'nickname' | 'email' | 'phone' | 'birth_day' | 'birth_month' | 'birth_year' | 'group_id' | 'freq_days' | 'interests' | 'notes', string>
  & Record<'track' | 'gift_birthday' | 'gift_christmas' | 'hidden', boolean>;

const toForm = (c?: ContactView): Form => ({
  first_name: c?.first_name ?? '', last_name: c?.last_name ?? '', nickname: c?.nickname ?? '', email: c?.email ?? '', phone: c?.phone ?? '',
  birth_day: c?.birth_day ? String(c.birth_day) : '', birth_month: c?.birth_month ? String(c.birth_month) : '', birth_year: c?.birth_year ? String(c.birth_year) : '',
  group_id: c?.group_id ? String(c.group_id) : '', freq_days: c?.freq_days ? String(c.freq_days) : '', interests: c?.interests ?? '', notes: c?.notes ?? '',
  track: c ? !!c.track : true, gift_birthday: !!c?.gift_birthday, gift_christmas: !!c?.gift_christmas, hidden: !!c?.hidden,
});

/** Réduit une photo à 480 px avant l'envoi. */
async function resize(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const s = Math.min(1, 480 / Math.max(img.width, img.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
  cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height);
  return cv.toDataURL('image/jpeg', 0.85);
}

function ContactForm({ c, onSaved }: { c?: ContactView; onSaved: (id: number) => void }) {
  const { data: meta } = useMeta();
  const [f, setF] = useState<Form>(() => toForm(c));
  const [busy, setBusy] = useState(false);
  useEffect(() => { setF(toForm(c)); }, [c]);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const groupDays = meta?.groups.find((g) => String(g.id) === f.group_id)?.days;
  const dirty = JSON.stringify(f) !== JSON.stringify(toForm(c));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...f, group_id: f.group_id ? Number(f.group_id) : null };
      const saved = c ? await api<ContactView>(`/api/contacts/${c.id}`, 'PUT', body) : await api<ContactView>('/api/contacts', 'POST', body);
      toast.success(c ? 'Fiche enregistrée' : 'Contact ajouté');
      onSaved(saved.id);
    } catch (err) { toast.error((err as Error).message); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Prénom" htmlFor="c-first"><Input id="c-first" value={f.first_name} onChange={(e) => set('first_name', e.target.value)} required autoFocus={!c} /></Field>
        <Field label="Nom" htmlFor="c-last"><Input id="c-last" value={f.last_name} onChange={(e) => set('last_name', e.target.value)} /></Field>
      </div>
      <Field label="Surnom" htmlFor="c-nick"><Input id="c-nick" value={f.nickname} onChange={(e) => set('nickname', e.target.value)} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Email" hint="Sert à reconnaître la personne dans l’agenda Google." htmlFor="c-email"><Input id="c-email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Téléphone" htmlFor="c-phone"><Input id="c-phone" type="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
      </div>
      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-sm font-bold">Anniversaire</legend>
        <div className="grid grid-cols-[72px_1fr_100px] gap-2">
          <Input aria-label="Jour" type="number" min={1} max={31} placeholder="Jour" value={f.birth_day} onChange={(e) => set('birth_day', e.target.value)} />
          <Select aria-label="Mois" value={f.birth_month} onChange={(e) => set('birth_month', e.target.value)}>
            <option value="">Mois</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </Select>
          <Input aria-label="Année de naissance" type="number" min={1850} placeholder="Année" value={f.birth_year} onChange={(e) => set('birth_year', e.target.value)} />
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Groupe" htmlFor="c-group">
          <Select id="c-group" value={f.group_id} onChange={(e) => set('group_id', e.target.value)}>
            <option value="">Aucun</option>
            {meta?.groups.map((g) => <option key={g.id} value={g.id}>{g.label}{g.days ? ` (tous les ${g.days} j)` : ''}</option>)}
          </Select>
        </Field>
        <Field label="Fréquence perso (jours)" hint="Remplace celle du groupe pour cette personne." htmlFor="c-freq">
          <Input id="c-freq" type="number" min={1} value={f.freq_days} onChange={(e) => set('freq_days', e.target.value)} placeholder={groupDays ? `Groupe : ${groupDays} j` : 'Aucune'} />
        </Field>
      </div>
      <div className="grid gap-0.5 rounded-lg bg-sunken/60 px-3 py-2">
        <CheckRow checked={f.track} onChange={(v) => set('track', v)} hint="Apparaît dans « À revoir » quand le délai est dépassé.">Suivre la fréquence des visites</CheckRow>
        <CheckRow checked={f.gift_birthday} onChange={(v) => set('gift_birthday', v)}>J’offre un cadeau d’anniversaire</CheckRow>
        <CheckRow checked={f.gift_christmas} onChange={(v) => set('gift_christmas', v)}>J’offre un cadeau de Noël</CheckRow>
        <CheckRow checked={f.hidden} onChange={(v) => set('hidden', v)} hint="Absent de l’accueil et des listes, sans rien supprimer.">Masquer ce contact</CheckRow>
      </div>
      <Field label="Centres d’intérêt" hint="Séparés par des virgules." htmlFor="c-int"><Textarea id="c-int" rows={2} value={f.interests} onChange={(e) => set('interests', e.target.value)} /></Field>
      <Field label="Notes" hint="Les adresses web deviennent des liens." htmlFor="c-notes"><Textarea id="c-notes" rows={4} value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
      <div className="sticky bottom-16 z-10 -mx-1 flex justify-end bg-surface/90 px-1 py-2 backdrop-blur md:bottom-0">
        <Button type="submit" variant="default" disabled={busy || (!!c && !dirty)}>{c ? 'Enregistrer' : 'Ajouter le contact'}</Button>
      </div>
    </form>
  );
}

function Visits({ visits }: { visits: Visit[] }) {
  const { openVisit } = useDialogs();
  const del = useAction((id: number) => api(`/api/visits/${id}`, 'DELETE'), 'Supprimé');
  const n = visits.filter((v) => v.kind === 'visit').length;
  return (
    <Section title="Rencontres et nouvelles" aside={<span className="text-sm text-muted">{plural(n, 'visite')}, {plural(visits.length - n, 'prise', 'prises')} de nouvelles</span>}>
      {visits.length === 0 ? <Empty>Rien d’enregistré pour l’instant.</Empty> : (
        <ul>
          {visits.map((v) => (
            <li key={v.id} className="flex items-start gap-3 border-t border-line py-2.5 first:border-t-0">
              {v.kind === 'news' ? <MessageCircle className="mt-0.5 size-4 text-muted" /> : <Handshake className="mt-0.5 size-4 text-ink" />}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <b>{fmtDate(v.date)}</b>
                  {v.source === 'google' && <Badge>Agenda Google</Badge>}
                  {v.group_key && <span title="Avec plusieurs personnes"><Users className="size-3.5 text-muted" /></span>}
                </div>
                {v.note && <p className="text-sm text-muted">{v.note}</p>}
              </div>
              <Button size="icon-sm" variant="ghost" aria-label="Modifier" onClick={() => openVisit({ visit: v })}><Pencil /></Button>
              <Button size="icon-sm" variant="ghost" aria-label="Supprimer" onClick={() => del.mutate(v.id)}><Trash2 /></Button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Gifts({ c, gifts }: { c: ContactView; gifts: Gift[] }) {
  const { openGift } = useDialogs();
  const given = gifts.filter((g) => g.direction === 'given');
  const received = gifts.filter((g) => g.direction === 'received');
  const list = (xs: Gift[]) => xs.length === 0 ? <p className="py-2 text-sm text-muted">Rien pour l’instant.</p> : (
    <ul className="grid gap-1.5">
      {xs.map((g) => (
        <li key={g.id}>
          <div className="mb-0.5 text-xs text-muted">{OCCASION[g.occasion]} {g.year}</div>
          <GiftChip g={g} forContact={c.id} />
          {g.note && <p className="mt-1 pl-1 text-sm text-muted"><Linkify text={g.note} /></p>}
        </li>
      ))}
    </ul>
  );
  return (
    <Section title="Cadeaux" aside={<div className="flex gap-1"><Button size="sm" onClick={() => openGift({ contactIds: [c.id] })}><Plus />Offert</Button><Button size="sm" variant="ghost" onClick={() => openGift({ contactIds: [c.id], direction: 'received' })}><Plus />Reçu</Button></div>}>
      <h3 className="mb-1.5 text-sm font-bold text-muted">Offerts par moi</h3>
      {list(given)}
      <h3 className="mb-1.5 mt-4 text-sm font-bold text-muted">Reçus de sa part</h3>
      {list(received)}
    </Section>
  );
}

export function ContactPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const refresh = useRefresh();
  const confirm = useConfirm();
  const { openVisit } = useDialogs();
  const isNew = id === 'new';
  const { data, isPending, isError } = useQuery({ queryKey: ['contact', id], queryFn: () => api<Detail>(`/api/contacts/${id}`), enabled: !isNew });

  const pickPhoto = () => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try { await api(`/api/contacts/${id}/photo`, 'POST', { dataUrl: await resize(file) }); toast.success('Photo mise à jour'); refresh(); } catch (e) { toast.error((e as Error).message); }
    };
    input.click();
  };
  const removePhoto = async () => { await api(`/api/contacts/${id}/photo`, 'DELETE'); refresh(); };
  const remove = async () => {
    if (!data || !(await confirm({ title: `Supprimer ${fullName(data.contact)} ?`, body: 'Ses visites et ses cadeaux sont supprimés aussi (un cadeau commun reste pour les autres personnes). Pour simplement l’écarter, masque la fiche.', action: 'Supprimer', danger: true }))) return;
    await api(`/api/contacts/${id}`, 'DELETE'); toast.success('Contact supprimé'); refresh(); navigate('/contacts');
  };

  const back = <Button asChild size="sm" variant="ghost" className="-ml-2 mb-2"><Link to="/contacts"><ArrowLeft />Contacts</Link></Button>;
  if (isNew) {
    return (
      <>{back}<PageHeader title="Nouveau contact" />
        <div className="max-w-2xl rounded-xl border border-line bg-surface p-4 sm:p-5"><ContactForm onSaved={(nid) => { refresh(); navigate(`/contacts/${nid}`, { replace: true }); }} /></div>
      </>
    );
  }
  if (isError) return <>{back}<Empty>Ce contact n’existe pas ou a été supprimé.</Empty></>;
  if (isPending || !data) return <Loading />;
  const c = data.contact;

  return (
    <>
      {back}
      <PageHeader title={<span className="flex items-center gap-4">
        <button type="button" onClick={pickPhoto} className="group relative rounded-full" aria-label="Changer la photo">
          <Avatar c={c} size="lg" className="size-16 sm:size-20" />
          <span className="absolute inset-0 grid place-items-center rounded-full bg-graphite/50 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"><Camera className="size-5" /></span>
        </button>
        <span className="min-w-0">{fullName(c)}{c.nickname && <span className="block text-base font-normal text-muted">« {c.nickname} »</span>}</span>
      </span>}
        actions={<>
          <Button variant="default" onClick={() => openVisit({ contactIds: [c.id] })}><Handshake />Visite</Button>
          <Button onClick={() => openVisit({ contactIds: [c.id], kind: 'news' })}><MessageCircle />Nouvelles</Button>
          <Menu>
            <MenuTrigger asChild><Button size="icon" variant="ghost" aria-label="Plus d’actions"><MoreHorizontal /></Button></MenuTrigger>
            <MenuContent>
              <MenuItem onSelect={pickPhoto}><Camera />Changer la photo</MenuItem>
              {c.photo && <MenuItem onSelect={removePhoto}><ImageOff />Retirer la photo</MenuItem>}
              <MenuItem danger onSelect={remove}><Trash2 />Supprimer le contact</MenuItem>
            </MenuContent>
          </Menu>
        </>} />
      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
        <SeenBadge c={c} />
        <span className="inline-flex items-center gap-1"><Handshake className="size-4" />{c.last_seen ? `Vu le ${fmtDate(c.last_seen)}` : 'Jamais vu'}</span>
        <span className="inline-flex items-center gap-1"><MessageCircle className="size-4" />{c.last_news ? `Nouvelles le ${fmtDate(c.last_news)}` : 'Pas de nouvelles notées'}</span>
        {c.threshold && <span className="inline-flex items-center gap-1"><CalendarCheck className="size-4" />Tous les {c.threshold} j{c.threshold_source === 'override' ? ' (perso)' : ''}</span>}
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="rounded-xl border border-line bg-surface p-4 sm:p-5">
          <ContactForm c={c} onSaved={() => refresh()} />
        </div>
        <div className="grid gap-5">
          <Gifts c={c} gifts={data.gifts} />
          <Visits visits={data.visits} />
        </div>
      </div>
    </>
  );
}
