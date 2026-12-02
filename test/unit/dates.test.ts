import { test, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// logic.js ouvre la base au chargement : on lui donne un dossier jetable.
let nextBirthday;
before(async () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'people-unit-'));
  ({ nextBirthday } = await import('../../server/logic.ts'));
});

const on = (y: number, m: number, d: number) => new Date(y, m - 1, d);

describe('prochain anniversaire', () => {
  test('plus tard dans l\'année', () => {
    assert.deepEqual(nextBirthday({ birth_month: 6, birth_day: 15, birth_year: 1990 }, on(2026, 3, 1)),
      { date: '2026-06-15', year: 2026, days: 106, turning: 36 });
  });

  test('aujourd\'hui même : 0 jour', () => {
    assert.equal(nextBirthday({ birth_month: 3, birth_day: 1 }, on(2026, 3, 1)).days, 0);
  });

  test('déjà passé cette année : l\'an prochain', () => {
    assert.deepEqual(nextBirthday({ birth_month: 1, birth_day: 2, birth_year: 2000 }, on(2026, 12, 30)),
      { date: '2027-01-02', year: 2027, days: 3, turning: 27 });
  });

  test('un 29 février est fêté le 28 les années non bissextiles', () => {
    assert.equal(nextBirthday({ birth_month: 2, birth_day: 29 }, on(2026, 1, 1)).date, '2026-02-28');
    assert.equal(nextBirthday({ birth_month: 2, birth_day: 29 }, on(2028, 1, 1)).date, '2028-02-29');
  });

  test('sans année de naissance, pas d\'âge ; sans date, pas d\'anniversaire', () => {
    assert.equal(nextBirthday({ birth_month: 5, birth_day: 5 }, on(2026, 1, 1)).turning, null);
    assert.equal(nextBirthday({ birth_month: 5 }, on(2026, 1, 1)), null);
  });
});
