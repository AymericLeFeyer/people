// Mise en page : le cadre commun de Vibe Design (AppShell). Réglages en bas de la barre latérale, au-dessus de la déconnexion.
import { useEffect, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { Gauge, Users, Gift, CalendarDays, Settings, TreePine, Cake, History, Scale, LogOut } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { AppShell, type NavItem } from 'vibe-design';
import { cn } from '@/lib/utils';
import { api } from '@/lib/api';
import { PencilFilter } from './decorations';

const GIFTS = [
  { to: '/cadeaux/noel', label: 'Noël', icon: TreePine },
  { to: '/cadeaux/anniversaires', label: 'Anniversaires', icon: Cake },
  { to: '/cadeaux/historique', label: 'Historique', icon: History },
  { to: '/cadeaux/soldes', label: 'Soldes', icon: Scale },
];

const NAV: NavItem[] = [
  { to: '/', label: 'Contrôle', icon: Gauge, end: true },
  { to: '/contacts', label: 'Contacts', icon: Users },
  { to: '/cadeaux', label: 'Cadeaux', icon: Gift, children: GIFTS },
  { to: '/calendrier', label: 'Calendrier', icon: CalendarDays },
  { to: '/reglages', label: 'Réglages', icon: Settings, mobile: 'more', bottom: true },
];

function useLogout() {
  const qc = useQueryClient();
  return async () => { await api('/api/logout', 'POST'); qc.clear(); qc.setQueryData(['session'], { auth_required: true, authenticated: false }); };
}

export function Layout({ children, authRequired }: { children: ReactNode; authRequired: boolean }) {
  const logout = useLogout();
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  const out = authRequired && (
    <button type="button" onClick={logout} className="flex items-center gap-2 text-[12px] text-muted transition hover:text-text"><LogOut size={14} />Se déconnecter</button>
  );
  return (
    <AppShell brand={{ name: 'People', tagline: 'carnet de contacts', icon: '/people.svg' }} nav={NAV} sidebar={out} more={out}>
      <PencilFilter />
      {children}
    </AppShell>
  );
}

/** En-tête de page : titre, phrase d'explication, actions. */
export function PageHeader({ title, sub, actions, children }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="relative mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold leading-tight md:text-3xl">{title}</h1>
        {sub && <p className="mt-0.5 text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      {children}
    </header>
  );
}

/** Bloc d'une page : titre de section et contenu, sur une surface discrète. */
export function Section({ title, aside, children, className, flush }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={cn('panel', className)}>
      {(title || aside) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-2 pt-3.5 sm:px-5">
          {title && <h2 className="label !text-[11px] !text-text/80">{title}</h2>}
          {aside}
        </div>
      )}
      <div className={flush ? '' : 'px-4 pb-4 sm:px-5'}>{children}</div>
    </section>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-muted">{children}</p>;
