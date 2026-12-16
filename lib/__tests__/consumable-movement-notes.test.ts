import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBagFilterMovementNote,
  buildChemicalDosingMovementNote,
  buildChlorineReagentMovementNote,
  buildChlorineRefillMovementNote,
  formatBagFilterHousingLabel,
  formatConsumableNoteDisplay,
  formatConsumableQtyText,
  formatTransferPackLabel,
} from '../consumable-movement-notes.ts';

describe('consumable-movement-notes helpers', () => {
  it('formats quantities without trailing decimal zeros', () => {
    assert.equal(formatConsumableQtyText(2), '2');
    assert.equal(formatConsumableQtyText(1.5), '1.5');
    assert.equal(formatConsumableQtyText(0.25), '0.25');
    assert.equal(formatConsumableQtyText(null), '');
  });

  it('builds bag filter notes with housing numbers, µm symbol, and zero-free counts', () => {
    assert.equal(
      buildBagFilterMovementNote({
        kind: 'new_installed',
        micron: '5',
        newCount: 2,
        washedCount: 0,
        washedReturnedCount: 0,
        details: { housings: ['bf1', 'BF2', 'BF1'] },
      }),
      'Bag Filter Replacement · BF1, BF2 (5 µm · 2 new)',
    );

    assert.equal(
      buildBagFilterMovementNote({
        kind: 'new_installed',
        micron: '5',
        newCount: 1,
        washedCount: 1,
        washedReturnedCount: 0,
        details: { housings: ['BF4'], housingNote: 'MMF 2' },
      }),
      'Bag Filter Replacement · BF4 · MMF 2 (5 µm · 1 new, 1 washed)',
    );

    assert.equal(
      buildBagFilterMovementNote({
        kind: 'washed_installed',
        micron: '5',
        newCount: 0,
        washedCount: 2,
        washedReturnedCount: 0,
        details: { housings: ['BF7', 'BF8'] },
      }),
      'Bag Filter Replacement · BF7, BF8 (5 µm · 2 washed)',
    );

    assert.equal(
      buildBagFilterMovementNote({
        kind: 'washed_restocked',
        micron: '5',
        newCount: 0,
        washedCount: 0,
        washedReturnedCount: 3,
        details: { housings: ['BF1', 'BF2', 'BF3'] },
      }),
      'Bag Filter Washing · BF1, BF2, BF3 (5 µm · +3 restocked)',
    );

    assert.equal(
      buildBagFilterMovementNote({
        kind: 'new_installed',
        micron: '50',
        newCount: 1,
        washedCount: 0,
        washedReturnedCount: 0,
        details: {},
      }),
      'Bag Filter Replacement (50 µm · 1 new)',
    );

    assert.equal(formatBagFilterHousingLabel({ housings: ['bf1', ' ', 'bf2'] }), 'BF1, BF2');
    assert.equal(formatBagFilterHousingLabel({}), null);
  });

  it('builds chlorine refill notes for Raw, Product, Both (with split), Direct, and single-point sites', () => {
    assert.equal(
      buildChlorineRefillMovementNote({
        details: { chlorinationPoint: 'raw_water', amountUnit: 'kg' },
        siteOrWell: 'Pavia Plant',
        resolvedSite: 'Pavia Plant',
      }),
      'Chlorine Refill · Raw Water',
    );

    assert.equal(
      buildChlorineRefillMovementNote({
        details: { chlorinationPoint: 'product_water', amountUnit: 'kg' },
        siteOrWell: 'Wakeboard Plant',
        resolvedSite: 'Wakeboard Plant',
      }),
      'Chlorine Refill · Product Water',
    );

    assert.equal(
      buildChlorineRefillMovementNote({
        details: {
          chlorinationPoint: 'both',
          amountUnit: 'kg',
          rawAmountAdded: 1,
          productAmountAdded: 1.5,
        },
        siteOrWell: 'Pavia Plant',
        resolvedSite: 'Pavia Plant',
      }),
      'Chlorine Refill · Raw & Product (Raw: 1 kg, Product: 1.5 kg)',
    );

    assert.equal(
      buildChlorineRefillMovementNote({
        details: {
          dosingMethod: 'direct_manual',
          directTarget: 'Channel Tank',
          manualDosingReason: 'Shock chlorination',
        },
        siteOrWell: 'Pavia Plant',
        resolvedSite: 'Pavia Plant',
      }),
      'Direct Chlorination · Channel Tank · Shock chlorination',
    );

    assert.equal(
      buildChlorineRefillMovementNote({
        details: {},
        siteOrWell: 'Wakeboard Channel',
        resolvedSite: 'Wakeboard Plant',
      }),
      'Chlorine Refill · Wakeboard Channel',
    );

    assert.equal(
      buildChlorineRefillMovementNote({
        details: {},
        siteOrWell: 'BAR Well 2',
        resolvedSite: 'BAR Well 2',
      }),
      'Chlorine Refill · Dosing Drum',
    );
  });

  it('builds PAC and Polymer dosing notes preserving entered units', () => {
    assert.equal(
      buildChemicalDosingMovementNote({ code: 'PAC', rawAmount: 2, rawUnit: 'sacks', kg: 50 }),
      'PAC Dosing · 2 sacks',
    );
    assert.equal(
      buildChemicalDosingMovementNote({ code: 'PAC', rawAmount: 1, rawUnit: 'sack', kg: 25 }),
      'PAC Dosing · 1 sack',
    );
    assert.equal(
      buildChemicalDosingMovementNote({ code: 'POLYMER_CATIONIC', rawAmount: 500, rawUnit: 'g', kg: 0.5 }),
      'Polymer Dosing · 500 g',
    );
    assert.equal(
      buildChemicalDosingMovementNote({ code: 'POLYMER_CATIONIC', rawAmount: null, rawUnit: null, kg: 3 }),
      'Polymer Dosing · 3 kg',
    );
  });

  it('builds DPD reagent notes across water sampling, pump monitoring, chlorine refill, and tank cleaning', () => {
    assert.equal(
      buildChlorineReagentMovementNote({
        activityType: 'water_sampling',
        details: { samplePoint: 'Product Tap', chlorineResidual: 0.6 },
        siteOrWell: 'Pavia Plant',
        resolvedSite: 'Pavia Plant',
      }),
      'DPD Test · Water Sampling · Product Tap (Cl₂: 0.6 mg/L)',
    );

    assert.equal(
      buildChlorineReagentMovementNote({
        activityType: 'chlorine_refill',
        details: { chlorinationPoint: 'product_water', chlorineResidual: 0.5 },
        siteOrWell: 'Pavia Plant',
        resolvedSite: 'Pavia Plant',
      }),
      'DPD Test · Chlorine Refill · Product Water (Cl₂: 0.5 mg/L)',
    );

    assert.equal(
      buildChlorineReagentMovementNote({
        activityType: 'tank_cleaning',
        details: { tankCleaning: { tankId: 'Product Tank 1', chlorinePre: '0.2', chlorinePost: '0.6' } },
        siteOrWell: 'Pavia Plant',
        resolvedSite: 'Pavia Plant',
      }),
      'DPD Test · Tank Cleaning · Product Tank 1 (Pre: 0.2, Post: 0.6 mg/L)',
    );

    assert.equal(
      buildChlorineReagentMovementNote({
        activityType: 'pump_monitoring',
        details: { chlorineResidual: 0.4 },
        siteOrWell: 'Wakeboard Well 1',
        resolvedSite: 'Wakeboard Plant',
      }),
      'DPD Test · Pump Monitoring · Wakeboard Well 1 (Cl₂: 0.4 mg/L)',
    );
  });

  it('formats stock transfer pack labels only for multi-unit packs', () => {
    assert.equal(formatTransferPackLabel(2, 'drum_45kg', 45), '2 × 45 kg drum');
    assert.equal(formatTransferPackLabel(1, 'box_100', 100), '1 × 100-pc box');
    assert.equal(formatTransferPackLabel(10, 'kg', 1), null);
  });

  it('strips redundant Auto from prefix on legacy notes while leaving upgraded and manual notes untouched', () => {
    assert.equal(formatConsumableNoteDisplay('Auto from Chlorine Refill log'), 'Chlorine Refill');
    assert.equal(
      formatConsumableNoteDisplay('Auto from Bag Filter Replacement (5 um, New: 2, Washed: 0)'),
      'Bag Filter Replacement (5 µm · 2 new)',
    );
    assert.equal(
      formatConsumableNoteDisplay('Auto from Bag Filter Replacement (5 um, New: 1, Washed Installed: 1, Washed Restocked: 0)'),
      'Bag Filter Replacement (5 µm · 1 new, 1 washed)',
    );
    assert.equal(
      formatConsumableNoteDisplay('Auto from Bag Filter Washing (5 um, +3 washed & restocked)'),
      'Bag Filter Washing (5 µm · +3 restocked)',
    );
    assert.equal(
      formatConsumableNoteDisplay('Auto from Stock Transfer to Wakeboard Plant · ABC-123 · Juan'),
      'Transfer → Wakeboard Plant · ABC-123 · Juan',
    );
    assert.equal(
      formatConsumableNoteDisplay('Auto from Stock Transfer from Pavia Plant · ABC-123'),
      'Transfer ← Pavia Plant · ABC-123',
    );
    assert.equal(
      formatConsumableNoteDisplay('Auto from Chlorine Residual Quality Check'),
      'DPD Test · Chlorine Residual Check',
    );
    assert.equal(
      formatConsumableNoteDisplay('Bag Filter Replacement · BF1 (5 µm · 2 new)'),
      'Bag Filter Replacement · BF1 (5 µm · 2 new)',
    );
    assert.equal(formatConsumableNoteDisplay('Delivered by Jojo and Norio'), 'Delivered by Jojo and Norio');
    assert.equal(formatConsumableNoteDisplay('   '), null);
    assert.equal(formatConsumableNoteDisplay(null), null);
  });
});
