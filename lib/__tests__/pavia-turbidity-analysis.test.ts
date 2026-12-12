import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeTurbidity,
  clampAnalysisRange,
  fitTrend,
  median,
  rollingRange,
  type TurbidityDayInput,
} from '../pavia-turbidity-analysis.ts';

const day = (date: string, over: Partial<TurbidityDayInput> = {}): TurbidityDayInput => ({
  date,
  rawTurbidityNtu: 20,
  pacDoseMgL: 10,
  recoveryPct: 80,
  meterWindow: 'complete',
  meterSpanDays: 1,
  ...over,
});

describe('turbidity analysis', () => {
  it('pairs only days that have both values and counts the rest as excluded', () => {
    const r = analyzeTurbidity(
      [day('2026-01-01'), day('2026-01-02', { pacDoseMgL: null }), day('2026-01-03', { rawTurbidityNtu: null }), day('2026-01-04', { pacDoseMgL: null, rawTurbidityNtu: null })],
      'pacDoseMgL',
    );
    assert.equal(r.points.length, 1);
    assert.equal(r.excluded, 2);
  });

  it('skips pending, incomplete and multi-day windows', () => {
    const r = analyzeTurbidity(
      [day('2026-01-01', { meterWindow: 'pending' }), day('2026-01-02', { meterWindow: 'incomplete' }), day('2026-01-03', { meterSpanDays: 2 }), day('2026-01-04')],
      'recoveryPct',
    );
    assert.equal(r.points.length, 1);
    assert.equal(r.skippedWindow, 3);
  });

  it('puts boundary values in the upper band and takes the median per band', () => {
    const days = [5, 10, 24.9, 25, 100, 250].map((t, i) => day(`2026-02-0${i + 1}`, { rawTurbidityNtu: t, pacDoseMgL: i + 1 }));
    const bands = analyzeTurbidity(days, 'pacDoseMgL').bands;
    assert.deepEqual(bands.map((b) => b.days), [1, 2, 1, 0, 2]);
    assert.equal(bands[1].median, 2.5);
    assert.equal(bands[3].median, null);
    assert.equal(bands[4].median, 5.5);
  });

  it('draws a trend line only with enough days and a spread of turbidity', () => {
    const few = Array.from({ length: 9 }, (_, i) => ({ x: i, y: 2 * i + 1 }));
    assert.equal(fitTrend(few), null);
    const ok = Array.from({ length: 10 }, (_, i) => ({ x: i, y: 2 * i + 1 }));
    const t = fitTrend(ok);
    assert.ok(t);
    assert.ok(Math.abs(t.slope - 2) < 1e-9 && Math.abs(t.intercept - 1) < 1e-9 && Math.abs(t.r2 - 1) < 1e-9);
    assert.equal(fitTrend(Array.from({ length: 12 }, (_, i) => ({ x: 5, y: i }))), null);
  });

  it('computes medians', () => {
    assert.equal(median([]), null);
    assert.equal(median([3, 1, 2]), 2);
    assert.equal(median([4, 1, 2, 3]), 2.5);
  });

  it('builds a rolling window and clamps long ranges', () => {
    assert.deepEqual(rollingRange('2026-12-12', 12), { from: '2025-12-13', to: '2026-12-12' });
    assert.deepEqual(rollingRange('2026-03-31', 1), { from: '2026-03-01', to: '2026-03-31' });
    assert.deepEqual(rollingRange('2028-02-29', 12), { from: '2027-03-01', to: '2028-02-29' });
    assert.deepEqual(clampAnalysisRange('2026-06-01', '2026-01-01'), { from: '2026-01-01', to: '2026-06-01', clamped: false });
    const c = clampAnalysisRange('2020-01-01', '2026-12-12');
    assert.equal(c.clamped, true);
    assert.equal(c.from, '2024-12-13');
  });
});
