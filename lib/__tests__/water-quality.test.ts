import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSiteWaterQualitySummary,
  computeReductionPct,
  evaluateInlineWaterQualityWarnings,
  evaluateWaterQualityComplianceAlerts,
  extractActivityWaterQuality,
  PNSDW_MAX_TDS_PPM,
  PNSDW_MAX_TURBIDITY_NTU,
  validateWaterQualityReadings,
} from '../water-quality.ts';
import {
  buildPaviaPlantCsv,
  buildPaviaPlantSummary,
  evaluatePaviaPlantAlerts,
  type PaviaPlantActivityRow,
} from '../pavia-plant-ops.ts';
import {
  buildActivityDetailsPayload,
  hydrateActivityDetailFields,
  INITIAL_ACTIVITY_DETAIL_FIELDS,
} from '../activity-logger-details.ts';

const EMPTY_CALC = {
  err1: null,
  err2: null,
  err3: null,
  avgErr: null,
  verdict: null,
  recommendation: null,
};

test('validateWaterQualityReadings rejects negative or absurd inputs but allows legitimate PNSDW exceedances', () => {
  assert.equal(validateWaterQualityReadings({ turbidityNtu: '0.85', tdsPpm: '260' }), null);
  assert.equal(
    validateWaterQualityReadings({
      rawTurbidityNtu: '145.5',
      productTurbidityNtu: '6.8',
      rawTdsPpm: '740',
      productTdsPpm: '650',
    }),
    null,
  );
  assert.match(
    validateWaterQualityReadings({ productTurbidityNtu: '-0.5' }) ?? '',
    /Product Turbidity/,
  );
  assert.match(validateWaterQualityReadings({ tdsPpm: '-10' }) ?? '', /TDS/);
  assert.match(validateWaterQualityReadings({ rawTdsPpm: '999999' }) ?? '', /Raw TDS/);
});

test('evaluateInlineWaterQualityWarnings flags PNSDW danger and Pavia filtration target without warning on raw water', () => {
  const paviaTargetWarn = evaluateInlineWaterQualityWarnings({
    isPavia: true,
    productTurbidityNtu: '1.8',
    productTdsPpm: '320',
  });
  assert.equal(paviaTargetWarn.length, 1);
  assert.equal(paviaTargetWarn[0].tone, 'warn');
  assert.equal(paviaTargetWarn[0].metric, 'turbidity');

  const paviaPnsdwDanger = evaluateInlineWaterQualityWarnings({
    isPavia: true,
    productTurbidityNtu: '5.4',
    productTdsPpm: '645',
  });
  assert.equal(paviaPnsdwDanger.length, 2);
  assert.equal(paviaPnsdwDanger[0].tone, 'danger');
  assert.equal(paviaPnsdwDanger[1].tone, 'danger');

  const siteCompliant = evaluateInlineWaterQualityWarnings({
    isPavia: false,
    turbidityNtu: '2.2',
    tdsPpm: '480',
  });
  assert.equal(siteCompliant.length, 0);

  const siteBreach = evaluateInlineWaterQualityWarnings({
    isPavia: false,
    turbidityNtu: '6.1',
    tdsPpm: '720',
  });
  assert.equal(siteBreach.length, 2);
  assert.ok(siteBreach.every((w) => w.tone === 'danger'));
});

test('extractActivityWaterQuality handles Pavia dual fields, legacy samplePoint logs, and non-Pavia single readings across both activity types', () => {
  const paviaPump = extractActivityWaterQuality({
    activity_type: 'pump_monitoring',
    site_or_well: 'Pavia Plant',
    details: {
      rawTurbidityNtu: 22.4,
      productTurbidityNtu: 0.62,
      rawTdsPpm: 390,
      productTdsPpm: 255,
    },
  });
  assert.equal(paviaPump.rawTurbidityNtu, 22.4);
  assert.equal(paviaPump.productTurbidityNtu, 0.62);
  assert.equal(paviaPump.rawTdsPpm, 390);
  assert.equal(paviaPump.productTdsPpm, 255);

  const legacyRaw = extractActivityWaterQuality({
    activity_type: 'water_sampling',
    site_or_well: 'Pavia Plant',
    details: { turbidityNtu: 35, samplePoint: 'Intake Raw' },
  });
  assert.equal(legacyRaw.rawTurbidityNtu, 35);
  assert.equal(legacyRaw.productTurbidityNtu, null);

  const legacyProd = extractActivityWaterQuality({
    activity_type: 'water_sampling',
    site_or_well: 'Pavia Plant',
    details: { turbidityNtu: 0.48, samplePoint: 'Product Tank 1' },
  });
  assert.equal(legacyProd.rawTurbidityNtu, null);
  assert.equal(legacyProd.productTurbidityNtu, 0.48);

  const otherSite = extractActivityWaterQuality({
    activity_type: 'pump_monitoring',
    site_or_well: 'Cabugao Deep Well 1',
    details: { turbidityNtu: 1.25, tdsPpm: 410 },
  });
  assert.equal(otherSite.siteTurbidityNtu, 1.25);
  assert.equal(otherSite.siteTdsPpm, 410);
  assert.equal(otherSite.rawTurbidityNtu, null);
});

test('computeReductionPct calculates clean removal percentage', () => {
  assert.equal(computeReductionPct(25, 0.5), 98);
  assert.equal(computeReductionPct(400, 300), 25);
  assert.equal(computeReductionPct(0, 0.5), null);
  assert.equal(computeReductionPct(null, 0.5), null);
});

test('buildSiteWaterQualitySummary merges pump_monitoring and water_sampling, uses daily peak for compliance, and triggers PNSDW alerts', () => {
  const summary = buildSiteWaterQualitySummary({
    siteName: 'Cabugao Deep Well 1',
    today: '2026-06-15',
    maxDays: 30,
    activities: [
      {
        activity_date: '2026-04-01', // outside 30d window
        activity_type: 'pump_monitoring',
        site_or_well: 'Cabugao Deep Well 1',
        details: { turbidityNtu: 9.9, tdsPpm: 900 },
      },
      {
        activity_date: '2026-06-10',
        activity_type: 'pump_monitoring',
        site_or_well: 'Cabugao Deep Well 1',
        details: { turbidityNtu: 1.2, tdsPpm: 380 },
      },
      {
        activity_date: '2026-06-14',
        activity_type: 'pump_monitoring',
        site_or_well: 'Cabugao Deep Well 1',
        details: { turbidityNtu: 2.0, tdsPpm: 520 },
      },
      {
        activity_date: '2026-06-14',
        activity_type: 'water_sampling',
        site_or_well: 'Cabugao Deep Well 1',
        details: { turbidityNtu: 5.8, tdsPpm: 640 },
      },
      {
        activity_date: '2026-06-15',
        activity_type: 'water_sampling',
        site_or_well: 'Cabugao Deep Well 1',
        details: { turbidityNtu: 9.0, tdsPpm: 900 },
        is_sample: true, // sample logs must be ignored
      },
    ],
  });

  assert.equal(summary.isPavia, false);
  assert.equal(summary.turbidityPoints.length, 2);
  // Daily peak on 2026-06-14 preserves the 5.8 NTU and 640 ppm spikes
  assert.equal(summary.turbidityPoints[1].value, 5.8);
  assert.equal(summary.tdsPoints[1].value, 640);
  assert.deepEqual(summary.turbidityPoints[1].sourceLabels.sort(), ['Pump Monitoring', 'Water Sampling']);
  assert.equal(summary.turbidityStats.exceedanceDays, 1);
  assert.equal(summary.tdsStats.exceedanceDays, 1);
  assert.equal(summary.alerts.length, 2);
  assert.equal(summary.alerts[0].id, 'high-turbidity');
  assert.equal(summary.alerts[0].limit, PNSDW_MAX_TURBIDITY_NTU);
  assert.equal(summary.alerts[1].id, 'high-tds');
  assert.equal(summary.alerts[1].limit, PNSDW_MAX_TDS_PPM);
});

test('Pavia Plant ops summary, alerts, and CSV integrate Turbidity and TDS from both pump_monitoring and water_sampling without leaking costs', () => {
  const activities: PaviaPlantActivityRow[] = [
    {
      id: 'a1',
      activity_date: '2026-06-10',
      activity_type: 'pump_monitoring',
      site_or_well: 'Pavia Plant',
      details: {
        rawTurbidityNtu: 40,
        productTurbidityNtu: 0.8,
        rawTdsPpm: 450,
        productTdsPpm: 310,
      },
    },
    {
      id: 'a2',
      activity_date: '2026-06-11',
      activity_type: 'water_sampling',
      site_or_well: 'Pavia Plant',
      details: {
        rawTurbidityNtu: 55,
        productTurbidityNtu: 5.6,
        rawTdsPpm: 690,
        productTdsPpm: 635,
      },
    },
  ];

  const summary = buildPaviaPlantSummary({
    fromDate: '2026-06-10',
    toDate: '2026-06-11',
    today: '2026-06-11',
    readings: [],
    activities,
  });

  assert.equal(summary.days[0].rawTurbidityNtu, 40);
  assert.equal(summary.days[0].productTurbidityNtu, 0.8);
  assert.equal(summary.days[0].rawTdsPpm, 450);
  assert.equal(summary.days[0].productTdsPpm, 310);
  assert.equal(summary.days[1].productTurbidityNtu, 5.6);
  assert.equal(summary.days[1].productTdsPpm, 635);
  assert.equal(summary.totals.maxProductTdsPpm, 635);

  const alerts = evaluatePaviaPlantAlerts({ summary, today: '2026-06-11' });
  const turbAlert = alerts.find((a) => a.id === 'high-turbidity');
  const tdsAlert = alerts.find((a) => a.id === 'high-tds');
  assert.ok(turbAlert && turbAlert.tone === 'danger');
  assert.ok(tdsAlert && tdsAlert.tone === 'danger');
  assert.ok(!alerts.some((a) => a.title.includes('₱') || a.detail.includes('₱')));

  const csv = buildPaviaPlantCsv(summary, { includeCosts: false });
  assert.ok(csv.includes('Raw TDS (ppm)'));
  assert.ok(csv.includes('Prod TDS (ppm)'));
  assert.ok(csv.includes(',450,310,'));
  assert.ok(!csv.includes('PHP'));
});

test('evaluateWaterQualityComplianceAlerts differentiates Pavia target warn from PNSDW danger', () => {
  const warnAlerts = evaluateWaterQualityComplianceAlerts({
    isPavia: true,
    latestTurbidity: { date: '2026-06-11', value: 1.6 },
    latestTds: { date: '2026-06-11', value: 320 },
    paviaTargetTurbidityNtu: 1.0,
  });
  assert.equal(warnAlerts.length, 1);
  assert.equal(warnAlerts[0].id, 'high-turbidity');
  assert.equal(warnAlerts[0].tone, 'warn');
});

test('activity-logger-details round-trips Turbidity and TDS payload fields cleanly', () => {
  const built = buildActivityDetailsPayload(
    'pump_monitoring',
    {
      ...INITIAL_ACTIVITY_DETAIL_FIELDS,
      pressurePsi: '44',
      rawTurbidityNtu: '18.5',
      productTurbidityNtu: '0.55',
      rawTdsPpm: '350',
      productTdsPpm: '260',
    },
    EMPTY_CALC,
  );
  assert.equal(built.rawTurbidityNtu, 18.5);
  assert.equal(built.productTurbidityNtu, 0.55);
  assert.equal(built.rawTdsPpm, 350);
  assert.equal(built.productTdsPpm, 260);

  const hydrated = hydrateActivityDetailFields(built);
  assert.equal(hydrated.rawTurbidityNtu, '18.5');
  assert.equal(hydrated.productTurbidityNtu, '0.55');
  assert.equal(hydrated.rawTdsPpm, '350');
  assert.equal(hydrated.productTdsPpm, '260');
});
