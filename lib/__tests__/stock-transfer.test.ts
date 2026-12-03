import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStockTransferPayload,
  convertTransferQtyToBase,
  describeStockTransfer,
  hydrateStockTransferDetails,
  INITIAL_STOCK_TRANSFER_STATE,
  STOCK_TRANSFER_ACTIVITY_TYPE,
  validateStockTransfer,
} from '../stock-transfer.ts';

describe('stock-transfer domain helpers', () => {
  it('converts container/pack presets to base kg, L, and pcs accurately', () => {
    assert.equal(convertTransferQtyToBase(2, 'CHLORINE_GRAN', 'drum_45kg'), 90);
    assert.equal(convertTransferQtyToBase(1.5, 'CHLORINE_GRAN', 'drum_50kg'), 75);
    assert.equal(convertTransferQtyToBase(3, 'CHLORINE_GRAN', 'pail_25kg'), 75);
    assert.equal(convertTransferQtyToBase(2, 'CHLORINE_LIQ', 'carboy_20l'), 40);
    assert.equal(convertTransferQtyToBase(1, 'CHLORINE_LIQ', 'drum_200l'), 200);
    assert.equal(convertTransferQtyToBase(4, 'PAC', 'sack_25kg'), 100);
    assert.equal(convertTransferQtyToBase(6, 'BAG_FILTER_5UM', 'pcs'), 6);
    assert.equal(convertTransferQtyToBase(2, 'CHLORINE_REAGENT', 'box_100'), 200);
  });

  it('validates destination site, rejects same source/destination, and requires positive items', () => {
    assert.match(
      validateStockTransfer(INITIAL_STOCK_TRANSFER_STATE, 'Pavia Plant') ?? '',
      /Destination Site/,
    );
    assert.match(
      validateStockTransfer(
        {
          ...INITIAL_STOCK_TRANSFER_STATE,
          destinationSite: '  pavia   plant ',
          items: [{ itemCode: 'CHLORINE_GRAN', quantity: '45', packUnit: 'kg' }],
        },
        'Pavia Plant',
      ) ?? '',
      /different/,
    );
    assert.match(
      validateStockTransfer(
        {
          ...INITIAL_STOCK_TRANSFER_STATE,
          destinationSite: 'Wakeboard Plant',
          items: [{ itemCode: 'CHLORINE_GRAN', quantity: '-2', packUnit: 'drum_45kg' }],
        },
        'Pavia Plant',
      ) ?? '',
      /greater than 0/,
    );
    assert.equal(
      validateStockTransfer(
        {
          ...INITIAL_STOCK_TRANSFER_STATE,
          destinationSite: 'Wakeboard Plant',
          items: [
            { itemCode: 'CHLORINE_GRAN', quantity: '2', packUnit: 'drum_45kg' },
            { itemCode: 'BAG_FILTER_5UM', quantity: '4', packUnit: 'pcs' },
          ],
        },
        'Pavia Plant',
      ),
      null,
    );
  });

  it('builds structured payload, round-trips through hydrate, and describes transfer rows safely', () => {
    assert.equal(STOCK_TRANSFER_ACTIVITY_TYPE, 'stock_transfer');
    const payload = buildStockTransferPayload({
      destinationSite: 'Wakeboard Plant',
      items: [
        { itemCode: 'CHLORINE_GRAN', quantity: '2', packUnit: 'drum_45kg' },
        { itemCode: 'CHLORINE_LIQ', quantity: '3', packUnit: 'carboy_20l' },
      ],
      vehicleOrPlate: 'Hilux ABC-1234',
      driverOrCourier: 'Juan Dela Cruz',
      referenceNo: 'XFER-2026-09',
    });

    assert.equal(payload.destinationSite, 'Wakeboard Plant');
    assert.deepEqual(payload.items, [
      {
        itemCode: 'CHLORINE_GRAN',
        itemLabel: 'Chlorine Granules',
        quantity: 2,
        packUnit: 'drum_45kg',
        packLabel: '45 kg drum',
        baseQty: 90,
        baseUnit: 'kg',
      },
      {
        itemCode: 'CHLORINE_LIQ',
        itemLabel: 'Liquid Chlorine',
        quantity: 3,
        packUnit: 'carboy_20l',
        packLabel: '20 L carboy',
        baseQty: 60,
        baseUnit: 'L',
      },
    ]);

    const hydrated = hydrateStockTransferDetails(payload);
    assert.equal(hydrated.destinationSite, 'Wakeboard Plant');
    assert.equal(hydrated.items[0].quantity, '2');
    assert.equal(hydrated.items[0].packUnit, 'drum_45kg');
    assert.equal(hydrated.vehicleOrPlate, 'Hilux ABC-1234');

    const desc = describeStockTransfer(payload, 'Pavia Plant');
    assert.deepEqual(desc, [
      { label: 'Route', value: 'Pavia Plant → Wakeboard Plant' },
      { label: 'Chlorine Granules', value: '90 kg (2 × 45 kg drums)' },
      { label: 'Liquid Chlorine', value: '60 L (3 × 20 L carboys)' },
      { label: 'Vehicle / Plate', value: 'Hilux ABC-1234' },
      { label: 'Driver / Courier', value: 'Juan Dela Cruz' },
      { label: 'DR / Transfer Slip', value: 'XFER-2026-09' },
    ]);

    // Guard null/undefined details
    assert.deepEqual(describeStockTransfer(undefined), []);
    assert.equal(hydrateStockTransferDetails(null).items.length, 1);
  });
});
