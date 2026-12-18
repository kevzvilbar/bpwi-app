import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { describeSchemaHealth, evaluateServerEnv, schemaProbeMissingIssue } from '../setup-health.ts';

describe('describeSchemaHealth', () => {
  it('reports missing, empty or malformed results as failed checks', () => {
    for (const result of [null, {}, { checks: [] }, { checks: 'invalid' }, { checks: [null] },
      { checks: [{ migration: 94, object: 'probe', ok: 'true' }] }]) {
      assert.equal(describeSchemaHealth(result)?.severity, 'error');
    }
  });

  it('distinguishes missing probes from RPC failures and omits raw errors', () => {
    const raw = { code: '42501', message: 'secret database details' };
    assert.equal(describeSchemaHealth(null, raw)?.severity, 'error');
    assert.doesNotMatch(JSON.stringify(describeSchemaHealth(null, raw)), /secret database/);
    for (const code of ['PGRST202', '42883']) {
      assert.deepEqual(describeSchemaHealth(null, { code }), schemaProbeMissingIssue());
    }
  });

  it('returns null when every probe passes', () => {
    assert.equal(
      describeSchemaHealth({ checks: [{ migration: 59, object: 'user_signatures', ok: true }] }),
      null,
    );
  });

  it('lists each unapplied migration once, sorted, with the missing objects', () => {
    const issue = describeSchemaHealth({
      checks: [
        { migration: 61, object: 'nwrb_sources', ok: false },
        { migration: 59, object: 'user_signatures', ok: false },
        { migration: 56, object: 'swap_gensets()', ok: true },
        { migration: 61, object: 'guard_nwrb_monthly_reading()', ok: false },
      ],
    });
    assert.ok(issue);
    assert.equal(issue.area, 'schema');
    assert.equal(issue.severity, 'error');
    assert.match(issue.message, /Migration\(s\) 059, 061 are not fully applied/);
    assert.match(issue.message, /nwrb_sources/);
    assert.match(issue.message, /user_signatures/);
    assert.doesNotMatch(issue.message, /swap_gensets/);
  });

  it('points at migration 066 when the probe function itself is missing', () => {
    assert.match(schemaProbeMissingIssue().message, /066_setup_health\.sql/);
  });
});

describe('evaluateServerEnv', () => {
  const fullProd = {
    SUPABASE_SECRET_KEY: 'x',
    CRON_SECRET: 'y',
    ALERT_WEBHOOK_URL: 'https://alerts.example.com/webhook',
    OSRM_BASE_URL: 'https://osrm.example.com',
  };

  it('is quiet for a fully configured production environment', () => {
    assert.deepEqual(evaluateServerEnv(fullProd, 'production'), []);
  });

  it('warns about missing or invalid production alerting without including webhook contents', () => {
    for (const value of [undefined, '   ', 'http://alerts.example.com/secret-token']) {
      const issues = evaluateServerEnv({ ...fullProd, ALERT_WEBHOOK_URL: value }, 'production');
      assert.equal(issues.length, 1);
      assert.equal(issues[0].severity, 'warn');
      assert.match(issues[0].message, /ALERT_WEBHOOK_URL/);
      assert.doesNotMatch(issues[0].message, /secret-token/);
    }
  });

  it('reports missing required secrets as errors in production, by name only', () => {
    const issues = evaluateServerEnv({ OSRM_BASE_URL: 'https://osrm.example.com' }, 'production');
    const errors = issues.filter((i) => i.severity === 'error').map((i) => i.message);
    assert.equal(errors.length, 2);
    assert.ok(errors.some((m) => m.includes('SUPABASE_SECRET_KEY')));
    assert.ok(errors.some((m) => m.includes('CRON_SECRET')));
  });

  it('does not require secrets outside production', () => {
    const issues = evaluateServerEnv({ OSRM_BASE_URL: 'https://osrm.example.com' }, 'development');
    assert.deepEqual(issues, []);
  });

  it('treats whitespace-only values as unset', () => {
    const issues = evaluateServerEnv({ ...fullProd, CRON_SECRET: '   ' }, 'production');
    assert.ok(issues.some((i) => i.message.includes('CRON_SECRET')));
  });

  it('warns about risky flags and a missing road router', () => {
    const issues = evaluateServerEnv(
      { SUPABASE_SECRET_KEY: 'x', CRON_SECRET: 'y', CSP_REPORT_ONLY: 'true', ALLOW_MEMORY_RATE_LIMIT_FALLBACK: 'TRUE' },
      'production',
    );
    const text = issues.map((i) => i.message).join('\n');
    assert.match(text, /CSP_REPORT_ONLY/);
    assert.match(text, /ALLOW_MEMORY_RATE_LIMIT_FALLBACK/);
    assert.match(text, /straight-line/);
    assert.ok(issues.every((i) => i.severity === 'warn'));
  });

  it('does not warn about routing when the public fallback is explicitly enabled', () => {
    const issues = evaluateServerEnv({ ...fullProd, OSRM_BASE_URL: '', ALLOW_PUBLIC_OSRM_FALLBACK: 'true' }, 'production');
    assert.deepEqual(issues, []);
  });

  it('never echoes secret values', () => {
    const issues = evaluateServerEnv({ SUPABASE_SECRET_KEY: 'super-secret-value', CRON_SECRET: '' }, 'production');
    assert.ok(!JSON.stringify(issues).includes('super-secret-value'));
  });
});
