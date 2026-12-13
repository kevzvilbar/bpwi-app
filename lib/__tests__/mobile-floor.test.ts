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

  it('keeps the Pavia subtitle for screen readers while hiding it visually on phones', () => {
    const css = read('app/styles/mobile-floor.css');
    assert.match(css, /\.pavia-page-header \.page-subtitle\s*\{[^}]*clip: rect\(0 0 0 0\)/);
    assert.ok(read('components/pavia-plant/PaviaPlantHeaderBar.tsx').includes('className="pavia-page-header"'));
    assert.ok(!/\.pavia-page-header \.page-subtitle\s*\{[^}]*display:\s*none/.test(css), 'display:none would hide it from screen readers');
  });

  it('fades the edge of scrolling tab and chip rows only where scroll-driven animations exist', () => {
    const css = read('app/styles/mobile-floor.css');
    assert.match(css, /@supports \(animation-timeline: scroll\(\)\)/);
    assert.match(css, /\.mobile-scroll-tabs,\s*\.pm-chip-strip\s*\{/);
    // Registered with a 0px initial value so rows that do not overflow get no fade.
    assert.match(css, /@property --fade-r\s*\{[^}]*initial-value: 0px/);
  });

  it('keeps the day-nav grid columns in step with the 44px arrow buttons', () => {
    const css = read('app/styles/mobile-floor.css');
    assert.match(css, /\.mobile-day-nav-btn\s*\{[^}]*width: 44px !important/);
    assert.match(css, /\.mobile-day-strip-row\s*\{[^}]*grid-template-columns: 44px minmax\(0, 1fr\) 44px/);
  });

  it('keeps an h1 for screen readers on tablet/phone instead of display:none', () => {
    const floor = read('app/styles/mobile-floor.css');
    assert.match(floor, /\.pm-month-heading\s*\{[^}]*clip: rect\(0, 0, 0, 0\)/);
    assert.ok(!read('components/PmPlanner.tsx').includes('page-title desktop-only'), 'PM h1 must not be desktop-only');
    const prim = `${read('app/styles/mobile-and-field.css')}\n${read('app/styles/monitor-and-activities.css')}`;
    assert.ok(!/\.activities-monitor-header \.page-title,\s*\.activities-monitor-header \.page-subtitle\s*\{\s*display: none/.test(prim));
  });

  it('gives sidebar grids a minmax(0, 1fr) column so a nowrap badge cannot widen the rail', () => {
    const css = read('app/styles/shell-and-ui.css');
    for (const sel of ['.sidebar-nav', '.sidebar-section', '.sidebar-nav-list']) {
      const re = new RegExp(`\\${sel.replace('.', '.')}\\s*\\{[^}]*grid-template-columns: minmax\\(0, 1fr\\)`);
      assert.match(css, re, `${sel} needs grid-template-columns: minmax(0, 1fr)`);
    }
  });
});
