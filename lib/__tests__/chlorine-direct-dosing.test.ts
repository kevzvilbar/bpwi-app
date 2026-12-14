import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChlorineRefillPayload,
  describeChlorineRefill,
  hydrateChlorineRefillDetails,
  INITIAL_CHLORINE_REFILL_STATE,
  validateChlorineRefill,
  type ChlorineRefillFormState,
} from '../chlorine-refill.ts';

function makeDirectState(overrides: Partial<ChlorineRefillFormState> = {}): ChlorineRefillFormState {
  return {
    ...INITIAL_CHLORINE_REFILL_STATE,
    dosingMethod: 'direct_manual',
    directTarget: 'Channel Tank',
    manualDosingReason: 'Dosing pump clogged / down — temporary manual dosing',
    chemicalType: 'Calcium Hypochlorite 70% (granules)',
    amountAdded: '2.5',
    amountUnit: 'kg',
    ...overrides,
  };
}

describe('chlorine_refill direct manual dosing mode', () => {
  it('validates target location, matching unit, and positive chlorine amount without needing drum readings', () => {
    assert.match(
      validateChlorineRefill(makeDirectState({ directTarget: '' }), '', '', 'Wakeboard Plant') ?? '',
      /target channel or tank/i,
    );
    assert.match(
      validateChlorineRefill(makeDirectState({ amountAdded: '0' }), '', '', 'Wakeboard Plant') ?? '',
      /more than 0/i,
    );
    assert.match(
      validateChlorineRefill(makeDirectState({ amountUnit: 'L' }), '', '', 'Wakeboard Plant') ?? '',
      /kilograms/i,
    );
    assert.equal(
      validateChlorineRefill(makeDirectState(), '', '', 'Wakeboard Plant'),
      null,
    );
  });

  it('builds inventory-compatible payload and round-trips hydration + telemetry description', () => {
    const payload = buildChlorineRefillPayload(makeDirectState(), '0.75', '1');
    assert.deepEqual(payload, {
      dosingMethod: 'direct_manual',
      directTarget: 'Channel Tank',
      manualDosingReason: 'Dosing pump clogged / down — temporary manual dosing',
      chemicalType: 'Calcium Hypochlorite 70% (granules)',
      amountAdded: 2.5,
      amountUnit: 'kg',
      chlorineResidual: 0.75,
      chlorineReagentSachets: 1,
    });

    const hydrated = hydrateChlorineRefillDetails(payload);
    assert.equal(hydrated.dosingMethod, 'direct_manual');
    assert.equal(hydrated.directTarget, 'Channel Tank');
    assert.equal(hydrated.amountAdded, '2.5');

    const rows = describeChlorineRefill(payload);
    assert.deepEqual(rows.slice(0, 5), [
      { label: 'Dosing Method', value: 'Direct / Manual Dosing' },
      { label: 'Target Channel / Tank', value: 'Channel Tank' },
      { label: 'Chemical', value: 'Calcium Hypochlorite 70% (granules)' },
      { label: 'Chlorine added', value: '2.5 kg' },
      { label: 'Reason', value: 'Dosing pump clogged / down — temporary manual dosing' },
    ]);
  });
});
