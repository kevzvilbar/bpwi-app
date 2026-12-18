import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isValidAlertWebhookUrl, sendOperationalAlert } from '../logger.ts';

describe('structured logger and operational alerting', () => {
  it('validates ALERT_WEBHOOK_URL and blocks private/loopback/non-https hosts in production', () => {
    assert.equal(isValidAlertWebhookUrl('https://hooks.slack.com/services/T00/B00/XXX', 'production'), 'https://hooks.slack.com/services/T00/B00/XXX');
    assert.equal(isValidAlertWebhookUrl('http://hooks.example.com/alert', 'production'), null);
    assert.equal(isValidAlertWebhookUrl('https://127.0.0.1/hook', 'production'), null);
    assert.equal(isValidAlertWebhookUrl('https://localhost/hook', 'production'), null);
    assert.equal(isValidAlertWebhookUrl('https://169.254.169.254/latest/meta-data', 'production'), null);
    assert.equal(isValidAlertWebhookUrl('https://10.0.0.1/hook', 'production'), null);
    assert.equal(isValidAlertWebhookUrl('https://172.16.0.5/hook', 'production'), null);
    assert.equal(isValidAlertWebhookUrl('https://192.168.1.5/hook', 'production'), null);
    assert.equal(isValidAlertWebhookUrl('javascript:alert(1)', 'production'), null);
  });

  it('reports rejected and unreachable deliveries without logging webhook URLs or response bodies', async t => {
    const sink = t.mock.method(console, 'warn', () => {});
    const webhookUrl = 'https://alerts.example.com/private-token';
    for (const fetchImpl of [
      async () => new Response('private-body', { status: 503 }),
      async () => { throw new Error(webhookUrl); },
    ]) {
      const result = await sendOperationalAlert('test_delivery', {}, { webhookUrl, fetchImpl });
      assert.equal(result.delivered, false);
    }
    const warnings = sink.mock.calls.map(call => JSON.parse(String(call.arguments[0])));
    assert.deepEqual(warnings.map(w => w.meta), [{ status: 503 }, { reason: 'transport_error' }]);
    assert.ok(warnings.every(w => w.tag === 'alert_delivery_failed'));
    assert.doesNotMatch(JSON.stringify(warnings), /private-token|private-body/);
  });

  it('delivers webhook alerts without throwing when configured or failing', async () => {
    const received: Array<{ url: string; body: Record<string, unknown> }> = [];
    const okFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      received.push({ url: String(url), body: JSON.parse(String(init?.body ?? '{}')) });
      return new Response(null, { status: 200 });
    }) as typeof fetch;

    const okRes = await sendOperationalAlert(
      'offline_sync_failed',
      { message: 'Network timeout', failedCount: 2 },
      { webhookUrl: 'https://alerts.example.com/ingest', fetchImpl: okFetch, nodeEnv: 'production' },
    );
    assert.equal(okRes.delivered, true);
    assert.equal(received.length, 1);
    assert.equal(received[0].body.event, 'offline_sync_failed');
    assert.match(String(received[0].body.text), /BPWI Alert/);

    // Redirects are refused so a validated public webhook cannot bounce the alert to a private host.
    let seenRedirect: RequestInit['redirect'];
    const spyFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      seenRedirect = init?.redirect;
      return new Response(null, { status: 200 });
    }) as typeof fetch;
    await sendOperationalAlert(
      'cron_purge_failed',
      { message: 'x' },
      { webhookUrl: 'https://alerts.example.com/ingest', fetchImpl: spyFetch, nodeEnv: 'production' },
    );
    assert.equal(seenRedirect, 'error');

    const failFetch = (async () => {
      throw new Error('webhook offline');
    }) as typeof fetch;
    const failRes = await sendOperationalAlert(
      'cron_purge_failed',
      { message: 'RPC error' },
      { webhookUrl: 'https://alerts.example.com/ingest', fetchImpl: failFetch, nodeEnv: 'production' },
    );
    assert.equal(failRes.delivered, false);
  });
});
