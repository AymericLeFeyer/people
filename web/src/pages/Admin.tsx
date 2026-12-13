// Réglages : groupes et seuils, synchronisation Google, export/import, sauvegardes.
import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowUp, ArrowDown, Trash2, Plus, RefreshCw, Download, Upload, RotateCcw, Save, ExternalLink } from 'lucide-react';
import { api } from '@/lib/api';
import { useAction, useMeta, useRefresh } from '@/lib/queries';
import { BACKUP_ORIGIN, plural } from '@/lib/format';
import { PageHeader, Section, Empty } from '@/components/Layout';
import { useDesign, useTheme } from 'vibe-design';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { Badge } from '@/components/ui/badge';
import { CheckRow } from '@/components/ui/checkbox';
import { useConfirm } from '@/components/confirm';
import type { Group, Backup } from '@shared/types.ts';

function GroupRow({ g, first, last, onMove }: { g: Group; first: boolean; last: boolean; onMove: (d: -1 | 1) => void }) {
  const confirm = useConfirm();
  const [label, setLabel] = useState(g.label);
  const [days, setDays] = useState(g.days ? String(g.days) : '');
  useEffect(() => { setLabel(g.label); setDays(g.days ? String(g.days) : ''); }, [g]);
  const save = useAction(() => api(`/api/groups/${g.id}`, 'PUT', { label, days }), 'Groupe enregistré');
  const del = useAction(() => api(`/api/groups/${g.id}`, 'DELETE'), 'Groupe supprimé');
  const dirty = label !== g.label || days !== (g.days ? String(g.days) : '');
  return (
    <li className="grid grid-cols-[1fr_60px_auto] items-center gap-1.5 border-t border-line py-2 first:border-t-0 sm:grid-cols-[1fr_110px_auto]">
      <div>
        <Input aria-label="Nom du groupe" value={label} onChange={(e) => setLabel(e.target.value)} />
        <span className="pl-1 text-xs text-muted">{plural(g.count ?? 0, 'contact')}</span>
      </div>
      <Input aria-label={`Jours pour ${g.label}`} type="number" min={1} placeholder="Aucun" value={days} onChange={(e) => setDays(e.target.value)} className="self-start" />
      <div className="flex self-start">
        {dirty && <Button size="icon" variant="soft" aria-label="Enregistrer" onClick={() => save.mutate()}><Save /></Button>}
        <Button size="icon" variant="ghost" aria-label="Monter" disabled={first} onClick={() => onMove(-1)}><ArrowUp /></Button>
        <Button size="icon" variant="ghost" aria-label="Descendre" disabled={last} onClick={() => onMove(1)}><ArrowDown /></Button>
        <Button size="icon" variant="ghost" aria-label={`Supprimer ${g.label}`} onClick={async () => {
          if (await confirm({ title: `Supprimer le groupe « ${g.label} » ?`, body: g.count ? `${plural(g.count, 'contact')} resteront, sans groupe.` : undefined, action: 'Supprimer', danger: true })) del.mutate();
        }}><Trash2 /></Button>
      </div>
    </li>
  );
}

function Groups() {
  const { data: meta } = useMeta();
  const [label, setLabel] = useState('');
  const groups = meta?.groups ?? [];
  const add = useAction(() => api('/api/groups', 'POST', { label }), 'Groupe ajouté');
  const order = useAction((ids: number[]) => api('/api/groups/order', 'PUT', { ids }));
  const move = (i: number, d: -1 | 1) => { const ids = groups.map((g) => g.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; order.mutate(ids); };
  return (
    <Section title="Groupes et seuils de visite">
      <p className="mb-3 max-w-prose text-sm text-muted">Nombre de jours sans se voir avant qu’un contact apparaisse dans « À revoir ». Vide : pas de suivi pour ce groupe. Chaque fiche peut avoir son propre seuil.</p>
      <div className="hidden grid-cols-[1fr_110px_auto] gap-2 pb-1 text-xs text-muted sm:grid"><span>Groupe</span><span>Jours</span></div>
      <ul>{groups.map((g, i) => <GroupRow key={g.id} g={g} first={i === 0} last={i === groups.length - 1} onMove={(d) => move(i, d)} />)}</ul>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); add.mutate(undefined, { onSuccess: () => setLabel('') }); }}>
        <Input aria-label="Nouveau groupe" placeholder="Nouveau groupe, ex. Collègues" value={label} onChange={(e) => setLabel(e.target.value)} />
        <Button type="submit" disabled={!label.trim()}><Plus />Ajouter</Button>
      </form>
    </Section>
  );
}

interface GoogleStatus {
  connected: boolean; email?: string; has_credentials: boolean; client_id?: string; redirect_uri: string; last_sync?: string;
  options: Record<'importContacts' | 'pullEvents' | 'matchByName', boolean>;
  last_result?: { contacts?: { created: number; updated: number }; events?: { imported: number; removed?: number }; errors?: string[] };
}

function Google() {
  const confirm = useConfirm();
  const refresh = useRefresh();
  const [params, setParams] = useSearchParams();
  const { data: gs } = useQuery({ queryKey: ['google'], queryFn: () => api<GoogleStatus>('/api/google/status') });
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  useEffect(() => { if (gs?.client_id) setClientId(gs.client_id); }, [gs?.client_id]);
  useEffect(() => {
    const r = params.get('google');
    if (!r) return;
    if (r === 'ok') toast.success('Google est connecté'); else toast.error(`Connexion à Google impossible : ${r}`);
    setParams({}, { replace: true });
  }, [params, setParams]);
  const sync = useAction(() => api<{ errors: string[] }>('/api/google/sync', 'POST'), (r) => (r.errors.length ? 'Synchronisation terminée, avec des erreurs' : 'Synchronisation terminée'));
  const option = useAction((o: Partial<GoogleStatus['options']>) => api('/api/google/config', 'PUT', { options: o }), 'Option enregistrée');
  const saveCreds = async (e: FormEvent) => {
    e.preventDefault();
    try { await api('/api/google/config', 'PUT', { client_id: clientId, client_secret: secret || undefined }); setSecret(''); toast.success('Identifiants enregistrés'); refresh(); } catch (err) { toast.error((err as Error).message); }
  };
  if (!gs) return null;
  const r = gs.last_result;
  return (
    <Section title="Google Agenda et Contacts" aside={gs.connected ? <Badge tone="ok">Connecté{gs.email ? ` : ${gs.email}` : ''}</Badge> : <Badge>Non connecté</Badge>}>
      {gs.connected ? (
        <div className="grid gap-3">
          <p className="text-sm text-muted">Lecture seule : rien n’est créé ni modifié dans ton agenda. Synchronisation automatique toutes les 20 minutes.</p>
          <CheckRow checked={gs.options.importContacts} onChange={(v) => option.mutate({ importContacts: v })} hint="Noms, emails, téléphones, anniversaires et photos. Ce que tu as déjà saisi n’est jamais remplacé.">Importer les contacts Google</CheckRow>
          <CheckRow checked={gs.options.pullEvents} onChange={(v) => option.mutate({ pullEvents: v })} hint="Un événement passé avec un invité dont l’email est sur une fiche devient une visite.">Créer des visites depuis l’agenda</CheckRow>
          <CheckRow checked={gs.options.matchByName} onChange={(v) => option.mutate({ matchByName: v })} hint="Par exemple « Dîner avec Camille Martin ».">Reconnaître aussi le nom complet dans le titre</CheckRow>
          <div className="flex flex-wrap gap-2">
            <Button variant="default" disabled={sync.isPending} onClick={() => sync.mutate()}><RefreshCw className={sync.isPending ? 'animate-spin' : ''} />{sync.isPending ? 'Synchronisation…' : 'Synchroniser maintenant'}</Button>
            <Button variant="ghost" className="text-berry" onClick={async () => {
              if (await confirm({ title: 'Déconnecter Google ?', body: 'Les contacts et visites déjà importés sont gardés.', action: 'Déconnecter', danger: true })) { await api('/api/google/disconnect', 'POST'); refresh(); }
            }}>Déconnecter</Button>
          </div>
          {gs.last_sync && (
            <div className="rounded-lg bg-sunken px-3 py-2 text-sm">
              <b>Dernière synchronisation</b> le {new Date(gs.last_sync).toLocaleString('fr-FR')}
              {r?.contacts && <p>Contacts : {r.contacts.created} créés, {r.contacts.updated} complétés.</p>}
              {r?.events && <p>Visites importées : {r.events.imported}{r.events.removed ? `, ${r.events.removed} supprimées` : ''}.</p>}
              {r?.errors?.map((e) => <p key={e} className="text-berry">{e}</p>)}
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-4">
          <p>Pour relier ton agenda, crée ton propre accès Google (gratuit, quelques minutes) :</p>
          <ol className="grid list-decimal gap-1.5 pl-5 text-sm">
            <li>Ouvre la <a href="https://console.cloud.google.com/" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-ink underline">console Google Cloud<ExternalLink className="size-3" /></a> et crée un projet.</li>
            <li>Dans « API et services », puis « Bibliothèque », active <b>Google Calendar API</b> et <b>People API</b>.</li>
            <li>Sur l’<b>écran de consentement OAuth</b>, choisis « Externe » et ajoute ton adresse Gmail comme utilisateur test.</li>
            <li>Dans <b>Identifiants</b>, crée un <b>ID client OAuth</b> de type « Application Web » avec cette adresse de redirection :<code className="mt-1 block break-all rounded bg-sunken px-2 py-1">{gs.redirect_uri}</code></li>
            <li>Colle l’ID client et le secret ci-dessous.</li>
          </ol>
          <form onSubmit={saveCreds} className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="ID client" htmlFor="g-id"><Input id="g-id" value={clientId} onChange={(e) => setClientId(e.target.value)} required /></Field>
              <Field label="Secret client" htmlFor="g-secret"><Input id="g-secret" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={gs.has_credentials ? 'Déjà enregistré' : ''} required={!gs.has_credentials} /></Field>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit">Enregistrer</Button>
              {gs.has_credentials && <Button asChild variant="default"><a href="/auth/google/start">Se connecter à Google</a></Button>}
            </div>
          </form>
        </div>
      )}
    </Section>
  );
}

function Data() {
  const confirm = useConfirm();
  const refresh = useRefresh();
  const importFile = () => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'application/json,.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (!(await confirm({ title: 'Remplacer toutes les données ?', body: 'Les contacts, visites, groupes, Noëls et cadeaux actuels sont remplacés par ceux du fichier. Une sauvegarde est faite juste avant.', action: 'Importer', danger: true }))) return;
      try {
        const r = await api<{ contacts: number }>('/api/import', 'POST', JSON.parse(await file.text()));
        toast.success(`${plural(r.contacts, 'contact importé', 'contacts importés')}`); refresh();
      } catch (e) { toast.error(e instanceof SyntaxError ? 'Ce fichier n’est pas un export de People.' : (e as Error).message); }
    };
    input.click();
  };
  return (
    <Section title="Export et import">
      <p className="mb-3 max-w-prose text-sm text-muted">L’export (fichier JSON, photos comprises) sert à changer de machine. Les exports des versions précédentes s’importent aussi.</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild><a href="/api/export" download="people-export.json"><Download />Exporter</a></Button>
        <Button onClick={importFile}><Upload />Importer</Button>
      </div>
    </Section>
  );
}

function Backups() {
  const confirm = useConfirm();
  const { data = [] } = useQuery({ queryKey: ['backups'], queryFn: () => api<Backup[]>('/api/backups') });
  const now = useAction(() => api('/api/backups', 'POST'), 'Sauvegarde faite');
  const restore = useAction((name: string) => api(`/api/backups/${encodeURIComponent(name)}/restore`, 'POST'), 'Sauvegarde restaurée');
  const del = useAction((name: string) => api(`/api/backups/${encodeURIComponent(name)}`, 'DELETE'), 'Sauvegarde supprimée');
  const delAll = useAction(() => api('/api/backups', 'DELETE'), 'Sauvegardes supprimées');
  return (
    <Section title="Sauvegardes" aside={<div className="flex gap-2">
      <Button size="sm" onClick={() => now.mutate()} disabled={now.isPending}>Sauvegarder maintenant</Button>
      {data.length > 0 && <Button size="sm" variant="ghost" className="text-berry" onClick={async () => {
        if (await confirm({ title: 'Supprimer toutes les sauvegardes ?', body: `${plural(data.length, 'sauvegarde')} seront effacées définitivement.`, action: 'Tout supprimer', danger: true })) delAll.mutate();
      }}>Tout supprimer</Button>}
    </div>}>
      <p className="mb-3 max-w-prose text-sm text-muted">Une sauvegarde est faite chaque jour (les 7 dernières sont gardées), et avant chaque import, restauration ou mise à jour (gardées jusqu’à ce que tu les supprimes). Photos comprises.</p>
      {data.length === 0 ? <Empty>Aucune sauvegarde pour l’instant.</Empty> : (
        <ul>
          {data.map((b) => (
            <li key={b.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line py-2 first:border-t-0">
              <span className="min-w-40 flex-1">{new Date(b.created_at).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}</span>
              <Badge>{BACKUP_ORIGIN[b.origin]}</Badge>
              <span className="w-16 text-right text-sm text-muted">{(b.size / 1048576).toFixed(1).replace('.', ',')} Mo</span>
              <div className="flex">
                <Button asChild size="icon" variant="ghost" aria-label="Télécharger"><a href={`/api/backups/${encodeURIComponent(b.name)}/download`}><Download /></a></Button>
                <Button size="icon" variant="ghost" aria-label="Restaurer" onClick={async () => {
                  if (await confirm({ title: 'Restaurer cette sauvegarde ?', body: 'Toutes les données actuelles sont remplacées. L’état actuel est sauvegardé juste avant.', action: 'Restaurer' })) restore.mutate(b.name);
                }}><RotateCcw /></Button>
                <Button size="icon" variant="ghost" aria-label="Supprimer" onClick={async () => {
                  if (await confirm({ title: 'Supprimer cette sauvegarde ?', body: 'Elle sera effacée définitivement.', action: 'Supprimer', danger: true })) del.mutate(b.name);
                }}><Trash2 /></Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Choix à boutons collés, aux couleurs du thème de design en cours. */
function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap rounded-md bg-sunken p-0.5" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={cn('flex-1 whitespace-nowrap rounded px-3 py-1.5 text-sm text-muted transition', value === o.value && 'bg-surface font-bold text-ink shadow-sm')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Apparence, propre à cet appareil : thème de design (Vibe Design ou Legacy) et mode clair / sombre. */
function Appearance() {
  const { design, setDesign } = useDesign();
  const { pref, setPref } = useTheme();
  return (
    <Section title="Apparence">
      <div className="grid gap-4">
        <div className="grid gap-1.5">
          <span className="text-sm font-bold">Thème de design</span>
          <Choice label="Thème de design" value={design === 'legacy' ? 'legacy' : 'vibe'} onChange={setDesign}
            options={[{ value: 'vibe', label: 'Thème Vibe Design' }, { value: 'legacy', label: 'Thème Legacy' }]} />
          <span className="text-xs text-muted">Vibe Design est le style commun des apps ; Legacy garde l’interface d’avant la version 2.</span>
        </div>
        <div className="grid gap-1.5">
          <span className="text-sm font-bold">Clair ou sombre</span>
          <Choice label="Clair ou sombre" value={pref} onChange={setPref}
            options={[{ value: 'system', label: 'Système' }, { value: 'light', label: 'Clair' }, { value: 'dark', label: 'Sombre' }]} />
        </div>
        <span className="text-xs text-muted">Ces choix ne valent que pour cet appareil.</span>
      </div>
    </Section>
  );
}

export function Admin() {
  return (
    <>
      <PageHeader title="Admin" sub="Apparence, groupes, synchronisation Google, sauvegardes." />
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        <div className="grid gap-5"><Appearance /><Groups /><Data /></div>
        <div className="grid gap-5"><Google /><Backups /></div>
      </div>
    </>
  );
}
