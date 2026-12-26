import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

/**
 * Ratchet for stylesheet debt: these counts may only go down. If one drops, lower its budget here.
 *  - !important: fix the selector or source order instead. mobile-floor.css is the one intended user.
 *  - literal font sizes under 12px: use var(--text-xs) or var(--text-2xs). What remains is print and
 *    paper-form type, plus markers smaller than 9px.
 */
const BUDGET = { important: 223, smallText: 150, lines: 15805 };

test('stylesheet debt does not grow', () => {
  const files = fs.readdirSync('app/styles').filter((f) => f.endsWith('.css'));
  const actual = { important: 0, smallText: 0, lines: 0 };
  for (const file of files) {
    const css = fs.readFileSync(`app/styles/${file}`, 'utf8');
    actual.lines += css.split('\n').length - 1;
    if (file !== 'mobile-floor.css') actual.important += css.match(/!important/g)?.length ?? 0;
    actual.smallText += [...css.matchAll(/font-size:\s*([\d.]+)px/g)].filter((m) => Number(m[1]) < 12).length;
  }
  for (const key of Object.keys(BUDGET) as Array<keyof typeof BUDGET>) {
    assert.ok(actual[key] <= BUDGET[key], `${key} grew from ${BUDGET[key]} to ${actual[key]}`);
  }
});

// Corner scale: 6 controls, 8 buttons and tiles, 12 cards, 16 dialogs, 999 pills; 2-4 for tiny marks.
test('stylesheet corners stay on the radius scale', () => {
  const scale = new Set(['0', '2', '3', '4', '6', '8', '12', '16', '999']);
  const files = [...fs.readdirSync('app/styles').filter((f) => f.endsWith('.css')).map((f) => `app/styles/${f}`), 'app/globals.css'];
  const off = files.flatMap((file) => [...fs.readFileSync(file, 'utf8').matchAll(/radius:\s*([^;}]+)/g)]
    .flatMap((m) => [...m[1].matchAll(/\b([\d.]+)px/g)])
    .filter((m) => !scale.has(m[1]))
    .map((m) => `${file}: ${m[0]}`));
  assert.deepEqual(off, []);
});
