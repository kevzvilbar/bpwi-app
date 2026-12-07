import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('phone floor stylesheet', () => {
  it('is imported last so earlier base rules cannot override it', () => {
    const imports = [...read('app/globals.css').matchAll(/@import '\.\/styles\/([^']+)'/g)].map((m) => m[1]);
    assert.equal(imports.at(-1), 'mobile-floor.css');
  });

  it('lifts every inline font size below 12px in both SSR and client serialisations', () => {
    const css = read('app/styles/mobile-floor.css');
    for (const size of ['8', '8.5', '9', '9.5', '10', '10.5', '11', '11.5']) {
      assert.ok(css.includes(`[style*="font-size:${size}px"]`), `missing SSR form for ${size}px`);
      assert.ok(css.includes(`[style*="font-size: ${size}px"]`), `missing client form for ${size}px`);
    }
  });

  it('is screen-only, phone-only and leaves report sheets alone', () => {
    const css = read('app/styles/mobile-floor.css');
    assert.match(css, /@media screen and \(max-width: 768px\)/);
    assert.ok(css.includes('.report-sheet'));
    assert.ok(css.includes('.bpwi-printable-overlay'));
  });

  it('covers the Schedule screen controls, which previously stayed at 36px / 28px', () => {
    const css = read('app/styles/mobile-floor.css');
    for (const sel of ['.mobile-roster-tab', '.mobile-shift-pill', '.mobile-day-nav-btn', '.pm-chip-pill']) {
      assert.ok(css.includes(sel), `floor should mention ${sel}`);
    }
    // The base rule pins `height: 36px`, so min-height alone would not raise the pill.
    assert.match(css, /\.mobile-shift-pill\s*\{[^}]*height: 44px !important/);
  });

  it('uses 16px text in form fields so iOS does not zoom on focus', () => {
    const css = read('app/styles/mobile-floor.css');
    assert.match(css, /\.input,\s*select\.input,\s*textarea\.input\s*\{[^}]*font-size: 16px !important/);
  });
});
