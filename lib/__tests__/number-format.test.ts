import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatNumber } from '../number-format.ts';

describe('formatNumber', () => {
  it('returns an em dash for null, undefined, NaN and Infinity', () => {
    assert.equal(formatNumber(null), '—');
    assert.equal(formatNumber(undefined), '—');
    assert.equal(formatNumber(Number.NaN), '—');
    assert.equal(formatNumber(Number.POSITIVE_INFINITY), '—');
  });

  it('uses thousands separators and trims trailing zeros up to the max decimals', () => {
    assert.equal(formatNumber(1234.5), '1,234.5');
    assert.equal(formatNumber(1200), '1,200');
    assert.equal(formatNumber(0.126, 2), '0.13');
    assert.equal(formatNumber(10.04), '10');
  });

  it('keeps zero and negative values visible', () => {
    assert.equal(formatNumber(0), '0');
    assert.equal(formatNumber(-3.25, 1), '-3.3');
  });
});
