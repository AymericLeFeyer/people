import { test, expect } from '@playwright/test';
import { login, createContact } from './helpers.ts';

test('un mauvais mot de passe est refusé, le bon ouvre l’accueil', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Mot de passe').fill('faux');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await login(page);
  await expect(page.getByRole('navigation', { name: 'Navigation principale' })).toBeVisible();
});

test('une adresse de page ouverte directement affiche la bonne page après connexion', async ({ page }) => {
  await login(page);
  await page.goto('/cadeaux/historique');
  await expect(page.getByRole('heading', { name: 'Historique', level: 1 })).toBeVisible();
});

test('créer un contact puis le retrouver par la recherche', async ({ page }) => {
  await login(page);
  await createContact(page, 'Lucie', 'Vasseur');
  await page.goto('/contacts');
  await page.getByLabel('Rechercher').fill('vass');
  await expect(page.getByRole('link', { name: /Lucie Vasseur/ })).toBeVisible();
  await page.getByLabel('Rechercher').fill('introuvable');
  await expect(page.getByText('Aucun contact ne correspond.')).toBeVisible();
});

test('un cadeau groupé payé par quelqu’un d’autre apparaît dans les soldes, puis disparaît une fois remboursé', async ({ page }) => {
  await login(page);
  await createContact(page, 'Paul', 'Martin');
  await page.getByRole('button', { name: 'Offert' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Cadeau', { exact: true }).fill('Coffret de thé');
  await dialog.getByLabel('Prix total (€)').fill('60');
  await dialog.getByRole('switch', { name: 'Cadeau groupé' }).click();
  await dialog.getByLabel('Nom', { exact: true }).fill('Oncle Jean');
  await dialog.getByRole('radio', { name: 'A payé' }).nth(1).click();
  await expect(dialog.getByText(/Coût pour moi/)).toContainText('30,00');
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Coffret de thé')).toBeVisible();

  await page.goto('/cadeaux/soldes');
  await expect(page.getByText('Oncle Jean')).toBeVisible();
  await expect(page.getByText(/Tu lui dois/)).toContainText('30,00');
  await page.getByRole('button', { name: 'Remboursé' }).click();
  await expect(page.getByText('Oncle Jean')).toBeHidden();
});

test('créer un Noël avec un invité, puis lui ajouter un cadeau', async ({ page }) => {
  await login(page);
  await createContact(page, 'Mamie', 'Rose');
  await page.goto('/cadeaux/noel');
  await page.getByRole('button', { name: 'Noël', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Date').fill(`${new Date().getFullYear()}-12-24`);
  await dialog.getByLabel('Lieu ou précision').fill('Chez Mamie');
  await dialog.getByLabel('Invités').click();
  await page.getByPlaceholder('Rechercher…').fill('Mamie');
  await page.getByRole('option', { name: /Mamie Rose/ }).click();
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(dialog).toBeHidden();

  const block = page.locator('section, article, div').filter({ has: page.getByText('Chez Mamie') }).filter({ has: page.getByText('Mamie Rose') }).last();
  await expect(block).toBeVisible();
  await block.getByRole('button', { name: 'Cadeau' }).first().click();
  await dialog.getByLabel('Cadeau', { exact: true }).fill('Plaid en laine');
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Plaid en laine')).toBeVisible();
});

test('le thème sombre se choisit dans Admin et reste après rechargement', async ({ page }) => {
  await login(page);
  await page.goto('/admin');
  await page.getByRole('radiogroup', { name: 'Clair ou sombre' }).getByRole('radio', { name: 'Sombre' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('le thème Legacy est le thème par défaut, Vibe Design se choisit, montre le scan et reste', async ({ page }) => {
  await login(page);
  await expect(page.locator('html')).toHaveAttribute('data-design', 'legacy');
  await expect(page.getByRole('button', { name: /Replier/ })).toBeVisible();
  await page.goto('/admin');
  await page.getByRole('radio', { name: 'Thème Vibe Design' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-design', 'vibe');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-design', 'vibe');
  await page.goto('/');
  await expect(page.getByRole('img', { name: /Radar de ton entourage/ })).toBeVisible();
  await page.goto('/admin');
  await page.getByRole('radio', { name: 'Thème Legacy' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-design', 'legacy');
});
