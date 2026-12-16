import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDailyColumnBars,
  buildDonutArcs,
  clampPct,
  niceAxisMax,
  pairedWidths,
  ringDash,
  sharePct,
  trackPosition,
  trendTone,
  turbidityScaleMax,
} from '../area-report-visuals.ts';

describe('area report visuals maths', () => {
  it('builds donut arcs that start at 12 o\'clock and add up to 100', () => {
    const arcs = buildDonutArcs([
      { key: 'a', label: 'A', value: 30 },
      { key: 'b', label: 'B', value: 10 },
      { key: 'zero', label: 'Zero', value: 0 },
    ]);
    assert.deepEqual(arcs.map((a) => a.key), ['a', 'b']);
    assert.equal(arcs[0].pct, 75);
    assert.equal(arcs[0].offset, 25);
    assert.equal(arcs[1].offset, -50);
    assert.equal(arcs.reduce((s, a) => s + a.pct, 0), 100);
    assert.equal(arcs[0].dash, '75.000 25.000');
  });

  it('folds slices beyond the limit into "Other"', () => {
    const slices = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((k, i) => ({ key: k, label: k.toUpperCase(), value: 10 - i }));
    const arcs = buildDonutArcs(slices, 4);
    assert.equal(arcs.length, 4);
    assert.equal(arcs[3].label, 'Other');
    assert.equal(arcs[3].value, 7 + 6 + 5 + 4);
  });

  it('returns no arcs for empty or non-positive input', () => {
    assert.deepEqual(buildDonutArcs([]), []);
    assert.deepEqual(buildDonutArcs([{ key: 'x', label: 'X', value: 0 }, { key: 'y', label: 'Y', value: Number.NaN }]), []);
  });

  it('clamps percentages and builds ring dashes', () => {
    assert.equal(clampPct(null), 0);
    assert.equal(clampPct(140), 100);
    assert.equal(clampPct(-5), 0);
    assert.equal(ringDash(62.5), '62.5 37.5');
    assert.equal(ringDash(null), '0 100');
  });

  it('scales paired bars against the larger value', () => {
    assert.deepEqual(pairedWidths(50, 100), { cur: 50, prev: 100 });
    assert.deepEqual(pairedWidths(0, 0), { cur: 0, prev: 0 });
    assert.deepEqual(pairedWidths(-3, 4), { cur: 0, prev: 100 });
  });

  it('computes shares, track positions and tones', () => {
    assert.equal(sharePct(590, 650), 90.8);
    assert.equal(sharePct(5, 0), null);
    assert.equal(trackPosition(5, 10), 50);
    assert.equal(trackPosition(null, 10), 0);
    assert.equal(trendTone(5, 3), 'good');
    assert.equal(trendTone(5, 3, true), 'bad');
    assert.equal(trendTone(2, 2), 'neutral');
    assert.equal(turbidityScaleMax(1.2, null), 6);
    assert.equal(turbidityScaleMax(8.4), 9);
  });

  it('rounds nice Y-axis bounds and builds daily column bar geometry with delivered/production fallback', () => {
    assert.equal(niceAxisMax(0), 100);
    assert.equal(niceAxisMax(840), 1000);
    assert.equal(niceAxisMax(1150), 2000);
    assert.equal(niceAxisMax(2100), 2500);

    const layout = buildDailyColumnBars([
      { date: '2026-12-14', rawM3: 200, deliveredM3: 150, distributedM3: 150, producedM3: 170, valueM3: 150, basis: 'delivered' },
      { date: '2026-12-15', rawM3: 300, deliveredM3: null, distributedM3: null, producedM3: 240, valueM3: 240, basis: 'production' },
      { date: '2026-12-16', rawM3: null, deliveredM3: null, distributedM3: null, producedM3: null, valueM3: null, basis: 'none' },
    ]);
    assert.equal(layout.scaleMax, 500); // ceiling for max 300 (Raw) across all 3 series
    assert.equal(layout.avgM3, 195);
    assert.equal(layout.peakM3, 240);
    assert.equal(layout.peakDate, '2026-12-15');
    assert.equal(layout.bars[0].basis, 'delivered');
    assert.equal(layout.bars[0].shortLabel, 'Mon 14');
    assert.equal(layout.bars[0].rawHeightPct, 40);
    assert.equal(layout.bars[0].heightPct, 30);
    assert.equal(layout.bars[0].distributedHeightPct, 30);
    assert.equal(layout.bars[1].basis, 'production');
    assert.equal(layout.bars[1].isPeak, true);
    assert.equal(layout.bars[2].valueM3, null);

    // Dense (> 14 day) month series uses day numbers to prevent tick label overlap
    const monthPoints = Array.from({ length: 20 }, (_, i) => ({
      date: `2026-12-${String(i + 1).padStart(2, '0')}`,
      rawM3: 120,
      deliveredM3: 100,
      distributedM3: 100,
      producedM3: 110,
      valueM3: 100,
      basis: 'delivered' as const,
    }));
    const dense = buildDailyColumnBars(monthPoints);
    assert.equal(dense.bars[0].shortLabel, 'Dec 1');
    assert.equal(dense.bars[1].shortLabel, '2');
  });
});
