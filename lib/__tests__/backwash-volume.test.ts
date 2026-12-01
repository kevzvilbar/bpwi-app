import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBackwashVolume,
  formatBackwashFlowUnit,
  formatBackwashVolumeModeLabel,
  hydrateBackwashFlowUnit,
  hydrateBackwashVolumeMode,
} from '../backwash-volume.ts';
import { computeLeakVolumeLoss } from '../leak-volume-loss.ts';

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

  it('computes Torricelli orifice volume matching flushing/leak calc from pipe diameter, pressure, and duration', () => {
    const orifice = computeBackwashVolume({
      mode: 'orifice',
      pipeDiameterMm: '50',
      orificePressurePsi: '15',
      dischargeCoeff: '0.6',
      durationMin: '30',
    });
    const directCalc = computeLeakVolumeLoss({
      openingShape: 'circular',
      diameterMm: '50',
      pressurePsi: '15',
      dischargeCoeff: '0.6',
      durationMinutes: '30',
    });
    assert.ok(directCalc);
    assert.equal(orifice.volumeM3, directCalc.totalVolumeM3);
    assert.equal(orifice.estimatedFlowLps, Math.round(directCalc.flowLps * 100) / 100);
    assert.match(orifice.formulaText ?? '', /50mm @ 15 PSI \(μ=0\.60\) × 30 mins/);

    assert.equal(
      computeBackwashVolume({
        mode: 'orifice',
        pipeDiameterMm: '0',
        orificePressurePsi: '15',
        durationMin: '30',
      }).volumeM3,
      null,
    );
    assert.equal(
      computeBackwashVolume({
        mode: 'orifice',
        pipeDiameterMm: '50',
        orificePressurePsi: '15',
        durationMin: '',
      }).volumeM3,
      null,
    );
  });

  it('computes timed bucket/drum fill volume cleanly', () => {
    const bucket = computeBackwashVolume({
      mode: 'bucket_test',
      containerLiters: '20',
      fillSeconds: '10',
      durationMin: '30',
    });
    assert.equal(bucket.estimatedFlowLps, 2);
    assert.equal(bucket.volumeM3, 3.6);
    assert.equal(bucket.formulaText, '(20 L ÷ 10 s = 2.00 LPS) × 30 mins = 3.60 m³');

    assert.equal(
      computeBackwashVolume({
        mode: 'bucket_test',
        containerLiters: '20',
        fillSeconds: '0',
        durationMin: '30',
      }).volumeM3,
      null,
    );
  });

  it('keeps legacy flow-rate volume calculation across LPS, m3h, and GPM units', () => {
    const lps = computeBackwashVolume({
      mode: 'flow_rate',
      flowRate: '5',
      flowUnit: 'lps',
      durationMin: '30',
    });
    assert.equal(lps.volumeM3, 9);
    assert.equal(lps.formulaText, '5 LPS × 30 mins × 0.06 = 9.00 m³');

    const m3h = computeBackwashVolume({
      mode: 'flow_rate',
      flowRate: '24',
      flowUnit: 'm3h',
      durationMin: '45',
    });
    assert.equal(m3h.volumeM3, 18);

    const gpm = computeBackwashVolume({
      mode: 'flow_rate',
      flowRate: '100',
      flowUnit: 'gpm',
      durationMin: '20',
    });
    assert.equal(gpm.volumeM3, 7.57);
  });

  it('hydrates volume mode and flow units cleanly with legacy compatibility', () => {
    assert.equal(hydrateBackwashVolumeMode({}), 'metered');
    assert.equal(hydrateBackwashVolumeMode({ backwashVolumeMode: 'orifice' }), 'orifice');
    assert.equal(hydrateBackwashVolumeMode({ backwashVolumeMode: 'bucket_test' }), 'bucket_test');
    assert.equal(hydrateBackwashVolumeMode({ backwashPipeDiameterMm: 50 }), 'orifice');
    assert.equal(hydrateBackwashVolumeMode({ backwashContainerLiters: 20 }), 'bucket_test');
    assert.equal(hydrateBackwashVolumeMode({ backwashFlowRate: 5 }), 'flow_rate');
    assert.equal(hydrateBackwashVolumeMode({ backwashFlowRate: 5, backwashMeterBefore: 100 }), 'metered');

    assert.equal(hydrateBackwashFlowUnit({}), 'lps');
    assert.equal(hydrateBackwashFlowUnit({ backwashFlowUnit: 'm3h' }), 'm3h');
    assert.equal(hydrateBackwashFlowUnit({ backwashFlowUnit: 'gpm' }), 'gpm');

    assert.equal(formatBackwashFlowUnit('lps'), 'LPS');
    assert.equal(formatBackwashFlowUnit('m3h'), 'm³/hr');
    assert.equal(formatBackwashFlowUnit('gpm'), 'GPM');
    assert.equal(formatBackwashVolumeModeLabel('metered'), 'Water Meter (After − Before)');
    assert.equal(formatBackwashVolumeModeLabel('orifice'), 'Calculated — Pipe & Pressure (Orifice)');
    assert.equal(formatBackwashVolumeModeLabel('bucket_test'), 'Calculated — Bucket / Drum Fill Test');
    assert.equal(formatBackwashVolumeModeLabel('flow_rate'), 'Calculated (Flow Rate × Duration)');
  });
});
