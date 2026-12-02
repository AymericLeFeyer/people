// Configuration lue dans l'environnement.
export const PORT = Number(process.env.PORT || 3000);
export const HOST = process.env.HOST || '127.0.0.1'; // 0.0.0.0 dans Docker
export const PUBLIC_URL = (process.env.PUBLIC_URL || '').trim();
