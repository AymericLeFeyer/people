// Lance le serveur sur une base vide et temporaire, avec l'interface compilée (dist/), pour les tests de bout en bout.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'people-e2e-'));
Object.assign(process.env, { DATA_DIR: dir, PORT: process.env.E2E_PORT ?? '3290', HOST: '127.0.0.1', PEOPLE_PASSWORD: 'e2e-secret', PUBLIC_URL: '' });
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
await import('../server/index.ts');
