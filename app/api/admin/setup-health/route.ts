import { NextResponse } from 'next/server';
import { getAuthProfile } from '@/lib/profile';
import {
  describeSchemaHealth,
  evaluateServerEnv,
  schemaProbeMissingIssue,
  type SetupHealth,
  type SetupIssue,
} from '@/lib/setup-health';

export const dynamic = 'force-dynamic';

/**
 * Admin-only. Reports incomplete database migrations and risky server configuration so operators can tell
 * "setup incomplete" from "feature broken". Returns messages only: never secret values or row data.
 */
export async function GET() {
  const { sb, user, isAdmin } = await getAuthProfile();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isAdmin) return NextResponse.json({ error: 'Only admins can view setup health' }, { status: 403 });

  const issues: SetupIssue[] = [];

  const { data, error } = await sb.rpc('setup_health');
  if (error) {
    // Function missing (migration 066 not applied) is itself a setup issue; other errors stay silent.
    if (error.code === 'PGRST202' || error.code === '42883' || /setup_health/i.test(error.message ?? '')) {
      issues.push(schemaProbeMissingIssue());
    }
  } else {
    const schema = describeSchemaHealth(data as SetupHealth | null);
    if (schema) issues.push(schema);
  }

  issues.push(...evaluateServerEnv(process.env, process.env.NODE_ENV));

  return NextResponse.json({ issues }, { headers: { 'Cache-Control': 'no-store' } });
}
