import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDailyChlorineUseSeries,
  buildDailyCountSeries,
  buildDailyMeterSeries,
  buildDailyWaterLossSeries,
  buildSparklineGeometry,
} from '../sparklines.ts';

describe('sparklines real-history helpers', () => {
  it('returns null geometry when fewer than 2 real finite points exist', () => {
    assert.equal(buildSparklineGeometry([]), null);
    assert.equal(buildSparklineGeometry([{ date: '2026-12-01', value: 12 }]), null);
    assert.equal(
      buildSparklineGeometry([
        { date: '2026-12-01', value: Number.NaN },
        { date: '2026-12-02', value: 14 },
      ]),
      null,
    );
  });

  it('computes SVG path, areaPath, range, and percentage delta across sorted points', () => {
    const geom = buildSparklineGeometry([
      { date: '2026-12-03', value: 150 },
      { date: '2026-12-01', value: 100 },
      { date: '2026-12-02', value: 125 },
    ]);
    assert.ok(geom);
    assert.equal(geom.count, 3);
    assert.equal(geom.startDate, '2026-12-01');
    assert.equal(geom.endDate, '2026-12-03');
    assert.equal(geom.min, 100);
    assert.equal(geom.max, 150);
    assert.equal(geom.latest, 150);
    assert.equal(geom.deltaPct, 50);
    assert.ok(geom.path.startsWith('M'));
    assert.ok(geom.areaPath.endsWith('Z'));
  });

  it('aggregates daily water loss and chlorine usage excluding transfers', () => {
    const loss = buildDailyWaterLossSeries([
      { activity_date: '2026-12-02', volumeM3: 18.5 },
      { activity_date: '2026-12-01', volumeM3: 10 },
      { activity_date: '2026-12-02', volumeM3: 4.5 },
      { activity_date: '2026-12-03', volumeM3: 0 },
    ]);
    assert.deepEqual(loss, [
      { date: '2026-12-01', value: 10 },
      { date: '2026-12-02', value: 23 },
    ]);

    const cl = buildDailyChlorineUseSeries([
      { movement_date: '2026-12-01', movement_type: 'activity_usage', quantity_delta: -5 },
      { movement_date: '2026-12-01', movement_type: 'transfer_out', quantity_delta: -45 },
      { movement_date: '2026-12-02', movement_type: 'manual_usage', quantity_delta: -3.5 },
      { movement_date: '2026-12-02', movement_type: 'delivery', quantity_delta: 45 },
    ]);
    assert.deepEqual(cl, [
      { date: '2026-12-01', value: 5 },
      { date: '2026-12-02', value: 3.5 },
    ]);

    const meters = buildDailyMeterSeries([
      { date: '2026-12-02', value: 1420 },
      { date: '2026-12-01', value: null },
      { date: '2026-12-03', value: 1495 },
    ]);
    assert.deepEqual(meters, [
      { date: '2026-12-02', value: 1420 },
      { date: '2026-12-03', value: 1495 },
    ]);

    const counts = buildDailyCountSeries(['2026-12-02', '2026-12-01', '2026-12-02']);
    assert.deepEqual(counts, [
      { date: '2026-12-01', value: 1 },
      { date: '2026-12-02', value: 2 },
    ]);
  });
});
