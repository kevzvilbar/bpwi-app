import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { isAuthorizedBearer } from '@/lib/cron-auth';
import { getSupabaseEnv } from '@/lib/supabase/env';
import { deliverNotification } from '@/lib/push/deliver';
import { parseNotificationWebhook } from '@/lib/push/payload';
import { createWebPushSender, readVapidConfig } from '@/lib/push/web-push-sender';
import { logInfo } from '@/lib/logger';

export const dynamic = 'force-dynamic';

/**
 * Supabase Database Webhook target (INSERT on `public.notifications`).
 * Authenticated with `Authorization: Bearer $PUSH_WEBHOOK_SECRET`; sends a Web Push to every device
 * the notification's recipient enabled, so alerts arrive while the app is closed.
 */
export async function POST(req: Request) {
  const secret = (process.env.PUSH_WEBHOOK_SECRET ?? '').trim();
  if (!isAuthorizedBearer(req.headers.get('authorization') ?? '', secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const vapid = readVapidConfig();
  const { url } = getSupabaseEnv();
  const serviceKey = (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (!vapid || !url || !serviceKey) {
    return NextResponse.json({ ok: false, error: 'Push is not configured' }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const record = parseNotificationWebhook(body);
  if (!record) {
    // Other events/tables are acknowledged so the webhook is not retried.
    return NextResponse.json({ ok: true, ignored: true }, { status: 200 });
  }

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const result = await deliverNotification(db, record, createWebPushSender(vapid));
  if (result.sent || result.removed || result.failed) {
    logInfo('push:notify', `sent=${result.sent} removed=${result.removed} failed=${result.failed}`);
  }
  return NextResponse.json({ ok: true, ...result }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
