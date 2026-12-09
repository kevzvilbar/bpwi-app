import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPumpFreqTimeline, formatHz } from '../pump-freq-timeline.ts';

const SPECS = [
  { key: 'raw', label: 'Raw' },
  { key: 'dist', label: 'Dist' },
];

test('records only real changes, not the baseline or repeats', () => {
  const tl = buildPumpFreqTimeline(
    [
      { id: 'a', at: '2026-12-09T00:00:00Z', details: { raw: 57, dist: 45 } },
      { id: 'b', at: '2026-12-09T04:00:00Z', details: { raw: 57, dist: 42 } },
      { id: 'c', at: '2026-12-09T08:00:00Z', details: { raw: '55', dist: 42 } },
    ],
    SPECS,
  );
  assert.equal(tl.changes.length, 2);
  assert.deepEqual(
    tl.changes.map((c) => [c.key, c.from, c.to, c.activityId]),
    [
      ['dist', 45, 42, 'b'],
      ['raw', 57, 55, 'c'],
    ],
  );
});

test('sorts unordered input and skips missing, blank and invalid values', () => {
  const tl = buildPumpFreqTimeline(
    [
      { id: 'late', at: '2026-12-09T10:00:00Z', details: { raw: 50 } },
      { id: 'bad', at: 'not-a-date', details: { raw: 1 } },
      { id: 'early', at: '2026-12-09T01:00:00Z', details: { raw: 48, dist: '' } },
      { id: 'nan', at: '2026-12-09T05:00:00Z', details: { raw: 'abc' } },
      { id: 'nul', at: '2026-12-09T06:00:00Z', details: null },
    ],
    SPECS,
  );
  assert.deepEqual(tl.series[0]!.points.map((p) => p.activityId), ['early', 'late']);
  assert.equal(tl.series[1]!.points.length, 0);
  assert.equal(tl.changes.length, 1);
  assert.equal(tl.range?.start, Date.parse('2026-12-09T01:00:00Z'));
});

test('empty input gives no range', () => {
  const tl = buildPumpFreqTimeline([], SPECS);
  assert.equal(tl.range, null);
  assert.equal(tl.changes.length, 0);
});

test('formatHz trims trailing zeros', () => {
  assert.equal(formatHz(44), '44');
  assert.equal(formatHz(44.5), '44.5');
  assert.equal(formatHz(44.04), '44');
});

import { summarizeLatest } from '../pump-freq-timeline.ts';

test('summarizeLatest reports the latest value and last change per pump', () => {
  const tl = buildPumpFreqTimeline(
    [
      { id: 'a', at: '2026-12-09T00:00:00Z', details: { raw: 57, dist: 45 } },
      { id: 'b', at: '2026-12-09T04:00:00Z', details: { raw: 57, dist: 42 } },
      { id: 'c', at: '2026-12-09T08:00:00Z', details: { raw: 57, dist: 42 } },
    ],
    [...SPECS, { key: 'none', label: 'None' }],
  );
  const [raw, dist, none] = summarizeLatest(tl);
  assert.equal(raw!.hz, 57);
  assert.equal(raw!.lastChangeAt, null);
  assert.equal(dist!.hz, 42);
  assert.equal(dist!.lastChangeAt, Date.parse('2026-12-09T04:00:00Z'));
  assert.equal(dist!.changeCount, 1);
  assert.equal(none!.hz, null);
});
