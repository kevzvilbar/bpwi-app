/**
 * Pure helpers for Web Push: webhook payload parsing and the notification payload shown by the
 * service worker. Free of `@/` imports so `node --test` can run it directly.
 */

export interface NotificationRecord {
  id: string;
  user_id: string;
  kind: string;
  title: string;
  body: string | null;
  href: string | null;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  kind: string;
}

const MAX_TITLE = 120;
const MAX_BODY = 240;

function clip(text: string, max: number): string {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

/** Only same-origin relative paths are allowed, so a notification can never open an external site. */
export function safeNotificationUrl(href: string | null | undefined): string {
  const h = (href ?? '').trim();
  if (!h.startsWith('/') || h.startsWith('//') || h.includes('\\')) return '/';
  return h;
}

/** Reads the Supabase Database Webhook body for an INSERT on `notifications`. Returns null if it isn't one. */
export function parseNotificationWebhook(body: unknown): NotificationRecord | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as { type?: unknown; table?: unknown; record?: unknown };
  if (b.type !== 'INSERT' || b.table !== 'notifications') return null;
  const r = b.record as Partial<NotificationRecord> | null | undefined;
  if (!r || typeof r !== 'object') return null;
  if (typeof r.id !== 'string' || typeof r.user_id !== 'string' || typeof r.title !== 'string') return null;
  return {
    id: r.id,
    user_id: r.user_id,
    kind: typeof r.kind === 'string' ? r.kind : 'general',
    title: r.title,
    body: typeof r.body === 'string' ? r.body : null,
    href: typeof r.href === 'string' ? r.href : null,
  };
}

export function buildPushPayload(n: NotificationRecord): PushPayload {
  return {
    title: clip(n.title, MAX_TITLE) || 'BPWI Ops',
    body: clip(n.body ?? '', MAX_BODY),
    url: safeNotificationUrl(n.href),
    tag: n.id,
    kind: n.kind,
  };
}

export interface PushSubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  failure_count: number;
}

/** True when the push service says the subscription is gone for good (browser unsubscribed or expired). */
export function isGoneStatus(statusCode: number | undefined): boolean {
  return statusCode === 404 || statusCode === 410;
}

/** True for a well-formed browser PushSubscription JSON (https endpoint, key material present). */
export function isValidSubscriptionJson(
  v: unknown,
): v is { endpoint: string; keys: { p256dh: string; auth: string } } {
  if (!v || typeof v !== 'object') return false;
  const s = v as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  return (
    typeof s.endpoint === 'string' &&
    s.endpoint.startsWith('https://') &&
    s.endpoint.length <= 2048 &&
    typeof s.keys?.p256dh === 'string' &&
    s.keys.p256dh.length > 10 &&
    s.keys.p256dh.length <= 256 &&
    typeof s.keys?.auth === 'string' &&
    s.keys.auth.length > 5 &&
    s.keys.auth.length <= 128
  );
}
