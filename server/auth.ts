// Authentification à mot de passe unique.
import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { db, get, run, getSetting, setSetting } from './db.ts';
import { parseHash, verifyPassword } from './password.ts';

export const COOKIE = 'people_session';
const SESSION_MS = 30 * 864e5;
const RENEW_AFTER_MS = 864e5; // on renouvelle au plus une fois par jour
const FREE_FAILURES = 5;
const BASE_DELAY_MS = 30_000;
const MAX_DELAY_MS = 15 * 60_000;

db.exec(`CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  expires_at INTEGER NOT NULL
)`);

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

/**
 * Lit la configuration du mot de passe. Renvoie { mode, verify, fingerprint, warnings } ou lève une erreur
 * quand l'app serait exposée sans protection.
 */
export interface AuthConfig {
  mode: 'hash' | 'plain' | 'off';
  verify: ((pw: unknown) => boolean) | null;
  fingerprint: string | null;
  warnings: string[];
  /** Empreinte SHA-256 (hex) du jeton des agents (PEOPLE_AGENT_TOKEN_HASH), ou null : pas d'accès agent. */
  agentTokenHash: Buffer | null;
}

export function configure({ host, env = process.env }: { host: string; env?: NodeJS.ProcessEnv }): AuthConfig {
  const hashEnv = (env.PEOPLE_PASSWORD_HASH || '').trim();
  const plain = env.PEOPLE_PASSWORD || '';
  const warnings: string[] = [];
  let verify: AuthConfig['verify'] = null, secretSource: string | null = null, mode: AuthConfig['mode'];
  if (hashEnv) {
    const parsed = parseHash(hashEnv);
    if (!parsed) throw new Error('PEOPLE_PASSWORD_HASH est invalide. Génère-le avec : npm run hash-password');
    verify = (pw) => verifyPassword(parsed, pw);
    secretSource = hashEnv; mode = 'hash';
  } else if (plain) {
    const want = crypto.createHash('sha256').update(plain).digest();
    verify = (pw) => typeof pw === 'string' && crypto.timingSafeEqual(crypto.createHash('sha256').update(pw).digest(), want);
    secretSource = plain; mode = 'plain';
    warnings.push('Mot de passe fourni en clair (PEOPLE_PASSWORD). Préfère son empreinte dans PEOPLE_PASSWORD_HASH (npm run hash-password).');
  } else if (LOCAL_HOSTS.has(host)) {
    mode = 'off';
    warnings.push(`Démarrage sans mot de passe : l'app n'écoute que sur ${host}. Définis PEOPLE_PASSWORD_HASH pour l'exposer.`);
  } else {
    throw new Error(`Aucun mot de passe défini alors que l'app écoute sur ${host}. Définis PEOPLE_PASSWORD_HASH (généré avec : npm run hash-password).`);
  }
  // Les sessions sont liées au mot de passe : le changer les ferme toutes.
  let key = getSetting<string>('session_key');
  if (!key) { key = crypto.randomBytes(32).toString('hex'); setSetting('session_key', key); }
  const fingerprint = secretSource ? crypto.createHmac('sha256', key).update(secretSource).digest('hex') : null;
  const agentHex = (env.PEOPLE_AGENT_TOKEN_HASH || '').trim().toLowerCase();
  if (agentHex && !/^[0-9a-f]{64}$/.test(agentHex)) throw new Error('PEOPLE_AGENT_TOKEN_HASH doit être l\'empreinte SHA-256 du jeton (64 caractères hexadécimaux) : printf %s "$JETON" | shasum -a 256');
  return { mode, verify, fingerprint, warnings, agentTokenHash: agentHex ? Buffer.from(agentHex, 'hex') : null };
}

/**
 * Ce qu'un agent (le QG AyLabs) a le droit de faire avec son jeton : lire les proches et leurs
 * visites, cadeaux et calendrier ; ajouter ou modifier une visite. Jamais supprimer, jamais
 * l'administration (sauvegardes, Google, import/export), jamais les photos.
 */
export const AGENT_ROUTES: [method: string, re: RegExp][] = [
  ['GET', /^\/api\/contacts$/],
  ['GET', /^\/api\/contacts\/\d+$/],
  ['GET', /^\/api\/calendar$/],
  ['GET', /^\/api\/gifts(\/overview|\/\d+)?$/],
  ['GET', /^\/api\/christmases(\/\d+)?$/],
  ['POST', /^\/api\/visits$/],
  ['PUT', /^\/api\/visits\/\d+$/],
];

export const agentAllowed = (method: string, pathname: string): boolean =>
  AGENT_ROUTES.some(([m, re]) => m === method && re.test(pathname));

/** Le jeton envoyé en `Authorization: Bearer …` : `null` s'il n'y en a pas. */
export function bearer(req: IncomingMessage): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ''));
  return m ? m[1] : null;
}

const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex');

function readCookie(req: IncomingMessage): string | null {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=');
  }
  return null;
}

export function cookieHeader(token: string, { secure, maxAgeMs = SESSION_MS }: { secure: boolean; maxAgeMs?: number }): string {
  return `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(maxAgeMs / 1000)}${secure ? '; Secure' : ''}`;
}

export interface LoginResult { status: number; body: Record<string, unknown>; setCookie?: string; retryAfter?: number }

export function createAuth(conf: AuthConfig, { secure }: { secure: boolean }) {
  let failures = 0, lockedUntil = 0;

  const newSession = () => {
    const token = crypto.randomBytes(32).toString('hex');
    run('DELETE FROM sessions WHERE expires_at < ? OR fingerprint <> ?', Date.now(), conf.fingerprint);
    run('INSERT INTO sessions (token_hash, fingerprint, expires_at) VALUES (?,?,?)', sha(token), conf.fingerprint, Date.now() + SESSION_MS);
    return token;
  };

  return {
    required: conf.mode !== 'off',

    /** Le jeton d'agent est-il le bon ? (comparaison à temps constant de l'empreinte) */
    agent(token: string): boolean {
      if (!conf.agentTokenHash) return false;
      return crypto.timingSafeEqual(crypto.createHash('sha256').update(token).digest(), conf.agentTokenHash);
    },

    /** Renvoie { ok, setCookie? } pour une requête. */
    check(req: IncomingMessage): { ok: boolean; setCookie?: string } {
      if (conf.mode === 'off') return { ok: true };
      const token = readCookie(req);
      if (!token || !/^[0-9a-f]{64}$/.test(token)) return { ok: false };
      const s = get<{ token_hash: string; fingerprint: string; expires_at: number }>('SELECT * FROM sessions WHERE token_hash=?', sha(token));
      if (!s || s.fingerprint !== conf.fingerprint || s.expires_at < Date.now()) return { ok: false };
      const now = Date.now();
      if (s.expires_at - now < SESSION_MS - RENEW_AFTER_MS) {
        run('UPDATE sessions SET expires_at=? WHERE token_hash=?', now + SESSION_MS, s.token_hash);
        return { ok: true, setCookie: cookieHeader(token, { secure }) };
      }
      return { ok: true };
    },

    /** Renvoie { status, body, setCookie?, retryAfter? }. */
    login(password: unknown): LoginResult {
      if (conf.mode === 'off') return { status: 200, body: { ok: true } };
      const now = Date.now();
      if (now < lockedUntil) return { status: 429, body: { error: 'Trop d\'essais. Réessaie plus tard.' }, retryAfter: Math.ceil((lockedUntil - now) / 1000) };
      if (!conf.verify!(password)) {
        failures++;
        if (failures >= FREE_FAILURES) lockedUntil = now + Math.min(BASE_DELAY_MS * 2 ** (failures - FREE_FAILURES), MAX_DELAY_MS);
        return { status: 401, body: { error: 'Mot de passe incorrect.' } };
      }
      failures = 0; lockedUntil = 0;
      return { status: 200, body: { ok: true }, setCookie: cookieHeader(newSession(), { secure }) };
    },

    logout(req: IncomingMessage): string {
      const token = readCookie(req);
      if (token) run('DELETE FROM sessions WHERE token_hash=?', sha(token));
      return cookieHeader('', { secure, maxAgeMs: 0 });
    },
  };
}
