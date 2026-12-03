import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPaviaPlantCsv,
  buildPaviaPlantSummary,
  computeMeterDelta,
  resolveEffectiveRates,
  type PaviaCostRateRow,
  type PaviaDailyReadingRow,
  type PaviaPlantActivityRow,
} from '../pavia-plant-ops.ts';

describe('pavia-plant-ops engine', () => {
  it('computes normal meter deltas, catches negative typos, and handles meter replacement rollovers', () => {
    assert.deepEqual(computeMeterDelta(1000, 1125), {
      delta: 125,
      isNegativeAnomaly: false,
      wasReset: false,
    });

    assert.deepEqual(computeMeterDelta(1000, 900), {
      delta: null,
      isNegativeAnomaly: true,
      wasReset: false,
    });

    // Old meter went 1000 -> 1040 before swap; new meter started at 0 and ended at 80 => 120
    assert.deepEqual(
      computeMeterDelta(1000, 80, { replaced: true, prevFinalReading: 1040, newStartReading: 0 }),
      {
        delta: 120,
        isNegativeAnomaly: false,
        wasReset: true,
      },
    );
  });

  it('resolves effective-dated tariff rates and falls back to Inventory unit costs when overrides are null', () => {
    const rates: PaviaCostRateRow[] = [
      {
        id: 'r-1',
        effective_date: '2026-12-01',
        power_rate_per_kwh: 10,
        power_meter_multiplier: 20,
        pac_cost_per_kg: 40,
        polymer_cost_per_kg: null,
        chlorine_gran_cost_per_kg: null,
        chlorine_liq_cost_per_l: null,
        bag_filter_5um_cost_per_pc: null,
      },
      {
        id: 'r-2',
        effective_date: '2026-12-10',
        power_rate_per_kwh: 12,
        power_meter_multiplier: 20,
        pac_cost_per_kg: 45,
        polymer_cost_per_kg: null,
        chlorine_gran_cost_per_kg: null,
        chlorine_liq_cost_per_l: null,
        bag_filter_5um_cost_per_pc: 300,
      },
    ];
    const invCosts = new Map([
      ['POLYMER_CATIONIC', 180],
      ['CHLORINE_GRAN', 150],
      ['BAG_FILTER_5UM', 250],
    ]);

    const dec05 = resolveEffectiveRates('2026-12-05', rates, invCosts);
    assert.equal(dec05.powerRatePerKwh, 10);
    assert.equal(dec05.powerMeterMultiplier, 20);
    assert.equal(dec05.pacCostPerKg, 40);
    assert.equal(dec05.polymerCostPerKg, 180);
    assert.equal(dec05.bagFilter5umCostPerPc, 250);

    const dec12 = resolveEffectiveRates('2026-12-12', rates, invCosts);
    assert.equal(dec12.powerRatePerKwh, 12);
    assert.equal(dec12.pacCostPerKg, 45);
    assert.equal(dec12.bagFilter5umCostPerPc, 300);
  });

  it('wires Pavia Plant meters, chemicals, backwash, and New-only bag filters into Water Balance & Costing', () => {
    const prior: PaviaDailyReadingRow = {
      id: 'rd-0',
      reading_date: '2026-11-30',
      reading_time: '08:00',
      power_meter_kwh: 100,
      intake_raw_m3: 1000,
      pre_mmf_m3: 900,
      post_bf_product_m3: 800,
      distribution_m3: 700,
      free_water_m3: 50,
    };
    const readings: PaviaDailyReadingRow[] = [
      {
        id: 'rd-1',
        reading_date: '2026-12-01',
        reading_time: '08:00',
        power_meter_kwh: 120, // raw +20 kWh * mult 10 = 200 kWh
        intake_raw_m3: 1500, // +500 m3
        pre_mmf_m3: 1380, // +480 m3 -> Clarifier loss = 20 m3
        post_bf_product_m3: 1255, // +455 m3
        distribution_m3: 1120, // +420 m3
        free_water_m3: 70, // +20 m3 -> Total delivered = 440 m3
      },
    ];
    const activities: PaviaPlantActivityRow[] = [
      {
        id: 'a-chem',
        activity_date: '2026-12-01',
        activity_type: 'chemical_dosing',
        site_or_well: 'Pavia Plant',
        details: { pacAmount: 1, pacUnit: 'sacks', pacKg: 25, polymerAmount: 2, polymerUnit: 'kg', polymerKg: 2 },
        is_sample: false,
      },
      {
        id: 'a-cl',
        activity_date: '2026-12-01',
        activity_type: 'chlorine_refill',
        site_or_well: 'Pavia Plant',
        details: { chemicalType: 'Calcium Hypochlorite 70% (Granules)', amountAdded: 3, amountUnit: 'kg' },
        is_sample: false,
      },
      {
        id: 'a-bw',
        activity_date: '2026-12-01',
        activity_type: 'backwash',
        site_or_well: 'Pavia Plant',
        details: { backwashVolumeMode: 'metered', backwashMeterBefore: 10, backwashMeterAfter: 30, backwashVolumeM3: 20 },
        is_sample: false,
      },
      {
        id: 'a-bf',
        activity_date: '2026-12-01',
        activity_type: 'bag_filter_replacement',
        site_or_well: 'Pavia Plant',
        details: { micronRating: '5', newCount: 2, washedCount: 4 },
        is_sample: false,
      },
      // Sample & non-Pavia rows MUST be ignored!
      {
        id: 'a-sample',
        activity_date: '2026-12-01',
        activity_type: 'chemical_dosing',
        site_or_well: 'Pavia Plant',
        details: { pacKg: 999 },
        is_sample: true,
      },
      {
        id: 'a-well-bf',
        activity_date: '2026-12-01',
        activity_type: 'bag_filter_replacement',
        site_or_well: 'Well 4 BAR',
        details: { micronRating: '100', newCount: 9 },
        is_sample: false,
      },
    ];

    const rateHistory: PaviaCostRateRow[] = [
      {
        id: 'rt-1',
        effective_date: '2026-12-01',
        power_rate_per_kwh: 10, // 200 * 10 = 2000 PHP
        power_meter_multiplier: 10,
        pac_cost_per_kg: 40, // 25 * 40 = 1000 PHP
        polymer_cost_per_kg: 200, // 2 * 200 = 400 PHP
        chlorine_gran_cost_per_kg: 150, // 3 * 150 = 450 PHP
        chlorine_liq_cost_per_l: 0,
        bag_filter_5um_cost_per_pc: 300, // 2 new * 300 = 600 PHP (4 washed = ₱0)
      },
    ];

    const summary = buildPaviaPlantSummary({
      fromDate: '2026-12-01',
      toDate: '2026-12-03',
      today: '2026-12-03',
      readings,
      priorReading: prior,
      activities,
      rateHistory,
    });

    const day1 = summary.days[0];
    assert.equal(day1.powerKwh, 200);
    assert.equal(day1.intakeRawM3, 500);
    assert.equal(day1.preMmfM3, 480);
    assert.equal(day1.clarifierSettlingLossM3, 20);
    assert.equal(day1.filtrationLossM3, 5); // 480 - 455 - 20 = 5
    assert.equal(day1.tankStorageVarianceM3, 15); // 455 - (420 + 20) = 15
    assert.equal(day1.backwashM3, 20);
    assert.equal(day1.distributionM3, 420);
    assert.equal(day1.freeWaterM3, 20);
    assert.equal(day1.totalDeliveredM3, 440);
    assert.equal(day1.recoveryPct, 88); // 440 / 500 = 88%
    assert.equal(day1.newBagFilters, 2);
    assert.equal(day1.washedBagFilters, 4);

    // Production cost = Chem (1000 + 400 + 450 = 1850) + Power (2000) = 3850
    // New Bag Filter cost = 600 (washed = 0); All-In = 4450
    assert.equal(day1.totalChemCostPhp, 1850);
    assert.equal(day1.powerCostPhp, 2000);
    assert.equal(day1.productionCostPhp, 3850);
    assert.equal(day1.newBagFilterCostPhp, 600);
    assert.equal(day1.allInCostPhp, 4450);
    assert.equal(day1.costPerDistM3, 9.17); // 3850 / 420
    assert.equal(day1.costPerDeliveredM3, 8.75); // 3850 / 440

    // Compliance checks
    assert.equal(summary.compliance.expectedDays, 3);
    assert.equal(summary.compliance.loggedDays, 1);
    assert.deepEqual(summary.compliance.missingDates, ['2026-12-02', '2026-12-03']);
    assert.equal(summary.compliance.todayLogged, false);

    // CSV confidentiality guard
    const opCsv = buildPaviaPlantCsv(summary, { includeCosts: false });
    assert.doesNotMatch(opCsv, /Production Cost|PHP|Unit Cost/i);
    const mgrCsv = buildPaviaPlantCsv(summary, { includeCosts: true });
    assert.match(mgrCsv, /Production Cost Chem\+Power \(PHP\)/);
    assert.match(mgrCsv, /3850\.00/);
  });
});
