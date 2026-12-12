/**
 * Type-safety escape-hatch ratchet.
 *
 * Keeps `as any`, `as never`, and `as unknown as` casts from creeping back into
 * production code under `app/`, `components/`, and `lib/` (tests excluded).
 *
 * - `as any`: strictly 0.
 * - `as never`: strictly 0 (eliminated from 6 in Step 4).
 * - `as unknown as`: ratcheted at 12 (down from 73; zero remaining in components/).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const AS_UNKNOWN_AS_BASELINE = 12;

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

describe('type-safety escape-hatch ratchet', () => {
  const files = [
    ...walkCodeFiles(path.join(ROOT, 'app')),
    ...walkCodeFiles(path.join(ROOT, 'components')),
    ...walkCodeFiles(path.join(ROOT, 'lib')),
  ];

  it('contains zero "as any" casts in production code', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, idx) => {
        if (/\bas\s+any\b/.test(line)) {
          offenders.push(`${path.relative(ROOT, file)}:${idx + 1}`);
        }
      });
    }
    assert.deepEqual(offenders, [], `Found prohibited "as any" casts:\n${offenders.join('\n')}`);
  });

  it('contains zero "as never" casts in production code', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, idx) => {
        if (/\bas\s+never\b/.test(line)) {
          offenders.push(`${path.relative(ROOT, file)}:${idx + 1}`);
        }
      });
    }
    assert.deepEqual(offenders, [], `Found prohibited "as never" casts:\n${offenders.join('\n')}`);
  });

  it(`does not exceed ${AS_UNKNOWN_AS_BASELINE} "as unknown as" casts in production code`, () => {
    let total = 0;
    const sites: string[] = [];
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      const matches = src.match(/\bas\s+unknown\s+as\b/g);
      if (matches) {
        total += matches.length;
        sites.push(`${path.relative(ROOT, file)}: ${matches.length}`);
      }
    }
    assert.ok(
      total <= AS_UNKNOWN_AS_BASELINE,
      `"as unknown as" casts grew to ${total} (baseline ${AS_UNKNOWN_AS_BASELINE}):\n${sites.join('\n')}`,
    );
  });
});
