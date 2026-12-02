// Génère l'empreinte à mettre dans PEOPLE_PASSWORD_HASH.
//   node hash-password.js 'mon mot de passe'
//   docker run --rm -it ghcr.io/aymericlefeyer/people node hash-password.js
// Sans argument, le mot de passe est lu sur l'entrée standard (il n'apparaît pas dans l'historique du shell).
import readline from 'node:readline';
import { hashPassword } from './password.js';

let password = process.argv[2];
if (password === undefined) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr, terminal: process.stdin.isTTY });
  password = await new Promise((resolve) => {
    rl.question('Mot de passe : ', (a) => { rl.close(); resolve(a); });
    rl._writeToOutput = () => {}; // n'affiche pas la saisie
  });
  if (process.stdin.isTTY) process.stderr.write('\n');
}
if (!password) {
  process.stderr.write('Mot de passe vide : rien à faire.\n');
  process.exit(1);
}
process.stdout.write(hashPassword(password) + '\n');
