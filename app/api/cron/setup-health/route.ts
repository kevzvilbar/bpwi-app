import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { isAuthorizedBearer } from '@/lib/cron-auth';
import { getSupabaseEnv } from '@/lib/supabase/env';
import {
  describeSchemaHealth,
  evaluateServerEnv,
  type SetupIssue,
} from '@/lib/setup-health';
import { logInfo, sendOperationalAlert } from '@/lib/logger';

export const dynamic = 'force-dynamic';

/**
 * Scheduled cron probe (`Authorization: Bearer $CRON_SECRET`) that evaluates database migration
 * completeness via `setup_health()` and production server env configuration, emitting an
 * operational alert whenever any issue is detected.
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
    await sendOperationalAlert('setup_health_unconfigured', {
      message: 'SUPABASE_SECRET_KEY or NEXT_PUBLIC_SUPABASE_URL is missing for scheduled setup_health probe.',
    });
    return NextResponse.json({ ok: false, error: 'Server secret key not configured' }, { status: 503 });
  }

  const db = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const issues: SetupIssue[] = [];
  const { data, error } = await db.rpc('setup_health');
  const schema = describeSchemaHealth(data, error);
  if (schema) issues.push(schema);

  issues.push(...evaluateServerEnv(process.env, process.env.NODE_ENV));

  let alertDelivered: boolean | null = null;
  if (issues.length > 0) {
    const alert = await sendOperationalAlert('setup_health_issues_detected', {
      message: issues.map((i) => `[${i.severity}] ${i.message}`).join(' | '),
      issueCount: issues.length,
      errorCount: issues.filter((i) => i.severity === 'error').length,
      issues,
    });
    alertDelivered = alert.delivered;
  } else {
    logInfo('cron:setup-health', 'All database migrations and server env checks passed.');
  }

  const hasErrors = issues.some(i => i.severity === 'error') ||
    (alertDelivered === false && Boolean(process.env.ALERT_WEBHOOK_URL?.trim()));
  return NextResponse.json(
    { ok: !hasErrors, issues, alertDelivered },
    { status: hasErrors ? 500 : 200, headers: { 'Cache-Control': 'no-store' } },
  );
}
