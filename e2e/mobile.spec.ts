import { test, expect } from '@playwright/test';
import { login } from './helpers.ts';

test('sur mobile, la barre du bas mène aux pages et « Plus » ouvre le reste', async ({ page }) => {
  await login(page);
  const nav = page.getByRole('navigation', { name: 'Navigation', exact: true });
  await nav.getByRole('link', { name: 'Contacts' }).click();
  await expect(page).toHaveURL(/\/contacts$/);
  await nav.getByRole('link', { name: 'Calendrier' }).click();
  await expect(page).toHaveURL(/\/calendrier$/);
  await nav.getByRole('button', { name: 'Plus' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Réglages' }).click();
  await expect(page.getByRole('heading', { name: 'Réglages', level: 1 })).toBeVisible();
});

test('sur mobile, aucune page ne déborde en largeur', async ({ page }) => {
  await login(page);
  for (const p of ['/', '/contacts', '/contacts/new', '/cadeaux/noel', '/cadeaux/anniversaires', '/cadeaux/historique', '/cadeaux/soldes', '/calendrier', '/reglages']) {
    await page.goto(p);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, p).toBeLessThanOrEqual(0);
  }
});
