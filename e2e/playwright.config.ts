// Tests de bout en bout : l'interface compilée, servie par le vrai serveur, dans un vrai navigateur.
// En local, PW_CHANNEL=msedge ou chrome évite de télécharger un navigateur ; en CI : npx playwright install chromium.
import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 3290);
const channel = process.env.PW_CHANNEL || undefined;

export default defineConfig({
  testDir: '.',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['json', { outputFile: 'results.json' }], ['html', { open: 'never', outputFolder: 'report' }]] : 'list',
  use: { baseURL: `http://127.0.0.1:${port}`, locale: 'fr-FR', timezoneId: 'Europe/Paris', trace: 'retain-on-failure' },
  projects: [
    { name: 'bureau', use: { ...devices['Desktop Chrome'], channel }, testIgnore: /mobile/ },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel }, testMatch: /mobile/ },
  ],
  webServer: {
    command: 'node --disable-warning=ExperimentalWarning e2e/serve.ts',
    cwd: '..',
    url: `http://127.0.0.1:${port}/healthz`,
    env: { E2E_PORT: String(port) },
    reuseExistingServer: false,
  },
});
