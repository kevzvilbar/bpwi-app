import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  labelStride,
  niceScale,
  plotMax,
  rowsToCsv,
  rowTotal,
  slugify,
  summarizeSeries,
  summarizeTotals,
  type ChartRow,
  type ChartSeries,
} from '../chart-utils.ts';

const A: ChartSeries = { key: 'a', label: 'Alpha', color: '#111' };
const B: ChartSeries = { key: 'b', label: 'Beta', color: '#222' };

const rows: ChartRow[] = [
  { date: '2026-12-01', values: { a: 10, b: 5 } },
  { date: '2026-12-02', values: { a: null, b: 7 } },
  { date: '2026-12-03', values: { a: 30, b: null } },
  { date: '2026-12-04', values: { a: null, b: null } },
];

describe('chart-utils niceScale', () => {
  it('rounds the maximum up to a clean step and always includes 0 and max', () => {
    const s = niceScale(87, 4);
    assert.equal(s.ticks[0], 0);
    assert.equal(s.ticks[s.ticks.length - 1], s.max);
    assert.ok(s.max >= 87);
    assert.deepEqual(s.ticks, [0, 25, 50, 75, 100]);
  });

  it('handles tiny, zero, negative and non-finite maxima without NaN', () => {
    for (const v of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const s = niceScale(v);
      assert.ok(Number.isFinite(s.max) && s.max > 0, `max for ${v}`);
      assert.ok(s.ticks.every(Number.isFinite));
    }
    const small = niceScale(0.07, 4);
    assert.ok(small.max >= 0.07 && small.max < 0.2);
  });

  it('does not accumulate floating point noise in ticks', () => {
    const s = niceScale(0.3, 3);
    assert.ok(s.ticks.every((t) => Number(t.toFixed(6)) === t));
  });
});

describe('chart-utils stats', () => {
  it('keeps missing days as null instead of zero', () => {
    const [a, b] = summarizeSeries(rows, [A, B]);
    assert.equal(a.total, 40);
    assert.equal(a.avg, 20);
    assert.equal(a.missing, 2);
    assert.deepEqual(a.peak, { value: 30, date: '2026-12-03' });
    assert.equal(a.latest, 30);
    assert.equal(b.total, 12);
    assert.equal(b.avg, 6);
    assert.equal(b.latest, 7);
  });

  it('returns null avg/peak/latest for a series with no data', () => {
    const [c] = summarizeSeries(rows, [{ key: 'zzz', label: 'None', color: '#000' }]);
    assert.equal(c.total, 0);
    assert.equal(c.avg, null);
    assert.equal(c.peak, null);
    assert.equal(c.latest, null);
    assert.equal(c.missing, 4);
  });

  it('computes stacked row totals only from present values', () => {
    assert.equal(rowTotal(rows[0], [A, B]), 15);
    assert.equal(rowTotal(rows[1], [A, B]), 7);
    assert.equal(rowTotal(rows[3], [A, B]), null);
    const t = summarizeTotals(rows, [A, B]);
    assert.equal(t.total, 52);
    assert.equal(t.avg, 52 / 3);
    assert.deepEqual(t.peak, { value: 30, date: '2026-12-03' });
    assert.equal(t.missing, 1);
  });

  it('plotMax uses stacked totals vs the tallest single value', () => {
    assert.equal(plotMax(rows, [A, B], true), 30);
    assert.equal(plotMax(rows, [A, B], false), 30);
    assert.equal(plotMax([{ date: 'x', values: { a: 4, b: 9 } }], [A, B], true), 13);
    assert.equal(plotMax([{ date: 'x', values: { a: 4, b: 9 } }], [A, B], false), 9);
  });
});

describe('chart-utils labels and CSV', () => {
  it('labelStride thins labels so they never overlap', () => {
    assert.equal(labelStride(40, 36), 1);
    assert.equal(labelStride(10, 36), 4);
    assert.equal(labelStride(0, 36), 1);
  });

  it('exports blanks for missing values and an optional total column', () => {
    const csv = rowsToCsv(rows, [A, B], true);
    const lines = csv.split('\n');
    assert.equal(lines[0], 'Date,Alpha,Beta,Total');
    assert.equal(lines[1], '2026-12-01,10,5,15');
    assert.equal(lines[2], '2026-12-02,,7,7');
    assert.equal(lines[4], '2026-12-04,,,');
  });

  it('quotes commas/quotes and neutralises spreadsheet formulas in labels', () => {
    const csv = rowsToCsv([{ date: '2026-12-01', values: { x: 1 } }], [
      { key: 'x', label: '=HYPERLINK("http://evil")', color: '#000' },
      { key: 'y', label: 'Cost, total', color: '#000' },
    ]);
    const header = csv.split('\n')[0];
    assert.ok(header.includes(`"'=HYPERLINK(""http://evil"")"`), header);
    assert.ok(header.includes('"Cost, total"'), header);
  });

  it('slugify yields safe file names', () => {
    assert.equal(slugify('Daily Cost Breakdown (₱)'), 'daily-cost-breakdown');
    assert.equal(slugify('###'), 'chart');
  });
});
