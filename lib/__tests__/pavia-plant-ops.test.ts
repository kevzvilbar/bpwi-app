import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPaviaAssetHealth,
  buildPaviaPlantCsv,
  buildPaviaPlantSummary,
  buildPaviaStockRunway,
  buildCustomMeterKey,
  computeMeterDelta,
  evaluatePaviaPlantAlerts,
  getActiveCustomMeters,
  normalizeCustomMeters,
  resolveEffectiveRates,
  resolvePaviaMeterLabel,
  type PaviaCostRateRow,
  type PaviaDailyReadingRow,
  type PaviaPlantActivityRow,
  type PaviaPlantConfigRow,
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
        details: { micronRating: '5', newCount: 2, washedCount: 4, washedReturnedCount: 5 },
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
    assert.equal(day1.washedReturnedBagFilters, 5);
    assert.equal(summary.totals.washedReturnedBagFilters, 5);

    // Production cost = Chem (1000 + 400 + 450 = 1850) + Power (2000) + New Bag Filters (600; washed = 0) = 4450
    assert.equal(day1.totalChemCostPhp, 1850);
    assert.equal(day1.powerCostPhp, 2000);
    assert.equal(day1.newBagFilterCostPhp, 600);
    assert.equal(day1.productionCostPhp, 4450);
    assert.equal(summary.totals.productionCostPhp, 4450);
    assert.equal(day1.costPerDistM3, 10.6); // 4450 / 420
    assert.equal(day1.costPerDeliveredM3, 10.11); // 4450 / 440
    // One definition: there is no separate all-in figure any more.
    assert.equal('allInCostPhp' in day1, false);
    assert.equal('allInCostPhp' in summary.totals, false);

    // Compliance checks
    assert.equal(summary.compliance.expectedDays, 3);
    assert.equal(summary.compliance.loggedDays, 1);
    assert.deepEqual(summary.compliance.missingDates, ['2026-12-02', '2026-12-03']);
    assert.equal(summary.compliance.todayLogged, false);

    // CSV confidentiality guard
    const opCsv = buildPaviaPlantCsv(summary, { includeCosts: false });
    assert.doesNotMatch(opCsv, /Production Cost|PHP|Unit Cost/i);
    const mgrCsv = buildPaviaPlantCsv(summary, { includeCosts: true });
    assert.match(mgrCsv, /Bag Filt Cost \(PHP\),Production Cost \(PHP\)/);
    assert.doesNotMatch(mgrCsv, /All-In/i);
    assert.match(mgrCsv, /Washed Filters Restocked \(pcs\)/);
    assert.match(mgrCsv, /4450\.00/);
  });

  it('uses pavia_plant_config multiplier when rateHistory is omitted, wires water quality + genset diesel + dieselCostPerL, stock runway, alerts, and PFD asset health', () => {
    const prior: PaviaDailyReadingRow = {
      id: 'r0',
      reading_date: '2026-11-30',
      reading_time: '08:00',
      power_meter_kwh: 500,
      intake_raw_m3: 2000,
      pre_mmf_m3: 1900,
      post_bf_product_m3: 1800,
      distribution_m3: 1600,
      free_water_m3: 100,
    };

    const readings: PaviaDailyReadingRow[] = [
      {
        id: 'r1',
        reading_date: '2026-12-01',
        reading_time: '08:00',
        power_meter_kwh: 515, // raw delta = 15 * 20 multiplier = 300 kWh
        intake_raw_m3: 2500, // +500
        pre_mmf_m3: 2300, // +400 (100 clarifier loss = 20% > 15% threshold!)
        post_bf_product_m3: 2150, // +350
        distribution_m3: 1850, // +250
        free_water_m3: 110, // +10 (total delivered = 260 => 52% recovery < 75%)
        active_pumps: { preMmfBooster: 'main', distBooster: 'spare' },
        product_tank_levels: { tank1Pct: 80, tank2Pct: 75, tank3Pct: 60, tank4Pct: 50 },
        clarifier_desludging: { clarifier1Runs: 2, clarifier2Runs: 1 },
      },
    ];

    const activities: PaviaPlantActivityRow[] = [
      {
        id: 'a-pac',
        activity_date: '2026-12-01',
        activity_type: 'chemical_dosing',
        site_or_well: 'Pavia Plant',
        details: { pacKg: 50, polymerKg: 2 },
        is_sample: false,
      },
      {
        id: 'a-bw1',
        activity_date: '2026-12-01',
        activity_type: 'backwash',
        site_or_well: 'Pavia Plant',
        details: {
          filterUnit: 'MMF 1',
          backwashVolumeMode: 'meter',
          backwashMeterBefore: 100,
          backwashMeterAfter: 120,
          backwashPressureInPsi: 22,
          backwashPressureOutPsi: 15,
          productTurbidityEndNtu: 0.7,
          waterClarity: 'Clear',
        },
        is_sample: false,
      },
      {
        id: 'a-bf1',
        activity_date: '2026-12-01',
        activity_type: 'bag_filter_replacement',
        site_or_well: 'Pavia Plant',
        details: { micronRating: '5', newCount: 2, washedCount: 3, housings: ['BF7', 'BF8'] },
        is_sample: false,
      },
      {
        id: 'a-wq-raw',
        activity_date: '2026-12-01',
        activity_type: 'water_sampling',
        site_or_well: 'Pavia Plant',
        details: { samplePoint: 'Raw Intake', turbidityNtu: 18, phLevel: 7.4 },
        is_sample: false,
      },
      {
        id: 'a-wq-prod',
        activity_date: '2026-12-01',
        activity_type: 'water_sampling',
        site_or_well: 'Pavia Plant',
        details: { samplePoint: 'Product Outlet', turbidityNtu: 1.4, phLevel: 7.1, chlorineResidual: 0.6 },
        is_sample: false,
      },
      {
        id: 'run', activity_date: '2026-12-01', activity_type: 'genset_monitoring', site_or_well: 'Pavia Plant',
        details: { gensetUnitFuelType:'Diesel', gensetFuelUnit:'L', gensetInitialFuel:60, gensetFinalFuel:20 }, is_sample:false,
      },
      {
        id: 'a-diesel',
        activity_date: '2026-12-01',
        activity_type: 'genset_fuel_refill',
        site_or_well: 'Pavia Plant',
        details: { fuelType: 'Diesel', litersAdded: 40 },
        is_sample: false,
      },
    ];

    const plantConfig: PaviaPlantConfigRow = {
      power_meter_multiplier: 20,
      target_reading_time: '08:00:00',
      min_recovery_pct: 75,
      max_specific_energy_kwh_m3: 1.0,
      max_product_turbidity_ntu: 1.0,
      max_clarifier_loss_pct: 15,
      max_pac_dose_mg_l: 60,
    };

    const opSummary = buildPaviaPlantSummary({
      fromDate: '2026-12-01',
      toDate: '2026-12-02',
      today: '2026-12-02',
      readings,
      priorReading: prior,
      activities,
      rateHistory: [],
      plantConfig,
    });
    assert.equal(opSummary.days[0].powerKwh, 300); // 15 * 20
    assert.equal(opSummary.days[0].rawTurbidityNtu, 18);
    assert.equal(opSummary.days[0].productTurbidityNtu, 1.4);
    assert.equal(opSummary.days[0].gensetDieselL, 40);

    const mgrSummary = buildPaviaPlantSummary({
      fromDate: '2026-12-01',
      toDate: '2026-12-02',
      today: '2026-12-02',
      readings,
      priorReading: prior,
      activities,
      rateHistory: [
        {
          id: 'rt-cfg',
          effective_date: '2026-12-01',
          power_rate_per_kwh: 10,
          power_meter_multiplier: 1,
          pac_cost_per_kg: 40,
          polymer_cost_per_kg: 200,
          chlorine_gran_cost_per_kg: 0,
          chlorine_liq_cost_per_l: 0,
          bag_filter_5um_cost_per_pc: 300,
          diesel_cost_per_l: 60,
        },
      ],
      plantConfig,
    });
    assert.equal(mgrSummary.days[0].powerCostPhp, 3000);
    assert.equal(mgrSummary.days[0].gensetDieselCostPhp, 2400);
    // 7800 chem + energy, plus the day's 600 of new bag filters
    assert.equal(mgrSummary.days[0].newBagFilterCostPhp, 600);
    assert.equal(mgrSummary.days[0].productionCostPhp, 8400);

    const stockRunway = buildPaviaStockRunway({
      summary: opSummary,
      items: [
        { id: 'i-pac', code: 'PAC', unit: 'kg', low_stock_threshold: 100 },
        { id: 'i-poly', code: 'POLYMER_CATIONIC', unit: 'kg', low_stock_threshold: 10 },
        { id: 'i-cl', code: 'CHLORINE_GRAN', unit: 'kg', low_stock_threshold: 25 },
        { id: 'i-bf', code: 'BAG_FILTER_5UM', unit: 'pcs', low_stock_threshold: 10 },
        { id: 'i-bfw', code: 'BAG_FILTER_5UM_WASHED', unit: 'pcs', low_stock_threshold: 6 },
      ],
      balances: [
        { site_name: 'Pavia Plant', item_id: 'i-pac', balance: 75 },
        { site_name: 'Pavia Plant', item_id: 'i-bf', balance: 0 },
        { site_name: 'Pavia Plant', item_id: 'i-bfw', balance: 0 },
        { site_name: 'Well 4', item_id: 'i-pac', balance: 999 },
      ],
    });
    assert.equal(stockRunway.find((r) => r.code === 'PAC')?.status, 'critical');
    assert.equal(stockRunway.find((r) => r.code === 'PAC')?.daysRemaining, 1.5);
    assert.equal(stockRunway.find((r) => r.code === 'BAG_FILTER_5UM')?.status, 'out');
    assert.equal(stockRunway.find((r) => r.code === 'BAG_FILTER_5UM_WASHED')?.status, 'out');

    const alerts = evaluatePaviaPlantAlerts({
      summary: opSummary,
      config: plantConfig,
      stockRunway,
      nowManilaHHMM: '09:30',
      today: '2026-12-02',
    });
    const alertIds = alerts.map((a) => a.id);
    assert.ok(alertIds.includes('reading-due'));
    assert.ok(alertIds.includes('low-recovery'));
    assert.ok(alertIds.includes('clarifier-loss'));
    assert.ok(alertIds.includes('high-specific-energy'));
    assert.ok(alertIds.includes('high-turbidity'));
    // Stock alerts are grouped by severity: one "out" alert and one "low" alert.
    const outAlert = alerts.find((a) => a.id === 'stock-out');
    const lowAlert = alerts.find((a) => a.id === 'stock-low');
    assert.ok(outAlert && lowAlert);
    assert.equal(outAlert.tone, 'danger');
    assert.match(outAlert.title, /Out of stock \(\d+\):/);
    assert.match(outAlert.title, /5 µm/i);
    assert.equal(lowAlert.tone, 'warn');
    assert.match(lowAlert.title, /Running low \(1\):.*PAC.*1\.5 days left/);
    assert.equal(alerts.filter((a) => a.id.startsWith('stock-') && !a.id.includes('WASHED')).length, 2);
    const washedAlert = alerts.find((a) => a.id === 'stock-BAG_FILTER_5UM_WASHED');
    assert.ok(washedAlert);
    assert.equal(washedAlert.tone, 'warn');
    assert.match(washedAlert.detail, /Wash dirty filters to replenish/i);
    assert.equal(alerts.some((a) => `${a.title} ${a.detail}`.includes('₱')), false);

    const health = buildPaviaAssetHealth({
      readings,
      activities,
      today: '2026-12-02',
    });
    assert.equal(health.mmfUnits.find((m) => m.unitName === 'MMF 1')?.runs, 1);
    assert.equal(health.mmfUnits.find((m) => m.unitName === 'MMF 1')?.latestDeltaPsi, 7);
    assert.equal(health.bfHousings.find((b) => b.housing === 'BF7')?.lastMode, 'mixed');
    assert.equal(health.clarifier1Runs, 2);
    assert.equal(health.clarifier2Runs, 1);
    assert.equal(health.floc1Runs, 0);
    assert.equal(health.preMmfPumpCounts.latest, 'main');
    assert.equal(health.distPumpCounts.latest, 'spare');
    assert.equal(health.latestTankLevels?.tank1Pct, 80);

    // Desludging activity logs override same-day legacy clarifier_desludging (no double-count)
    // while preserving historical legacy counts on days without desludging activities.
    const unifiedHealth = buildPaviaAssetHealth({
      readings,
      activities: [
        ...activities,
        {
          id: 'desludge-same-day',
          activity_date: '2026-12-01',
          activity_type: 'desludging',
          status: 'verified',
          site_or_well: 'Pavia Plant',
          details: {
            units: ['Pavia Plant Floc Tank 1', 'Pavia Plant Floc Tank 2', 'Pavia Plant Clarifier 1'],
            runsCount: 3,
            waterLossM3: 6.5,
          },
          is_sample: false,
        },
        {
          id: 'desludge-next-day',
          activity_date: '2026-12-02',
          activity_type: 'desludging',
          status: 'submitted',
          site_or_well: 'Pavia Plant',
          details: {
            units: ['Pavia Plant Floc Tank 3', 'Pavia Plant Clarifier 2'],
            waterLossM3: 2.5,
          },
          is_sample: false,
        },
      ],
      today: '2026-12-02',
    });
    assert.equal(unifiedHealth.floc1Runs, 3);
    assert.equal(unifiedHealth.floc2Runs, 3);
    assert.equal(unifiedHealth.floc3Runs, 1);
    assert.equal(unifiedHealth.clarifier1Runs, 3);
    assert.equal(unifiedHealth.clarifier2Runs, 2);
    assert.equal(unifiedHealth.desludgeWaterLossM3, 9);
  });

  it('supports configurable meter labels, Belcy Bldg. 1" Commercial tap in water balance, custom meters, and renamed CSV headers', () => {
    const cfg: PaviaPlantConfigRow = {
      ...{
        power_meter_multiplier: 10,
        target_reading_time: '08:00',
        min_recovery_pct: 75,
        max_specific_energy_kwh_m3: 1,
        max_product_turbidity_ntu: 1,
        max_clarifier_loss_pct: 15,
        max_pac_dose_mg_l: 60,
      },
      meter_labels: {
        intake_raw_m3: 'Raw Intake 8"',
        belcy_commercial_m3: 'Belcy Bldg. Meter (1" Comm)',
      },
      custom_meters: [
        {
          key: 'custom_cip_rinse',
          name: 'CIP Rinse Meter',
          shortLabel: 'CIP Rinse',
          unit: 'm³',
          pfdStage: 'filtration',
          countAsDelivered: true,
          isRequired: false,
          isActive: true,
          sortOrder: 10,
        },
        {
          key: 'custom_archived',
          name: 'Old Bypass Meter',
          unit: 'm³',
          isActive: false,
          sortOrder: 20,
        },
      ],
    };

    assert.equal(resolvePaviaMeterLabel(cfg, 'intake_raw_m3'), 'Raw Intake 8"');
    assert.equal(resolvePaviaMeterLabel(cfg, 'free_water_m3', { short: true }), 'Free');
    assert.equal(getActiveCustomMeters(cfg).length, 1);
    assert.equal(normalizeCustomMeters(cfg.custom_meters).length, 2);
    assert.equal(buildCustomMeterKey('Wash Pump Line #1', ['custom_wash_pump_line_1']), 'custom_wash_pump_line_1_2');

    const prior: PaviaDailyReadingRow = {
      id: 'rd-b0',
      reading_date: '2026-12-01',
      reading_time: '08:00',
      power_meter_kwh: 100,
      intake_raw_m3: 1000,
      pre_mmf_m3: 950,
      post_bf_product_m3: 900,
      belcy_commercial_m3: 100,
      distribution_m3: 700,
      free_water_m3: 50,
      custom_meter_readings: { custom_cip_rinse: 200 },
    };
    const curr: PaviaDailyReadingRow = {
      id: 'rd-b1',
      reading_date: '2026-12-02',
      reading_time: '08:00',
      power_meter_kwh: 110,
      intake_raw_m3: 1500, // +500 raw
      pre_mmf_m3: 1430, // +480 pre-mmf
      post_bf_product_m3: 1360, // +460 post-bf
      belcy_commercial_m3: 115, // +15 belcy 1"
      distribution_m3: 1120, // +420 dist
      free_water_m3: 70, // +20 free => delivered = 420 + 15 + 20 + 10(custom countAsDelivered) = 465
      custom_meter_readings: { custom_cip_rinse: 210 },
    };

    const summary = buildPaviaPlantSummary({
      fromDate: '2026-12-02',
      toDate: '2026-12-02',
      today: '2026-12-02',
      readings: [curr],
      priorReading: prior,
      activities: [],
      plantConfig: cfg,
    });

    assert.equal(summary.days[0].belcyCommercialM3, 15);
    assert.equal(summary.days[0].customMeterDeltas.custom_cip_rinse, 10);
    assert.equal(summary.days[0].totalDeliveredM3, 465);
    assert.equal(summary.totals.belcyCommercialM3, 15);
    assert.equal(summary.totals.customMeterTotals.custom_cip_rinse, 10);

    const csv = buildPaviaPlantCsv(summary, { includeCosts: false, config: cfg });
    assert.match(csv, /Raw Intake 8""/);
    assert.match(csv, /Belcy Bldg\. Meter \(1"" Comm\)/);
    assert.match(csv, /CIP Rinse Meter \(m3\)/);
  });

describe('Pavia MMF backwash tracking by unit', () => {
  const bw = (id: string, date: string, unit: Record<string, unknown>, before = 100, after = 120) => ({
    id,
    activity_date: date,
    activity_type: 'backwash',
    site_or_well: 'Pavia Plant',
    details: {
      ...unit,
      backwashVolumeMode: 'metered',
      backwashMeterBefore: before,
      backwashMeterAfter: after,
      backwashPressureInPsi: 22,
      backwashPressureOutPsi: 15,
    },
    is_sample: false,
  });
  const unitOf = (health: ReturnType<typeof buildPaviaAssetHealth>, name: string) =>
    health.mmfUnits.find((m) => m.unitName === name)!;

  it('credits every MMF ticked in a run, and shares the run\'s water between them', () => {
    const health = buildPaviaAssetHealth({
      readings: [],
      today: '2026-12-05',
      activities: [
        bw('a1', '2026-12-01', { filterUnit: 'MMF 1, MMF 3', filterUnits: ['MMF 1', 'MMF 3'] }), // 20 m³ shared
        bw('a2', '2026-12-03', { filterUnit: 'MMF 3', filterUnits: ['MMF 3'] }, 200, 210), // 10 m³
      ],
    });
    assert.equal(unitOf(health, 'MMF 1').runs, 1);
    assert.equal(unitOf(health, 'MMF 1').totalBackwashM3, 10);
    assert.equal(unitOf(health, 'MMF 1').lastBackwashDate, '2026-12-01');
    assert.equal(unitOf(health, 'MMF 1').daysSinceBackwash, 4);
    assert.equal(unitOf(health, 'MMF 3').runs, 2);
    assert.equal(unitOf(health, 'MMF 3').totalBackwashM3, 20); // 10 + 10
    assert.equal(unitOf(health, 'MMF 3').lastBackwashDate, '2026-12-03');
    // units that were not backwashed stay empty
    assert.equal(unitOf(health, 'MMF 2').runs, 0);
    assert.equal(unitOf(health, 'MMF 4').lastBackwashDate, null);
  });

  it('still reads older logs: a bare filterUnit string with a legacy spelling', () => {
    const health = buildPaviaAssetHealth({
      readings: [],
      today: '2026-12-05',
      activities: [bw('old', '2026-12-02', { filterUnit: 'MMF-2' })],
    });
    assert.equal(unitOf(health, 'MMF 2').runs, 1);
    assert.equal(unitOf(health, 'MMF 2').totalBackwashM3, 20);
    assert.equal(unitOf(health, 'MMF 1').runs, 0);
  });

  it('ignores a backwash whose unit is just the site name (nothing was picked)', () => {
    const health = buildPaviaAssetHealth({
      readings: [],
      today: '2026-12-05',
      activities: [bw('none', '2026-12-02', { filterUnit: 'Pavia Plant' })],
    });
    assert.equal(health.mmfUnits.reduce((n, m) => n + m.runs, 0), 0);
  });
});
});

describe('Pavia Plant ops: polymer logged in grams', () => {
  it('converts a gram-only polymer log to kg for daily totals and cost (no stored polymerKg needed)', () => {
    const summary = buildPaviaPlantSummary({
      fromDate: '2026-12-01',
      toDate: '2026-12-01',
      today: '2026-12-01',
      readings: [],
      priorReading: null,
      activities: [
        {
          id: 'a-poly-g',
          activity_date: '2026-12-01',
          activity_type: 'chemical_dosing',
          site_or_well: 'Pavia Plant',
          details: { polymerAmount: 500, polymerUnit: 'g' },
          is_sample: false,
        },
      ],
      rateHistory: [
        {
          id: 'rt-g',
          effective_date: '2026-12-01',
          power_rate_per_kwh: 0,
          power_meter_multiplier: 1,
          pac_cost_per_kg: 0,
          polymer_cost_per_kg: 200,
          chlorine_gran_cost_per_kg: 0,
          chlorine_liq_cost_per_l: 0,
          bag_filter_5um_cost_per_pc: 0,
        },
      ],
    });
    const day = summary.days[0];
    assert.equal(day.polymerKg, 0.5); // 500 g, not 500 kg
    assert.equal(day.totalChemCostPhp, 100); // 0.5 kg * 200
  });
});

describe('Pavia Plant ops: Chlorine DPD Reagents costing, stock runway, and CSV confidentiality', () => {
  it('rolls DPD reagent usage from water_sampling, pump_monitoring, chlorine_refill, and tank_cleaning into chem cost, runway, and CSV', () => {
    const prior: PaviaDailyReadingRow = {
      id: 'rd-cl0',
      reading_date: '2026-11-30',
      reading_time: '08:00',
      power_meter_kwh: 100,
      intake_raw_m3: 1000,
      pre_mmf_m3: 950,
      post_bf_product_m3: 900,
      distribution_m3: 800,
      free_water_m3: 50,
    };
    const curr: PaviaDailyReadingRow = {
      id: 'rd-cl1',
      reading_date: '2026-12-01',
      reading_time: '08:00',
      power_meter_kwh: 110, // +10 kWh * ₱10 = ₱100
      intake_raw_m3: 1200,
      pre_mmf_m3: 1140,
      post_bf_product_m3: 1080,
      distribution_m3: 900, // +100 m³ dist
      free_water_m3: 50,
    };
    const summary = buildPaviaPlantSummary({
      fromDate: '2026-12-01',
      toDate: '2026-12-01',
      today: '2026-12-01',
      readings: [curr],
      priorReading: prior,
      activities: [
        {
          id: 'ws-1',
          activity_date: '2026-12-01',
          activity_type: 'water_sampling',
          site_or_well: 'Pavia Plant',
          details: { chlorineReagentSachets: 2, chlorineResidual: 0.65, turbidityNtu: 0.4 },
          is_sample: false,
        },
        {
          id: 'pm-1',
          activity_date: '2026-12-01',
          activity_type: 'pump_monitoring',
          site_or_well: 'Pavia Plant',
          details: { chlorineReagentSachets: 1, chlorineResidual: 0.5 },
          is_sample: false,
        },
        {
          id: 'cr-1',
          activity_date: '2026-12-01',
          activity_type: 'chlorine_refill',
          site_or_well: 'Pavia Plant',
          details: {
            chemicalType: 'Calcium Hypochlorite 70% (granules)',
            amountAdded: 2,
            amountUnit: 'kg',
            chlorineReagentSachets: 1,
            chlorineResidual: 0.8,
          },
          is_sample: false,
        },
        {
          id: 'tc-1',
          activity_date: '2026-12-01',
          activity_type: 'tank_cleaning',
          site_or_well: 'Pavia Plant',
          details: {
            tankCleaning: { chlorineReagentSachets: '2', chlorinePre: '0.3', chlorinePost: '0.6' },
          },
          is_sample: false,
        },
      ],
      rateHistory: [
        {
          id: 'rt-cl',
          effective_date: '2026-12-01',
          power_rate_per_kwh: 10,
          power_meter_multiplier: 1,
          pac_cost_per_kg: null,
          polymer_cost_per_kg: null,
          chlorine_gran_cost_per_kg: null,
          chlorine_liq_cost_per_l: null,
          bag_filter_5um_cost_per_pc: null,
        },
      ],
      consumableUnitCostsByCode: new Map([
        ['CHLORINE_GRAN', 150],
        ['CHLORINE_REAGENT', 25],
      ]),
    });

    const day = summary.days[0];
    assert.equal(day.chlorineReagentPcs, 6); // 2 + 1 + 1 + 2
    assert.equal(day.chlorineReagentCostPhp, 150); // 6 * ₱25
    assert.equal(day.chlorineCostPhp, 300); // 2 kg * ₱150
    assert.equal(day.totalChemCostPhp, 450); // 300 + 150
    assert.equal(day.productionCostPhp, 550); // 450 chem + 100 power
    assert.equal(day.costPerDistM3, 5.5); // 550 / 100 m³
    assert.equal(summary.totals.chlorineReagentPcs, 6);
    assert.equal(summary.totals.chlorineReagentCostPhp, 150);

    const runway = buildPaviaStockRunway({
      summary,
      items: [{ id: 'it-dpd', code: 'CHLORINE_REAGENT', name: 'Chlorine DPD Reagent', unit: 'pcs', low_stock_threshold: 20 }],
      balances: [{ site_name: 'Pavia Plant', item_id: 'it-dpd', balance: 30 }],
    });
    const dpdRunway = runway.find((r) => r.code === 'CHLORINE_REAGENT');
    assert.ok(dpdRunway);
    assert.equal(dpdRunway.currentBalance, 30);
    assert.equal(dpdRunway.avgDailyBurn, 6);
    assert.equal(dpdRunway.daysRemaining, 5);
    assert.equal(dpdRunway.status, 'low');

    const csvHead = buildPaviaPlantCsv(summary, { includeCosts: true });
    assert.match(csvHead, /Cl2 DPD Reagents \(pcs\)/);
    assert.match(csvHead, /Cl2 DPD Reagents Cost \(PHP\)/);
    assert.match(csvHead, /150\.00/);

    const csvOp = buildPaviaPlantCsv(summary, { includeCosts: false });
    assert.match(csvOp, /Cl2 DPD Reagents \(pcs\)/);
    assert.doesNotMatch(csvOp, /Cl2 DPD Reagents Cost \(PHP\)/);
    assert.doesNotMatch(csvOp, /PHP/);
  });
});



describe('Pavia Plant ops: operating-day rows, derived production and meter flags', () => {
  const rd = (date: string, v: Partial<PaviaDailyReadingRow> = {}): PaviaDailyReadingRow => ({
    id: `rd-${date}`,
    reading_date: date,
    reading_time: '08:30',
    power_meter_kwh: 0,
    intake_raw_m3: 0,
    pre_mmf_m3: 0,
    post_bf_product_m3: null,
    distribution_m3: null,
    free_water_m3: null,
    ...v,
  } as PaviaDailyReadingRow);
  const rates: PaviaCostRateRow[] = [
    {
      id: 'rt',
      effective_date: '2026-01-01',
      power_rate_per_kwh: 10,
      power_meter_multiplier: 1,
      pac_cost_per_kg: 40,
      polymer_cost_per_kg: null,
      chlorine_gran_cost_per_kg: null,
      chlorine_liq_cost_per_l: null,
      bag_filter_5um_cost_per_pc: null,
    },
  ];
  const mmfBackwash = (date: string, details: Record<string, unknown>): PaviaPlantActivityRow => ({
    id: `bw-${date}-${Math.random()}`,
    activity_date: date,
    activity_type: 'backwash',
    site_or_well: 'Pavia Plant',
    details: { filterUnits: ['MMF 1'], ...details },
    is_sample: false,
  });
  const dosing = (date: string, pacKg: number): PaviaPlantActivityRow => ({
    id: `dose-${date}`,
    activity_date: date,
    activity_type: 'chemical_dosing',
    site_or_well: 'Pavia Plant',
    details: { pacKg },
    is_sample: false,
  });

  // Morning readings: the reading dated D closes operating day D-1.
  const readings = [
    rd('2026-12-09', { power_meter_kwh: 1000, intake_raw_m3: 5000, pre_mmf_m3: 4800 }),
    rd('2026-12-10', { power_meter_kwh: 1100, intake_raw_m3: 5600, pre_mmf_m3: 5380 }),
    rd('2026-12-11', { power_meter_kwh: 1210, intake_raw_m3: 6210, pre_mmf_m3: 5980 }),
  ];

  it('dates each row by operating day: delta = next reading - this reading, with that day\'s own backwash and chemicals', () => {
    const summary = buildPaviaPlantSummary({
      fromDate: '2026-12-09',
      toDate: '2026-12-11',
      today: '2026-12-11',
      readings,
      activities: [
        mmfBackwash('2026-12-10', { backwashVolumeMode: 'metered', backwashMeterBefore: 0, backwashMeterAfter: 30 }),
        dosing('2026-12-10', 10),
      ],
      rateHistory: rates,
      alignToOperatingDay: true,
    });
    const [d9, d10, d11] = summary.days;

    assert.equal(d9.preMmfM3, 580); // 12-10 reading - 12-09 reading
    assert.equal(d10.preMmfM3, 600); // 12-11 reading - 12-10 reading
    assert.equal(d10.powerKwh, 110);
    assert.equal(d10.backwashM3, 30);
    assert.equal(d10.pacKg, 10);
    assert.equal(d10.producedM3, 570); // 600 - 30
    assert.equal(d10.producedBasis, 'pre_mmf_less_backwash');
    assert.equal(d10.producedIsDerived, true);
    assert.equal(d10.productionCostPhp, 1500); // 10 kg * 40 + 110 kWh * 10
    assert.equal(d10.costPerProducedM3, 2.63); // 1500 / 570
    assert.equal(d10.meterWindow, 'complete');
    assert.equal(d10.meterWindowEndDate, '2026-12-11');

    // Today waits for tomorrow's reading.
    assert.equal(d11.meterWindow, 'pending');
    assert.equal(d11.preMmfM3, null);
    assert.equal(d11.powerKwh, null);
    assert.equal(d11.productionCostPhp, null);
    assert.equal(d11.producedM3, null);
    assert.equal(d11.hasBaseline, false);
  });

  it('closes today\'s row once tomorrow\'s reading arrives (nextReading)', () => {
    const summary = buildPaviaPlantSummary({
      fromDate: '2026-12-10',
      toDate: '2026-12-11',
      today: '2026-12-12',
      readings: readings.slice(1),
      nextReading: rd('2026-12-12', { power_meter_kwh: 1300, intake_raw_m3: 6800, pre_mmf_m3: 6560 }),
      activities: [],
      rateHistory: rates,
      alignToOperatingDay: true,
    });
    assert.equal(summary.days[1].meterWindow, 'complete');
    assert.equal(summary.days[1].preMmfM3, 580);
    assert.equal(summary.days[1].powerKwh, 90);
  });

  it('keeps the older rule when alignToOperatingDay is off (default)', () => {
    const summary = buildPaviaPlantSummary({
      fromDate: '2026-12-10',
      toDate: '2026-12-11',
      today: '2026-12-11',
      readings: readings.slice(1),
      priorReading: readings[0],
      activities: [],
      rateHistory: rates,
    });
    assert.equal(summary.days[0].preMmfM3, 580); // 12-10 reading - 12-09 reading, shown on 12-10
    assert.equal(summary.days[1].preMmfM3, 600);
    assert.equal(summary.days[1].meterWindow, 'complete');
  });

  it('does not divide the day cost by a lone Free/Belcy m³ when Distribution has no reading', () => {
    const summary = buildPaviaPlantSummary({
      fromDate: '2026-12-10',
      toDate: '2026-12-10',
      today: '2026-12-12',
      readings: [
        rd('2026-12-10', { power_meter_kwh: 1100, pre_mmf_m3: 5380, free_water_m3: 10 }),
      ],
      nextReading: rd('2026-12-11', { power_meter_kwh: 1210, pre_mmf_m3: 5980, free_water_m3: 11 }),
      activities: [],
      rateHistory: rates,
      alignToOperatingDay: true,
    });
    const day = summary.days[0];
    assert.equal(day.totalDeliveredM3, 1); // only the Free meter moved
    assert.equal(day.productionCostPhp, 1100);
    assert.equal(day.costPerDeliveredM3, null); // was 1100 (÷ 1 m³)
    assert.equal(day.costPerDistM3, null);
    assert.equal(summary.totals.costPerDeliveredM3, null);
  });

  it('uses the Post-BF meter first and does not mark it as derived', () => {
    const summary = buildPaviaPlantSummary({
      fromDate: '2026-12-10',
      toDate: '2026-12-10',
      today: '2026-12-12',
      readings: [rd('2026-12-10', { power_meter_kwh: 1100, pre_mmf_m3: 5380, post_bf_product_m3: 900 })],
      nextReading: rd('2026-12-11', { power_meter_kwh: 1210, pre_mmf_m3: 5980, post_bf_product_m3: 1480 }),
      activities: [mmfBackwash('2026-12-10', { backwashVolumeM3: 30 })],
      rateHistory: rates,
      alignToOperatingDay: true,
    });
    assert.equal(summary.days[0].producedM3, 580);
    assert.equal(summary.days[0].producedBasis, 'post_bf');
    assert.equal(summary.days[0].producedIsDerived, false);
  });

  it('subtracts MMF backwash only, and reports MMF runs that have no recorded volume', () => {
    const summary = buildPaviaPlantSummary({
      fromDate: '2026-12-10',
      toDate: '2026-12-10',
      today: '2026-12-12',
      readings: [rd('2026-12-10', { power_meter_kwh: 1100, pre_mmf_m3: 5380 })],
      nextReading: rd('2026-12-11', { power_meter_kwh: 1210, pre_mmf_m3: 5980 }),
      activities: [
        mmfBackwash('2026-12-10', { backwashVolumeM3: 25 }),
        mmfBackwash('2026-12-10', {}), // MMF run, nothing recorded
        mmfBackwash('2026-12-10', { filterUnits: ['Bag Filter Housing 1'], backwashVolumeM3: 99 }), // not an MMF
        mmfBackwash('2026-12-10', {
          backwashVolumeMode: 'bucket_test',
          backwashContainerLiters: 20,
          backwashFillSeconds: 10,
          backwashDurationMin: 5,
        }), // estimate: 2 LPS * 5 min * 0.06 = 0.6 m3
      ],
      rateHistory: rates,
      alignToOperatingDay: true,
    });
    const day = summary.days[0];
    assert.equal(day.backwashRuns, 3);
    assert.equal(day.backwashM3, 25.6);
    assert.equal(day.backwashUnmeteredRuns, 1);
    assert.equal(day.backwashEstimatedRuns, 1);
    assert.equal(day.producedM3, 574.4); // 600 - 25.6
  });

  it('preserves previous Pavia Plant backwash volumes logged with legacy filterUnit values like "Pavia Plant" or "MMF 1-4"', () => {
    const summary = buildPaviaPlantSummary({
      fromDate: '2026-12-08',
      toDate: '2026-12-09',
      today: '2026-12-12',
      readings: [
        rd('2026-12-08', { power_meter_kwh: 900, pre_mmf_m3: 4200 }),
        rd('2026-12-09', { power_meter_kwh: 1000, pre_mmf_m3: 4800 }),
      ],
      nextReading: rd('2026-12-10', { power_meter_kwh: 1100, pre_mmf_m3: 5380 }),
      activities: [
        {
          id: 'bw-legacy-site',
          activity_date: '2026-12-08',
          activity_type: 'backwash',
          site_or_well: 'Pavia Plant',
          details: { filterUnit: 'Pavia Plant', backwashVolumeMode: 'metered', backwashMeterBefore: 100, backwashMeterAfter: 145 },
          is_sample: false,
        },
        {
          id: 'bw-legacy-range',
          activity_date: '2026-12-09',
          activity_type: 'backwash',
          site_or_well: 'Pavia Plant',
          details: { filterUnits: [], filterUnit: 'MMF 1-4', backwashVolumeM3: 32.5 },
          is_sample: false,
        },
      ],
      rateHistory: rates,
      alignToOperatingDay: true,
    });
    assert.equal(summary.days[0].backwashM3, 45);
    assert.equal(summary.days[0].backwashRuns, 1);
    assert.equal(summary.days[0].producedM3, 555); // 600 - 45
    assert.equal(summary.days[1].backwashM3, 32.5);
    assert.equal(summary.days[1].backwashRuns, 1);
    assert.equal(summary.days[1].producedM3, 547.5); // 580 - 32.5
  });

  it('flags Intake/Distribution that stayed at zero while Pre-MMF flowed, and readings far from the 7-day typical', () => {
    const base = { power_meter_kwh: 0 };
    const mk = (date: string, intake: number, pre: number, dist: number) =>
      rd(date, { ...base, intake_raw_m3: intake, pre_mmf_m3: pre, distribution_m3: dist });
    // Daily volumes: intake 600 / pre 580 / dist 560 for 4 days, then a stuck Distribution, then a 3x jump.
    const series = [
      mk('2026-12-01', 1000, 1000, 1000),
      mk('2026-12-02', 1600, 1580, 1560),
      mk('2026-12-03', 2200, 2160, 2120),
      mk('2026-12-04', 2800, 2740, 2680),
      mk('2026-12-05', 3400, 3320, 3240),
      mk('2026-12-06', 4000, 3900, 3240), // Distribution did not move on 12-05's day
      mk('2026-12-07', 5800, 5640, 3800), // 12-06: intake +1800 (3x typical)
      mk('2026-12-08', 6400, 6220, 4360),
    ];
    const summary = buildPaviaPlantSummary({
      fromDate: '2026-12-01',
      toDate: '2026-12-07',
      today: '2026-12-09',
      readings: series,
      activities: [],
      rateHistory: rates,
      alignToOperatingDay: true,
    });
    const byDate = Object.fromEntries(summary.days.map((d) => [d.date, d]));

    assert.deepEqual(byDate['2026-12-02'].meterFlags, []); // too little history, nothing wrong
    const stuck = byDate['2026-12-05'].meterFlags;
    assert.equal(stuck.length, 1);
    assert.equal(stuck[0].meter, 'distribution_m3');
    assert.equal(stuck[0].kind, 'stuck');

    const unusual = byDate['2026-12-06'].meterFlags.find((f) => f.meter === 'intake_raw_m3');
    assert.equal(unusual?.kind, 'unusual');
    assert.match(unusual?.detail ?? '', /\+200%/);
  });

  it('does not call a stopped plant stuck: no flag when Pre-MMF also did not flow', () => {
    const summary = buildPaviaPlantSummary({
      fromDate: '2026-12-10',
      toDate: '2026-12-10',
      today: '2026-12-12',
      readings: [rd('2026-12-10', { intake_raw_m3: 100, pre_mmf_m3: 100, distribution_m3: 100 })],
      nextReading: rd('2026-12-11', { intake_raw_m3: 100, pre_mmf_m3: 100, distribution_m3: 100 }),
      activities: [],
      rateHistory: rates,
      alignToOperatingDay: true,
    });
    assert.deepEqual(summary.days[0].meterFlags, []);
  });

  it('only pairs a day\'s cost with that same day\'s volume in the period per-m³ cost', () => {
    const summary = buildPaviaPlantSummary({
      fromDate: '2026-12-09',
      toDate: '2026-12-10',
      today: '2026-12-12',
      readings: [
        rd('2026-12-09', { power_meter_kwh: 1000, pre_mmf_m3: 1000, distribution_m3: 500 }),
        rd('2026-12-10', { power_meter_kwh: 1100, pre_mmf_m3: 1600, distribution_m3: 1000 }),
      ],
      nextReading: rd('2026-12-11', { power_meter_kwh: 1200, pre_mmf_m3: 2200 }),
      activities: [],
      rateHistory: rates,
      alignToOperatingDay: true,
    });
    assert.equal(summary.days[0].costPerDistM3, 2); // 1000 / 500
    assert.equal(summary.days[1].costPerDistM3, null); // distribution has no end reading
    assert.equal(summary.totals.costPerDistM3, 2); // day 2's cost is not added to day 1's volume
  });

  it('counts historical Pavia backwash logs (Pavia Plant fallback, free-text MMF, and Pavia Plant MMF sub-site) into backwashM3', () => {
    const summary = buildPaviaPlantSummary({
      fromDate: '2026-12-09',
      toDate: '2026-12-10',
      today: '2026-12-11',
      readings: [
        rd('2026-12-09', { power_meter_kwh: 1000, pre_mmf_m3: 5000 }),
        rd('2026-12-10', { power_meter_kwh: 1100, pre_mmf_m3: 5600 }),
      ],
      nextReading: rd('2026-12-11', { power_meter_kwh: 1200, pre_mmf_m3: 6200 }),
      activities: [
        {
          id: 'bw-legacy-fallback',
          activity_date: '2026-12-09',
          activity_type: 'backwash',
          site_or_well: 'Pavia Plant',
          details: { filterUnit: 'Pavia Plant', backwashVolumeM3: 18.5 },
          is_sample: false,
        },
        {
          id: 'bw-legacy-freetext',
          activity_date: '2026-12-09',
          activity_type: 'backwash',
          site_or_well: 'Pavia Plant',
          details: { filterUnit: 'MMF 1-4', backwashVolumeM3: 11.5 },
          is_sample: false,
        },
        {
          id: 'bw-subsite',
          activity_date: '2026-12-10',
          activity_type: 'backwash',
          site_or_well: 'Pavia Plant MMF 1',
          details: { filterUnit: 'Pavia Plant MMF 1', backwashVolumeM3: 22 },
          is_sample: false,
        },
        {
          id: 'bw-bag-ignored',
          activity_date: '2026-12-10',
          activity_type: 'backwash',
          site_or_well: 'Pavia Plant',
          details: { filterUnits: ['Bag Filter Housing 1'], backwashVolumeM3: 99 },
          is_sample: false,
        },
      ],
      rateHistory: rates,
      alignToOperatingDay: true,
    });

    const [d9, d10] = summary.days;
    assert.equal(d9.backwashM3, 30);
    assert.equal(d9.backwashRuns, 2);
    assert.equal(d9.producedM3, 570); // 600 - 30

    assert.equal(d10.backwashM3, 22);
    assert.equal(d10.backwashRuns, 1);
    assert.equal(d10.producedM3, 578); // 600 - 22
  });
});

describe('skipped reading days', () => {
  const row = (date: string, pre: number, power: number) =>
    ({ id: date, reading_date: date, pre_mmf_m3: pre, power_meter_kwh: power, distribution_m3: pre }) as unknown as PaviaDailyReadingRow;
  const backwash = (date: string) =>
    ({
      id: `bw-${date}`,
      activity_date: date,
      activity_type: 'backwash',
      site_or_well: 'Pavia Plant',
      details: { backwashVolumeMode: 'metered', backwashMeterBefore: 0, backwashMeterAfter: 30 },
    }) as unknown as PaviaPlantActivityRow;

  it('deducts every covered day\'s backwash and gives no per-m³ cost for a multi-day row', () => {
    const [d1] = buildPaviaPlantSummary({
      fromDate: '2026-12-01',
      toDate: '2026-12-03',
      today: '2026-12-04',
      readings: [row('2026-12-01', 1000, 100), row('2026-12-03', 2200, 300)],
      activities: [backwash('2026-12-01'), backwash('2026-12-02')],
      alignToOperatingDay: true,
    }).days;
    assert.equal(d1.meterSpanDays, 2);
    assert.equal(d1.producedM3, 1140);
    assert.equal(d1.costPerProducedM3, null);
    assert.equal(d1.costPerDistM3, null);
    assert.equal(d1.costPerDeliveredM3, null);
  });
});

describe('Post-BF meter that does not move', () => {
  const row = (date: string, pre: number) =>
    ({ id: date, reading_date: date, pre_mmf_m3: pre, post_bf_product_m3: 900 }) as unknown as PaviaDailyReadingRow;

  it('derives Produced from Pre-MMF instead of reporting 0 while water is flowing', () => {
    const [d] = buildPaviaPlantSummary({
      fromDate: '2026-12-10',
      toDate: '2026-12-10',
      today: '2026-12-12',
      readings: [row('2026-12-10', 1000)],
      nextReading: row('2026-12-11', 2156),
      activities: [],
      alignToOperatingDay: true,
    }).days;
    assert.equal(d.producedM3, 1156);
    assert.equal(d.producedIsDerived, true);
    assert.equal(d.filtrationLossM3, null);
  });
});
