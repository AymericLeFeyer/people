// Accueil : le centre de contrôle.
import type { ContactView, GiftEntry, ChristmasSummary } from '@shared/types.ts';
export { Control as Home } from './Control';

export interface Dashboard {
  today: string;
  stats: { contacts: number; tracked: number; overdue: number; birthdays30: number; seen30: number };
  birthdays: GiftEntry[];
  overdue: ContactView[];
  overdue_total: number;
  christmas: { year: number; days_left: number; summary: ChristmasSummary } | null;
}
