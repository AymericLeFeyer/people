// Mise en forme : dates, montants, noms, en français.
import type { GiftStatus, Occasion, Backup } from '@shared/types.ts';

export const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const OCCASION: Record<Occasion, string> = { birthday: 'Anniversaire', christmas: 'Noël', other: 'Autre' };
export const STATUS: Record<GiftStatus, string> = { idea: 'Idée', ordered: 'Commandé', received: 'Reçu', wrapped: 'Emballé', given: 'Offert' };
export const STATUS_ORDER: GiftStatus[] = ['idea', 'ordered', 'received', 'wrapped', 'given'];
export const NEXT_STATUS: Record<GiftStatus, GiftStatus> = { idea: 'ordered', ordered: 'received', received: 'wrapped', wrapped: 'given', given: 'idea' };
export const BACKUP_ORIGIN: Record<Backup['origin'], string> = { daily: 'Quotidienne', manual: 'Manuelle', import: 'Avant import', restore: 'Avant restauration', migration: 'Avant mise à jour' };

const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const todayStr = () => ymd(new Date());

export const fmtDate = (s?: string | null) => (s ? parseYmd(s).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
export const fmtDay = (s: string) => parseYmd(s).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
export const fmtShort = (s: string) => parseYmd(s).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
export const monthShort = (m: number) => new Date(2000, m - 1, 1).toLocaleDateString('fr-FR', { month: 'short' });
export const fmtDM = (m: number, d: number) => `${d} ${MONTHS[m - 1]}`;
export const daysUntil = (s: string) => Math.round((parseYmd(s).getTime() - parseYmd(todayStr()).getTime()) / 864e5);

const money = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
export const eur = (n?: number | null) => (n == null ? '' : money.format(n));

export const ago = (n: number | null | undefined) =>
  n == null ? 'Jamais vu' : n === 0 ? "Aujourd'hui" : n === 1 ? 'Hier' : n < 60 ? `Il y a ${n} j` : n < 700 ? `Il y a ${Math.round(n / 30.4)} mois` : `Il y a ${(n / 365).toFixed(1).replace('.', ',')} ans`;
export const inDays = (n: number) => (n === 0 ? "Aujourd'hui" : n === 1 ? 'Demain' : `Dans ${n} j`);

export const fullName = (c: { name?: string; first_name?: string | null; last_name?: string | null }) =>
  c.name || [c.first_name, c.last_name].filter(Boolean).join(' ');
export const shownName = (c: { nickname?: string | null; name?: string; first_name?: string | null; last_name?: string | null }) => c.nickname || fullName(c);
export const plural = (n: number, one: string, many = one + (/(eau|eu)$/.test(one) ? 'x' : 's')) => `${n} ${n > 1 ? many : one}`;
/** « de » ou « d’ » selon la première lettre : « de Marc », « d’Antoine ». */
export const de = (name: string) => (/^[aeiouyhàâäéèêëîïôöûüœ]/i.test(name) ? `d’${name}` : `de ${name}`);
