import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { isAuthorizedBearer } from '@/lib/cron-auth';
import { getSupabaseEnv } from '@/lib/supabase/env';
import {
  describeSchemaHealth,
  evaluateServerEnv,
  schemaProbeMissingIssue,
  type SetupHealth,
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
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883' || /setup_health/i.test(error.message ?? '')) {
      issues.push(schemaProbeMissingIssue());
    } else {
      issues.push({
        area: 'schema',
        severity: 'error',
        message: `setup_health() RPC failed: ${error.message}`,
      });
    }
  } else {
    const schema = describeSchemaHealth(data as SetupHealth | null);
    if (schema) issues.push(schema);
  }

  issues.push(...evaluateServerEnv(process.env, process.env.NODE_ENV));

  const hasErrors = issues.some((i) => i.severity === 'error');
  if (issues.length > 0) {
    await sendOperationalAlert('setup_health_issues_detected', {
      message: issues.map((i) => `[${i.severity}] ${i.message}`).join(' | '),
      issueCount: issues.length,
      errorCount: issues.filter((i) => i.severity === 'error').length,
      issues,
    });
  } else {
    logInfo('cron:setup-health', 'All database migrations and server env checks passed.');
  }

  return NextResponse.json(
    { ok: !hasErrors, issues },
    { status: hasErrors ? 500 : 200, headers: { 'Cache-Control': 'no-store' } },
  );
}
