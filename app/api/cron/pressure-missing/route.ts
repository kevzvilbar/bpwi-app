import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { isAuthorizedBearer } from '@/lib/cron-auth';
import { getSupabaseEnv } from '@/lib/supabase/env';
import { manilaToday } from '@/lib/date';
import { loadFarEndAlerts } from '@/lib/pressure-alerts';
import { fetchAllPages } from '@/lib/query-pagination';
import { logInfo, sendOperationalAlert } from '@/lib/logger';
import type { Database } from '@/lib/supabase/database.types';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * Daily check (`Authorization: Bearer $CRON_SECRET`, schedule in vercel.json) for far-end points with no
 * pressure reading yet. Tells supervisors, heads and operators on duty, once per person per day.
 */
export async function GET(req: Request) {
  if (!isAuthorizedBearer(req.headers.get('authorization') ?? '', (process.env.CRON_SECRET ?? '').trim())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { url } = getSupabaseEnv();
  const secretKey = (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (!url || !secretKey) return fail('SUPABASE_SECRET_KEY or NEXT_PUBLIC_SUPABASE_URL is missing', 503);

  const db = createClient<Database>(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const today = manilaToday();
  const orgs = await fetchAllPages((from, to) =>
    db.from('pm_locations').select('id,organization_id').eq('is_active', true).eq('pressure_far_end', true)
      .not('pressure_min_psi', 'is', null).order('id').range(from, to));
  if (orgs.error) return fail(orgs.error.message);

  let sent = 0;
  for (const orgId of new Set(orgs.data.map((p) => p.organization_id))) {
    // strict: a failed query must not be reported as "no reading".
    let missing;
    try {
      missing = (await loadFarEndAlerts(db, orgId, today, { strict: true })).filter((a) => a.status === 'missing');
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
    if (missing.length === 0) continue;

    const [users, shifts, stations, offShifts] = await Promise.all([
      fetchAllPages((from, to) => db.from('user_profiles').select('id,role,can_approve,operator_id')
        .eq('organization_id', orgId).eq('is_active', true).order('id').range(from, to)),
      fetchAllPages((from, to) => db.from('schedule_assignments')
        .select('id,operator_id,shift_type_id,area_code_id')
        .eq('organization_id', orgId).eq('schedule_date', today).order('id').range(from, to)),
      db.from('area_codes').select('id').eq('organization_id', orgId).eq('category', 'station'),
      db.from('shift_types').select('id').eq('organization_id', orgId).eq('is_off', true),
    ]);
    const failed = users.error ?? shifts.error ?? stations.error ?? offShifts.error;
    if (failed) return fail(failed.message);
    const stationIds = new Set((stations.data ?? []).map((a) => a.id));
    const offIds = new Set((offShifts.data ?? []).map((t) => t.id));

    const onDuty = new Set(
      shifts.data
        .filter((s) => stationIds.has(s.area_code_id ?? '') && !offIds.has(s.shift_type_id ?? ''))
        .map((s) => s.operator_id),
    );
    const names = missing.map((a) => a.point.name);
    const body = `No far-end pressure reading yet for ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` and ${names.length - 5} more` : ''}.`;

    for (const user of users.data) {
      const wanted = user.role === 'admin' || user.role === 'manager' || user.can_approve
        || (user.operator_id && onDuty.has(user.operator_id));
      if (!wanted) continue;
      const { error } = await db.from('notifications').insert({
        organization_id: orgId, user_id: user.id, kind: 'pressure_missing',
        title: 'Far-end pressure not logged', body, href: '/activities/pressure',
        dedupe_key: `pressure_missing:${today}`,
      });
      if (!error) sent += 1;
      else if (error.code !== '23505') return fail(error.message); // 23505: already told today
    }
  }

  logInfo('cron:pressure-missing', `Sent ${sent} missing far-end reading alert(s).`);
  return NextResponse.json({ ok: true, sent }, { headers: NO_STORE });
}

async function fail(message: string, status = 500) {
  await sendOperationalAlert('pressure_missing_cron_failed', { message });
  return NextResponse.json({ ok: false, error: 'Failed to check far-end readings' }, { status, headers: NO_STORE });
}
