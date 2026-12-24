import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getSupabaseEnv } from '@/lib/supabase/env';
import { supabaseServer } from '@/lib/supabase/server';
import { isValidSubscriptionJson } from '@/lib/push/payload';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** Registers (or re-registers) the signed-in user's browser for Web Push. */
export async function POST(req: Request) {
  const sb = await supabaseServer();
  const { data: auth } = await sb.auth.getUser();
  const user = auth.user;
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400, headers: NO_STORE });
  }
  const sub = (body as { subscription?: unknown } | null)?.subscription;
  if (!isValidSubscriptionJson(sub)) {
    return NextResponse.json({ error: 'Invalid subscription' }, { status: 400, headers: NO_STORE });
  }

  // The same browser endpoint may previously have belonged to another account on a shared device.
  // RLS hides other users' rows, so this needs the service key. The caller holds the endpoint, i.e. this browser.
  const serviceKey = (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  const { url } = getSupabaseEnv();
  if (!serviceKey || !url) return NextResponse.json({ error: 'Push is not configured' }, { status: 503, headers: NO_STORE });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: releaseError } = await admin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  if (releaseError) return NextResponse.json({ error: 'Could not save subscription' }, { status: 500, headers: NO_STORE });
  const { error } = await sb.from('push_subscriptions').insert({
    user_id: user.id,
    endpoint: sub.endpoint,
    p256dh: sub.keys.p256dh,
    auth: sub.keys.auth,
    user_agent: (req.headers.get('user-agent') ?? '').slice(0, 250) || null,
  });
  if (error) return NextResponse.json({ error: 'Could not save subscription' }, { status: 500, headers: NO_STORE });
  return NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE });
}

/** Removes the signed-in user's registration for one browser endpoint. */
export async function DELETE(req: Request) {
  const sb = await supabaseServer();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  const endpoint = (await req.json().catch(() => null) as { endpoint?: unknown } | null)?.endpoint;
  if (typeof endpoint !== 'string' || !endpoint) {
    return NextResponse.json({ error: 'endpoint required' }, { status: 400, headers: NO_STORE });
  }
  await sb.from('push_subscriptions').delete().eq('endpoint', endpoint).eq('user_id', auth.user.id);
  return NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE });
}
