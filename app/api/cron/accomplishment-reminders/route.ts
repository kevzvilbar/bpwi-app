import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { isAuthorizedBearer } from '@/lib/cron-auth';
import { getSupabaseEnv } from '@/lib/supabase/env';
import { logInfo, sendOperationalAlert } from '@/lib/logger';

export const dynamic = 'force-dynamic';

/**
 * Scheduled cron endpoint (`Authorization: Bearer $CRON_SECRET`) that evaluates all active
 * organizations for overdue post-shift Accomplishment Reports (real Lead/Logger activity logs
 * past the 90-minute post-shift grace window) via `generate_accomplishment_reminders()`.
 */
export async function GET(req: Request) {
  const cronSecret = (process.env.CRON_SECRET ?? '').trim();
  const authHeader = req.headers.get('authorization') ?? '';
  if (!isAuthorizedBearer(authHeader, cronSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { url } = getSupabaseEnv();
  const secretKey = (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (!url || !secretKey) {
    await sendOperationalAlert('accomplishment_reminders_unconfigured', {
      message: 'SUPABASE_SECRET_KEY or NEXT_PUBLIC_SUPABASE_URL is missing for accomplishment reminder cron.',
    });
    return NextResponse.json({ ok: false, error: 'Server secret key not configured' }, { status: 503 });
  }

  const db = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await db.rpc('generate_accomplishment_reminders', { p_target_user_id: null });
  if (error) {
    await sendOperationalAlert('accomplishment_reminders_failed', {
      message: `generate_accomplishment_reminders() RPC failed: ${error.message}`,
      code: error.code ?? null,
    });
    return NextResponse.json(
      { ok: false, error: 'Failed to generate accomplishment reminders' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const remindersSent = typeof data === 'number' && Number.isFinite(data) ? data : 0;
  logInfo('cron:accomplishment-reminders', `Generated ${remindersSent} post-shift accomplishment reminder(s).`);

  return NextResponse.json(
    { ok: true, remindersSent },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  );
}
