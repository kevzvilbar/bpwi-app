import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseOptionalVfdFreqHz,
  resolvePumpVfdConfig,
  validatePumpVfdFrequencies,
} from '../pump-vfd.ts';

describe('pump-vfd domain helpers', () => {
  it('hides VFD inputs for explicit non-VFD wells and DHP Entrance', () => {
    for (const site of [
      'PRR Well 1',
      'Well 1 PRR',
      'PRR Well 1 Pumphouse',
      'BAR Well 2',
      'Well 2 BAR',
      'BAR Well 2 Pumphouse',
      'PR2 Well 6',
      'Well 6 PR2',
      'PR2 Well 6 Pumphouse',
      'Wakeboard Well 1',
      'Wakeboard Well 2',
      'BAR Well 5',
      'Well 5 BAR',
      'BAR Well 5 Pumphouse',
      'DHP Entrance',
      '',
    ]) {
      const cfg = resolvePumpVfdConfig(site);
      assert.equal(cfg.mode, 'none', `Expected mode=none for "${site}"`);
      assert.equal(cfg.fields.length, 0, `Expected 0 VFD fields for "${site}"`);
    }
  });

  it('shows Distribution Pump VFD for Wakeboard Plant and 3 VFDs for Pavia Plant', () => {
    const wakeboard = resolvePumpVfdConfig('Wakeboard Plant');
    assert.equal(wakeboard.mode, 'single');
    assert.deepEqual(
      wakeboard.fields.map((f) => f.key),
      ['vfdDistributionPumpFreqHz'],
    );
    assert.ok(wakeboard.helperNote?.includes('Distribution Pump'));

    const pavia = resolvePumpVfdConfig('Pavia Plant');
    assert.equal(pavia.mode, 'pavia_multi');
    assert.deepEqual(
      pavia.fields.map((f) => f.key),
      ['vfdRawPumpFreqHz', 'vfdBoosterClarifierMmfFreqHz', 'vfdDistributionPumpFreqHz'],
    );
  });

  it('shows single controller set frequency for VFD wells and pumphouses', () => {
    for (const site of ['BAR Well 1', 'BAR Well 1 Pumphouse', 'BAR Well 3', 'BAR Well 4', 'PR2 Well 5']) {
      const cfg = resolvePumpVfdConfig(site);
      assert.equal(cfg.mode, 'single', `Expected mode=single for "${site}"`);
      assert.deepEqual(
        cfg.fields.map((f) => f.key),
        ['vfdSetFreqHz'],
      );
    }
  });

  it('validates optional 0-60 Hz frequencies accurately', () => {
    assert.equal(parseOptionalVfdFreqHz(''), null);
    assert.equal(parseOptionalVfdFreqHz('47.555'), 47.56);
    assert.equal(parseOptionalVfdFreqHz('0'), 0);
    assert.equal(parseOptionalVfdFreqHz('60'), 60);
    assert.ok(Number.isNaN(parseOptionalVfdFreqHz('-1')));
    assert.ok(Number.isNaN(parseOptionalVfdFreqHz('60.1')));
    assert.ok(Number.isNaN(parseOptionalVfdFreqHz('abc')));

    assert.equal(validatePumpVfdFrequencies({}), null);
    assert.equal(
      validatePumpVfdFrequencies({
        vfdRawPumpFreqHz: '42.5',
        vfdBoosterClarifierMmfFreqHz: '50',
        vfdDistributionPumpFreqHz: '48.2',
      }),
      null,
    );
    assert.ok(
      validatePumpVfdFrequencies({ vfdSetFreqHz: '-2' })?.includes('between 0 and 60 Hz'),
    );
    assert.ok(
      validatePumpVfdFrequencies({ vfdDistributionPumpFreqHz: '65' })?.includes('between 0 and 60 Hz'),
    );
    assert.ok(
      validatePumpVfdFrequencies({ vfdRawPumpFreqHz: 'bad' })?.includes('between 0 and 60 Hz'),
    );
  });
});
