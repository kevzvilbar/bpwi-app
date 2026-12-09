import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractCspReports } from '../csp-report.ts';
import { buildCspHeader, reportingEndpointsHeader } from '../csp.ts';

describe('extractCspReports', () => {
  it('reads a legacy report-uri payload (wrapped and unwrapped)', () => {
    const wrapped = extractCspReports({
      'csp-report': {
        'document-uri': 'https://app.example/field',
        'violated-directive': 'img-src',
        'blocked-uri': 'https://evil.example/x.png',
        disposition: 'enforce',
      },
    });
    assert.deepEqual(wrapped, [
      {
        documentUri: 'https://app.example/field',
        violatedDirective: 'img-src',
        blockedUri: 'https://evil.example/x.png',
        disposition: 'enforce',
      },
    ]);
    const flat = extractCspReports({ 'document-uri': 'https://app.example/', 'violated-directive': 'script-src' });
    assert.equal(flat?.[0]?.violatedDirective, 'script-src');
  });

  it('reads a Reporting API batch and ignores non-CSP report types', () => {
    const out = extractCspReports([
      {
        type: 'csp-violation',
        url: 'https://app.example/activities',
        body: { documentURL: 'https://app.example/activities', effectiveDirective: 'connect-src', blockedURL: 'https://x.test', disposition: 'report' },
      },
      { type: 'deprecation', body: { id: 'x' } },
      'junk',
    ]);
    assert.equal(out?.length, 1);
    assert.equal(out?.[0]?.violatedDirective, 'connect-src');
    assert.equal(out?.[0]?.blockedUri, 'https://x.test');
  });

  it('caps a batch and rejects non-object payloads', () => {
    const many = Array.from({ length: 50 }, () => ({ type: 'csp-violation', body: { effectiveDirective: 'img-src' } }));
    assert.equal(extractCspReports(many)?.length, 10);
    assert.equal(extractCspReports('x'), null);
    assert.equal(extractCspReports(null), null);
    assert.deepEqual(extractCspReports([]), []);
  });
});

describe('CSP reporting wiring', () => {
  it('emits report-to next to report-uri and a matching Reporting-Endpoints value', () => {
    const csp = buildCspHeader({ nonce: 'abc', isDev: false });
    assert.ok(csp.includes('report-uri /api/csp-report'));
    assert.ok(csp.includes('report-to csp-endpoint'));
    assert.equal(reportingEndpointsHeader(), 'csp-endpoint="/api/csp-report"');
  });

  it('omits both when reporting is disabled', () => {
    const csp = buildCspHeader({ nonce: 'abc', isDev: false, reportUri: '' });
    assert.ok(!csp.includes('report-uri') && !csp.includes('report-to'));
    assert.equal(reportingEndpointsHeader(''), undefined);
  });
});
