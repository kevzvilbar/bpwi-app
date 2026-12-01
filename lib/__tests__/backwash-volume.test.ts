import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBackwashVolume,
  formatBackwashFlowUnit,
  formatBackwashVolumeModeLabel,
  hydrateBackwashFlowUnit,
  hydrateBackwashVolumeMode,
} from '../backwash-volume.ts';

describe('backwash-volume helpers', () => {
  it('computes metered volume differential when After > Before and Before >= 0', () => {
    const zeroStart = computeBackwashVolume({
      mode: 'metered',
      meterBefore: '0',
      meterAfter: '12.5',
      durationMin: '28',
    });
    assert.equal(zeroStart.volumeM3, 12.5);
    assert.equal(zeroStart.meterBefore, 0);
    assert.equal(zeroStart.meterAfter, 12.5);
    assert.equal(zeroStart.formulaText, '12.5 − 0 = 12.50 m³');

    const decimal = computeBackwashVolume({
      mode: 'metered',
      meterBefore: '1050.25',
      meterAfter: '1068.75',
    });
    assert.equal(decimal.volumeM3, 18.5);
    assert.equal(decimal.formulaText, '1068.75 − 1050.25 = 18.50 m³');

    assert.equal(
      computeBackwashVolume({ mode: 'metered', meterBefore: '100', meterAfter: '100' }).volumeM3,
      null,
    );
    assert.equal(
      computeBackwashVolume({ mode: 'metered', meterBefore: '100', meterAfter: '95' }).volumeM3,
      null,
    );
    assert.equal(
      computeBackwashVolume({ mode: 'metered', meterBefore: '-5', meterAfter: '10' }).volumeM3,
      null,
    );
  });

  it('computes flow-rate volume across LPS, m3h, and GPM units', () => {
    const lps = computeBackwashVolume({
      mode: 'flow_rate',
      flowRate: '5',
      flowUnit: 'lps',
      durationMin: '30',
    });
    // 5 L/s * 30 min * 0.06 = 9.00 m³
    assert.equal(lps.volumeM3, 9);
    assert.equal(lps.formulaText, '5 LPS × 30 mins × 0.06 = 9.00 m³');

    const m3h = computeBackwashVolume({
      mode: 'flow_rate',
      flowRate: '24',
      flowUnit: 'm3h',
      durationMin: '45',
    });
    // 24 m3/hr * 0.75 hr = 18.00 m³
    assert.equal(m3h.volumeM3, 18);
    assert.equal(m3h.formulaText, '24 m³/hr × (45 ÷ 60) hr = 18.00 m³');

    const gpm = computeBackwashVolume({
      mode: 'flow_rate',
      flowRate: '100',
      flowUnit: 'gpm',
      durationMin: '20',
    });
    // 100 GPM * 20 min * 0.003785411784 = 7.57 m³
    assert.equal(gpm.volumeM3, 7.57);
    assert.equal(gpm.formulaText, '100 GPM × 20 mins × 0.003785 = 7.57 m³');

    assert.equal(
      computeBackwashVolume({ mode: 'flow_rate', flowRate: '0', flowUnit: 'lps', durationMin: '30' }).volumeM3,
      null,
    );
    assert.equal(
      computeBackwashVolume({ mode: 'flow_rate', flowRate: '5', flowUnit: 'lps', durationMin: '' }).volumeM3,
      null,
    );
  });

  it('hydrates volume mode and flow units cleanly with legacy compatibility', () => {
    assert.equal(hydrateBackwashVolumeMode({}), 'metered');
    assert.equal(hydrateBackwashVolumeMode({ backwashVolumeMode: 'flow_rate' }), 'flow_rate');
    assert.equal(hydrateBackwashVolumeMode({ backwashFlowRate: 5 }), 'flow_rate');
    assert.equal(hydrateBackwashVolumeMode({ backwashFlowRate: 5, backwashMeterBefore: 100 }), 'metered');

    assert.equal(hydrateBackwashFlowUnit({}), 'lps');
    assert.equal(hydrateBackwashFlowUnit({ backwashFlowUnit: 'm3h' }), 'm3h');
    assert.equal(hydrateBackwashFlowUnit({ backwashFlowUnit: 'gpm' }), 'gpm');

    assert.equal(formatBackwashFlowUnit('lps'), 'LPS');
    assert.equal(formatBackwashFlowUnit('m3h'), 'm³/hr');
    assert.equal(formatBackwashFlowUnit('gpm'), 'GPM');
    assert.equal(formatBackwashVolumeModeLabel('metered'), 'Water Meter (After − Before)');
    assert.equal(formatBackwashVolumeModeLabel('flow_rate'), 'Calculated (Flow Rate × Duration)');
  });
});
