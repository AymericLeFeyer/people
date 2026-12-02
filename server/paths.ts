// Emplacements des données (base, photos, sauvegardes).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(here, '..', 'data'));
export const PHOTO_DIR = path.join(DATA_DIR, 'photos');
export const BACKUP_DIR = path.join(DATA_DIR, 'backups');
fs.mkdirSync(PHOTO_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

/** Extensions de photo acceptées : seules celles-ci sont servies. */
export const PHOTO_EXTS = new Set(['png', 'jpg', 'webp']);
