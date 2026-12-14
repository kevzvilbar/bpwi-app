/**
 * Pure helpers for 24-hour auto-expiring Sample Logs across
 * daily_activities, job_orders, shift_handovers, and accomplishment_reports.
 *
 * Uses zero `@/` imports so Node's native test runner executes it directly.
 */

export interface SampleLogFields {
  is_sample?: boolean | null;
  sample_expires_at?: string | null;
}

export function isActiveSample(row: SampleLogFields, nowMs = Date.now()): boolean {
  if (!row.is_sample) return false;
  if (!row.sample_expires_at) return true;
  const expMs = Date.parse(row.sample_expires_at);
  return Number.isFinite(expMs) ? expMs > nowMs : true;
}

export function excludeSamples<T extends SampleLogFields>(rows: T[]): T[] {
  return rows.filter((r) => !r.is_sample);
}

export function formatSampleRemaining(expiresAt: string | null | undefined, nowMs = Date.now()): string {
  if (!expiresAt) return '24h left';
  const expMs = Date.parse(expiresAt);
  if (!Number.isFinite(expMs)) return '24h left';
  const diffMs = expMs - nowMs;
  if (diffMs <= 0) return 'Expired';
  const totalMinutes = Math.ceil(diffMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours <= 0) return `${mins}m left`;
  return mins > 0 ? `${hours}h ${mins}m left` : `${hours}h left`;
}

export function isMissingSampleColumnsError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  const msg = err.message ?? '';
  return (
    err.code === '42703' ||
    err.code === 'PGRST204' ||
    /is_sample|sample_expires_at/i.test(msg)
  );
}

/**
 * Only `admin` and `operator` may modify real log rows; department heads (`manager`) may
 * edit/delete only SAMPLE logs, while `scheduler` and `viewer` have read-only access to logs
 * (review actions such as verify/flag or check/return are separate and stay allowed for supervisors).
 * Mirrors the database guards in migrations 035 and 043 so the UI never offers actions the server refuses.
 */
export function canEditLogRow(role: string | null | undefined, row: SampleLogFields): boolean {
  if (role === 'manager') return Boolean(row.is_sample);
  if (role === 'scheduler' || role === 'viewer') return false;
  return true;
}

/**
 * Mirrors migrations 071 & 085: supervisors (`admin`, `scheduler`, `manager`) can verify real,
 * unverified activity logs submitted by another user; non-admins may never verify their own log,
 * and an `admin` may verify a log they created only when `lead_operator_id` is assigned to
 * another operator (proxy-logged on behalf of someone else, not blank and not themselves).
 */
export function canVerifyActivityRow(
  row: { is_sample?: boolean | null; status?: string | null; logged_by?: string | null; lead_operator_id?: string | null },
  canVerifyActivity: boolean,
  userId: string | null | undefined,
  opts?: { isAdmin?: boolean; operatorId?: string | null },
): boolean {
  if (!canVerifyActivity || row.is_sample || row.status === 'verified') return false;
  if (userId && row.logged_by && row.logged_by === userId) {
    const isAdminProxyForOther = Boolean(
      opts?.isAdmin &&
      row.lead_operator_id &&
      row.lead_operator_id !== opts.operatorId,
    );
    if (!isAdminProxyForOther) return false;
  }
  return true;
}

export interface SampleCleanupHealth {
  overdue_samples: number;
  queued_photos: number;
  oldest_queued_hours: number;
  pg_cron_scheduled: boolean;
}

/** Admin-facing warning when the 24h sample cleanup is not keeping up; null when everything is healthy. */
export function describeSampleCleanupHealth(h: Partial<SampleCleanupHealth> | null | undefined): string | null {
  if (!h) return null;
  const overdue = Number(h.overdue_samples ?? 0);
  const queued = Number(h.queued_photos ?? 0);
  const oldest = Number(h.oldest_queued_hours ?? 0);
  if (overdue > 0) {
    return h.pg_cron_scheduled
      ? `${overdue} expired sample record(s) have not been deleted yet. Check the hourly Supabase pg_cron job (bpwi-purge-expired-samples).`
      : `${overdue} expired sample record(s) are still stored: the hourly pg_cron cleanup is not scheduled. Enable pg_cron in Supabase, or make sure the daily /api/activities/purge-photos cron runs (CRON_SECRET and SUPABASE_SECRET_KEY must be set).`;
  }
  if (queued > 0 && oldest >= 48) {
    return `${queued} sample photo file(s) have been waiting ${Math.round(oldest)}h for removal. Check that the daily /api/activities/purge-photos cron runs (CRON_SECRET and SUPABASE_SECRET_KEY must be set).`;
  }
  return null;
}
