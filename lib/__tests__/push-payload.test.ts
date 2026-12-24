import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPushPayload,
  isGoneStatus,
  isValidSubscriptionJson,
  parseNotificationWebhook,
  safeNotificationUrl,
} from '../push/payload.ts';
import { resolvePushUiState, urlBase64ToUint8Array } from '../push/client-support.ts';

const rec = { id: 'n1', user_id: 'u1', kind: 'change_request', title: 'Log returned', body: 'Please fix the flow reading', href: '/activities?log=1' };

describe('push payload', () => {
  it('parses only INSERT events on notifications', () => {
    assert.deepEqual(parseNotificationWebhook({ type: 'INSERT', table: 'notifications', record: rec }), rec);
    assert.equal(parseNotificationWebhook({ type: 'UPDATE', table: 'notifications', record: rec }), null);
    assert.equal(parseNotificationWebhook({ type: 'INSERT', table: 'audit_logs', record: rec }), null);
    assert.equal(parseNotificationWebhook({ type: 'INSERT', table: 'notifications', record: { id: 1 } }), null);
    assert.equal(parseNotificationWebhook(null), null);
    assert.equal(parseNotificationWebhook('x'), null);
  });

  it('defaults missing kind/body/href', () => {
    const r = parseNotificationWebhook({ type: 'INSERT', table: 'notifications', record: { id: 'a', user_id: 'b', title: 't' } });
    assert.deepEqual(r, { id: 'a', user_id: 'b', kind: 'general', title: 't', body: null, href: null });
  });

  it('only allows same-origin relative links', () => {
    assert.equal(safeNotificationUrl('/pm?x=1'), '/pm?x=1');
    for (const bad of ['https://evil.example', '//evil.example', 'javascript:alert(1)', '/\\evil', '', null, undefined]) {
      assert.equal(safeNotificationUrl(bad), '/');
    }
  });

  it('builds a clipped payload tagged with the notification id', () => {
    const p = buildPushPayload({ ...rec, title: 'T'.repeat(300), body: 'b'.repeat(500) });
    assert.equal(p.tag, 'n1');
    assert.equal(p.url, '/activities?log=1');
    assert.ok(p.title.length <= 120 && p.title.endsWith('…'));
    assert.ok(p.body.length <= 240);
    assert.equal(buildPushPayload({ ...rec, title: '   ' }).title, 'BPWI Ops');
    assert.equal(buildPushPayload({ ...rec, body: null }).body, '');
  });

  it('classifies gone subscriptions and validates subscription JSON', () => {
    assert.equal(isGoneStatus(410), true);
    assert.equal(isGoneStatus(404), true);
    assert.equal(isGoneStatus(500), false);
    assert.equal(isGoneStatus(undefined), false);
    const ok = { endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'BPxxxxxxxxxxxxxxxx', auth: 'abcdefgh' } };
    assert.equal(isValidSubscriptionJson(ok), true);
    assert.equal(isValidSubscriptionJson({ ...ok, endpoint: 'http://insecure' }), false);
    assert.equal(isValidSubscriptionJson({ endpoint: ok.endpoint, keys: { p256dh: 'x', auth: 'y' } }), false);
    assert.equal(isValidSubscriptionJson(null), false);
  });
});

describe('push client support', () => {
  it('decodes a URL-safe base64 key', () => {
    const bytes = urlBase64ToUint8Array('AQID-_8');
    assert.deepEqual([...bytes], [1, 2, 3, 251, 255]);
  });

  const base = { vapidKey: 'k', hasApis: true, isIos: false, isStandalone: false, permission: 'default' as const, subscribed: false };
  it('resolves the opt-in state', () => {
    assert.equal(resolvePushUiState({ ...base, vapidKey: '' }), 'unconfigured');
    assert.equal(resolvePushUiState({ ...base, isIos: true }), 'needs-install');
    assert.equal(resolvePushUiState({ ...base, isIos: true, isStandalone: true }), 'off');
    assert.equal(resolvePushUiState({ ...base, hasApis: false }), 'unsupported');
    assert.equal(resolvePushUiState({ ...base, permission: 'denied' }), 'blocked');
    assert.equal(resolvePushUiState({ ...base, permission: 'granted', subscribed: true }), 'on');
    assert.equal(resolvePushUiState({ ...base, permission: 'granted', subscribed: false }), 'off');
  });
});
