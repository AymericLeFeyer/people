// Captures d'écran du README, prises sur les données de démonstration : npm run screenshots
// (PW_CHANNEL=msedge ou chrome pour utiliser le navigateur de la machine).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from '@playwright/test';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '.github', 'assets');
const PORT = '3295';
const BASE = `http://127.0.0.1:${PORT}`;
const node = (file: string, env: Record<string, string>) => ({
  args: ['--disable-warning=ExperimentalWarning', file],
  opts: { cwd: ROOT, env: { ...process.env, ...env } },
});

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'people-shots-'));
const env = { DATA_DIR: dataDir, PORT, HOST: '127.0.0.1', PEOPLE_PASSWORD: 'demo', PUBLIC_URL: '', TZ: 'Europe/Paris' };
const seed = node('server/seed.ts', env);
if (spawnSync(process.execPath, seed.args, { ...seed.opts, stdio: 'inherit' }).status !== 0) throw new Error('Données de démo impossibles à créer');
const srv = node('server/index.ts', env);
const server = spawn(process.execPath, srv.args, { ...srv.opts, stdio: 'ignore' });

async function ready() {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${BASE}/healthz`)).ok) return; } catch { /* pas encore prêt */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Le serveur ne répond pas');
}

async function open(browser: Browser, theme: 'light' | 'dark', mobile: boolean): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile, locale: 'fr-FR', timezoneId: 'Europe/Paris',
    colorScheme: theme, reducedMotion: 'reduce',
  });
  await ctx.addInitScript((t) => localStorage.setItem('people-theme', t), theme);
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.getByLabel('Mot de passe').fill('demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await page.getByRole('heading', { level: 1 }).waitFor();
  return page;
}

async function shot(page: Page, url: string, name: string, before?: (p: Page) => Promise<void>) {
  await page.goto(BASE + url);
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  if (before) await before(page);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log(`  ${name}.png`);
}

try {
  await ready();
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });

  const dark = await open(browser, 'dark', false);
  await shot(dark, '/', 'controle');
  await shot(dark, '/', 'controle-carte', async (p) => {
    await p.getByRole('button', { name: /Amis proches/ }).first().click();
  });
  await shot(dark, '/calendrier', 'calendrier-sombre');
  await shot(dark, '/cadeaux/soldes', 'soldes-sombre');

  const light = await open(browser, 'light', false);
  await shot(light, '/', 'controle-clair');
  await shot(light, '/cadeaux/noel', 'noel');
  await shot(light, '/cadeaux/anniversaires', 'anniversaires');
  await shot(light, '/contacts', 'contacts');

  const phone = await open(browser, 'dark', true);
  await shot(phone, '/', 'mobile-accueil');
  await shot(phone, '/cadeaux/noel', 'mobile-noel');
  await shot(phone, '/cadeaux/noel', 'mobile-cadeau', async (p) => {
    await p.getByRole('button', { name: 'Cadeau', exact: true }).first().click();
    await p.getByRole('dialog').getByLabel('Cadeau', { exact: true }).fill('Coffret de thés du monde');
    await p.getByRole('dialog').getByLabel('Prix total (€)').fill('60');
    await p.getByRole('switch', { name: 'Cadeau groupé' }).click();
    await p.getByRole('dialog').getByLabel('Nom', { exact: true }).fill('Oncle Jean');
    await p.getByRole('dialog').getByRole('radio', { name: 'A payé' }).nth(1).check();
    await p.getByRole('dialog').getByText('Cadeau groupé').scrollIntoViewIfNeeded();
    await p.getByRole('dialog').getByText('Prix total (€)').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  });

  await browser.close();
} finally {
  const exited = new Promise((r) => server.once('exit', r));
  server.kill();
  await exited;
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
