import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  backwashIncludesUnit,
  backwashUnitOptionsForSite,
  isPaviaMmfBackwashUnits,
  parseBackwashUnits,
  serializeBackwashUnits,
  validateBackwashUnits,
} from '../backwash-units.ts';

describe('backwash units', () => {
  it('offers MMF 1-4 at Pavia Plant, Zeomedia 1-4 at Wakeboard Plant, and nothing elsewhere', () => {
    assert.deepEqual(backwashUnitOptionsForSite('Pavia Plant'), {
      noun: 'MMF',
      units: ['MMF 1', 'MMF 2', 'MMF 3', 'MMF 4'],
    });
    const wake = backwashUnitOptionsForSite('Wakeboard Plant');
    assert.equal(wake?.noun, 'Zeomedia filter');
    assert.deepEqual(wake?.units, ['Zeomedia Filter 1', 'Zeomedia Filter 2', 'Zeomedia Filter 3', 'Zeomedia Filter 4']);
    assert.equal(backwashUnitOptionsForSite('BAR Well 1'), null);
    assert.equal(backwashUnitOptionsForSite(''), null);
    assert.equal(backwashUnitOptionsForSite(undefined), null);
  });

  it('reads comma-separated text or an array, normalises legacy spellings, and removes duplicates', () => {
    assert.deepEqual(parseBackwashUnits('MMF 3, mmf-1 ,MMF1'), ['MMF 1', 'MMF 3']);
    assert.deepEqual(parseBackwashUnits(['MMF 2', 'mmf 2', 'MMF 4']), ['MMF 2', 'MMF 4']);
    assert.deepEqual(parseBackwashUnits('zeo 2; Zeomedia Filter 4'), ['Zeomedia Filter 2', 'Zeomedia Filter 4']);
    assert.deepEqual(parseBackwashUnits('MMF 1 and MMF 2'), ['MMF 1', 'MMF 2']);
    assert.deepEqual(parseBackwashUnits(''), []);
    assert.deepEqual(parseBackwashUnits(null), []);
    assert.deepEqual(parseBackwashUnits(42), []);
  });

  it('keeps unrecognised legacy text after the known units instead of dropping it', () => {
    assert.deepEqual(parseBackwashUnits('Pavia Plant, MMF 2'), ['MMF 2', 'Pavia Plant']);
  });

  it('serialises in plant order so the stored text is stable', () => {
    assert.equal(serializeBackwashUnits(['MMF 4', 'MMF 1']), 'MMF 1, MMF 4');
    assert.equal(serializeBackwashUnits([]), '');
  });

  it('matches a unit exactly, so MMF 1 never matches MMF 10-style text or another unit', () => {
    assert.equal(backwashIncludesUnit('MMF 1, MMF 3', 'MMF 3'), true);
    assert.equal(backwashIncludesUnit('MMF-2', 'MMF 2'), true);
    assert.equal(backwashIncludesUnit('MMF 2', 'MMF 1'), false);
    assert.equal(backwashIncludesUnit(['MMF 4'], 'MMF 4'), true);
    assert.equal(backwashIncludesUnit(undefined, 'MMF 1'), false);
  });

  it('requires a unit at the two plants and nowhere else', () => {
    assert.equal(validateBackwashUnits('Pavia Plant', ''), 'Select which MMF(s) were backwashed.');
    assert.equal(validateBackwashUnits('Wakeboard Plant', ''), 'Select which Zeomedia filter(s) were backwashed.');
    assert.equal(validateBackwashUnits('Pavia Plant', 'MMF 2'), null);
    assert.equal(validateBackwashUnits('Wakeboard Plant', 'Zeomedia Filter 3'), null);
    assert.equal(validateBackwashUnits('BAR Well 1', ''), null);
  });

  it('rejects a legacy site-name fallback (the old form stored the site text when nothing was picked)', () => {
    assert.equal(validateBackwashUnits('Pavia Plant', 'Pavia Plant'), 'Select which MMF(s) were backwashed.');
    // a Zeomedia unit does not satisfy Pavia, and an MMF does not satisfy Wakeboard
    assert.equal(validateBackwashUnits('Pavia Plant', 'Zeomedia Filter 1'), 'Select which MMF(s) were backwashed.');
    assert.equal(validateBackwashUnits('Wakeboard Plant', 'MMF 1'), 'Select which Zeomedia filter(s) were backwashed.');
  });

  it('recognises empty, legacy Pavia Plant fallback, and free-text MMF labels as MMF runs for Pre-MMF deduction', () => {
    for (const val of [
      '',
      null,
      'Pavia Plant',
      'MMF 1',
      ['MMF 2', 'MMF 3'],
      'MMF 1-4',
      'Pavia Plant MMF 1',
      'MMF #2',
      'Multimedia Filter 1',
    ]) {
      assert.equal(isPaviaMmfBackwashUnits(val), true, `expected MMF match for ${JSON.stringify(val)}`);
    }
    for (const val of [['Bag Filter Housing 1'], 'Zeomedia Filter 1']) {
      assert.equal(isPaviaMmfBackwashUnits(val), false, `expected non-MMF for ${JSON.stringify(val)}`);
    }
  });
});
