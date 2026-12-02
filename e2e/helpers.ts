import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'e2e-secret';

export async function login(page: Page) {
  await page.goto('/');
  await page.getByLabel('Mot de passe').fill(PASSWORD);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

/** Crée un contact par l'interface et renvoie l'adresse de sa fiche. */
export async function createContact(page: Page, first: string, last: string) {
  await page.goto('/contacts/new');
  await page.getByLabel('Prénom').fill(first);
  await page.getByLabel('Nom', { exact: true }).fill(last);
  await page.getByRole('button', { name: 'Ajouter le contact' }).click();
  await expect(page.getByRole('heading', { name: `${first} ${last}` })).toBeVisible();
  return page.url();
}
