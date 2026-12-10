import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_CHLORINE_REFILL_STATE,
  applyChlorinationPointChange,
  clearDualChlorinationPointState,
  computeCombinedChlorineAdded,
  describeChlorineRefill,
  expectedChlorineUnit,
  formatChlorinationPointLabel,
  isDrumLevelLowerAfterRefill,
  isDualChlorinationPlantSite,
  isProductDrumLevelLowerAfterRefill,
  isRawDrumLevelLowerAfterRefill,
  normalizeChlorinationPoint,
  validateChlorineRefill,
  type ChlorineRefillFormState,
} from '../chlorine-refill.ts';
import {
  INITIAL_ACTIVITY_DETAIL_FIELDS,
  buildActivityDetailsPayload,
  hydrateActivityDetailFields,
} from '../activity-logger-details.ts';
import { computeMeterTestResult, resolveActivityTypeFromPm, ACTIVITY_BY_ID } from '../activity-types.ts';
import { formatTelemetrySummary } from '../activity-telemetry.ts';
import { buildActivityRemarks, mapActivityToFormColumn } from '../accomplishment-form.ts';

const filled: ChlorineRefillFormState = {
  ...INITIAL_CHLORINE_REFILL_STATE,
  chemicalType: 'Calcium Hypochlorite 70% (granules)',
  drumLevelBefore: '20',
  drumLevelAfter: '60',
  amountAdded: '2.5',
  amountUnit: 'kg',
  waterAddedLiters: '40',
};

const filledBoth: ChlorineRefillFormState = {
  ...INITIAL_CHLORINE_REFILL_STATE,
  chlorinationPoint: 'both',
  chemicalType: 'Calcium Hypochlorite 70% (granules)',
  drumLevelUnit: 'L',
  amountUnit: 'kg',
  rawDrumLevelBefore: '20',
  rawDrumLevelAfter: '60',
  rawAmountAdded: '1.2',
  rawWaterAddedLiters: '40',
  productDrumLevelBefore: '15',
  productDrumLevelAfter: '55',
  productAmountAdded: '2.3',
  productWaterAddedLiters: '35',
};

const payloadOf = (chlorine: ChlorineRefillFormState, residual = '0.8') =>
  buildActivityDetailsPayload(
    'chlorine_refill',
    { ...INITIAL_ACTIVITY_DETAIL_FIELDS, chlorine, chlorineResidual: residual },
    computeMeterTestResult(null, null, null, null),
  );

describe('chlorine refill activity', () => {
  it('is a plant activity', () => {
    assert.equal(ACTIVITY_BY_ID.chlorine_refill?.category, 'plant');
  });

  it('saves numbers without dosing pump settings and restores them when the log is edited', () => {
    const details = payloadOf(filled);
    assert.equal(details.amountAdded, 2.5);
    assert.equal(details.amountUnit, 'kg');
    assert.equal('chlorinationPoint' in details, false);
    assert.equal('pumpStrokePct' in details, false);
    assert.equal('pumpSpeedPct' in details, false);
    assert.equal('newPumpStrokePct' in details, false);
    assert.equal('newPumpSpeedPct' in details, false);
    const hydrated = hydrateActivityDetailFields(details);
    assert.deepEqual(hydrated.chlorine, filled);
    assert.equal(hydrated.chlorineResidual, '0.8');
  });

  it('identifies Pavia Plant and Wakeboard sites as dual-chlorination plants', () => {
    for (const site of ['Pavia Plant', 'pavia plant', 'Pavia Plant Product Tank 1', 'Wakeboard Plant', 'Wakeboard', 'Wakeboard Well 1']) {
      assert.equal(isDualChlorinationPlantSite(site), true, site);
    }
    for (const site of ['Well 1', 'BAR Well 1', 'PRR Well 2 Pumphouse', 'Sta. Barbara Plant', '', null, undefined]) {
      assert.equal(isDualChlorinationPlantSite(site), false, String(site));
    }
  });

  it('requires chlorinationPoint for Pavia Plant and Wakeboard and validates both drums when Both is selected', () => {
    assert.match(validateChlorineRefill(filled, '', '', 'Pavia Plant')!, /chlorination point/i);
    assert.match(validateChlorineRefill(filled, '', '', 'Wakeboard Plant')!, /chlorination point/i);
    assert.match(validateChlorineRefill(filled, '', '', 'Wakeboard')!, /chlorination point/i);

    for (const point of ['raw_water', 'product_water'] as const) {
      assert.equal(validateChlorineRefill({ ...filled, chlorinationPoint: point }, '', '', 'Pavia Plant'), null);
      assert.equal(validateChlorineRefill({ ...filled, chlorinationPoint: point }, '', '', 'Wakeboard Plant'), null);
    }

    assert.equal(validateChlorineRefill(filledBoth, '', '', 'Pavia Plant'), null);
    assert.equal(validateChlorineRefill(filledBoth, '', '', 'Wakeboard Plant'), null);
    assert.match(validateChlorineRefill({ ...filledBoth, rawDrumLevelBefore: '' }, '', '', 'Pavia Plant')!, /Raw Water drum level/i);
    assert.match(validateChlorineRefill({ ...filledBoth, rawAmountAdded: '' }, '', '', 'Pavia Plant')!, /Raw Water drum/i);
    assert.match(validateChlorineRefill({ ...filledBoth, productDrumLevelBefore: '' }, '', '', 'Pavia Plant')!, /Product Water drum level/i);
    assert.match(validateChlorineRefill({ ...filledBoth, productAmountAdded: '0' }, '', '', 'Pavia Plant')!, /Product Water drum/i);
    assert.match(validateChlorineRefill({ ...filledBoth, drumLevelUnit: '%', productDrumLevelAfter: '110' }, '', '', 'Pavia Plant')!, /more than 100%/);

    assert.equal(validateChlorineRefill(filled, '', '', 'Well 1'), null);
    assert.equal(validateChlorineRefill(filled, '', '', 'BAR Well 1'), null);
    assert.equal(validateChlorineRefill(filled, '', '', null), null);
  });

  it('round-trips single chlorinationPoint and formats it across cards, details, and accomplishment reports', () => {
    const cases: Array<{ value: 'raw_water' | 'product_water'; label: string }> = [
      { value: 'raw_water', label: 'Raw Water Chlorination' },
      { value: 'product_water', label: 'Product Water Chlorination' },
    ];

    for (const { value, label } of cases) {
      assert.equal(normalizeChlorinationPoint(value), value);
      assert.equal(formatChlorinationPointLabel(value), label);

      const details = payloadOf({ ...filled, chlorinationPoint: value }, '');
      assert.equal(details.chlorinationPoint, value);
      assert.equal('rawAmountAdded' in details, false);

      const hydrated = hydrateActivityDetailFields(details);
      assert.equal(hydrated.chlorine.chlorinationPoint, value);

      const rows = describeChlorineRefill(details);
      assert.deepEqual(rows[0], { label: 'Chlorination point', value: label });

      const act = { activity_type: 'chlorine_refill', details, site_or_well: 'Pavia Plant', notes: null } as never;
      assert.ok(formatTelemetrySummary(act).includes(`Chlorination point: ${label}`));
      assert.ok(buildActivityRemarks(act).includes(`Chlorination point: ${label}`));
    }

    assert.equal(normalizeChlorinationPoint('unknown'), '');
    assert.equal(formatChlorinationPointLabel(''), '');
  });

  it('saves dual-drum Raw & Product Water readings, computes combined total for inventory, and formats both drums', () => {
    assert.equal(computeCombinedChlorineAdded(filledBoth), 3.5);
    const details = payloadOf(filledBoth, '');
    assert.equal(details.chlorinationPoint, 'both');
    assert.equal(details.rawDrumLevelBefore, 20);
    assert.equal(details.rawDrumLevelAfter, 60);
    assert.equal(details.rawAmountAdded, 1.2);
    assert.equal(details.rawWaterAddedLiters, 40);
    assert.equal(details.productDrumLevelBefore, 15);
    assert.equal(details.productDrumLevelAfter, 55);
    assert.equal(details.productAmountAdded, 2.3);
    assert.equal(details.productWaterAddedLiters, 35);
    assert.equal(details.amountAdded, 3.5);
    assert.equal(details.waterAddedLiters, 75);

    const hydrated = hydrateActivityDetailFields(details);
    assert.equal(hydrated.chlorine.chlorinationPoint, 'both');
    assert.equal(hydrated.chlorine.rawDrumLevelBefore, '20');
    assert.equal(hydrated.chlorine.rawAmountAdded, '1.2');
    assert.equal(hydrated.chlorine.productDrumLevelBefore, '15');
    assert.equal(hydrated.chlorine.productAmountAdded, '2.3');

    const rows = Object.fromEntries(describeChlorineRefill(details).map((r) => [r.label, r.value]));
    assert.equal(rows['Chlorination point'], 'Both (Raw & Product Water)');
    assert.equal(rows['Raw Water drum (before → after)'], '20 L → 60 L');
    assert.equal(rows['Raw Water chlorine added'], '1.2 kg');
    assert.equal(rows['Product Water drum (before → after)'], '15 L → 55 L');
    assert.equal(rows['Product Water chlorine added'], '2.3 kg');
    assert.equal(rows['Total chlorine added'], '3.5 kg');
    assert.equal(rows['Total water added'], '75 L');

    const act = { activity_type: 'chlorine_refill', details, site_or_well: 'Pavia Plant', notes: null } as never;
    const summary = formatTelemetrySummary(act);
    assert.ok(summary.includes('Raw Water chlorine added: 1.2 kg'));
    assert.ok(summary.includes('Product Water chlorine added: 2.3 kg'));
    assert.ok(summary.includes('Total chlorine added: 3.5 kg'));
    assert.ok(buildActivityRemarks(act).includes('Total chlorine added: 3.5 kg'));
  });

  it('carries typed values when toggling Both and clears dual-drum state for single-chlorination sites', () => {
    const movedToBoth = applyChlorinationPointChange({ ...filled, chlorinationPoint: 'raw_water' }, 'both');
    assert.equal(movedToBoth.rawDrumLevelBefore, '20');
    assert.equal(movedToBoth.rawAmountAdded, '2.5');

    const movedToProduct = applyChlorinationPointChange(filledBoth, 'product_water');
    assert.equal(movedToProduct.drumLevelBefore, '15');
    assert.equal(movedToProduct.amountAdded, '2.3');

    const cleared = clearDualChlorinationPointState(filledBoth);
    assert.equal(cleared.chlorinationPoint, '');
    assert.equal(cleared.rawDrumLevelBefore, '');
    assert.equal(cleared.productAmountAdded, '');

    assert.equal(isRawDrumLevelLowerAfterRefill({ ...filledBoth, rawDrumLevelAfter: '10' }), true);
    assert.equal(isProductDrumLevelLowerAfterRefill({ ...filledBoth, productDrumLevelAfter: '10' }), true);
    assert.equal(isRawDrumLevelLowerAfterRefill(filledBoth), false);
    assert.equal(isProductDrumLevelLowerAfterRefill(filledBoth), false);
  });

  it('keeps zero readings, such as an empty drum', () => {
    const details = payloadOf({ ...filled, drumLevelBefore: '0' });
    assert.equal(details.drumLevelBefore, 0);
    assert.equal(hydrateActivityDetailFields(details).chlorine.drumLevelBefore, '0');
  });

  it('requires drum level, chemical type, and amount added', () => {
    const check = (patch: Partial<ChlorineRefillFormState>, residual = '') =>
      validateChlorineRefill({ ...filled, ...patch }, residual);
    assert.equal(check({}), null);
    assert.match(check({ drumLevelBefore: '' })!, /before refilling/);
    assert.match(check({ chemicalType: '' })!, /chlorine chemical type/i);
    assert.match(
      check({ chemicalType: 'Sodium Hypochlorite 12.5% (liquid)', amountUnit: 'kg' })!,
      /must be measured in liters \(L\)/,
    );
    assert.match(
      check({ chemicalType: 'Calcium Hypochlorite 70% (granules)', amountUnit: 'L' })!,
      /must be measured in kilograms \(kg\)/,
    );
    assert.equal(expectedChlorineUnit('Sodium Hypochlorite 12.5% (liquid)'), 'L');
    assert.equal(expectedChlorineUnit('Calcium Hypochlorite 70% (granules)'), 'kg');
    assert.equal(expectedChlorineUnit('Unrecognized chemical'), null);
    assert.match(check({ amountAdded: '' })!, /how much chlorine/);
    assert.match(check({ amountAdded: '0' })!, /how much chlorine/);
    assert.match(check({ amountAdded: '-1' })!, /0 or more/);
    assert.match(check({ drumLevelUnit: '%', drumLevelAfter: '120' })!, /more than 100%/);
    assert.equal(check({ drumLevelUnit: 'L', drumLevelAfter: '120' }), null);
    assert.match(check({}, '-0.2')!, /Residual chlorine/);
    assert.match(validateChlorineRefill(filled, '0.8', '')!, /at least 1 pc/i);
    assert.match(validateChlorineRefill(filled, '0.8', '0')!, /at least 1 pc/i);
    assert.equal(validateChlorineRefill(filled, '0.8', '1'), null);
    const withReagentRows = Object.fromEntries(
      describeChlorineRefill({ ...payloadOf(filled, '0.8'), chlorineReagentSachets: 2 }).map((r) => [r.label, r.value]),
    );
    assert.equal(withReagentRows['Cl₂ DPD Reagents Used'], '2 pcs');
  });

  it('flags a drum that reads lower after refilling', () => {
    assert.equal(isDrumLevelLowerAfterRefill(filled), false);
    assert.equal(isDrumLevelLowerAfterRefill({ ...filled, drumLevelAfter: '10' }), true);
    assert.equal(isDrumLevelLowerAfterRefill({ ...filled, drumLevelAfter: '' }), false);
  });

  it('omits dosing settings on new logs while still formatting legacy logs that recorded them', () => {
    const newRows = Object.fromEntries(describeChlorineRefill(payloadOf(filled)).map((r) => [r.label, r.value]));
    assert.equal(newRows['Drum level (before → after)'], '20 L → 60 L');
    assert.equal(newRows['Chlorine added'], '2.5 kg');
    assert.equal(newRows['Residual Cl₂'], '0.8 mg/L');
    assert.equal('Dosing pump stroke' in newRows, false);
    assert.equal('Dosing pump speed' in newRows, false);

    const legacyRows = Object.fromEntries(
      describeChlorineRefill({
        ...payloadOf(filled),
        pumpStrokePct: 50,
        newPumpStrokePct: 60,
        pumpSpeedPct: 70,
      }).map((r) => [r.label, r.value]),
    );
    assert.equal(legacyRows['Dosing pump stroke'], '50% → 60%');
    assert.equal(legacyRows['Dosing pump speed'], '70%');
  });

  it('appears in the activity feed and accomplishment report', () => {
    const act = { activity_type: 'chlorine_refill', details: payloadOf(filled), site_or_well: null, notes: null } as never;
    assert.ok(formatTelemetrySummary(act).includes('Chlorine added: 2.5 kg'));
    assert.match(buildActivityRemarks(act), /Chlorine added: 2\.5 kg/);
    assert.deepEqual(mapActivityToFormColumn('chlorine_refill'), { column_id: null, others_specify: 'CHLORINE' });
  });

  it('matches refill tasks without taking over sampling tasks', () => {
    for (const title of ['Chlorine Refill', 'Chlorine refilling - PL', 'Refill hypochlorite', 'Check dosing drum']) {
      assert.equal(resolveActivityTypeFromPm({ activity_type: 'CHLOR', title }), 'chlorine_refill', title);
    }
    assert.equal(resolveActivityTypeFromPm({ activity_type: 'CHLREF', title: 'Weekly' }), 'chlorine_refill');
    assert.equal(resolveActivityTypeFromPm({ activity_type: 'CHLOR', title: 'Chlorination' }), 'water_sampling');
    assert.equal(resolveActivityTypeFromPm({ activity_type: 'X', title: 'Chlorine residual sampling' }), 'water_sampling');
    assert.equal(resolveActivityTypeFromPm({ activity_type: 'X', title: 'Genset fuel refill' }), 'genset_fuel_refill');
  });
});
