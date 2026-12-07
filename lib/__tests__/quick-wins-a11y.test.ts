import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const token = (css: string, name: string) => new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css)?.[1] as string;

describe('quick-win accessibility fixes', () => {
  const tokens = read('app/styles/tokens.css');

  it('pending badge text passes 4.5:1 in light mode and dark mode', () => {
    const light = tokens.split("[data-theme='dark']")[0];
    assert.ok(ratio(token(light, '--badge-bg'), token(light, '--badge-fg')) >= 4.5);
    const dark = tokens.split("[data-theme='dark'] {")[1].split('}')[0];
    assert.ok(ratio(token(dark, '--badge-bg'), token(dark, '--badge-fg')) >= 4.5);
  });

  it('light input border reaches 3:1 on white and on the page background', () => {
    const b = token(tokens, '--input-border');
    assert.ok(ratio(b, '#ffffff') >= 3);
    assert.ok(ratio(b, '#f6f6f4') >= 3);
  });

  it('native form controls use the input border token', () => {
    assert.match(read('app/styles/base.css'), /border: 1px solid var\(--input-border, var\(--border\)\)/);
  });

  it('never puts a micro sign in a CSS-uppercased stat label (µ uppercases to Greek capital Mu)', () => {
    const dash = read('components/pavia-plant/PaviaPlantDashboard.tsx');
    assert.ok(!/<StatCard[^>]*label="[^"]*µ/.test(dash));
  });

  it('layout exposes a skip link target', () => {
    assert.match(read('app/layout.tsx'), /id="main-content"/);
  });

  it('PM day buttons are announced with a readable date, not an ISO string', () => {
    assert.ok(!read('components/PmPlanner.tsx').includes('aria-label={`${d}'));
  });
});
