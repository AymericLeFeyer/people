// Validation des valeurs reçues (serveur, et formulaires de l'interface).
// Règle : seuls les nombres, chaînes, booléens et null sont des valeurs simples ; un objet ou une liste est refusé.
import { z } from 'zod';

const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()], { error: 'Valeur invalide' }).optional();

/** Texte nettoyé ; vide = null. */
export const text = scalar.transform((v) => {
  const s = (v ?? '').toString().trim();
  return s === '' ? null : s;
});

/** Nombre fini, ou null. */
export const number = scalar.transform((v) => {
  if (v === '' || v === null || v === undefined || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
});

/** Entier, ou null. */
export const integer = number.transform((n) => (n === null || Math.abs(n) > Number.MAX_SAFE_INTEGER ? null : Math.round(n)));

/** Entier strictement positif, ou null. */
export const positiveInt = integer.transform((n) => (n && n > 0 ? n : null));

/** Case à cocher : 1 ou 0. */
export const flag = z.unknown().transform((v): 0 | 1 => (v === true || v === 1 || v === '1' || v === 'on' || v === 'true' ? 1 : 0));

/** Montant positif ou nul, ou null. */
export const amount = number.refine((n) => n === null || n >= 0, 'Un montant ne peut pas être négatif');

/** Année plausible ; l'année en cours par défaut. */
export const year = integer
  .refine((n) => n === null || (n >= 1900 && n <= 2200), 'Année invalide')
  .transform((n) => n ?? new Date().getFullYear());

export const daysInMonth = (y: number, m: number): number => new Date(y, m, 0).getDate();

/** Vraie date du calendrier au format AAAA-MM-JJ. */
export const isDate = (s: unknown): s is string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof s === 'string' ? s : '');
  if (!m) return false;
  const [y, mo, d] = m.slice(1).map(Number);
  return mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
};
export const date = text.refine((s) => isDate(s), 'Date invalide').transform((s) => s as string);
/** Date facultative : vide = null. */
export const optionalDate = text.refine((s) => s === null || isDate(s), 'Date invalide');

/** Valeur parmi une liste, sinon la valeur par défaut. */
export const oneOf = <T extends string>(values: readonly T[], fallback: T) =>
  z.unknown().transform((v): T => (values.includes(v as T) ? (v as T) : fallback));

export const GIFT_STATUSES = ['idea', 'ordered', 'received', 'wrapped', 'given'] as const;
export const OCCASIONS = ['birthday', 'christmas', 'other'] as const;

// ---------- formes des objets ----------

export const contactShape = {
  first_name: text.transform((s) => s ?? ''),
  last_name: text,
  nickname: text,
  email: text,
  phone: text,
  interests: text,
  notes: text,
  birth_month: integer.refine((n) => n === null || (n >= 1 && n <= 12), 'Mois invalide'),
  birth_day: integer.refine((n) => n === null || (n >= 1 && n <= 31), 'Jour invalide'),
  birth_year: integer.refine((n) => n === null || (n >= 1850 && n <= new Date().getFullYear()), 'Année de naissance invalide'),
  group_id: integer.transform((n) => n || null),
  freq_days: positiveInt,
  track: z.unknown().transform((v): 0 | 1 => (v === undefined ? 1 : flag.parse(v))),
  gift_birthday: flag,
  gift_christmas: flag,
  hidden: flag,
};

export const giftShape = {
  direction: oneOf(['given', 'received'] as const, 'given'),
  occasion: oneOf(OCCASIONS, 'other'),
  year,
  status: z.unknown().transform((v) => (v === 'bought' ? 'ordered' : (GIFT_STATUSES as readonly unknown[]).includes(v) ? (v as (typeof GIFT_STATUSES)[number]) : 'given')),
  description: text,
  price: amount,
  christmas_id: integer.transform((n) => n || null),
  note: text,
  ordered_at: optionalDate,
  received_at: optionalDate,
};

/** Ancienne façon de décrire un cadeau groupé (encore acceptée). */
export const legacyGroupShape = {
  is_group: flag,
  co_givers: text,
  my_share: amount,
};

export const shareShape = {
  is_me: flag,
  contact_id: integer.transform((n) => n || null),
  name: text,
  amount,
  is_payer: flag,
  paid_back: flag,
};

export const christmasShape = {
  year,
  date,
  label: text,
};

export const groupShape = {
  label: text,
  days: positiveInt,
};

export const visitCreate = {
  date: z.unknown().transform((v) => (isDate(v) ? v : null)),
  kind: oneOf(['visit', 'news'] as const, 'visit'),
  note: text,
};

export const visitUpdate = {
  date,
  note: text,
  kind: oneOf(['visit', 'news'] as const, 'visit'),
};
