import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DESLUDGING_ACTIVITY_TYPE,
  INITIAL_DESLUDGING_STATE,
  buildDesludgingPayload,
  extractDesludgingSummary,
  extractDesludgingUnitsFromText,
  formatDesludgingUnitsShort,
  hydrateDesludgingDetails,
  isDesludgingSite,
  normalizeDesludgingUnit,
  validateDesludging,
} from '../desludging.ts';

describe('desludging domain helpers', () => {
  it('normalizes full and short unit labels and extracts units from PMS titles', () => {
    assert.equal(DESLUDGING_ACTIVITY_TYPE, 'desludging');
    assert.equal(normalizeDesludgingUnit('Pavia Plant Floc Tank 1'), 'Pavia Plant Floc Tank 1');
    assert.equal(normalizeDesludgingUnit('floc 2'), 'Pavia Plant Floc Tank 2');
    assert.equal(normalizeDesludgingUnit('Clarifier 2'), 'Pavia Plant Clarifier 2');
    assert.equal(normalizeDesludgingUnit('BAR Well 1'), null);

    assert.deepEqual(extractDesludgingUnitsFromText('Desludging of Floc Tank 1, 2 and 3'), [
      'Pavia Plant Floc Tank 1',
      'Pavia Plant Floc Tank 2',
      'Pavia Plant Floc Tank 3',
    ]);
    assert.deepEqual(extractDesludgingUnitsFromText('Floc Tanks 1-3 Desludging', 'Clarifier 2'), [
      'Pavia Plant Floc Tank 1',
      'Pavia Plant Floc Tank 2',
      'Pavia Plant Floc Tank 3',
      'Pavia Plant Clarifier 2',
    ]);
    assert.deepEqual(extractDesludgingUnitsFromText('Clarifier Desludging', 'Pavia Plant'), [
      'Pavia Plant Clarifier 1',
      'Pavia Plant Clarifier 2',
    ]);
    assert.deepEqual(extractDesludgingUnitsFromText('Floc Tank 2 Desludging'), [
      'Pavia Plant Floc Tank 2',
    ]);
  });

  it('validates Pavia site restrictions, required units, runs, and water loss', () => {
    assert.equal(isDesludgingSite('Pavia Plant'), true);
    assert.equal(isDesludgingSite('Pavia Plant Floc Tank 3'), true);
    assert.equal(isDesludgingSite('Pavia Plant Clarifier 1'), true);
    assert.equal(isDesludgingSite('Wakeboard Plant'), false);
    assert.equal(isDesludgingSite('BAR Well 1'), false);

    assert.ok(validateDesludging(INITIAL_DESLUDGING_STATE, 'BAR Well 1')?.includes('Pavia Plant'));
    assert.ok(validateDesludging(INITIAL_DESLUDGING_STATE, 'Pavia Plant')?.includes('at least one'));
    assert.equal(validateDesludging(INITIAL_DESLUDGING_STATE, 'Pavia Plant Floc Tank 1'), null);

    assert.ok(
      validateDesludging(
        { ...INITIAL_DESLUDGING_STATE, units: ['Pavia Plant Clarifier 1'], runsCount: '0' },
        'Pavia Plant',
      )?.includes('between 1 and 50'),
    );
    assert.ok(
      validateDesludging(
        { ...INITIAL_DESLUDGING_STATE, units: ['Pavia Plant Clarifier 1'], waterLossM3: '-5' },
        'Pavia Plant',
      )?.includes('non-negative'),
    );

    const payload = buildDesludgingPayload({
      units: ['Pavia Plant Floc Tank 1', 'Pavia Plant Clarifier 2'],
      runsCount: '2',
      dischargeClarity: 'Heavy Sludge',
      waterLossM3: '4.5',
    });
    assert.deepEqual(payload, {
      units: ['Pavia Plant Floc Tank 1', 'Pavia Plant Clarifier 2'],
      runsCount: 2,
      dischargeClarity: 'Heavy Sludge',
      waterLossM3: 4.5,
    });

    const hydrated = hydrateDesludgingDetails(payload);
    assert.equal(hydrated.runsCount, '2');
    assert.equal(hydrated.dischargeClarity, 'Heavy Sludge');
    assert.equal(hydrated.waterLossM3, '4.5');

    const summary = extractDesludgingSummary({ units: ['Pavia Plant Clarifier 1'] });
    assert.equal(summary.runsPerUnit, 1);
    assert.equal(formatDesludgingUnitsShort(['Pavia Plant Floc Tank 1', 'Pavia Plant Clarifier 1']), 'Floc Tank 1, Clarifier 1');
  });
});
