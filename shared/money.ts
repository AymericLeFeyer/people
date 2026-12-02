// Calculs d'argent partagés par le serveur et l'interface (mêmes règles des deux côtés).

/** Arrondi au centime. */
export const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Montant dû par chaque part : les parts sans montant se partagent également le reste du prix,
 * au centime près ; les centimes qui restent vont aux premières parts, pour que le total tombe juste.
 */
export function shareDues(price: number | null, shares: { amount: number | null }[]): (number | null)[] {
  const fixed = shares.reduce((t, s) => t + Math.round((s.amount ?? 0) * 100), 0);
  const open = shares.filter((s) => s.amount == null).length;
  if (price == null || !open) return shares.map((s) => s.amount ?? null);
  const rest = Math.max(0, Math.round(price * 100) - fixed);
  const each = Math.floor(rest / open);
  let extra = rest - each * open;
  return shares.map((s) => (s.amount != null ? s.amount : (each + (extra-- > 0 ? 1 : 0)) / 100));
}

/** Ce que le cadeau me coûte : rien s'il est reçu, ma part s'il est groupé, sinon son prix. */
export function costForMe(g: { direction: 'given' | 'received'; price: number | null }, shares: { is_me: boolean | number; due: number | null }[]): number | null {
  if (g.direction === 'received') return 0;
  if (!shares.length) return g.price;
  const me = shares.find((s) => s.is_me);
  return me ? me.due : 0;
}
