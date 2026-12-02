// Résumé des tests pour la page d'une exécution de la CI (écrit dans $GITHUB_STEP_SUMMARY).
// Lit la sortie de `npm run coverage` (test-output.txt), le résumé de couverture de c8
// et le rapport JSON de Playwright, s'ils existent.
import fs from 'node:fs';

const read = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null);
const lines: string[] = ['## Résultats des tests', ''];

const out = read('test-output.txt');
if (out) {
  const n = (k: string) => Number(new RegExp(String.raw`ℹ ${k} (\d+)`).exec(out)?.[1] ?? 0);
  lines.push('| Suite | Réussis | Échoués | Ignorés |', '|---|---|---|---|');
  lines.push(`| API, logique, migrations (node:test) | ${n('pass')} | ${n('fail')} | ${n('skipped') + n('todo')} |`);
}

const e2e = read('e2e/results.json');
if (e2e) {
  const s = JSON.parse(e2e).stats as { expected: number; unexpected: number; flaky: number; skipped: number };
  if (!out) lines.push('| Suite | Réussis | Échoués | Ignorés |', '|---|---|---|---|');
  lines.push(`| Parcours navigateur (Playwright) | ${s.expected + s.flaky} | ${s.unexpected} | ${s.skipped} |`);
}

const cov = read('coverage/coverage-summary.json');
if (cov) {
  const t = JSON.parse(cov).total as Record<string, { pct: number }>;
  const pct = (k: string) => `${t[k].pct.toFixed(1).replace('.', ',')} %`;
  lines.push('', '### Couverture du serveur', '', '| Lignes | Branches | Fonctions |', '|---|---|---|', `| ${pct('lines')} | ${pct('branches')} | ${pct('functions')} |`);
}

console.log(lines.join('\n'));
