import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFilterPressureEntries,
  flowLpsFromFillSeconds,
  formatFilterPressure,
  formatMeterReading,
  hydratePumpHouseReadings,
  meterVolume,
  pressureDrop,
  resolveFilterBank,
  showsWellPressure,
  validatePumpHouseReadings,
} from '../pump-house-readings.ts';
import { INITIAL_ACTIVITY_DETAIL_FIELDS } from '../activity-logger-details.ts';
import { getActivityPlugin } from '../activities/registry.ts';

const base = { site: 'Pavia Plant', filterPressures: {}, bagFilterInPsi: '', fillSecondsPer100L: '', meterMultiplier: '' };

describe('pump house readings', () => {
  it('resolves the filter bank per site', () => {
    assert.deepEqual(resolveFilterBank('Pavia Plant')?.units, ['MMF 1', 'MMF 2', 'MMF 3', 'MMF 4']);
    assert.equal(resolveFilterBank('Wakeboard Plant')?.units[3], 'Zeomedia Filter 4');
    assert.deepEqual(resolveFilterBank('PRR Well 1')?.units, ['IMF']);
    assert.equal(resolveFilterBank('PRR Well 2'), null);
    assert.equal(resolveFilterBank('BAR Well 1'), null);
  });

  it('keeps the well pressure for wells and hides it at filter plants unless already filled', () => {
    assert.equal(showsWellPressure('BAR Well 1', ''), true);
    assert.equal(showsWellPressure('PRR Well 1', ''), true);
    assert.equal(showsWellPressure('Pavia Plant', ''), false);
    assert.equal(showsWellPressure('Pavia Plant', '45'), true);
  });

  it('works out flow from the seconds taken to fill 100 L', () => {
    assert.equal(flowLpsFromFillSeconds('10'), 10);
    assert.equal(flowLpsFromFillSeconds('12.5'), 8);
    assert.equal(flowLpsFromFillSeconds('7'), 14.29);
    assert.equal(flowLpsFromFillSeconds(''), null);
    assert.equal(flowLpsFromFillSeconds('0'), null);
    assert.equal(flowLpsFromFillSeconds('abc'), null);
  });

  it('multiplies the meter reading only when a multiplier is given', () => {
    assert.equal(meterVolume('1234', ''), 1234);
    assert.equal(meterVolume('1234', '10'), 12340);
    assert.equal(meterVolume('', '10'), null);
    assert.equal(formatMeterReading('500', ''), 'Meter: 500 m³');
    assert.equal(formatMeterReading('500', '1'), 'Meter: 500 m³');
    assert.equal(formatMeterReading('123.4', '10'), 'Meter: 123.4 × 10 = 1234 m³');
    assert.equal(formatMeterReading('', '10'), null);
  });

  it('computes the pressure drop only when both gauges are filled', () => {
    assert.equal(pressureDrop(32, 15), 17);
    assert.equal(pressureDrop(10, 12), -2);
    assert.equal(pressureDrop(32, null), null);
  });

  it('builds, formats and hydrates filter pressure entries', () => {
    const entries = buildFilterPressureEntries(
      { 'MMF 1': { inPsi: '32', outPsi: '15' }, 'MMF 2': { inPsi: '', outPsi: '' }, 'MMF 3': { inPsi: '30', outPsi: '' } },
      ['MMF 1', 'MMF 2', 'MMF 3', 'MMF 4'],
    );
    assert.deepEqual(entries, [
      { unit: 'MMF 1', inPsi: 32, outPsi: 15 },
      { unit: 'MMF 3', inPsi: 30, outPsi: null },
    ]);
    assert.equal(formatFilterPressure(entries[0]), 'MMF 1: 32 in / 15 out PSI');
    assert.equal(formatFilterPressure(entries[1]), 'MMF 3: 30 in PSI');
    assert.deepEqual(hydratePumpHouseReadings({ filterPressures: entries, bagFilterInPsi: 18 }).filterPressures['MMF 1'], {
      inPsi: '32',
      outPsi: '15',
    });
    assert.equal(hydratePumpHouseReadings({}).bagFilterInPsi, '');
  });

  it('accepts blank readings and rejects bad values', () => {
    assert.equal(validatePumpHouseReadings(base), null);
    assert.match(
      validatePumpHouseReadings({ ...base, filterPressures: { 'MMF 2': { inPsi: '900', outPsi: '' } } }) ?? '',
      /MMF 2 in pressure/,
    );
    assert.match(validatePumpHouseReadings({ ...base, bagFilterInPsi: '-3' }) ?? '', /Bag filter in pressure/);
    assert.match(validatePumpHouseReadings({ ...base, fillSecondsPer100L: '0' }) ?? '', /Time to fill 100 L/);
    assert.match(validatePumpHouseReadings({ ...base, meterMultiplier: '0' }) ?? '', /multiplier/);
  });
});

describe('pump_monitoring plugin with the new readings', () => {
  const plugin = getActivityPlugin('pump_monitoring')!;
  const fields = {
    ...INITIAL_ACTIVITY_DETAIL_FIELDS,
    fillSecondsPer100L: '12.5',
    totalizerReading: '123.4',
    meterMultiplier: '10',
    bagFilterInPsi: '18',
    filterPressures: { 'MMF 1': { inPsi: '32', outPsi: '15' } },
  };

  it('saves the computed flow, fill time, multiplier, bag filter in and filter gauges', () => {
    const d = plugin.buildDetails!(fields, {} as never);
    assert.equal(d.flowLps, 8);
    assert.equal(d.fillSecondsPer100L, 12.5);
    assert.equal(d.meterMultiplier, 10);
    assert.equal(d.bagFilterInPsi, 18);
    assert.deepEqual(d.filterPressures, [{ unit: 'MMF 1', inPsi: 32, outPsi: 15 }]);
  });

  it('keeps the typed flow of an older log and leaves out empty new fields', () => {
    const d = plugin.buildDetails!({ ...INITIAL_ACTIVITY_DETAIL_FIELDS, flowLps: '14' }, {} as never);
    assert.equal(d.flowLps, 14);
    assert.equal('fillSecondsPer100L' in d, false);
    assert.equal('filterPressures' in d, false);
    assert.equal('meterMultiplier' in d, false);
  });

  it('shows the readings in the activity summary', () => {
    const details = plugin.buildDetails!(fields, {} as never);
    const parts = plugin.formatTelemetry!({ details } as never);
    assert.ok(parts.includes('MMF 1: 32 in / 15 out PSI'));
    assert.ok(parts.includes('Bag filter in: 18 PSI'));
    assert.ok(parts.includes('8 LPS'));
    assert.ok(parts.includes('Meter: 123.4 × 10 = 1234 m³'));
  });

  it('validates the new readings for the selected site', () => {
    const bad = { ...fields, filterPressures: { 'MMF 1': { inPsi: '900', outPsi: '' } } };
    assert.match(plugin.validate!({ activityType: 'pump_monitoring', startedHHMM: '', completedHHMM: '', details: bad, siteOrWell: 'Pavia Plant' }) ?? '', /MMF 1 in pressure/);
  });
});
