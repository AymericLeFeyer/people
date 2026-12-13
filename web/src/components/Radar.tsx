// Scan de l'entourage (thème Vibe Design), sur le modèle du scan corporel de Health : toi au centre, chaque contact
// suivi est un point. Distance au centre = temps depuis la dernière nouvelle rapporté à son seuil (anneau pointillé
// = seuil, bord = deux fois le seuil ou plus), un secteur par groupe, un balayage qui allume les points à son passage.
// Étiquettes HUD reliées aux secteurs des groupes ; clic sur une étiquette ou un point : la fenêtre « // … ».
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { Cake, Handshake, MessageCircle, User, Users } from 'lucide-react';
import { HudPop, HudStat, ScanBackdrop, StatusDot, STATUS, useDismiss, cx, type HudTone } from 'vibe-design';
import { api } from '@/lib/api';
import { useAction } from '@/lib/queries';
import { de, fmtDate, fmtDM, fullName, inDays, plural, todayStr } from '@/lib/format';
import { Avatar } from '@/components/common';
import type { ContactView, Group } from '@shared/types.ts';

/** Durée d'un tour de balayage (s). */
const TURN = 6;
/** Rayon du radar (unités SVG) ; l'anneau du seuil est à mi-rayon. */
const R = 100;
const SEUIL = R / 2;
const M = 6;

export type Level = 'good' | 'warn' | 'bad';
export const LEVEL: Record<Level, { tone: HudTone; color: string; word: string }> = {
  good: { tone: 'good', color: 'var(--good)', word: 'À jour' },
  warn: { tone: 'warn', color: 'var(--warn)', word: 'Bientôt' },
  bad: { tone: 'bad', color: 'var(--bad)', word: 'À revoir' },
};
export const levelOf = (c: ContactView): Level => (c.overdue ? 'bad' : c.ratio > 0.75 ? 'warn' : 'good');
export const hasBirthday = (c: ContactView) => !!c.next_birthday && c.next_birthday.days <= 30;

/** Ce que le scan met en avant (depuis « En bref ») : les contacts à revoir, ou ceux qui fêtent bientôt leur anniversaire. */
export type Highlight = 'bad' | 'birthday' | null;

interface Blip { c: ContactView; angle: number; x: number; y: number; level: Level; birthday: boolean; sector: number }
interface Sector { key: number; label: string; start: number; end: number; members: ContactView[]; slot?: Slot }

/** Emplacements des étiquettes autour du radar (angle visé, côté, hauteur en %). */
type Slot = { angle: number; side: 'left' | 'right' | 'top' | 'bottom'; top: number };
const TL: Slot = { angle: 315, side: 'left', top: 6 }, TR: Slot = { angle: 45, side: 'right', top: 6 };
const BR: Slot = { angle: 135, side: 'right', top: 82 }, BL: Slot = { angle: 225, side: 'left', top: 82 };
const TOP: Slot = { angle: 0, side: 'top', top: 6 }, BOTTOM: Slot = { angle: 180, side: 'bottom', top: 82 };
/** Emplacements selon le nombre de groupes : les quatre coins d'abord (le premier groupe en haut à gauche), puis le milieu en haut et en bas. */
const CORNERS: Record<number, Slot[]> = { 1: [TL], 2: [TL, BR], 3: [TL, TR, BOTTOM], 4: [TL, TR, BR, BL] };

/**
 * Place les contacts suivis. Chaque groupe reçoit un emplacement d'étiquette (les quatre plus grands groupes vont aux coins,
 * dans l'ordre des groupes ; les autres au milieu en haut puis en bas), puis le camembert est découpé dans l'ordre
 * des emplacements autour du cercle et tourné pour que chaque secteur fasse face à son étiquette.
 * Rayon d'un point selon le retard.
 */
export function layout(contacts: ContactView[], groups: Group[]): { blips: Blip[]; sectors: Sector[] } {
  const tracked = contacts.filter((c) => c.tracked && !c.hidden);
  const byGroup = new Map<number | null, ContactView[]>();
  for (const c of tracked) byGroup.set(c.group_id, [...(byGroup.get(c.group_id) ?? []), c]);
  const ids = [...groups.map((g) => g.id as number | null), null].filter((id) => byGroup.has(id));
  const size = (id: number | null) => byGroup.get(id)!.length;
  const big = new Set([...ids].sort((a, b) => size(b) - size(a)).slice(0, 4));
  const main = ids.filter((id) => big.has(id)), rest = ids.filter((id) => !big.has(id));
  const slotOf = new Map<number | null, Slot | undefined>();
  main.forEach((id, i) => slotOf.set(id, (CORNERS[main.length] ?? [])[i]));
  rest.forEach((id, i) => slotOf.set(id, [TOP, BOTTOM][i]));
  // ordre autour du cercle : celui des emplacements (les groupes sans étiquette à la suite)
  const order = [...ids].sort((a, b) => (slotOf.get(a)?.angle ?? 999) - (slotOf.get(b)?.angle ?? 999));
  const total = tracked.length || 1;
  const width = (id: number | null) => (size(id) / total) * 360;
  // rotation : moyenne circulaire des écarts entre le milieu de chaque secteur et l'angle de son étiquette
  let acc = 0, sx = 0, sy = 0;
  for (const id of order) {
    const mid = acc + width(id) / 2, slot = slotOf.get(id);
    if (slot) { const d = ((slot.angle - mid) * Math.PI) / 180; sx += Math.cos(d) * size(id); sy += Math.sin(d) * size(id); }
    acc += width(id);
  }
  let start = sx || sy ? (Math.atan2(sy, sx) * 180) / Math.PI : 0;
  const blips: Blip[] = [];
  const sectors: Sector[] = [];
  for (const id of order) {
    const list = byGroup.get(id)!.sort((a, b) => a.id - b.id);
    const w = width(id);
    const key = id ?? -1;
    sectors.push({ key, label: id === null ? 'Sans groupe' : groups.find((g) => g.id === id)?.label ?? '', start, end: start + w, members: list, slot: slotOf.get(id) });
    list.forEach((c, i) => {
      const angle = start + ((i + 0.5) / list.length) * w;
      const r = Math.max(8, Math.min(R - 4, Math.min(c.ratio, 2) * SEUIL));
      const t = ((angle - 90) * Math.PI) / 180;
      blips.push({ c, angle: ((angle % 360) + 360) % 360, x: r * Math.cos(t), y: r * Math.sin(t), level: levelOf(c), birthday: hasBirthday(c), sector: key });
    });
    start += w;
  }
  return { blips, sectors };
}

function since(c: ContactView) {
  if (c.days_since === null) return 'jamais vu';
  if (c.days_since === 0) return 'vu aujourd’hui';
  return `vu il y a ${plural(c.days_since, 'jour')}`;
}
const toneOf = (members: ContactView[]): HudTone =>
  members.some((c) => c.overdue) ? 'bad' : members.some((c) => levelOf(c) === 'warn') ? 'warn' : 'good';

/** Fenêtre d'un contact. */
function ContactBody({ c }: { c: ContactView }) {
  const seen = useAction((kind: 'visit' | 'news') => api('/api/visits', 'POST', { contact_ids: [c.id], date: todayStr(), kind }), 'C’est noté');
  const lvl = levelOf(c);
  const late = c.days_since === null ? null : c.days_since - (c.threshold ?? 0);
  const pct = c.days_since === null ? 100 : Math.min(100, Math.round(Math.min(c.ratio, 2) * 50));
  return <>
    <div className="mb-3 flex items-center gap-3">
      <Avatar c={c} />
      <div className="min-w-0">
        <div className="truncate font-display text-base font-semibold text-text">{fullName(c)}</div>
        <div className="text-[11.5px] text-muted">{since(c)}</div>
      </div>
    </div>
    <div className="mb-3 grid grid-cols-3 gap-2">
      <HudStat label="Dernière fois" value={c.days_since === null ? '—' : c.days_since === 0 ? 'auj.' : `${c.days_since} j`} color={LEVEL[lvl].color} />
      <HudStat label="Seuil" value={`${c.threshold} j`} />
      <HudStat label="Retard" value={late !== null && late > 0 ? `${late} j` : '—'} />
    </div>
    <div className="h-1 overflow-hidden rounded-full bg-panel-2"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: LEVEL[lvl].color }} /></div>
    <div className="mt-1 flex justify-between text-[10px] text-faint"><span>0</span><span>seuil</span><span>×2</span></div>
    {c.last_seen && <p className="mt-2 text-[11.5px] text-muted">Dernière nouvelle le {fmtDate(c.last_seen)}.</p>}
    {hasBirthday(c) && (
      <p className="mt-1 flex items-center gap-1.5 text-[11.5px] text-ochre"><Cake size={13} />Anniversaire le {fmtDM(c.birth_month!, c.birth_day!)}{c.next_birthday!.turning ? ` (${c.next_birthday!.turning} ans)` : ''}, {inDays(c.next_birthday!.days).toLowerCase()}</p>
    )}
    <div className="mt-3 flex gap-2">
      <button type="button" className="btn btn-primary flex-1 justify-center" onClick={() => seen.mutate('visit')} aria-label={`Vu ${fullName(c)} aujourd'hui`}><Handshake size={14} />Vu</button>
      <button type="button" className="btn flex-1 justify-center" onClick={() => seen.mutate('news')} aria-label={`Nouvelles ${de(fullName(c))} aujourd'hui`}><MessageCircle size={14} />Nouvelles</button>
    </div>
    <Link to={`/contacts/${c.id}`} className="label mt-3 inline-block hover:text-hud" style={{ color: 'var(--hud)' }}>fiche →</Link>
  </>;
}

/** Fenêtre d'un groupe : ses membres, du plus en retard au plus à jour. */
function GroupBody({ s, onPick }: { s: Sector; onPick: (id: number) => void }) {
  const list = [...s.members].sort((a, b) => b.ratio - a.ratio);
  return <>
    <div className="mb-3 grid grid-cols-3 gap-2">
      <HudStat label="Suivis" value={s.members.length} color="var(--hud)" />
      <HudStat label="À jour" value={s.members.filter((c) => levelOf(c) === 'good').length} />
      <HudStat label="À revoir" value={s.members.filter((c) => c.overdue).length} />
    </div>
    <ul className="max-h-56 space-y-0.5 overflow-y-auto pr-1">
      {list.map((c) => {
        const late = c.days_since === null ? null : c.days_since - (c.threshold ?? 0);
        return (
          <li key={c.id}>
            <button type="button" onClick={() => onPick(c.id)} className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-[12.5px] hover:bg-panel-2">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: LEVEL[levelOf(c)].color }} />
              <span className="min-w-0 flex-1 truncate text-text">{fullName(c)}</span>
              {hasBirthday(c) && <Cake size={12} className="shrink-0 text-ochre" />}
              <span className="num shrink-0 text-[11.5px]" style={{ color: LEVEL[levelOf(c)].color }}>{late === null ? 'jamais' : late > 0 ? `+${late} j` : `${c.days_since} j`}</span>
            </button>
          </li>
        );
      })}
    </ul>
  </>;
}

export function EntourageScan({ contacts, groups, highlight, pick, onPick }: {
  contacts: ContactView[]; groups: Group[]; highlight?: Highlight;
  /** Contact ouvert depuis l'extérieur (« Signaux ») ; `n` change à chaque demande. */
  pick?: { id: number; n: number } | null; onPick?: (id: number | null) => void;
}) {
  const { blips, sectors } = useMemo(() => layout(contacts, groups), [contacts, groups]);
  const [open, setOpen] = useState<{ kind: 'contact' | 'group'; id: number } | null>(null);
  const [hover, setHover] = useState<number | null>(null); // secteur survolé
  const [hoverBlip, setHoverBlip] = useState<Blip | null>(null);
  const box = useDismiss<HTMLDivElement>(open !== null, () => setOpen(null));
  useLayoutEffect(() => { if (pick) setOpen({ kind: 'contact', id: pick.id }); }, [pick]);
  const close = () => { setOpen(null); onPick?.(null); };


  // taille du cadre → géométrie du radar et traits étiquette → secteur
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [box]);
  const mobile = size.w > 0 && size.w < 512;
  // étiquettes : chaque groupe prend l'emplacement libre le plus proche de son secteur
  const tags = useMemo(() => sectors.filter((s) => s.slot).map((s) => ({ s, slot: s.slot! })), [sectors]);
  // avec des étiquettes au milieu en haut et en bas, le radar laisse leur place
  const D = Math.min(size.w * (mobile ? 0.94 : 0.8), size.h * 0.8, tags.some((t) => t.slot.side === 'top' || t.slot.side === 'bottom') ? size.h * 0.64 - 24 : Infinity);
  const cx0 = size.w / 2, cy0 = size.h / 2 + 4;
  const rp = (D / 2) * (R / (R + M));
  const tagRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  // traits : de l'étiquette au milieu de son secteur, sur le bord du radar (le camembert est tourné pour faire face aux étiquettes)
  const [lines, setLines] = useState<Record<number, { points: string; dot: [number, number] }>>({});
  useLayoutEffect(() => {
    if (!size.w) return;
    const out: Record<number, { points: string; dot: [number, number] }> = {};
    for (const { s, slot } of tags) {
      const t = tagRefs.current[s.key];
      if (!t) continue;
      const a = (((s.start + s.end) / 2 - 90) * Math.PI) / 180;
      const dot: [number, number] = [cx0 + rp * Math.cos(a), cy0 + rp * Math.sin(a)];
      const L = t.offsetLeft, T = t.offsetTop, W = t.offsetWidth, H = t.offsetHeight;
      let x0: number, y0: number, ex: number, ey: number;
      // par le côté de l'étiquette, sauf si le trait devrait revenir en arrière ou plonger trop raide :
      // il part alors du bord haut ou bas de l'étiquette, celui qui fait face au point
      const sideways = slot.side === 'left' || slot.side === 'right';
      const sx = slot.side === 'left' ? L + W + 18 : L - 18;
      const steep = sideways && ((slot.side === 'left' ? dot[0] < sx + 8 : dot[0] > sx - 8) || Math.abs(dot[1] - (T + H / 2)) > 1.6 * Math.abs(dot[0] - sx));
      if (!sideways || steep) {
        const down = dot[1] > T + H / 2;
        x0 = ex = Math.max(L + 14, Math.min(L + W - 14, dot[0]));
        y0 = down ? T + H : T;
        ey = y0 + (down ? 14 : -14);
      } else {
        x0 = slot.side === 'left' ? L + W : L; y0 = ey = T + H / 2;
        ex = sx;
      }
      out[s.key] = { points: `${x0},${y0} ${ex},${ey} ${dot[0]},${dot[1]}`, dot };
    }
    setLines(out);
  }, [tags, size, cx0, cy0, rp]);

  const litSector = open?.kind === 'group' ? open.id : hover;
  const openContact = open?.kind === 'contact' ? blips.find((b) => b.c.id === open.id) ?? null : null;
  const openGroup = open?.kind === 'group' ? sectors.find((s) => s.key === open.id) ?? null : null;
  const dim = (b: Blip) => (highlight === 'bad' ? b.level !== 'bad' : highlight === 'birthday' ? !b.birthday : litSector !== null && b.sector !== litSector);
  const px = (v: number) => (v / (R + M)) * (D / 2);
  const groupSlot = openGroup ? tags.find((t) => t.s.key === openGroup.key)?.slot : undefined;

  // fenêtre posée du côté de l'étiquette ou du point (en bas sur téléphone)
  const popStyle = (side: 'left' | 'right', below: boolean): CSSProperties =>
    mobile ? {} : { ...(side === 'left' ? { left: 12 } : { right: 12 }), width: 320, ...(below ? { bottom: 12 } : { top: 40 }) };

  return (
    <div ref={box} className="@container relative h-[540px] select-none sm:h-[640px] lg:h-full lg:min-h-[640px]">
      <ScanBackdrop label="Scan de l'entourage" />

      {size.w > 0 && <>
        {/* traits des étiquettes jusqu'au bord de leur secteur */}
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
          {tags.map(({ s }) => {
            const on = litSector === s.key, l = lines[s.key];
            return l ? <polyline key={s.key} points={l.points} fill="none" stroke="var(--hud)" strokeWidth={on ? 1.4 : 1} strokeDasharray={on ? '4 4' : undefined}
              className={on ? 'dash' : undefined} opacity={on ? 1 : litSector !== null ? 0.18 : 0.5} /> : null;
          })}
        </svg>
        {/* balayage */}
        <div aria-hidden className="radar-sweep pointer-events-none absolute rounded-full"
          style={{ left: cx0 - rp, top: cy0 - rp, width: 2 * rp, height: 2 * rp, animationDuration: `${TURN}s` }} />
        <svg className="absolute" style={{ left: cx0 - D / 2, top: cy0 - D / 2, width: D, height: D }}
          viewBox={`${-R - M} ${-R - M} ${2 * (R + M)} ${2 * (R + M)}`} role="img"
          aria-label={`Radar de ton entourage : ${plural(blips.length, 'contact suivi', 'contacts suivis')}, ${blips.filter((b) => b.level === 'bad').length} à revoir`}>
          <defs>
            <radialGradient id="radar-bg"><stop offset="0%" stopColor="var(--hud)" stopOpacity="0.10" /><stop offset="100%" stopColor="var(--hud)" stopOpacity="0" /></radialGradient>
          </defs>
          <circle r={R} fill="url(#radar-bg)" />
          <circle r={(R + SEUIL) / 2} fill="none" stroke="var(--bad)" strokeOpacity="0.07" strokeWidth={R - SEUIL} />
          {[0.25, 0.5, 0.75, 1].map((k) => (
            <circle key={k} r={R * k} fill="none" stroke={k === 0.5 ? 'var(--hud)' : 'var(--line)'} strokeOpacity={k === 0.5 ? 0.55 : 1} strokeWidth={k === 0.5 ? 0.6 : 0.4} strokeDasharray={k === 0.5 ? '2 2' : undefined} />
          ))}
          <text x={2} y={-SEUIL - 2} fontSize="4.2" fill="var(--hud)" fillOpacity="0.8" className="font-mono uppercase tracking-widest">seuil</text>
          {sectors.map((s) => {
            const a0 = ((s.start - 90) * Math.PI) / 180, a1 = ((s.end - 90) * Math.PI) / 180;
            const lit = litSector === s.key;
            return (
              <g key={s.key}>
                {lit && sectors.length > 1 && <path d={`M0 0 L${R * Math.cos(a0)} ${R * Math.sin(a0)} A${R} ${R} 0 ${s.end - s.start > 180 ? 1 : 0} 1 ${R * Math.cos(a1)} ${R * Math.sin(a1)}Z`} fill="var(--hud)" fillOpacity="0.07" />}
                {sectors.length > 1 && <line x1={0} y1={0} x2={R * Math.cos(a0)} y2={R * Math.sin(a0)} stroke="var(--line)" strokeWidth="0.4" />}
              </g>
            );
          })}
          <circle r="2.6" fill="var(--hud)" className="radar-core" />
          <circle r="5.5" fill="none" stroke="var(--hud)" strokeOpacity="0.5" strokeWidth="0.5" />
          {blips.map((b) => {
            const col = LEVEL[b.level].color;
            const on = openContact?.c.id === b.c.id;
            return (
              <g key={b.c.id} transform={`translate(${b.x} ${b.y})`} opacity={dim(b) ? 0.2 : 1} className="cursor-pointer transition-opacity duration-300 focus:outline-none"
                role="button" tabIndex={0} aria-label={`${fullName(b.c)} : ${since(b.c)}, ${LEVEL[b.level].word.toLowerCase()}`}
                onPointerEnter={() => setHoverBlip(b)} onPointerLeave={() => setHoverBlip((h) => (h === b ? null : h))}
                onClick={() => setOpen(on ? null : { kind: 'contact', id: b.c.id })}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(on ? null : { kind: 'contact', id: b.c.id }); } }}>
                <circle r="9" fill="transparent" />
                {b.birthday && <circle r="5.6" fill="none" stroke="var(--ochre)" strokeWidth="0.8" strokeDasharray="1.6 1.2" />}
                <circle r="6" fill={col} className="radar-echo" style={{ animationDuration: `${TURN}s`, animationDelay: `${(b.angle / 360) * TURN}s` }} />
                <circle r={on ? 4 : 3} fill={b.c.days_since === null ? 'var(--bg)' : col} stroke={col} strokeWidth={b.c.days_since === null ? 1 : 0.8} style={{ filter: `drop-shadow(0 0 2px ${col})` }} />
                {on && <circle r="7.5" fill="none" stroke="var(--hud)" strokeWidth="0.7" />}
              </g>
            );
          })}
        </svg>

        {/* points d'entrée des traits, sur le bord du radar */}
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
          {tags.map(({ s }) => {
            const on = litSector === s.key, l = lines[s.key];
            return l ? (
              <g key={s.key} opacity={on ? 1 : litSector !== null ? 0.18 : 0.6}>
                <circle cx={l.dot[0]} cy={l.dot[1]} r={on ? 7 : 5} fill={STATUS[toneOf(s.members)]} className="ping" opacity={0.45} />
                <circle cx={l.dot[0]} cy={l.dot[1]} r={on ? 3.5 : 2.5} fill="var(--hud)" style={{ filter: 'drop-shadow(0 0 4px var(--hud))' }} />
              </g>
            ) : null;
          })}
        </svg>

        {/* étiquettes des groupes */}
        {tags.map(({ s, slot }) => {
          const on = litSector === s.key;
          const ok = s.members.filter((c) => levelOf(c) === 'good').length;
          const late = s.members.filter((c) => c.overdue).length;
          const bday = s.members.filter(hasBirthday).length;
          return (
            <button key={s.key} ref={(el) => { tagRefs.current[s.key] = el; }} type="button" aria-expanded={openGroup?.key === s.key}
              onMouseEnter={() => setHover(s.key)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(s.key)} onBlur={() => setHover(null)}
              onClick={() => setOpen(openGroup?.key === s.key ? null : { kind: 'group', id: s.key })}
              className={cx('hud-tag absolute z-10 transition-opacity duration-300', open && !on && 'opacity-25', 'w-[104px] rounded-md px-1.5 py-1 @lg:w-[156px] @lg:px-2.5 @lg:py-1.5', slot.side === 'left' ? 'left-1.5 text-left @lg:left-4' : slot.side === 'right' ? 'right-1.5 text-right @lg:right-4' : 'left-1/2 -translate-x-1/2 text-center')}
              style={{ top: `${slot.top}%`, ['--c' as string]: 'var(--hud)' }} data-on={on}>
              <div className={cx('flex items-center gap-1.5', slot.side === 'right' && 'flex-row-reverse', (slot.side === 'top' || slot.side === 'bottom') && 'justify-center')}>
                <Users size={12} className="shrink-0 text-hud" />
                <span className="label truncate !text-[9px] !tracking-[0.08em] !text-hud @lg:!tracking-[0.14em]">{s.label}</span>
                <span className={slot.side === 'left' ? 'ml-auto' : slot.side === 'right' ? 'mr-auto' : ''}><StatusDot tone={toneOf(s.members)} size={6} /></span>
              </div>
              <div className="num truncate text-[14px] font-semibold leading-tight @lg:text-xl">{ok}<span className="text-[0.62em] font-medium text-muted @lg:text-[0.7em]">/{s.members.length} à jour</span></div>
              <div className="hidden truncate text-[10.5px] text-muted @lg:block">{late ? `${late} à revoir` : 'personne en retard'}{bday ? ` · ${bday} anniv.` : ''}</div>
            </button>
          );
        })}

        {hoverBlip && !open && (
          <div className="pointer-events-none absolute z-20 flex -translate-x-1/2 -translate-y-[calc(100%+12px)] items-center gap-2.5 whitespace-nowrap rounded-md border border-hud/40 bg-overlay/95 py-1.5 pl-1.5 pr-3 text-xs backdrop-blur"
            style={{ left: cx0 + px(hoverBlip.x), top: cy0 + px(hoverBlip.y) }}>
            <Avatar c={hoverBlip.c} />
            <span><span className="block font-semibold text-text">{fullName(hoverBlip.c)}</span><span className="text-muted" style={{ color: LEVEL[hoverBlip.level].color }}>{since(hoverBlip.c)}</span></span>
          </div>
        )}
      </>}

      {openContact && (
        <HudPop key={`c${openContact.c.id}`} title={fullName(openContact.c)} icon={User} tone={LEVEL[openContact.level].tone} word={LEVEL[openContact.level].word} onClose={close}
          className={cx('absolute', mobile && 'inset-x-2 bottom-2 max-h-[60%] w-auto overflow-y-auto')} style={popStyle(openContact.x < 0 ? 'right' : 'left', openContact.y < 0)}>
          <ContactBody c={openContact.c} />
        </HudPop>
      )}
      {openGroup && (
        <HudPop key={`g${openGroup.key}`} title={openGroup.label} icon={Users} tone={toneOf(openGroup.members)}
          word={openGroup.members.some((c) => c.overdue) ? `${openGroup.members.filter((c) => c.overdue).length} à revoir` : undefined} onClose={close}
          className={cx('absolute', mobile && 'inset-x-2 bottom-2 max-h-[60%] w-auto overflow-y-auto')}
          style={popStyle(groupSlot?.side === 'right' ? 'right' : 'left', (groupSlot?.top ?? 0) > 50)}>
          <GroupBody s={openGroup} onPick={(id) => setOpen({ kind: 'contact', id })} />
        </HudPop>
      )}

      {/* légende */}
      <div className="pointer-events-none absolute inset-x-0 bottom-2 hidden flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[10.5px] text-muted @lg:flex">
        {(Object.keys(LEVEL) as Level[]).map((l) => (
          <span key={l} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: LEVEL[l].color }} />{LEVEL[l].word} · {blips.filter((b) => b.level === l).length}</span>
        ))}
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full border border-dashed border-ochre" />Anniversaire · 30 j</span>
      </div>
    </div>
  );
}
