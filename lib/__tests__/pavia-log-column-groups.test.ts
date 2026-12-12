import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

/**
 * The Pavia daily log hides columns with CSS keyed on `data-show`. A tab whose group has no rule
 * (it happened with "Quality") silently shows every column, so each group must have one.
 */
describe('Pavia daily log column groups', () => {
  const source = fs.readFileSync(path.join(ROOT, 'components/pavia-plant/PaviaPlantDailyLogSection.tsx'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'app/styles/primitives.css'), 'utf8');
  const union = /type ColumnGroup = ([^;]+);/.exec(source)?.[1] ?? '';
  const groups = [...union.matchAll(/'([a-z]+)'/g)].map((m) => m[1]).filter((g) => g !== 'all');

  it('finds the column groups in the component', () => {
    assert.ok(groups.length >= 5, `expected at least 5 groups, got ${groups.join(', ')}`);
    assert.ok(groups.includes('quality'));
  });

  it('has a hide-other-groups CSS rule for every group tab (all shows everything)', () => {
    for (const g of groups) {
      const rule = `.pavia-log-table[data-show='${g}'] [data-col-group]:not([data-col-group='${g}'])`;
      assert.ok(css.includes(rule), `missing CSS rule for the "${g}" tab`);
    }
  });
});
