// Types des données échangées entre le serveur et l'interface (voir GLOSSARY.md pour le vocabulaire).

export type VisitKind = 'visit' | 'news';
export type GiftDirection = 'given' | 'received';
export type Occasion = 'birthday' | 'christmas' | 'other';
export type GiftStatus = 'idea' | 'ordered' | 'received' | 'wrapped' | 'given';
export type Flag = 0 | 1;

export interface Contact {
  id: number;
  first_name: string;
  last_name: string | null;
  nickname: string | null;
  email: string | null;
  phone: string | null;
  photo: string | null;
  birth_month: number | null;
  birth_day: number | null;
  birth_year: number | null;
  group_id: number | null;
  freq_days: number | null;
  track: Flag;
  interests: string | null;
  notes: string | null;
  gift_birthday: Flag;
  gift_christmas: Flag;
  hidden: Flag;
  google_resource: string | null;
  google_birthday_event: string | null;
  google_birthday_sig: string | null;
  created_at: string;
}

export interface NextBirthday {
  date: string;
  year: number;
  days: number;
  turning: number | null;
}

/** Contact enrichi de son suivi (dernière visite, seuil, retard, prochain anniversaire). */
export interface ContactView extends Contact {
  last_visit: string | null;
  last_seen: string | null;
  last_news: string | null;
  visit_count?: number;
  name: string;
  threshold: number | null;
  threshold_source: 'override' | 'group' | null;
  days_since: number | null;
  tracked: boolean;
  overdue: boolean;
  ratio: number;
  next_birthday: NextBirthday | null;
}

export interface Visit {
  id: number;
  contact_id: number;
  date: string;
  note: string | null;
  source: 'manual' | 'google';
  google_event_id: string | null;
  group_key: string | null;
  dirty: Flag;
  kind: VisitKind;
  created_at: string;
}

export interface Group {
  id: number;
  label: string;
  /** Seuil en jours ; null = pas de suivi de fréquence pour ce groupe. */
  days: number | null;
  position: number;
  count?: number;
}

/** Une ligne de la table des cadeaux. */
export interface GiftRow {
  id: number;
  direction: GiftDirection;
  occasion: Occasion;
  year: number;
  status: GiftStatus;
  description: string;
  price: number | null;
  note: string | null;
  christmas_id: number | null;
  ordered_at: string | null;
  received_at: string | null;
  created_at: string;
}

/** Part d'un cadeau groupé : la mienne, ou celle d'un co-donateur (fiche ou simple nom). */
export interface GiftShare {
  id: number;
  gift_id: number;
  is_me: Flag;
  contact_id: number | null;
  name: string | null;
  /** Montant fixé ; null = part égale du reste. */
  amount: number | null;
  is_payer: Flag;
  paid_back: Flag;
  /** Montant dû, une fois les parts égales calculées (null si le prix est inconnu). */
  due: number | null;
  display_name: string;
}

export interface GiftPerson { id: number; name: string; photo: string | null }

export interface Gift extends GiftRow {
  /** Bénéficiaires (cadeau offert) ou donateurs (cadeau reçu). */
  contact_ids: number[];
  people: GiftPerson[];
  shares: GiftShare[];
  is_group: Flag;
  my_share: number | null;
  cost_for_me: number | null;
  /** Compatibilité : premier bénéficiaire et noms des co-donateurs. */
  contact_id: number;
  co_givers: string | null;
}

export interface Christmas {
  id: number;
  year: number;
  date: string;
  label: string | null;
  guest_ids: number[];
  created_at: string;
}

export interface GiftInfo {
  christmases: Christmas[];
  current: Gift[];
  last_given: Gift | null;
  received: Gift[];
}

export interface GiftEntry extends GiftInfo {
  contact: ContactView;
}

export interface ChristmasSummary {
  total: number;
  done: number;
  wrapped: number;
  received: number;
  ordered: number;
  idea: number;
  none: number;
  budget: number;
  /** Indicateurs de la page Noël (chaque cadeau compté une fois). */
  noels: number;
  to_do: number;
  without_idea: number;
  cost_for_me: number;
  spent: number;
  remaining: number;
  total_price: number;
}

export interface BalanceEntry {
  share_id: number;
  gift_id: number;
  description: string;
  year: number;
  amount: number;
  /** owes_me : la personne me doit sa part ; i_owe : je dois ma part au payeur. */
  direction: 'owes_me' | 'i_owe';
  contact_id: number | null;
  name: string;
}

export interface Balance {
  contact_id: number | null;
  name: string;
  owes_me: number;
  i_owe: number;
  entries: BalanceEntry[];
}

export type BirthdayGiftState = 'no_gift' | 'none' | 'idea' | 'in_progress' | 'given';

export interface Backup {
  name: string;
  origin: 'daily' | 'manual' | 'import' | 'restore' | 'migration';
  created_at: string;
  size: number;
}
