// Scan de l'entourage (thème Vibe Design) : toi au centre, chaque contact suivi est un point.
// Distance au centre = temps depuis la dernière nouvelle rapporté à son seuil (anneau « seuil » = à revoir),
// un secteur par groupe, un balayage qui fait s'allumer les points. Survol : le nom ; clic : la fiche HUD.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Cake, Handshake, MessageCircle, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useAction } from '@/lib/queries';
import { de, fmtDate, fmtDM, fullName, inDays, plural, todayStr } from '@/lib/format';
import { Avatar } from '@/components/common';
import { cn } from '@/lib/utils';
import type { ContactView, Group } from '@shared/types.ts';

/** Durée d'un tour de balayage (s). */
const TURN = 6;
/** Rayon du radar (unités SVG) ; l'anneau du seuil est à mi-rayon. */
const R = 100;
const SEUIL = R / 2;
/** Marge autour du radar, pour les noms des groupes. */
const M = 28;

export type Level = 'good' | 'warn' | 'bad';
export const LEVEL: Record<Level, { color: string; word: string }> = {
  good: { color: 'var(--good)', word: 'À jour' },
  warn: { color: 'var(--warn)', word: 'Bientôt' },
  bad: { color: 'var(--bad)', word: 'À revoir' },
};
export const levelOf = (c: ContactView): Level => (c.overdue ? 'bad' : c.ratio > 0.75 ? 'warn' : 'good');

interface Blip { c: ContactView; angle: number; r: number; x: number; y: number; level: Level; birthday: boolean }
interface Sector { label: string; start: number; end: number }

/** Place les contacts suivis : un secteur par groupe (à la taille du groupe), rayon selon le retard. */
export function layout(contacts: ContactView[], groups: Group[]): { blips: Blip[]; sectors: Sector[] } {
  const tracked = contacts.filter((c) => c.tracked && !c.hidden);
  const byGroup = new Map<number | null, ContactView[]>();
  for (const c of tracked) byGroup.set(c.group_id, [...(byGroup.get(c.group_id) ?? []), c]);
  const order = [...groups.map((g) => g.id as number | null), null].filter((id) => byGroup.has(id));
  const total = tracked.length || 1;
  const blips: Blip[] = [];
  const sectors: Sector[] = [];
  let start = 0;
  for (const id of order) {
    const list = byGroup.get(id)!.sort((a, b) => a.id - b.id);
    const width = (list.length / total) * 360;
    sectors.push({ label: id === null ? 'Sans groupe' : groups.find((g) => g.id === id)?.label ?? '', start, end: start + width });
    list.forEach((c, i) => {
      const angle = start + ((i + 0.5) / list.length) * width;
      // jamais vu : au bord ; sinon 0 → centre, seuil → mi-rayon, deux fois le seuil ou plus → bord
      const r = Math.max(8, Math.min(R - 4, Math.min(c.ratio, 2) * SEUIL));
      const t = ((angle - 90) * Math.PI) / 180;
      blips.push({ c, angle, r, x: r * Math.cos(t), y: r * Math.sin(t), level: levelOf(c), birthday: !!c.next_birthday && c.next_birthday.days <= 30 });
    });
    start += width;
  }
  return { blips, sectors };
}

function since(c: ContactView) {
  if (c.days_since === null) return 'Jamais vu';
  if (c.days_since === 0) return 'Vu aujourd’hui';
  return `Vu il y a ${plural(c.days_since, 'jour')}`;
}

/** Fiche HUD d'un contact touché sur le radar. */
function Card({ c, onClose }: { c: ContactView; onClose: () => void }) {
  const seen = useAction((kind: 'visit' | 'news') => api('/api/visits', 'POST', { contact_ids: [c.id], date: todayStr(), kind }), 'C’est noté');
  const lvl = levelOf(c);
  const late = c.days_since === null ? null : c.days_since - (c.threshold ?? 0);
  const pct = c.days_since === null ? 100 : Math.min(100, Math.round(Math.min(c.ratio, 2) * 50));
  return (
    <div className="hud-pop w-[min(320px,calc(100vw-2rem))] p-3.5" role="dialog" aria-label={fullName(c)}>
      <div className="flex items-center gap-3">
        <Avatar c={c} />
        <div className="min-w-0 flex-1">
          <Link to={`/contacts/${c.id}`} className="block truncate font-display font-semibold text-text hover:text-hud">{fullName(c)}</Link>
          <div className="flex items-center gap-1.5 text-[11px]" style={{ color: LEVEL[lvl].color }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: LEVEL[lvl].color, boxShadow: `0 0 6px ${LEVEL[lvl].color}` }} />
            {LEVEL[lvl].word}
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Fermer" className="self-start text-muted hover:text-text"><X size={16} /></button>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Cell label="Dernière fois" value={c.days_since === null ? '—' : c.days_since === 0 ? 'auj.' : `${c.days_since} j`} />
        <Cell label="Seuil" value={`${c.threshold} j`} />
        <Cell label="Retard" value={late !== null && late > 0 ? `${late} j` : '—'} color={late !== null && late > 0 ? LEVEL.bad.color : undefined} />
      </div>
      <div className="mt-3">
        <div className="h-1 overflow-hidden rounded-full bg-panel-2"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: LEVEL[lvl].color }} /></div>
        <div className="mt-1 flex justify-between text-[10px] text-faint"><span>{since(c)}</span><span>seuil</span><span>×2</span></div>
      </div>
      {c.last_seen && <p className="mt-2 text-[11.5px] text-muted">Dernière nouvelle le {fmtDate(c.last_seen)}</p>}
      {c.next_birthday && c.next_birthday.days <= 30 && (
        <p className="mt-1 flex items-center gap-1.5 text-[11.5px] text-ochre"><Cake size={13} />{fmtDM(c.birth_month!, c.birth_day!)}{c.next_birthday.turning ? `, ${c.next_birthday.turning} ans` : ''} · {inDays(c.next_birthday.days).toLowerCase()}</p>
      )}
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn btn-primary flex-1" onClick={() => seen.mutate('visit')} aria-label={`Vu ${fullName(c)} aujourd'hui`}><Handshake size={14} />Vu</button>
        <button type="button" className="btn flex-1" onClick={() => seen.mutate('news')} aria-label={`Nouvelles ${de(fullName(c))} aujourd'hui`}><MessageCircle size={14} />Nouvelles</button>
      </div>
    </div>
  );
}

function Cell({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="rounded-md border border-line bg-panel-2/60 px-2 py-1.5">
      <div className="label !text-[8.5px]">{label}</div>
      <div className="num text-[15px]" style={color ? { color } : undefined}>{value}</div>
    </div>
  );
}

export function Radar({ contacts, groups, focus, onFocus }: {
  contacts: ContactView[]; groups: Group[]; focus: number | null; onFocus: (id: number | null) => void;
}) {
  const { blips, sectors } = useMemo(() => layout(contacts, groups), [contacts, groups]);
  const [hover, setHover] = useState<Blip | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const picked = blips.find((b) => b.c.id === focus) ?? null;
  const off = contacts.filter((c) => !c.tracked && !c.hidden).length;

  // Échap ou clic hors de la fiche : on la ferme
  useEffect(() => {
    if (!picked) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onFocus(null); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [picked, onFocus]);

  const pct = (v: number) => `${50 + (v / (R + M)) * 50}%`;
  return (
    <div>
      <div ref={box} className="relative mx-auto aspect-square w-full max-w-[560px] select-none" onClick={(e) => { if (e.target === e.currentTarget) onFocus(null); }}>
        {/* balayage */}
        <div aria-hidden className="radar-sweep pointer-events-none absolute rounded-full" style={{ inset: `${(M / (R + M)) * 50}%`, animationDuration: `${TURN}s` }} />
        <svg viewBox={`${-R - M} ${-R - M} ${2 * (R + M)} ${2 * (R + M)}`} className="absolute inset-0 h-full w-full" role="img"
          aria-label={`Radar de ton entourage : ${plural(blips.length, 'contact suivi', 'contacts suivis')}, ${blips.filter((b) => b.level === 'bad').length} à revoir`}
          onClick={(e) => { if ((e.target as Element).tagName === 'svg') onFocus(null); }}>
          <defs>
            <radialGradient id="radar-bg"><stop offset="0%" stopColor="var(--hud)" stopOpacity="0.10" /><stop offset="100%" stopColor="var(--hud)" stopOpacity="0" /></radialGradient>
          </defs>
          <circle r={R} fill="url(#radar-bg)" />
          {/* zone « à revoir » au-delà du seuil */}
          <circle r={(R + SEUIL) / 2} fill="none" stroke="var(--bad)" strokeOpacity="0.07" strokeWidth={R - SEUIL} />
          {[0.25, 0.5, 0.75, 1].map((k) => (
            <circle key={k} r={R * k} fill="none" stroke={k === 0.5 ? 'var(--hud)' : 'var(--line)'} strokeOpacity={k === 0.5 ? 0.55 : 1} strokeWidth={k === 0.5 ? 0.6 : 0.4} strokeDasharray={k === 0.5 ? '2 2' : undefined} />
          ))}
          <text x={2} y={-SEUIL - 2} fontSize="4.2" fill="var(--hud)" fillOpacity="0.8" className="font-mono uppercase tracking-widest">seuil</text>
          <text x={2} y={-R + 5} fontSize="4.2" fill="var(--bad)" fillOpacity="0.8" className="font-mono uppercase tracking-widest">×2</text>
          {/* secteurs des groupes */}
          {sectors.length > 1 && sectors.map((s) => {
            const t = ((s.start - 90) * Math.PI) / 180;
            return <line key={`l${s.start}`} x1={0} y1={0} x2={R * Math.cos(t)} y2={R * Math.sin(t)} stroke="var(--line)" strokeWidth="0.4" />;
          })}
          {sectors.map((s) => {
            const mid = (s.start + s.end) / 2;
            const t = ((mid - 90) * Math.PI) / 180;
            const x = (R + 8) * Math.cos(t), y = (R + 8) * Math.sin(t);
            return (
              <text key={`t${s.start}`} x={x} y={y} fontSize="4.6" textAnchor={Math.abs(x) < 12 ? 'middle' : x > 0 ? 'start' : 'end'} dominantBaseline="middle"
                fill="var(--muted)" className="font-mono uppercase tracking-wider">{s.label}</text>
            );
          })}
          {/* toi */}
          <circle r="2.6" fill="var(--hud)" className="radar-core" />
          <circle r="5.5" fill="none" stroke="var(--hud)" strokeOpacity="0.5" strokeWidth="0.5" />
          {/* contacts */}
          {blips.map((b) => {
            const col = LEVEL[b.level].color;
            const on = focus === b.c.id;
            return (
              <g key={b.c.id} transform={`translate(${b.x} ${b.y})`} className="cursor-pointer" role="button" tabIndex={0}
                aria-label={`${fullName(b.c)} : ${since(b.c).toLowerCase()}, ${LEVEL[b.level].word.toLowerCase()}`}
                onPointerEnter={() => setHover(b)} onPointerLeave={() => setHover((h) => (h === b ? null : h))}
                onClick={(e) => { e.stopPropagation(); onFocus(on ? null : b.c.id); }}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onFocus(on ? null : b.c.id); } }}>
                <circle r="9" fill="transparent" />
                {b.birthday && <circle r="5.6" fill="none" stroke="var(--ochre)" strokeWidth="0.8" strokeDasharray="1.6 1.2" />}
                <circle r="6" fill={col} className="radar-echo" style={{ animationDuration: `${TURN}s`, animationDelay: `${(b.angle / 360) * TURN}s` }} />
                <circle r={on ? 4 : 3} fill={b.c.days_since === null ? 'var(--bg)' : col} stroke={col} strokeWidth={b.c.days_since === null ? 1 : 0.8}
                  style={{ filter: `drop-shadow(0 0 2px ${col})` }} />
                {on && <circle r="7.5" fill="none" stroke="var(--hud)" strokeWidth="0.7" />}
              </g>
            );
          })}
        </svg>
        {hover && !picked && (
          <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-[calc(100%+12px)] whitespace-nowrap rounded-md border border-hud/40 bg-overlay/95 px-2.5 py-1 text-xs backdrop-blur"
            style={{ left: pct(hover.x), top: pct(hover.y) }}>
            <span className="font-semibold text-text">{fullName(hover.c)}</span><span className="text-muted"> · {since(hover.c).toLowerCase()}</span>
          </div>
        )}
        {picked && (
          <div className={cn('absolute z-20 -translate-x-1/2', picked.y < 0 ? 'translate-y-4' : '-translate-y-[calc(100%+16px)]')}
            style={{ left: `clamp(10.5rem, ${pct(picked.x)}, calc(100% - 10.5rem))`, top: pct(picked.y) }}>
            <Card c={picked.c} onClose={() => onFocus(null)} />
          </div>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-muted">
        {(Object.keys(LEVEL) as Level[]).map((l) => (
          <span key={l} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: LEVEL[l].color }} />{LEVEL[l].word} · {blips.filter((b) => b.level === l).length}</span>
        ))}
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full border border-dashed border-ochre" />Anniversaire sous 30 j</span>
        {off > 0 && <span className="text-faint">{plural(off, 'contact', 'contacts')} sans suivi hors radar</span>}
      </div>
    </div>
  );
}
