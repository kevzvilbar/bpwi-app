import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  bagFilterConsumableCode,
  buildBagFilterPayload,
  defaultMicronForSite,
  describeBagFilter,
  hydrateBagFilterDetails,
  INITIAL_BAG_FILTER_STATE,
  validateBagFilter,
} from '../bag-filter.ts';

describe('bag-filter helpers (Pavia Plant 5 um & Wells 50/100/150 um)', () => {
  it('maps micron ratings to seeded consumable codes and defaults Pavia Plant to 5 um', () => {
    assert.equal(bagFilterConsumableCode('5'), 'BAG_FILTER_5UM');
    assert.equal(bagFilterConsumableCode('50'), 'BAG_FILTER_50UM');
    assert.equal(bagFilterConsumableCode('100'), 'BAG_FILTER_100UM');
    assert.equal(bagFilterConsumableCode('150'), 'BAG_FILTER_150UM');
    assert.equal(defaultMicronForSite('Pavia Plant'), '5');
    assert.equal(defaultMicronForSite('  pavia  plant '), '5');
    assert.equal(defaultMicronForSite('Well 4 BAR'), '50');
  });

  it('validates whole-number New & Washed counts and rejects 0+0 submissions', () => {
    assert.match(validateBagFilter(INITIAL_BAG_FILTER_STATE, '') ?? '', /Select Pavia Plant or the Well/);
    assert.match(validateBagFilter(INITIAL_BAG_FILTER_STATE, 'Pavia Plant') ?? '', /at least 1 New or Washed/);
    assert.match(
      validateBagFilter({ ...INITIAL_BAG_FILTER_STATE, newCount: '1.5' }, 'Pavia Plant') ?? '',
      /whole number/,
    );
    assert.equal(
      validateBagFilter({ ...INITIAL_BAG_FILTER_STATE, newCount: '0', washedCount: '4' }, 'Pavia Plant'),
      null,
    );
    assert.equal(
      validateBagFilter(
        { ...INITIAL_BAG_FILTER_STATE, micronRating: '100', newCount: '2', washedCount: '1' },
        'Well 4 BAR',
      ),
      null,
    );
  });

  it('builds structured payloads, hydrates cleanly, and describes New vs Washed bags without double-charging', () => {
    const payload = buildBagFilterPayload({
      micronRating: '5',
      newCount: '2',
      washedCount: '3',
      discardedCount: '1',
      housings: ['bf1', 'BF2', 'BF1'],
      housingNote: 'MMF 3 pre-BF wash',
    });

    assert.deepEqual(payload, {
      micronRating: '5',
      consumableCode: 'BAG_FILTER_5UM',
      newCount: 2,
      washedCount: 3,
      discardedCount: 1,
      housings: ['BF1', 'BF2'],
      housingNote: 'MMF 3 pre-BF wash',
    });

    const hydrated = hydrateBagFilterDetails(payload);
    assert.deepEqual(hydrated, {
      micronRating: '5',
      newCount: '2',
      washedCount: '3',
      discardedCount: '1',
      housings: ['BF1', 'BF2'],
      housingNote: 'MMF 3 pre-BF wash',
    });

    assert.deepEqual(describeBagFilter(payload), [
      { label: 'Micron Rating', value: '5 µm' },
      { label: 'New Installed', value: '2 pcs (stock deducted)' },
      { label: 'Washed / Recycled', value: '3 pcs (0 stock / ₱0)' },
      { label: 'Retired / Damaged', value: '1 pcs' },
      { label: 'Filter Housings', value: 'BF1, BF2 · MMF 3 pre-BF wash' },
    ]);
  });
});
