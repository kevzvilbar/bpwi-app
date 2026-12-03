import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPrintDocumentTitle,
  getPageRuleCss,
  sanitizePrintFilename,
} from '../print-document.ts';

describe('print-document utilities', () => {
  it('sanitizes unsafe filename characters, whitespace, and leading/trailing punctuation', () => {
    assert.equal(sanitizePrintFilename('  BPEMS-F-002 / John Paul : 2026-12-03  '), 'BPEMS-F-002_John_Paul_2026-12-03');
    assert.equal(sanitizePrintFilename('///...   ---'), 'BPWI_Report');
    assert.equal(sanitizePrintFilename(''), 'BPWI_Report');
    const longTitle = 'A'.repeat(150);
    assert.equal(sanitizePrintFilename(longTitle).length, 120);
  });

  it('builds sanitized multi-part PDF titles and ignores blank parts', () => {
    assert.equal(
      buildPrintDocumentTitle(['BPWI', 'Water_Loss', null, '2026-12-01', undefined, 'Pavia Plant']),
      'BPWI_Water_Loss_2026-12-01_Pavia_Plant',
    );
    assert.equal(buildPrintDocumentTitle([null, '  ', undefined], 'BPWI Custom Fallback'), 'BPWI_Custom_Fallback');
  });

  it('returns expected @page rules for all paper/orientation presets', () => {
    assert.equal(getPageRuleCss('a4-portrait'), '@page { size: portrait; margin: 10mm; }');
    assert.equal(getPageRuleCss('a4-landscape'), '@page { size: landscape; margin: 8mm; }');
    assert.equal(getPageRuleCss('letter-portrait'), '@page { size: letter portrait; margin: 10mm; }');
    assert.equal(getPageRuleCss('legal-portrait'), '@page { size: legal portrait; margin: 6mm; }');
  });
});
