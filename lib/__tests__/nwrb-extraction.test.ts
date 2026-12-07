import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  NWRB_MONTH_NAMES,
  buildNwrbQuarterCsv,
  buildNwrbTwelveMonthRows,
  computeGrantUtilizationPct,
  computeGrantedPeriodVolumeM3,
  computeMonthlyConsumption,
  derivePaviaMonthlyReadingsFromDaily,
  evaluateMeterReplacementNotice,
  formatNwrbLongDate,
  formatNwrbNumber,
  formatNwrbShortMonthDay,
  isMissingNwrbSchemaError,
  resolveNwrbPeriod,
  resolveNwrbQuarterForMonth,
  type NwrbMeterReplacementRow,
  type NwrbMonthlyReadingRow,
  type NwrbSourceRow,
} from '../nwrb-extraction.ts';

function makeSource(overrides: Partial<NwrbSourceRow> = {}): NwrbSourceRow {
  return {
    id: 'src-1',
    organization_id: 'org-1',
    location_id: 'loc-1',
    source_name: 'Well 4 BAR',
    source_kind: 'groundwater',
    permit_type: 'water_permit',
    permit_no: '24681',
    purpose: 'Domestic / Municipal',
    granted_lps: 10,
    date_issued: '2019-06-15',
    source_location: 'Brgy. Balabag, Pavia, Iloilo',
    nwrb_tag_no: 'GW-4',
    latitude: '10.7751',
    longitude: '122.5412',
    permittee_override: null,
    meter_brand: 'Sensus',
    meter_serial_no: 'SN-1001',
    meter_size: '100 mm',
    is_meter_tested: true,
    test_result: 'Passed',
    date_tested: '2025-02-01',
    testing_lab: 'NWRB Accredited Lab',
    pavia_meter_column: null,
    is_active: true,
    sort_order: 1,
    ...overrides,
  };
}

describe('nwrb-extraction domain helpers', () => {
  it('resolves quarters, YTD, and custom NWRB periods accurately', () => {
    const q1 = resolveNwrbPeriod(2026, 'Q1');
    assert.equal(q1.startDate, '2026-01-01');
    assert.equal(q1.endDate, '2026-03-31');
    assert.deepEqual(q1.includedMonths, [1, 2, 3]);
    assert.equal(q1.dayCount, 90);
    assert.equal(q1.startMonthDay, 'Jan-01');
    assert.equal(q1.endMonthDay, 'Mar-31');

    const leapQ1 = resolveNwrbPeriod(2024, 'Q1');
    assert.equal(leapQ1.dayCount, 91);

    const q3 = resolveNwrbPeriod(2026, 'Q3');
    assert.deepEqual(q3.includedMonths, [7, 8, 9]);
    assert.equal(q3.dayCount, 92);

    const ytd = resolveNwrbPeriod(2026, 'YTD');
    assert.equal(ytd.includedMonths.length, 12);
    assert.equal(ytd.dayCount, 365);

    const custom = resolveNwrbPeriod(2026, 'CUSTOM', '2026-01-01', '2026-11-30');
    assert.equal(custom.startMonthDay, 'Jan-01');
    assert.equal(custom.endMonthDay, 'Nov-30');
    assert.equal(custom.includedMonths.length, 11);
    assert.equal(custom.includedMonths[10], 11);

    // Reversed custom dates normalize cleanly
    const swapped = resolveNwrbPeriod(2026, 'CUSTOM', '2026-11-30', '2026-01-01');
    assert.equal(swapped.startDate, '2026-01-01');
    assert.equal(swapped.endDate, '2026-11-30');

    assert.equal(resolveNwrbQuarterForMonth(1), 'Q1');
    assert.equal(resolveNwrbQuarterForMonth(5), 'Q2');
    assert.equal(resolveNwrbQuarterForMonth(9), 'Q3');
    assert.equal(resolveNwrbQuarterForMonth(12), 'Q4');
  });

  it('formats dates and numbers to match official NWRB cells', () => {
    assert.equal(formatNwrbNumber(2995), '2,995.00');
    assert.equal(formatNwrbNumber(1880), '1,880.00');
    assert.equal(formatNwrbNumber(0), '0.00');
    assert.equal(formatNwrbNumber(null), '');
    assert.deepEqual(formatNwrbShortMonthDay('2026-11-30'), { monthDay: 'Nov-30', year: '2026' });
    assert.equal(formatNwrbLongDate('2026-01-05'), 'Jan 5, 2026');
    assert.equal(formatNwrbLongDate(null), '');
    assert.equal(NWRB_MONTH_NAMES.length, 12);
    assert.equal(NWRB_MONTH_NAMES[0], 'JANUARY');
    assert.equal(NWRB_MONTH_NAMES[11], 'DECEMBER');
  });

  it('computes monthly consumption for normal, replacement-split, direct-only, and rollback cases', () => {
    const normal = computeMonthlyConsumption({ initialM3: 1000, finalM3: 2450.5 });
    assert.deepEqual(normal, { consumptionM3: 1450.5, hasReplacement: false, hasWarning: false });

    const rep: NwrbMeterReplacementRow = {
      id: 'rep-1',
      organization_id: 'org-1',
      source_id: 'src-1',
      date_replaced: '2026-06-14',
      old_serial_no: 'SN-1001',
      old_final_reading_m3: 5400,
      new_serial_no: 'SN-2002',
      new_initial_reading_m3: 12,
      reported_to_nwrb_at: null,
    };
    // (5400 - 5000) + (612 - 12) = 400 + 600 = 1000
    const split = computeMonthlyConsumption({
      initialM3: 5000,
      finalM3: 612,
      replacementsInMonth: [rep],
    });
    assert.deepEqual(split, { consumptionM3: 1000, hasReplacement: true, hasWarning: false });

    // Direct consumption-only entry (e.g., May = 2,995.00 with blank initial/final)
    const directOnly = computeMonthlyConsumption({
      initialM3: null,
      finalM3: null,
      directConsumptionM3: 2995,
    });
    assert.deepEqual(directOnly, { consumptionM3: 2995, hasReplacement: false, hasWarning: false });

    // Dial rolled back without a replacement record
    const rollback = computeMonthlyConsumption({ initialM3: 5000, finalM3: 120 });
    assert.equal(rollback.hasWarning, true);
    assert.equal(rollback.consumptionM3, null);
  });

  it('derives Pavia Plant monthly rows from daily snapshots with Dec carry-forward and reset flags', () => {
    const derived = derivePaviaMonthlyReadingsFromDaily(
      [
        { reading_date: '2025-12-31', intake_raw_m3: 10000, pre_mmf_m3: 9000, distribution_m3: 8000 },
        { reading_date: '2026-01-15', intake_raw_m3: 10500, pre_mmf_m3: null, distribution_m3: null },
        { reading_date: '2026-01-31', intake_raw_m3: 11200, pre_mmf_m3: null, distribution_m3: null },
        { reading_date: '2026-02-10', intake_raw_m3: 11500, pre_mmf_m3: null, distribution_m3: null },
        {
          reading_date: '2026-02-11',
          intake_raw_m3: 200,
          pre_mmf_m3: null,
          distribution_m3: null,
          meter_reset_flags: { intake_raw_m3: true },
        },
        { reading_date: '2026-02-28', intake_raw_m3: 750, pre_mmf_m3: null, distribution_m3: null },
      ],
      2026,
      'intake_raw_m3',
    );

    const jan = derived[0];
    assert.equal(jan.initialM3, 10000);
    assert.equal(jan.finalM3, 11200);
    assert.equal(jan.consumptionM3, 1200);
    assert.equal(jan.hasReset, false);

    const feb = derived[1];
    assert.equal(feb.initialM3, 11200);
    assert.equal(feb.finalM3, 750);
    // (11500 - 11200) + 200 + (750 - 200) = 300 + 200 + 550 = 1050
    assert.equal(feb.consumptionM3, 1050);
    assert.equal(feb.hasReset, true);
  });

  it('builds 12-month rows with carry-forward and period masking', () => {
    const readings: NwrbMonthlyReadingRow[] = [
      {
        organization_id: 'org-1',
        source_id: 'src-1',
        reading_year: 2026,
        reading_month: 1,
        reading_date: '2026-01-31',
        initial_m3: null,
        final_m3: 1500,
        consumption_m3: null,
        data_source: 'manual',
      },
      {
        organization_id: 'org-1',
        source_id: 'src-1',
        reading_year: 2026,
        reading_month: 5,
        reading_date: '2026-05-31',
        initial_m3: null,
        final_m3: null,
        consumption_m3: 2995,
        data_source: 'manual',
      },
      {
        organization_id: 'org-1',
        source_id: 'src-1',
        reading_year: 2026,
        reading_month: 7,
        reading_date: '2026-07-31',
        initial_m3: null,
        final_m3: 3380,
        consumption_m3: null,
        data_source: 'activity_log',
      },
    ];

    const rows = buildNwrbTwelveMonthRows({
      sourceId: 'src-1',
      year: 2026,
      includedMonths: [1, 2, 3, 4, 5, 6, 7],
      readings,
      priorDecFinalM3: 1000,
    });

    assert.equal(rows[0].initialM3, 1000);
    assert.equal(rows[0].finalM3, 1500);
    assert.equal(rows[0].consumptionM3, 500);

    // May is direct-only consumption
    assert.equal(rows[4].initialM3, null);
    assert.equal(rows[4].finalM3, null);
    assert.equal(rows[4].consumptionM3, 2995);

    // July carries forward Jan final (1500) since May had null final
    assert.equal(rows[6].initialM3, 1500);
    assert.equal(rows[6].finalM3, 3380);
    assert.equal(rows[6].consumptionM3, 1880);

    // Period masking hides outside months on single-quarter prints
    const q1Only = buildNwrbTwelveMonthRows({
      sourceId: 'src-1',
      year: 2026,
      includedMonths: [1, 2, 3],
      readings,
      priorDecFinalM3: 1000,
      onlyIncludePeriodValues: true,
    });
    assert.equal(q1Only[0].consumptionM3, 500);
    assert.equal(q1Only[4].consumptionM3, null);
    assert.equal(q1Only[6].consumptionM3, null);
  });

  it('calculates granted period allocation, utilization %, and 5-day meter notice status', () => {
    // 10 L/s * 86.4 m3/day * 90 days = 77,760 m3
    const granted = computeGrantedPeriodVolumeM3(10, 90);
    assert.equal(granted, 77760);
    assert.equal(computeGrantedPeriodVolumeM3(null, 90), null);

    assert.equal(computeGrantUtilizationPct(38880, 77760), 50);

    const dueSoon = evaluateMeterReplacementNotice(
      { date_replaced: '2026-06-10', reported_to_nwrb_at: null },
      '2026-06-14',
    );
    assert.equal(dueSoon.status, 'due_soon');
    assert.equal(dueSoon.daysElapsed, 4);
    assert.equal(dueSoon.daysRemaining, 1);

    const overdue = evaluateMeterReplacementNotice(
      { date_replaced: '2026-06-10', reported_to_nwrb_at: null },
      '2026-06-17',
    );
    assert.equal(overdue.status, 'overdue');
    assert.equal(overdue.daysElapsed, 7);

    const reported = evaluateMeterReplacementNotice(
      { date_replaced: '2026-06-10', reported_to_nwrb_at: '2026-06-12' },
      '2026-06-30',
    );
    assert.equal(reported.status, 'reported');
  });

  it('exports period CSV with proper escaping and identifies missing schema errors', () => {
    const period = resolveNwrbPeriod(2026, 'Q1');
    const src = makeSource({ source_name: 'Well, "Main" 4' });
    const rows = buildNwrbTwelveMonthRows({
      sourceId: src.id,
      year: 2026,
      includedMonths: period.includedMonths,
      readings: [
        {
          organization_id: 'org-1',
          source_id: src.id,
          reading_year: 2026,
          reading_month: 2,
          reading_date: '2026-02-28',
          initial_m3: 100,
          final_m3: 350,
          consumption_m3: 250,
          data_source: 'activity_log',
        },
      ],
    });

    const csv = buildNwrbQuarterCsv(period, [{ source: src, rows }]);
    const lines = csv.split('\n');
    assert.ok(lines.length >= 4);
    assert.ok(lines[0].startsWith('Period,Period Start,Period End,Source Name'));
    assert.ok(lines.some((l) => l.includes('"Well, ""Main"" 4"') && l.includes('FEBRUARY,100.00,350.00,250.00,activity_log,draft')));

    assert.equal(isMissingNwrbSchemaError({ code: '42P01', message: 'relation does not exist' }), true);
    assert.equal(isMissingNwrbSchemaError({ code: 'PGRST205', message: 'table missing' }), true);
    assert.equal(isMissingNwrbSchemaError({ message: 'nwrb_sources missing' }), true);
    assert.equal(isMissingNwrbSchemaError({ code: '23505', message: 'duplicate key' }), false);
  });
});
