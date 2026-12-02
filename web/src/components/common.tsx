// Petits éléments communs : avatar, texte avec liens, état d'un contact.
import { useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { ago } from '@/lib/format';
import { Badge } from './ui/badge';
import type { ContactView } from '@shared/types.ts';

const initials = (c: { first_name?: string | null; last_name?: string | null; name?: string }) => {
  const [a = '?', b = ''] = c.first_name != null ? [c.first_name, c.last_name ?? ''] : (c.name ?? '?').split(' ');
  return ((a[0] ?? '?') + (b[0] ?? '')).toUpperCase();
};

export function Avatar({ c, size = 'md', className }: { c: { id: number; photo?: string | null; first_name?: string | null; last_name?: string | null; name?: string }; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const [broken, setBroken] = useState(false);
  const dim = size === 'sm' ? 'size-7 text-[11px]' : size === 'lg' ? 'size-20 text-2xl' : 'size-10 text-sm';
  if (c.photo && !broken) return <img src={c.photo} alt="" onError={() => setBroken(true)} className={cn('shrink-0 rounded-full object-cover', dim, className)} />;
  return (
    <div aria-hidden className={cn('grid shrink-0 place-items-center rounded-full font-bold text-white', dim, className)} style={{ background: `hsl(${(c.id * 67) % 360} 38% 46%)` }}>
      {initials(c)}
    </div>
  );
}

/** Texte sur plusieurs lignes, adresses web cliquables. */
export function Linkify({ text, className }: { text?: string | null; className?: string }) {
  if (!text) return null;
  const parts = text.split(/(https?:\/\/[^\s<>"]+)/g);
  return (
    <span className={cn('whitespace-pre-wrap break-words', className)}>
      {parts.map((p, i) => (i % 2
        ? <a key={i} href={p} target="_blank" rel="noopener noreferrer" className="text-ink underline underline-offset-2">{p.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48)}{p.length > 60 ? '…' : ''}</a>
        : p))}
    </span>
  );
}

/** Depuis quand on ne s'est pas vus, coloré selon le seuil. */
export function SeenBadge({ c }: { c: ContactView }) {
  if (!c.tracked) return <span className="text-xs text-muted">{ago(c.days_since)}</span>;
  return <Badge tone={c.overdue ? 'bad' : c.ratio > 0.75 ? 'warn' : 'ok'}>{ago(c.days_since)}</Badge>;
}

/** Jauge du temps écoulé par rapport au seuil. */
export function RatioBar({ c }: { c: ContactView }) {
  if (!c.tracked) return null;
  const pct = c.days_since === null ? 100 : Math.min(100, Math.round((Math.min(c.ratio, 2) / 2) * 100));
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-sunken" aria-hidden>
      <div className={cn('h-full rounded-full', c.overdue ? 'bg-berry' : c.ratio > 0.75 ? 'bg-ochre' : 'bg-holly')} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Row({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex items-start gap-3 border-t border-line py-3 first:border-t-0', className)}>{children}</div>;
}

export function Loading() {
  return <p className="py-10 text-center text-muted" role="status">Chargement…</p>;
}
