// Types des données échangées entre le serveur et l'interface (voir GLOSSARY.md pour le vocabulaire).

export type CategoryKey = 'famille_proche' | 'amis_proches' | 'famille' | 'amis' | 'connaissances';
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
  category: CategoryKey | null;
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
  threshold_source: 'override' | 'category' | null;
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

export interface Gift {
  id: number;
  contact_id: number;
  direction: GiftDirection;
  occasion: Occasion;
  year: number;
  status: GiftStatus;
  description: string;
  price: number | null;
  my_share: number | null;
  is_group: Flag;
  co_givers: string | null;
  note: string | null;
  christmas_id: number | null;
  created_at: string;
}

export interface Christmas {
  id: number;
  contact_id: number;
  year: number;
  date: string;
  label: string | null;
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
}

export interface Backup {
  name: string;
  origin: 'daily' | 'manual' | 'import' | 'restore' | 'migration';
  created_at: string;
  size: number;
}
