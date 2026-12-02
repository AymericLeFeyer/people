// Fenêtres de saisie ouvertes depuis n'importe quelle page : visite, cadeau, Noël.
import { createContext, useContext, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Plus, Trash2, Handshake, MessageCircle, ArrowUpRight, ArrowDownLeft } from 'lucide-react';
import { api } from '@/lib/api';
import { useContacts, useRefresh } from '@/lib/queries';
import { OCCASION, STATUS, STATUS_ORDER, eur, fmtDay, todayStr, fullName } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useConfirm } from './confirm';
import { ContactPicker } from './ContactPicker';
import { Dialog, DialogContent } from './ui/dialog';
import { Button } from './ui/button';
import { Field, Input, Select, Textarea } from './ui/field';
import { Checkbox, Switch } from './ui/checkbox';
import { shareDues, costForMe } from '@shared/money.ts';
import type { Christmas, Gift, GiftStatus, Occasion, Visit } from '@shared/types.ts';

// ---------- contexte ----------
interface GiftOpts { gift?: Gift; contactIds?: number[]; occasion?: Occasion; year?: number; christmasId?: number; direction?: 'given' | 'received' }
interface VisitOpts { visit?: Visit; contactIds?: number[]; kind?: 'visit' | 'news' }
interface ChristmasOpts { christmas?: Christmas; year?: number; guestIds?: number[] }
interface Dialogs { openGift: (o?: GiftOpts) => void; openVisit: (o?: VisitOpts) => void; openChristmas: (o?: ChristmasOpts) => void }

const Ctx = createContext<Dialogs>({ openGift: () => {}, openVisit: () => {}, openChristmas: () => {} });
export const useDialogs = () => useContext(Ctx);

type Open = { kind: 'gift'; o: GiftOpts } | { kind: 'visit'; o: VisitOpts } | { kind: 'christmas'; o: ChristmasOpts } | null;

export function DialogsProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Open>(null);
  const [n, setN] = useState(0); // remet le formulaire à zéro à chaque ouverture
  const value = useMemo<Dialogs>(() => ({
    openGift: (o = {}) => { setN((x) => x + 1); setOpen({ kind: 'gift', o }); },
    openVisit: (o = {}) => { setN((x) => x + 1); setOpen({ kind: 'visit', o }); },
    openChristmas: (o = {}) => { setN((x) => x + 1); setOpen({ kind: 'christmas', o }); },
  }), []);
  const close = () => setOpen(null);
  return (
    <Ctx.Provider value={value}>
      {children}
      <Dialog open={!!open} onOpenChange={(o) => { if (!o) close(); }}>
        {open?.kind === 'gift' && <GiftForm key={n} {...open.o} onDone={close} />}
        {open?.kind === 'visit' && <VisitForm key={n} {...open.o} onDone={close} />}
        {open?.kind === 'christmas' && <ChristmasForm key={n} {...open.o} onDone={close} />}
      </Dialog>
    </Ctx.Provider>
  );
}

function Choice<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="flex rounded-lg bg-sunken p-1" role="radiogroup">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={cn('flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted [&_svg]:size-4', value === o.value && 'bg-surface font-bold text-graphite shadow-sm')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function useSubmit(fn: () => Promise<unknown>, done: () => void, success: string) {
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try { await fn(); toast.success(success); refresh(); done(); } catch (err) { toast.error((err as Error).message); } finally { setBusy(false); }
  };
  return { submit, busy };
}

// ---------- visite / prise de nouvelles ----------
function VisitForm({ visit, contactIds = [], kind = 'visit', onDone }: VisitOpts & { onDone: () => void }) {
  const [k, setK] = useState<'visit' | 'news'>(visit?.kind ?? kind);
  const [date, setDate] = useState(visit?.date ?? todayStr());
  const [ids, setIds] = useState(contactIds);
  const [note, setNote] = useState(visit?.note ?? '');
  const { submit, busy } = useSubmit(async () => {
    if (visit) await api(`/api/visits/${visit.id}`, 'PUT', { kind: k, date, note });
    else await api('/api/visits', 'POST', { kind: k, date, note, contact_ids: ids });
  }, onDone, k === 'news' ? 'Nouvelles enregistrées' : 'Visite enregistrée');
  return (
    <DialogContent title={visit ? 'Modifier' : k === 'news' ? 'Prise de nouvelles' : 'Nouvelle visite'}>
      <form onSubmit={submit} className="grid gap-4">
        <Choice value={k} onChange={setK} options={[{ value: 'visit', label: <><Handshake />On s'est vus</> }, { value: 'news', label: <><MessageCircle />Nouvelles</> }]} />
        {!visit && <Field label="Avec qui ?" hint="Plusieurs personnes : une seule sortie, comptée pour chacune." htmlFor="v-who"><ContactPicker id="v-who" value={ids} onChange={setIds} /></Field>}
        <Field label="Date" htmlFor="v-date"><Input id="v-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required max="2200-12-31" /></Field>
        <Field label="Note" htmlFor="v-note"><Input id="v-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Lieu, sujet…" /></Field>
        <div className="flex justify-end"><Button type="submit" variant="default" disabled={busy || (!visit && !ids.length)}>Enregistrer</Button></div>
      </form>
    </DialogContent>
  );
}

// ---------- cadeau ----------
interface ShareRow { key: number; is_me: boolean; contact_id: number | null; name: string; amount: string; is_payer: boolean; paid_back: boolean }
let shareKey = 0;
const newShare = (p: Partial<ShareRow> = {}): ShareRow => ({ key: ++shareKey, is_me: false, contact_id: null, name: '', amount: '', is_payer: false, paid_back: false, ...p });
const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')));

function GiftForm({ gift, contactIds = [], occasion, year, christmasId, direction, onDone }: GiftOpts & { onDone: () => void }) {
  const confirm = useConfirm();
  const { data: contacts = [] } = useContacts();
  const [dir, setDir] = useState<'given' | 'received'>(gift?.direction ?? direction ?? 'given');
  const [people, setPeople] = useState<number[]>(gift?.contact_ids ?? contactIds);
  const [occ, setOcc] = useState<Occasion>(gift?.occasion ?? occasion ?? 'other');
  const [yr, setYr] = useState(String(gift?.year ?? year ?? new Date().getFullYear()));
  const [status, setStatus] = useState<GiftStatus>(gift?.status ?? (occasion ? 'idea' : 'given'));
  const [desc, setDesc] = useState(gift?.description ?? '');
  const [price, setPrice] = useState(gift?.price != null ? String(gift.price) : '');
  const [note, setNote] = useState(gift?.note ?? '');
  const [orderedAt, setOrderedAt] = useState(gift?.ordered_at ?? '');
  const [receivedAt, setReceivedAt] = useState(gift?.received_at ?? '');
  const [xmas, setXmas] = useState<string>(String(gift?.christmas_id ?? christmasId ?? ''));
  const [newDate, setNewDate] = useState(`${yr}-12-25`);
  const [newLabel, setNewLabel] = useState('');
  const [grouped, setGrouped] = useState(!!gift?.is_group);
  const [shares, setShares] = useState<ShareRow[]>(() => gift?.shares.length
    ? gift.shares.map((s) => newShare({ is_me: !!s.is_me, contact_id: s.contact_id, name: s.name ?? '', amount: s.amount != null ? String(s.amount) : '', is_payer: !!s.is_payer, paid_back: !!s.paid_back }))
    : [newShare({ is_me: true }), newShare()]);

  const given = dir === 'given';
  const isXmas = given && occ === 'christmas';
  const yearNum = Number(yr);
  const { data: noels = [] } = useQuery({ queryKey: ['christmases', yearNum], queryFn: () => api<Christmas[]>(`/api/christmases?year=${yearNum}`), enabled: isXmas && yearNum > 1900 });
  const chosen = noels.find((x) => String(x.id) === xmas);
  const missing = chosen ? people.filter((p) => !chosen.guest_ids.includes(p)) : [];
  const nameOf = (id: number) => fullName(contacts.find((c) => c.id === id) ?? { name: '?' });

  // aperçu du partage : parts fixées, le reste à parts égales
  const priceNum = num(price);
  const dues = grouped ? shareDues(priceNum, shares.map((s) => ({ amount: num(s.amount) }))) : [];
  const each = dues.find((_, i) => num(shares[i].amount) == null) ?? null;
  const myCost = costForMe({ direction: given ? 'given' : 'received', price: priceNum }, shares.map((s, i) => ({ is_me: s.is_me, due: dues[i] ?? null })).filter(() => grouped));
  const setShare = (key: number, p: Partial<ShareRow>) => setShares((xs) => xs.map((s) => (s.key === key ? { ...s, ...p } : p.is_payer ? { ...s, is_payer: false } : s)));

  const { submit, busy } = useSubmit(async () => {
    let christmas_id: number | null = null;
    if (isXmas && xmas === 'new') {
      christmas_id = (await api<Christmas>('/api/christmases', 'POST', { year: yearNum, date: newDate, label: newLabel, guest_ids: people })).id;
    } else if (isXmas && chosen) {
      if (missing.length) await api(`/api/christmases/${chosen.id}/guests`, 'POST', { contact_ids: missing });
      christmas_id = chosen.id;
    }
    const body = {
      direction: dir, occasion: occ, year: yearNum, status: given ? status : 'given', description: desc, price, note,
      contact_ids: people, christmas_id,
      ordered_at: given ? orderedAt || null : null, received_at: given ? receivedAt || null : null,
      shares: given && grouped ? shares.filter((s) => s.is_me || s.contact_id || s.name.trim()).map((s) => ({
        is_me: s.is_me, contact_id: s.is_me ? null : s.contact_id, name: s.is_me || s.contact_id ? null : s.name, amount: num(s.amount), is_payer: s.is_payer, paid_back: s.paid_back,
      })) : [],
    };
    if (gift) await api(`/api/gifts/${gift.id}`, 'PUT', body); else await api('/api/gifts', 'POST', body);
  }, onDone, 'Cadeau enregistré');

  const remove = async () => {
    if (!gift || !(await confirm({ title: 'Supprimer ce cadeau ?', body: `« ${gift.description} » sera supprimé pour toutes les personnes concernées.`, action: 'Supprimer', danger: true }))) return;
    try { await api(`/api/gifts/${gift.id}`, 'DELETE'); toast.success('Cadeau supprimé'); onDone(); } catch (e) { toast.error((e as Error).message); }
  };

  const rank = STATUS_ORDER.indexOf(status);
  return (
    <DialogContent title={gift ? 'Modifier le cadeau' : 'Nouveau cadeau'} wide>
      <form onSubmit={submit} className="grid gap-4" data-refresh-on-close>
        <Choice value={dir} onChange={setDir} options={[{ value: 'given', label: <><ArrowUpRight />Je l'offre</> }, { value: 'received', label: <><ArrowDownLeft />Je l'ai reçu</> }]} />
        <Field label={given ? 'Pour qui ?' : 'De qui ?'} hint={given ? 'Un cadeau commun peut être pour plusieurs personnes.' : undefined} htmlFor="g-who">
          <ContactPicker id="g-who" value={people} onChange={setPeople} suggested={chosen?.guest_ids} />
        </Field>
        <Field label="Cadeau" htmlFor="g-desc"><Input id="g-desc" value={desc} onChange={(e) => setDesc(e.target.value)} required placeholder="Ex. Moulin à café manuel" /></Field>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field label="Occasion" htmlFor="g-occ"><Select id="g-occ" value={occ} onChange={(e) => setOcc(e.target.value as Occasion)}>{Object.entries(OCCASION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Année" htmlFor="g-year"><Input id="g-year" type="number" min={1900} max={2200} value={yr} onChange={(e) => setYr(e.target.value)} required /></Field>
          {given && <Field label="Statut" htmlFor="g-status" className="col-span-2 sm:col-span-1"><Select id="g-status" value={status} onChange={(e) => setStatus(e.target.value as GiftStatus)}>{STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS[s]}</option>)}</Select></Field>}
        </div>

        {isXmas && (
          <Field label="Pour quel Noël ?" htmlFor="g-xmas" hint={missing.length ? `${missing.map(nameOf).join(', ')} ${missing.length > 1 ? 'seront ajoutés' : 'sera ajouté·e'} aux invités de ce Noël.` : undefined}>
            <Select id="g-xmas" value={xmas} onChange={(e) => setXmas(e.target.value)}>
              <option value="">Pas encore décidé</option>
              {noels.map((x) => <option key={x.id} value={x.id}>{fmtDay(x.date)}{x.label ? ` · ${x.label}` : ''}</option>)}
              <option value="new">Nouveau Noël…</option>
            </Select>
            {xmas === 'new' && (
              <div className="grid grid-cols-2 gap-2">
                <Input type="date" aria-label="Date du nouveau Noël" value={newDate} onChange={(e) => setNewDate(e.target.value)} required />
                <Input aria-label="Lieu ou précision" placeholder="Chez qui ? (facultatif)" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} />
              </div>
            )}
          </Field>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field label="Prix total (€)" htmlFor="g-price"><Input id="g-price" inputMode="decimal" type="number" step="0.01" min={0} value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
          {given && rank >= 1 && <Field label="Commandé le" htmlFor="g-oat"><Input id="g-oat" type="date" value={orderedAt} onChange={(e) => setOrderedAt(e.target.value)} /></Field>}
          {given && rank >= 2 && <Field label="Reçu le" htmlFor="g-rat"><Input id="g-rat" type="date" value={receivedAt} onChange={(e) => setReceivedAt(e.target.value)} /></Field>}
        </div>

        {given && (
          <div className="rounded-lg border border-line">
            <label className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2.5">
              <span><b>Cadeau groupé</b><span className="block text-xs text-muted">Plusieurs personnes se partagent le prix.</span></span>
              <Switch aria-label="Cadeau groupé" checked={grouped} onCheckedChange={setGrouped} />
            </label>
            {grouped && (
              <div className="grid gap-2 border-t border-line p-3">
                <div className="hidden grid-cols-[1fr_96px_64px] gap-2 text-xs text-muted sm:grid"><span>Qui</span><span>Part (€)</span><span className="text-center">A payé</span></div>
                {shares.map((s) => (
                  <div key={s.key} className="grid grid-cols-[1fr_88px_auto] items-center gap-2 sm:grid-cols-[1fr_96px_64px]">
                    {s.is_me ? <span className="px-1 font-bold">Moi</span> : (
                      <div className="flex flex-col gap-1 sm:flex-row">
                        <Select aria-label="Personne" value={s.contact_id ?? ''} onChange={(e) => setShare(s.key, { contact_id: e.target.value ? Number(e.target.value) : null })} className={cn(s.contact_id ? 'flex-1' : 'sm:w-28 sm:shrink-0')}>
                          <option value="">Nom libre</option>
                          {contacts.filter((c) => !c.hidden || c.id === s.contact_id).map((c) => <option key={c.id} value={c.id}>{fullName(c)}</option>)}
                        </Select>
                        {!s.contact_id && <Input aria-label="Nom" placeholder="Nom" value={s.name} onChange={(e) => setShare(s.key, { name: e.target.value })} />}
                      </div>
                    )}
                    <Input aria-label="Part" inputMode="decimal" type="number" step="0.01" min={0} placeholder={each != null ? each.toFixed(2).replace('.', ',') : 'égale'} value={s.amount} onChange={(e) => setShare(s.key, { amount: e.target.value })} />
                    <div className="flex items-center justify-center gap-1">
                      <input type="radio" name="payer" aria-label="A payé" checked={s.is_payer} onChange={() => setShare(s.key, { is_payer: true })} className="size-4 accent-[var(--ink)]" />
                      {!s.is_me && <button type="button" aria-label="Retirer" className="rounded p-1 text-muted hover:text-berry" onClick={() => setShares((xs) => xs.filter((x) => x.key !== s.key))}><Trash2 className="size-4" /></button>}
                    </div>
                    {s.is_payer === false && shares.some((x) => x.is_payer) && (s.is_me || shares.find((x) => x.is_payer)?.is_me) && (
                      <label className="col-span-3 -mt-1 flex items-center gap-2 pl-1 text-xs text-muted">
                        <Checkbox checked={s.paid_back} onCheckedChange={(v) => setShare(s.key, { paid_back: v === true })} className="size-4" />
                        {s.is_me ? 'J’ai remboursé ma part' : 'M’a remboursé sa part'}
                      </label>
                    )}
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setShares((xs) => [...xs, newShare()])}><Plus />Ajouter une personne</Button>
                  {shares.some((x) => x.is_payer) && <button type="button" className="text-xs text-muted underline" onClick={() => setShares((xs) => xs.map((x) => ({ ...x, is_payer: false })))}>Payeur inconnu</button>}
                </div>
              </div>
            )}
          </div>
        )}
        {given && priceNum != null && (
          <p className="text-sm text-muted">Coût pour moi : <b className="text-graphite">{eur(myCost) || '—'}</b>{grouped && <> sur {eur(priceNum)}</>}</p>
        )}

        <Field label="Notes" hint="Taille, couleur, lien vers la boutique… Les adresses web deviennent des liens." htmlFor="g-note">
          <Textarea id="g-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
        </Field>
        <div className="flex items-center justify-between gap-2">
          {gift ? <Button variant="ghost" className="text-berry" onClick={remove}><Trash2 />Supprimer</Button> : <span />}
          <Button type="submit" variant="default" disabled={busy || !people.length}>Enregistrer</Button>
        </div>
      </form>
    </DialogContent>
  );
}

// ---------- Noël ----------
function ChristmasForm({ christmas, year, guestIds = [], onDone }: ChristmasOpts & { onDone: () => void }) {
  const confirm = useConfirm();
  const y = christmas?.year ?? year ?? new Date().getFullYear();
  const [date, setDate] = useState(christmas?.date ?? `${y}-12-25`);
  const [label, setLabel] = useState(christmas?.label ?? '');
  const [guests, setGuests] = useState(christmas?.guest_ids ?? guestIds);
  const { submit, busy } = useSubmit(async () => {
    if (!christmas) { await api('/api/christmases', 'POST', { year: y, date, label, guest_ids: guests }); return; }
    await api(`/api/christmases/${christmas.id}`, 'PUT', { date, label });
    const added = guests.filter((g) => !christmas.guest_ids.includes(g));
    if (added.length) await api(`/api/christmases/${christmas.id}/guests`, 'POST', { contact_ids: added });
    for (const g of christmas.guest_ids.filter((g) => !guests.includes(g))) await api(`/api/christmases/${christmas.id}/guests/${g}`, 'DELETE');
  }, onDone, 'Noël enregistré');
  const remove = async () => {
    if (!christmas || !(await confirm({ title: 'Supprimer ce Noël ?', body: 'Les cadeaux prévus pour ce Noël sont gardés, sans Noël choisi.', action: 'Supprimer', danger: true }))) return;
    try { await api(`/api/christmases/${christmas.id}`, 'DELETE'); toast.success('Noël supprimé'); onDone(); } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <DialogContent title={christmas ? 'Modifier le Noël' : `Nouveau Noël ${y}`} description="Une date, un lieu, et les personnes qui y seront.">
      <form onSubmit={submit} className="grid gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date" htmlFor="x-date"><Input id="x-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
          <Field label="Lieu ou précision" htmlFor="x-label"><Input id="x-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Chez les parents" /></Field>
        </div>
        <Field label="Invités" hint={christmas ? 'Retirer quelqu’un détache ses cadeaux de ce Noël.' : undefined} htmlFor="x-guests"><ContactPicker id="x-guests" value={guests} onChange={setGuests} /></Field>
        <div className="flex items-center justify-between gap-2">
          {christmas ? <Button variant="ghost" className="text-berry" onClick={remove}><Trash2 />Supprimer</Button> : <span />}
          <Button type="submit" variant="default" disabled={busy}>Enregistrer</Button>
        </div>
      </form>
    </DialogContent>
  );
}
