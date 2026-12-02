// Appels à l'API : JSON, erreurs lisibles, et retour à l'écran de connexion si la session a expiré.
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export const AUTH_LOST = 'people:auth-lost';

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(path, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/api/login') window.dispatchEvent(new Event(AUTH_LOST));
  if (!r.ok) throw new ApiError(r.status, (j as { error?: string }).error || `Erreur ${r.status}`);
  return j as T;
}
