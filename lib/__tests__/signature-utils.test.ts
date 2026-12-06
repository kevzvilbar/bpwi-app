import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_SIGNATURE_DATA_URL_LENGTH,
  isMissingSignatureSchemaError,
  isValidSignatureDataUrl,
  stripSignatureColumns,
} from '../signature-utils.ts';

describe('signature-utils helpers', () => {
  it('validates PNG and WebP signature data URLs up to 200 KB and rejects unsafe or oversized payloads', () => {
    const validPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
    const validWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAv';
    assert.equal(isValidSignatureDataUrl(validPng), true);
    assert.equal(isValidSignatureDataUrl(validWebp), true);

    assert.equal(isValidSignatureDataUrl(null), false);
    assert.equal(isValidSignatureDataUrl(undefined), false);
    assert.equal(isValidSignatureDataUrl(''), false);
    assert.equal(isValidSignatureDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
    assert.equal(isValidSignatureDataUrl('data:image/jpeg;base64,/9j/4AAQ'), false);
    assert.equal(isValidSignatureDataUrl('https://example.com/sig.png'), false);

    const oversized = `data:image/png;base64,${'A'.repeat(MAX_SIGNATURE_DATA_URL_LENGTH)}`;
    assert.equal(isValidSignatureDataUrl(oversized), false);
  });

  it('detects missing signature schema errors and strips signature snapshot columns cleanly', () => {
    assert.equal(isMissingSignatureSchemaError({ code: '42703' }), true);
    assert.equal(isMissingSignatureSchemaError({ code: '42883' }), true);
    assert.equal(isMissingSignatureSchemaError({ code: 'PGRST202' }), true);
    assert.equal(isMissingSignatureSchemaError({ code: 'PGRST204' }), true);
    assert.equal(
      isMissingSignatureSchemaError({ message: 'column prepared_signature_data does not exist' }),
      true,
    );
    assert.equal(
      isMissingSignatureSchemaError({ message: 'function public.save_my_signature() does not exist' }),
      true,
    );
    assert.equal(isMissingSignatureSchemaError({ code: '23505', message: 'duplicate key value' }), false);

    const payload = {
      status: 'verified',
      notes: 'Done',
      prepared_signature_data: 'data:image/png;base64,AAAA',
      verified_signature_data: 'data:image/png;base64,BBBB',
      checked_signature_data: 'data:image/png;base64,CCCC',
      signature_data: 'witness-sig',
    };
    assert.deepEqual(stripSignatureColumns(payload), {
      status: 'verified',
      notes: 'Done',
      signature_data: 'witness-sig',
    });
  });
});
