import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildPumpFreqTimeline } from '../pump-freq-timeline.ts';
import { eventTimes, isStopped, lastDelta, loadPercent, nearestIndex, timelineToCsv, valueAt } from '../pump-freq-view.ts';

const SPECS = [
  { key: 'a', label: 'Raw Pump' },
  { key: 'b', label: 'Distribution Pump' },
];
const T = (h: number) => Date.UTC(2026, 11, 9, h);
const tl = buildPumpFreqTimeline(
  [
    { id: '1', at: new Date(T(0)).toISOString(), details: { a: 57, b: 45 } },
    { id: '2', at: new Date(T(4)).toISOString(), details: { a: 57, b: 0 } },
    { id: '3', at: new Date(T(8)).toISOString(), details: { a: 55, b: 42 } },
  ],
  SPECS,
);

describe('pump frequency view helpers', () => {
  it('reads the step value at any moment, and null before the first reading', () => {
    const raw = tl.series[0]!;
    assert.equal(valueAt(raw, T(-1)), null);
    assert.equal(valueAt(raw, T(0)), 57);
    assert.equal(valueAt(raw, T(7)), 57);
    assert.equal(valueAt(raw, T(8)), 55);
    assert.equal(valueAt(raw, T(99)), 55);
  });

  it('lists distinct read times and finds the nearest one', () => {
    const times = eventTimes(tl);
    assert.deepEqual(times, [T(0), T(4), T(8)]);
    assert.equal(nearestIndex(times, T(3)), 1);
    assert.equal(nearestIndex(times, T(100)), 2);
    assert.equal(nearestIndex([], T(1)), -1);
  });

  it('reports the latest signed change per pump', () => {
    assert.deepEqual(lastDelta(tl, 'a'), { from: 57, to: 55, delta: -2 });
    assert.deepEqual(lastDelta(tl, 'b'), { from: 0, to: 42, delta: 42 });
    assert.equal(lastDelta(buildPumpFreqTimeline([{ id: 'x', at: new Date(T(0)).toISOString(), details: { a: 50 } }], SPECS), 'a'), null);
  });

  it('turns frequency into a clamped percent of 60 Hz and spots stopped pumps', () => {
    assert.equal(loadPercent(30), 50);
    assert.equal(loadPercent(75), 100);
    assert.equal(loadPercent(null), 0);
    assert.equal(isStopped(0), true);
    assert.equal(isStopped(null), false);
    assert.equal(isStopped(12), false);
  });

  it('exports readings oldest first as CSV', () => {
    const csv = timelineToCsv(tl, (t) => new Date(t).toISOString().slice(11, 16));
    const lines = csv.split('\n');
    assert.equal(lines[0], 'When (Manila),Pump,Set frequency (Hz)');
    assert.equal(lines.length, 7);
    assert.equal(lines[1], '00:00,Distribution Pump,45');
    assert.equal(lines[2], '00:00,Raw Pump,57');
  });
});
