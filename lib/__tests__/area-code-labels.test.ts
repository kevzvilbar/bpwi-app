import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { PRESSURE_AREAS } from '../pressure.ts';

// PR2 (Deca Homes Pavia Resort and Residences 2) must be written as "PR2" everywhere users or reports see it.
// The mistaken alias is built from parts so this file does not match itself.
const ALIAS = 'PRR' + '2';
const ROOTS = ['app', 'components', 'lib'];
const SKIP = new Set(['node_modules', '.next', '__tests__']);

function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* sources(full);
    else if (/\.(tsx?|css)$/.test(name)) yield full;
  }
}

it('keeps PR2 as the only spelling of the Pavia Resort 2 area code in the UI', () => {
  assert.ok(PRESSURE_AREAS.includes('PR2'));
  const root = path.resolve(import.meta.dirname, '..', '..');
  const offenders = ROOTS.flatMap((r) => [...sources(path.join(root, r))])
    .filter((file) => readFileSync(file, 'utf8').includes(ALIAS));
  assert.deepEqual(offenders.map((f) => path.relative(root, f)), []);
});
