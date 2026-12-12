import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Ratchet for inline `style={{ ... }}` debt (see HANDOVER "Technical debt"). Inline styles force
 * `style-src 'unsafe-inline'` in lib/csp.ts, so the count may only go down.
 *  - Went up?   Move the styling into app/styles/*.css (or an existing component class) instead.
 *  - Went down? Great: lower BASELINE below to the new count so the gain cannot silently regress.
 * Counts source lines containing `style={{` in .tsx files under app/ and components/ (tests excluded).
 */
const BASELINE = 1384;

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

describe('inline style ratchet', () => {
  it('does not exceed (or silently undercut) the recorded baseline', () => {
    let count = 0;
    for (const root of ['app', 'components']) {
      for (const file of walk(path.resolve(root))) {
        for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
          if (line.includes('style={{')) count += 1;
        }
      }
    }
    assert.ok(count <= BASELINE, `Inline style props grew from ${BASELINE} to ${count}; use CSS classes instead.`);
    assert.equal(count, BASELINE, `Inline style props dropped to ${count}; lower BASELINE in this test from ${BASELINE} to ${count}.`);
  });
});
