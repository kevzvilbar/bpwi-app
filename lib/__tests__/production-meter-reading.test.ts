import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_PRODUCTION_METER_STATE,
  PRODUCTION_METER_ACTIVITY_TYPE,
  buildProductionMeterPayload,
  describeProductionMeterReading,
  hydrateProductionMeterDetails,
  isNwrbMeterSite,
  validateProductionMeterReading,
} from '../production-meter-reading.ts';

describe('production-meter-reading helpers', () => {
  it('validates site selection, numeric bounds, and dial progression', () => {
    assert.equal(PRODUCTION_METER_ACTIVITY_TYPE, 'production_meter_reading');

    // Missing site
    assert.ok(validateProductionMeterReading(INITIAL_PRODUCTION_METER_STATE, '')?.includes('Well or Treatment Plant'));

    // Wakeboard Plant rejected (well sources only)
    assert.ok(
      validateProductionMeterReading(
        { ...INITIAL_PRODUCTION_METER_STATE, finalReadingM3: '5100' },
        'Wakeboard Plant',
      )?.includes('Wakeboard Well 1 or Wakeboard Well 2'),
    );

    // Neither final reading nor direct consumption provided
    assert.ok(
      validateProductionMeterReading(INITIAL_PRODUCTION_METER_STATE, 'Well 4 BAR')?.includes('Final Reading'),
    );

    // Negative / non-numeric rejection
    assert.ok(
      validateProductionMeterReading({ ...INITIAL_PRODUCTION_METER_STATE, finalReadingM3: '-10' }, 'Well 4 BAR')
        ?.includes('non-negative'),
    );
    assert.ok(
      validateProductionMeterReading({ ...INITIAL_PRODUCTION_METER_STATE, initialReadingM3: 'abc' }, 'Well 4 BAR')
        ?.includes('non-negative'),
    );

    // Final < Initial rejection
    assert.ok(
      validateProductionMeterReading(
        { ...INITIAL_PRODUCTION_METER_STATE, initialReadingM3: '5000', finalReadingM3: '4900' },
        'Well 4 BAR',
      )?.includes('Meter Replacement'),
    );

    // Invalid reading month
    assert.ok(
      validateProductionMeterReading(
        { ...INITIAL_PRODUCTION_METER_STATE, finalReadingM3: '5100', readingMonth: '13' },
        'Well 4 BAR',
      )?.includes('between 1 and 12'),
    );

    // Valid final-only (initial resolved via NWRB carry-forward)
    assert.equal(
      validateProductionMeterReading(
        { ...INITIAL_PRODUCTION_METER_STATE, finalReadingM3: '5100.25' },
        'Well 4 BAR',
      ),
      null,
    );

    // Valid direct-consumption-only
    assert.equal(
      validateProductionMeterReading(
        { ...INITIAL_PRODUCTION_METER_STATE, directConsumptionM3: '2995' },
        'Pavia Plant',
      ),
      null,
    );
  });

  it('builds structured payloads, hydrates saved JSON, and formats accomplishment summary lines', () => {
    const payload = buildProductionMeterPayload(
      {
        initialReadingM3: '1000',
        finalReadingM3: '2450.5',
        directConsumptionM3: '',
        meterSerialNo: 'SN-8801',
        readingMonth: '',
        readingYear: '',
        note: 'Month-end log',
      },
      '2026-07-31',
    );

    assert.equal(payload.initialReadingM3, 1000);
    assert.equal(payload.finalReadingM3, 2450.5);
    assert.equal(payload.directConsumptionM3, 1450.5);
    assert.equal(payload.meterSerialNo, 'SN-8801');
    assert.equal(payload.readingYear, 2026);
    assert.equal(payload.readingMonth, 7);
    assert.equal(payload.note, 'Month-end log');

    const hydrated = hydrateProductionMeterDetails(payload);
    assert.equal(hydrated.initialReadingM3, '1000');
    assert.equal(hydrated.finalReadingM3, '2450.5');
    assert.equal(hydrated.meterSerialNo, 'SN-8801');
    assert.equal(hydrated.readingMonth, '7');
    assert.equal(hydrated.readingYear, '2026');

    const summary = describeProductionMeterReading(payload);
    assert.ok(summary.some((item) => item.label === 'Production Meter (m³)' && item.value.includes('2,450.5')));
    assert.ok(summary.some((item) => item.label === 'Extraction Consumption' && item.value.includes('1,450.5')));
    assert.ok(summary.some((item) => item.label === 'NWRB Period Month' && item.value === '2026-07'));

    assert.equal(isNwrbMeterSite('Well 4 BAR'), true);
    assert.equal(isNwrbMeterSite('Wakeboard Well 1'), true);
    assert.equal(isNwrbMeterSite('Wakeboard Well 2'), true);
    assert.equal(isNwrbMeterSite('Wakeboard Plant'), false);
    assert.equal(isNwrbMeterSite('Pavia Plant'), true);
    assert.equal(isNwrbMeterSite('BAR Phase 1'), false);
  });
});
