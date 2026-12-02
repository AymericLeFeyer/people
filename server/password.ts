// Empreinte de mot de passe (scrypt). Format sans « $ », que docker-compose interpréterait :
//   scrypt:<N>:<r>:<p>:<sel base64url>:<empreinte base64url>
import crypto from 'node:crypto';

const KEYLEN = 64;
const PARAMS = { N: 16384, r: 8, p: 1 };

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(password), salt, KEYLEN, PARAMS);
  return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, salt.toString('base64url'), h.toString('base64url')].join(':');
}

/** Lit une empreinte ; renvoie null si le format est invalide. */
export interface ParsedHash { N: number; r: number; p: number; salt: Buffer; hash: Buffer }

export function parseHash(stored: string | null | undefined): ParsedHash | null {
  const parts = String(stored || '').trim().split(':');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  const salt = Buffer.from(parts[4], 'base64url');
  const hash = Buffer.from(parts[5], 'base64url');
  if (![N, r, p].every(Number.isInteger) || N < 2 || (N & (N - 1)) !== 0 || r < 1 || p < 1 || salt.length < 8 || hash.length < 16) return null;
  return { N, r, p, salt, hash };
}

export function verifyPassword(parsed: ParsedHash, password: unknown): boolean {
  if (typeof password !== 'string') return false;
  const h = crypto.scryptSync(password, parsed.salt, parsed.hash.length, { N: parsed.N, r: parsed.r, p: parsed.p, maxmem: 256 * parsed.N * parsed.r + 1024 * 1024 });
  return crypto.timingSafeEqual(h, parsed.hash);
}
