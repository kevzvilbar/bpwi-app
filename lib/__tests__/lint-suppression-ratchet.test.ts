import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Lint suppressions and raw `<img>` / hard page loads are confined to two tiny wrappers, so they cannot spread:
 *  - `<img>` only in components/ui/RawImage.tsx (alt is required by its type). Use <RawImage> for signed, private or blob photos.
 *  - `window.location.href =` only in lib/hard-navigate.ts. Use hardNavigate() for full page loads.
 *  - `eslint-disable` (outside tests) only in RawImage, with a stated reason.
 */
const ALLOWED = new Set(['components/ui/RawImage.tsx', 'lib/hard-navigate.ts']);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const files = ['app', 'components', 'lib'].flatMap((d) => walk(path.resolve(d)));
const rel = (f: string) => path.relative(process.cwd(), f).split(path.sep).join('/');

function offenders(re: RegExp): string[] {
  return files.filter((f) => !ALLOWED.has(rel(f)) && re.test(fs.readFileSync(f, 'utf8'))).map(rel);
}

describe('lint suppression ratchet', () => {
  it('keeps raw <img> inside RawImage', () => assert.deepEqual(offenders(/<img[\s/>]/), []));
  it('keeps hard page loads inside hardNavigate', () => assert.deepEqual(offenders(/window\.location\.href\s*=/), []));
  it('keeps eslint-disable inside RawImage', () => assert.deepEqual(offenders(/eslint-disable/), []));
  it('gives every remaining suppression a reason', () => {
    const lines = fs.readFileSync('components/ui/RawImage.tsx', 'utf8').split('\n').filter((l) => l.includes('eslint-disable'));
    assert.ok(lines.length > 0 && lines.every((l) => l.includes(' -- ')));
  });
});
