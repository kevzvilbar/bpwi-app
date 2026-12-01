import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWaterLossCsv,
  buildWaterLossTabulation,
  extractBackwashWaterLoss,
  extractFlushingWaterLoss,
  monthToDateRange,
  resolveWaterLossLocation,
  shiftMonth,
  type WaterLossRawRow,
} from '../water-loss-tabulation.ts';

describe('water-loss-tabulation date helpers', () => {
  it('computes month start and end dates accurately including leap years', () => {
    assert.deepEqual(monthToDateRange('2024-02'), { from: '2024-02-01', to: '2024-02-29' });
    assert.deepEqual(monthToDateRange('2026-02'), { from: '2026-02-01', to: '2026-02-28' });
    assert.deepEqual(monthToDateRange('2026-12'), { from: '2026-12-01', to: '2026-12-31' });
  });

  it('shifts months across year boundaries', () => {
    assert.equal(shiftMonth('2026-01', -1), '2025-12');
    assert.equal(shiftMonth('2026-12', 1), '2027-01');
  });
});

describe('extractBackwashWaterLoss', () => {
  it('extracts metered, orifice, bucket_test, legacy flow_rate, stored fallback, and missing volumes', () => {
    const metered = extractBackwashWaterLoss({
      backwashVolumeMode: 'metered',
      backwashMeterBefore: 1050.2,
      backwashMeterAfter: 1068.7,
    });
    assert.equal(metered.volumeM3, 18.5);
    assert.match(metered.methodLabel, /Water Meter/i);

    const orifice = extractBackwashWaterLoss({
      backwashVolumeMode: 'orifice',
      backwashPipeDiameterMm: 50,
      backwashOrificePressurePsi: 15,
      backwashDischargeCoeff: 0.6,
      backwashDurationMin: 30,
    });
    assert.ok(orifice.volumeM3 !== null && orifice.volumeM3 > 25);
    assert.match(orifice.methodLabel, /Pipe & Pressure/i);

    const bucket = extractBackwashWaterLoss({
      backwashVolumeMode: 'bucket_test',
      backwashContainerLiters: 20,
      backwashFillSeconds: 10,
      backwashDurationMin: 30,
    });
    assert.equal(bucket.volumeM3, 3.6);
    assert.match(bucket.methodLabel, /Bucket/i);

    const flowLegacy = extractBackwashWaterLoss({
      backwashVolumeMode: 'flow_rate',
      backwashFlowRate: 5,
      backwashFlowUnit: 'lps',
      backwashDurationMin: 20,
    });
    assert.equal(flowLegacy.volumeM3, 6);

    const storedOnly = extractBackwashWaterLoss({
      backwashVolumeM3: 12.34,
    });
    assert.equal(storedOnly.volumeM3, 12.34);

    const empty = extractBackwashWaterLoss({});
    assert.equal(empty.volumeM3, null);
    assert.equal(empty.methodLabel, 'Not recorded');
  });
});

describe('extractFlushingWaterLoss', () => {
  it('extracts mother meter, blow-off meters, Torricelli orifice, and missing flushing volumes', () => {
    const mother = extractFlushingWaterLoss({
      flushingMeterStatus: 'metered',
      flushingInitialRead: 1000,
      flushingFinalRead: 1045.5,
    });
    assert.equal(mother.volumeM3, 45.5);
    assert.equal(mother.methodLabel, 'Mother Meter');

    const blowOffMeters = extractFlushingWaterLoss({
      flushingMeterStatus: 'metered',
      blowOffs: [
        { name: 'BO-1', initialRead: 10, finalRead: 16.25 },
        { name: 'BO-2', initialRead: 20, finalRead: 25 },
      ],
    });
    assert.equal(blowOffMeters.volumeM3, 11.25);
    assert.equal(blowOffMeters.methodLabel, 'Blow-Off Meters');

    const orifice = extractFlushingWaterLoss({
      flushingMeterStatus: 'no_meter',
      blowOffs: [
        {
          name: 'BO-1',
          diameterMm: 50,
          pressurePsi: 20,
          dischargeCoeff: 0.6,
          durationMinutes: 15,
        },
      ],
    });
    assert.ok(orifice.volumeM3 !== null && orifice.volumeM3 > 10);
    assert.equal(orifice.methodLabel, 'Torricelli Orifice Calc');

    const empty = extractFlushingWaterLoss({ flushingMeterStatus: 'no_meter', blowOffs: [] });
    assert.equal(empty.volumeM3, null);
    assert.equal(empty.methodLabel, 'Not recorded');
  });
});

describe('buildWaterLossTabulation & buildWaterLossCsv', () => {
  const areaById = new Map([
    ['a-pl', { code: 'PL', name: 'Plant Operations' }],
    ['a-fd', { code: 'FD', name: 'Field Operations' }],
  ]);
  const opById = new Map([
    ['op-1', { full_name: 'Alice Santos' }],
    ['op-2', { full_name: 'Bob Reyes' }],
  ]);
  const profileById = new Map([['prof-1', { full_name: 'Kevin Vilbar' }]]);

  const rows: WaterLossRawRow[] = [
    {
      id: 'bw-1',
      activity_date: '2026-12-01',
      activity_type: 'backwash',
      status: 'verified',
      area_code_id: 'a-pl',
      site_or_well: 'Pavia Plant',
      lead_operator_id: 'op-1',
      verified_by: 'prof-1',
      details: { backwashVolumeMode: 'metered', backwashMeterBefore: 100, backwashMeterAfter: 118.5 },
      is_sample: false,
    },
    {
      id: 'fl-1',
      activity_date: '2026-12-01',
      activity_type: 'flushing',
      status: 'submitted',
      area_code_id: 'a-pl',
      site_or_well: '  pavia plant ',
      lead_operator_id: 'op-2',
      details: { flushingMeterStatus: 'metered', flushingInitialRead: 500, flushingFinalRead: 511.5 },
      is_sample: false,
    },
    {
      id: 'fl-2',
      activity_date: '2026-12-02',
      activity_type: 'flushing',
      status: 'verified',
      area_code_id: 'a-fd',
      site_or_well: 'BAR Phase 2',
      lead_operator_id: 'op-2',
      verified_by: 'prof-1',
      details: { flushingMeterStatus: 'metered', flushingInitialRead: 200, flushingFinalRead: 220 },
      is_sample: false,
    },
    {
      id: 'bw-legacy-missing',
      activity_date: '2026-12-02',
      activity_type: 'backwash',
      status: 'submitted',
      area_code_id: 'a-pl',
      site_or_well: null,
      lead_operator_id: 'op-1',
      details: { filterUnit: 'Wakeboard Plant' },
      is_sample: false,
    },
    {
      id: 'sample-ignored',
      activity_date: '2026-12-02',
      activity_type: 'backwash',
      status: 'verified',
      area_code_id: 'a-pl',
      site_or_well: 'Pavia Plant',
      lead_operator_id: 'op-1',
      details: { backwashVolumeMode: 'metered', backwashMeterBefore: 0, backwashMeterAfter: 999 },
      is_sample: true,
    },
    {
      id: 'other-type-ignored',
      activity_date: '2026-12-02',
      activity_type: 'pump_monitoring',
      status: 'verified',
      area_code_id: 'a-pl',
      site_or_well: 'Pavia Plant',
      lead_operator_id: 'op-1',
      details: {},
      is_sample: false,
    },
  ];

  it('resolves location with filterUnit fallback', () => {
    assert.equal(resolveWaterLossLocation(rows[3]), 'Wakeboard Plant');
    assert.equal(
      resolveWaterLossLocation({ activity_type: 'flushing', site_or_well: '', details: {} }),
      'Unspecified Location',
    );
  });

  it('aggregates separate backwash & flushing volumes by location, excluding samples & non-target types', () => {
    const tab = buildWaterLossTabulation(rows, { areaById, opById, profileById });
    assert.equal(tab.totals.backwashRuns, 2);
    assert.equal(tab.totals.backwashVolumeM3, 18.5);
    assert.equal(tab.totals.flushingRuns, 2);
    assert.equal(tab.totals.flushingVolumeM3, 31.5);
    assert.equal(tab.totals.totalRuns, 4);
    assert.equal(tab.totals.totalVolumeM3, 50);
    assert.equal(tab.totals.missingVolumeRuns, 1);
    assert.equal(tab.totals.locationCount, 3);

    const pavia = tab.byLocation.find((l) => l.location === 'Pavia Plant');
    assert.ok(pavia);
    assert.equal(pavia.backwashRuns, 1);
    assert.equal(pavia.backwashVolumeM3, 18.5);
    assert.equal(pavia.flushingRuns, 1);
    assert.equal(pavia.flushingVolumeM3, 11.5);
    assert.equal(pavia.totalVolumeM3, 30);
    assert.equal(pavia.sharePct, 60);
  });

  it('filters cleanly by type, location, and review status', () => {
    const bwOnly = buildWaterLossTabulation(rows, { typeFilter: 'backwash', areaById, opById, profileById });
    assert.equal(bwOnly.totals.totalRuns, 2);
    assert.equal(bwOnly.totals.flushingRuns, 0);
    assert.equal(bwOnly.totals.totalVolumeM3, 18.5);

    const paviaFlushing = buildWaterLossTabulation(rows, {
      typeFilter: 'flushing',
      locationFilter: 'PAVIA PLANT',
      areaById,
      opById,
      profileById,
    });
    assert.equal(paviaFlushing.entries.length, 1);
    assert.equal(paviaFlushing.totals.totalVolumeM3, 11.5);

    const verifiedOnly = buildWaterLossTabulation(rows, {
      statusFilter: 'verified',
      areaById,
      opById,
      profileById,
    });
    assert.equal(verifiedOnly.entries.length, 2);
    assert.equal(verifiedOnly.totals.totalVolumeM3, 38.5);
  });

  it('generates CSV with location summary, detailed rows, and formula-injection escaping', () => {
    const formulaRow: WaterLossRawRow = {
      id: 'formula-1',
      activity_date: '2026-12-01',
      activity_type: 'backwash',
      status: 'verified',
      area_code_id: 'a-pl',
      site_or_well: '=SUM(A1:A2)',
      lead_operator_id: 'op-1',
      details: { backwashVolumeMode: 'metered', backwashMeterBefore: 10, backwashMeterAfter: 15 },
      is_sample: false,
    };
    const tab = buildWaterLossTabulation([...rows.slice(0, 2), formulaRow], { areaById, opById, profileById });
    const csv = buildWaterLossCsv(tab, {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      typeFilter: 'all',
      locationFilter: 'all',
      statusFilter: 'all',
    });
    assert.match(csv, /SUMMARY BY LOCATION/);
    assert.match(csv, /DETAILED BACKWASH & FLUSHING LOGS/);
    assert.match(csv, /GRAND TOTAL/);
    assert.match(csv, /'=SUM\(A1:A2\)/);
  });
});
