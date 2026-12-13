// Mise en page. Thème Vibe Design : le cadre commun (AppShell). Thème Legacy : barre latérale repliable
// sur grand écran, barre du bas sur mobile (l'interface de la 1.x).
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router';
import { Home, Users, Gift, CalendarDays, Settings, TreePine, Cake, History, Scale, Menu as MenuIcon, PanelLeftClose, PanelLeftOpen, LogOut, Sun, Moon, Monitor } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { AppShell, useDesign, type NavItem } from 'vibe-design';
import { cn } from '@/lib/utils';
import { api } from '@/lib/api';
import { getTheme, setTheme, type Theme } from '@/lib/theme';
import { Dialog, DialogContent } from './ui/dialog';
import { PencilFilter } from './decorations';

const MAIN = [
  { to: '/', label: 'Accueil', icon: Home, end: true },
  { to: '/contacts', label: 'Contacts', icon: Users },
  { to: '/cadeaux', label: 'Cadeaux', icon: Gift },
  { to: '/calendrier', label: 'Calendrier', icon: CalendarDays },
  { to: '/admin', label: 'Admin', icon: Settings },
];
const GIFTS = [
  { to: '/cadeaux/noel', label: 'Noël', icon: TreePine },
  { to: '/cadeaux/anniversaires', label: 'Anniversaires', icon: Cake },
  { to: '/cadeaux/historique', label: 'Historique', icon: History },
  { to: '/cadeaux/soldes', label: 'Soldes', icon: Scale },
];

function Brand({ compact }: { compact?: boolean }) {
  return (
    <NavLink to="/" className="flex items-center gap-2 px-2 py-1 font-display text-lg font-bold">
      <img src="/people.svg" alt="" className="size-7" />
      {!compact && <span>People</span>}
    </NavLink>
  );
}

const THEMES: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Clair', icon: Sun }, { value: 'dark', label: 'Sombre', icon: Moon }, { value: 'system', label: 'Système', icon: Monitor },
];

function ThemePicker({ compact }: { compact?: boolean }) {
  const [t, setT] = useState(getTheme());
  const next = THEMES[(THEMES.findIndex((x) => x.value === t) + 1) % THEMES.length];
  const Cur = THEMES.find((x) => x.value === t)!;
  if (compact) {
    return (
      <button className="grid size-9 place-items-center rounded-md text-muted hover:bg-sunken" title={`Thème : ${Cur.label}`} onClick={() => { setTheme(next.value); setT(next.value); }}>
        <Cur.icon className="size-4" />
      </button>
    );
  }
  return (
    <div className="flex rounded-md bg-sunken p-0.5" role="radiogroup" aria-label="Thème">
      {THEMES.map((x) => (
        <button key={x.value} role="radio" aria-checked={t === x.value} title={x.label}
          className={cn('grid h-7 flex-1 place-items-center rounded text-muted', t === x.value && 'bg-surface text-graphite shadow-sm')}
          onClick={() => { setTheme(x.value); setT(x.value); }}>
          <x.icon className="size-4" />
        </button>
      ))}
    </div>
  );
}

function useLogout() {
  const qc = useQueryClient();
  return async () => { await api('/api/logout', 'POST'); qc.clear(); qc.setQueryData(['session'], { auth_required: true, authenticated: false }); };
}

function SideLink({ to, label, icon: Icon, end, compact, sub }: { to: string; label: string; icon: typeof Home; end?: boolean; compact?: boolean; sub?: boolean }) {
  return (
    <NavLink to={to} end={end} title={compact ? label : undefined}
      className={({ isActive }) => cn(
        'flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[15px] text-graphite/85 hover:bg-sunken',
        sub && 'py-1 pl-9 text-sm',
        compact && 'justify-center px-0',
        isActive && 'bg-ink-soft font-bold text-ink hover:bg-ink-soft',
      )}>
      {!sub && <Icon className="size-[18px] shrink-0" />}
      {!compact && <span>{label}</span>}
    </NavLink>
  );
}

const VIBE_NAV: NavItem[] = [
  { to: '/', label: 'Accueil', icon: Home, end: true },
  { to: '/contacts', label: 'Contacts', icon: Users },
  { to: '/cadeaux', label: 'Cadeaux', icon: Gift, children: GIFTS },
  { to: '/calendrier', label: 'Calendrier', icon: CalendarDays },
  { to: '/admin', label: 'Admin', icon: Settings, mobile: 'more' },
];

export function Layout({ children, authRequired }: { children: ReactNode; authRequired: boolean }) {
  const { design } = useDesign();
  return design === 'legacy' ? <LegacyLayout authRequired={authRequired}>{children}</LegacyLayout> : <VibeLayout authRequired={authRequired}>{children}</VibeLayout>;
}

function VibeLayout({ children, authRequired }: { children: ReactNode; authRequired: boolean }) {
  const logout = useLogout();
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  const out = authRequired && (
    <button type="button" onClick={logout} className="flex items-center gap-2 text-[12px] text-muted transition hover:text-text"><LogOut size={14} />Se déconnecter</button>
  );
  return (
    <AppShell brand={{ name: 'People', tagline: 'carnet de contacts', icon: '/people.svg' }} nav={VIBE_NAV} sidebar={out} more={out}>
      <PencilFilter />
      {children}
    </AppShell>
  );
}

function LegacyLayout({ children, authRequired }: { children: ReactNode; authRequired: boolean }) {
  const [compact, setCompact] = useState(() => localStorage.getItem('people-sidebar') === 'compact');
  const [more, setMore] = useState(false);
  const { pathname } = useLocation();
  const logout = useLogout();
  const inGifts = pathname.startsWith('/cadeaux');

  useEffect(() => { localStorage.setItem('people-sidebar', compact ? 'compact' : 'full'); }, [compact]);
  useEffect(() => { setMore(false); window.scrollTo(0, 0); }, [pathname]);

  return (
    <div className="min-h-dvh md:flex">
      <PencilFilter />
      <aside className={cn('sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-surface md:flex', compact ? 'w-16 px-2' : 'w-60 px-3')}>
        <div className={cn('flex items-center py-3', compact ? 'justify-center' : 'justify-between')}>
          <Brand compact={compact} />
        </div>
        <nav className="flex flex-1 flex-col gap-0.5" aria-label="Navigation principale">
          {MAIN.map((l) => (
            <div key={l.to}>
              <SideLink {...l} compact={compact} />
              {l.to === '/cadeaux' && !compact && inGifts && (
                <div className="mt-0.5 flex flex-col gap-0.5">{GIFTS.map((g) => <SideLink key={g.to} {...g} sub />)}</div>
              )}
            </div>
          ))}
        </nav>
        <div className={cn('flex flex-col gap-2 border-t border-line py-3', compact && 'items-center')}>
          <ThemePicker compact={compact} />
          {authRequired && (
            <button onClick={logout} title="Se déconnecter" className={cn('flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-muted hover:bg-sunken', compact && 'justify-center px-0 size-9')}>
              <LogOut className="size-4" />{!compact && 'Se déconnecter'}
            </button>
          )}
          <button onClick={() => setCompact(!compact)} title={compact ? 'Déplier le menu' : 'Replier le menu'}
            className={cn('flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-muted hover:bg-sunken', compact && 'justify-center px-0 size-9')}>
            {compact ? <PanelLeftOpen className="size-4" /> : <><PanelLeftClose className="size-4" />Replier</>}
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 pb-24 md:pb-10">
        <div className="mx-auto w-full max-w-6xl px-4 pt-4 sm:px-6 md:pt-7">
          {inGifts && (
            <nav className="-mx-4 mb-4 flex gap-1 overflow-x-auto px-4 md:hidden" aria-label="Cadeaux">
              {GIFTS.map((g) => (
                <NavLink key={g.to} to={g.to} className={({ isActive }) => cn('flex shrink-0 items-center gap-1.5 rounded-full border border-line px-3 py-1 text-sm', isActive && 'border-ink bg-ink-soft font-bold text-ink')}>
                  <g.icon className="size-4" />{g.label}
                </NavLink>
              ))}
            </nav>
          )}
          {children}
        </div>
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" aria-label="Navigation">
        {MAIN.slice(0, 4).map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => cn('flex flex-col items-center gap-0.5 py-2 text-[11px] text-muted', isActive && 'font-bold text-ink')}>
            <l.icon className="size-5" />{l.label}
          </NavLink>
        ))}
        <button onClick={() => setMore(true)} className="flex flex-col items-center gap-0.5 py-2 text-[11px] text-muted"><MenuIcon className="size-5" />Plus</button>
      </nav>

      <Dialog open={more} onOpenChange={setMore}>
        <DialogContent title="Plus">
          <div className="grid gap-1">
            <SideLink to="/admin" label="Admin" icon={Settings} />
            {GIFTS.map((g) => <SideLink key={g.to} {...g} />)}
          </div>
          <div className="mt-4 grid gap-3 border-t border-line pt-4">
            <ThemePicker />
            {authRequired && <button onClick={logout} className="flex items-center gap-2 text-sm text-muted"><LogOut className="size-4" />Se déconnecter</button>}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** En-tête de page : titre, phrase d'explication, actions. */
export function PageHeader({ title, sub, actions, children }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  const vibe = useDesign().design !== 'legacy';
  return (
    <header className="relative mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className={vibe ? 'text-2xl font-semibold leading-tight md:text-3xl' : 'text-[28px] font-bold leading-tight sm:text-[32px]'}>{title}</h1>
        {sub && <p className="mt-0.5 text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      {children}
    </header>
  );
}

/** Bloc d'une page : titre de section et contenu, sur une surface discrète. */
export function Section({ title, aside, children, className, flush }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  const vibe = useDesign().design !== 'legacy';
  return (
    <section className={cn(vibe ? 'panel' : 'rounded-xl border border-line bg-surface', className)}>
      {(title || aside) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-2 pt-3.5 sm:px-5">
          {title && <h2 className={vibe ? 'label !text-[11px] !text-text/80' : 'text-lg font-semibold'}>{title}</h2>}
          {aside}
        </div>
      )}
      <div className={flush ? '' : 'px-4 pb-4 sm:px-5'}>{children}</div>
    </section>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-muted">{children}</p>;
