// Thème clair / sombre : suit le système, sauf choix explicite mémorisé.
export type Theme = 'light' | 'dark' | 'system';
const KEY = 'people-theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

export const getTheme = (): Theme => (localStorage.getItem(KEY) as Theme) || 'system';
export function applyTheme(t: Theme = getTheme()) {
  document.documentElement.classList.toggle('dark', t === 'dark' || (t === 'system' && media().matches));
}
export function setTheme(t: Theme) { localStorage.setItem(KEY, t); applyTheme(t); }
export function initTheme() { applyTheme(); media().addEventListener('change', () => applyTheme()); }
