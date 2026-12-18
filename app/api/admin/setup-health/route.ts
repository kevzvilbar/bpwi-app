import { NextResponse } from 'next/server';
import { getAuthProfile } from '@/lib/profile';
import {
  describeSchemaHealth,
  evaluateServerEnv,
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
  const schema = describeSchemaHealth(data, error);
  if (schema) issues.push(schema);

  issues.push(...evaluateServerEnv(process.env, process.env.NODE_ENV));

  return NextResponse.json({ issues }, { headers: { 'Cache-Control': 'no-store' } });
}
