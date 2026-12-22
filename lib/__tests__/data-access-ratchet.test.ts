/**
 * Data-access discipline ratchet.
 *
 * 1. Zero `.select('*')` calls anywhere under `app/`, `components/`, or `lib/`
 *    (excluding tests). Always specify explicit column projections from
 *    `lib/query-columns.ts` so over-fetching and schema drift are caught early.
 * 2. Ratchet direct `supabaseBrowser()` call sites inside `components/` so new
 *    data access goes through typed `lib/*-api.ts` helpers instead of growing
 *    inline PostgREST queries inside UI components.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DIRECT_BROWSER_QUERY_BASELINE = 0;

function walkCodeFiles(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules' || entry.name === '.next') continue;
      out.push(...walkCodeFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('data-access discipline ratchet', () => {
  it('contains zero .select("*") calls in production app/, components/, and lib/ code', () => {
    const files = [
      ...walkCodeFiles(path.join(ROOT, 'app')),
      ...walkCodeFiles(path.join(ROOT, 'components')),
      ...walkCodeFiles(path.join(ROOT, 'lib')),
    ];
    const offenders: string[] = [];
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      const lines = src.split('\n');
      lines.forEach((line, idx) => {
        // A bare `.select()` on a query returns every column too, so it counts the same as `*`.
        if (/\.select\(\s*['"]\*['"]\s*\)|(?:^\s*|\))\.select\(\s*\)/.test(line)) {
          offenders.push(`${path.relative(ROOT, file)}:${idx + 1}`);
        }
      });
    }
    assert.deepEqual(
      offenders,
      [],
      `Found prohibited .select('*') queries; use explicit column lists from lib/query-columns.ts:\n${offenders.join('\n')}`,
    );
  });

  it(`does not exceed ${DIRECT_BROWSER_QUERY_BASELINE} direct supabaseBrowser() call sites in components/`, () => {
    const files = walkCodeFiles(path.join(ROOT, 'components'));
    let total = 0;
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      const matches = src.match(/\bsupabaseBrowser\s*\(/g);
      if (matches) total += matches.length;
    }
    assert.ok(
      total <= DIRECT_BROWSER_QUERY_BASELINE,
      `Direct supabaseBrowser() calls in components/ grew to ${total} (baseline ${DIRECT_BROWSER_QUERY_BASELINE}). Extract data access to a typed lib/*-api.ts module.`,
    );
  });

  it('keeps table queries, RPCs and channel creation out of UI components', () => {
    const files = walkCodeFiles(path.join(ROOT, 'components'));
    const offenders: string[] = [];
    for (const file of files) {
      const rel = path.relative(ROOT, file).split(path.sep).join('/');
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, idx) => {
        if (/(?<!\bArray)\.from\s*\(|\.(?:rpc|channel)\s*\(/.test(line)) {
          offenders.push(`${rel}:${idx + 1}`);
        }
      });
    }
    assert.deepEqual(
      offenders,
      [],
      `Found inline Supabase queries or subscriptions in UI components; move data access into lib/*-api.ts:\n${offenders.join('\n')}`,
    );
  });
});
