import type { DailyActivityRow, JobOrderRow } from './activity-types.ts';

function formatManilaStamp(date: Date): string {
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

/** True while a Job Order is still active (`pending`, `in_progress`, or awaiting `submitted` verification). */
export function isOpenJobOrderStatus(status: JobOrderRow['status'] | string | null | undefined): boolean {
  return status === 'pending' || status === 'in_progress' || status === 'submitted';
}

/** True when a supervisor (`admin`, `manager`, `scheduler`) can verify & close (or return) a `submitted` JO. */
export function canVerifyJobOrder(
  jo: Pick<JobOrderRow, 'status' | 'is_sample' | 'created_by'>,
  role: string | null | undefined,
  userId?: string | null,
): boolean {
  if (jo.status !== 'submitted') return false;
  if (role === 'admin') return true;
  if (jo.is_sample) return role === 'manager' && Boolean(userId) && jo.created_by === userId;
  return role === 'manager' || role === 'scheduler';
}

/** Only supervisors (never operators) may close an open (`pending`/`in_progress`) JO directly without submitting first. */
export function canDirectCloseJobOrder(
  jo: Pick<JobOrderRow, 'status' | 'is_sample' | 'created_by'>,
  role: string | null | undefined,
  canLogSample = false,
  userId?: string | null,
): boolean {
  if (jo.status !== 'pending' && jo.status !== 'in_progress') return false;
  if (role === 'admin') return !jo.is_sample || Boolean(canLogSample);
  if (role === 'manager') return !jo.is_sample || (Boolean(canLogSample) && Boolean(userId) && jo.created_by === userId);
  return false;
}

/** True when an operator can directly submit a standalone/open JO for supervisor verification (`submitted`). */
export function canOperatorSubmitJobOrder(
  jo: Pick<JobOrderRow, 'status' | 'is_sample'>,
  role: string | null | undefined,
): boolean {
  return role === 'operator' && !jo.is_sample && (jo.status === 'pending' || jo.status === 'in_progress');
}

/**
 * Mirrors migrations 059, 071 & 083: only `admin` and `manager` (Department Head) may reopen a
 * completed or cancelled Job Order (`manager` can touch any real JO or own sample JO).
 */
export function canReopenJobOrder(
  jo: Pick<JobOrderRow, 'status' | 'is_sample' | 'created_by'>,
  role: string | null | undefined,
  userId?: string | null,
): boolean {
  if (jo.status !== 'completed' && jo.status !== 'cancelled') return false;
  if (role === 'admin') return true;
  if (role === 'manager') {
    return !jo.is_sample || (Boolean(userId) && jo.created_by === userId);
  }
  return false;
}

export interface ReopenJobOrderPatch {
  status: 'pending' | 'in_progress';
  completed_at: null;
  verified_signature_data: null;
  description?: string;
}

/** Builds the status/reset/audit-note patch to reopen a closed or cancelled Job Order. */
export function buildReopenJobOrderPatch(
  jo: Pick<JobOrderRow, 'description'>,
  opts?: {
    reason?: string | null;
    attemptCount?: number;
    reopenedByName?: string | null;
    now?: Date;
  },
): ReopenJobOrderPatch {
  const nextStatus: 'pending' | 'in_progress' = (opts?.attemptCount ?? 0) > 0 ? 'in_progress' : 'pending';
  const cleanReason = opts?.reason?.trim();
  const base: ReopenJobOrderPatch = {
    status: nextStatus,
    completed_at: null,
    verified_signature_data: null,
  };
  if (cleanReason) {
    const by = opts?.reopenedByName?.trim();
    const stamp = `[Reopened ${formatManilaStamp(opts?.now ?? new Date())}${by ? ` by ${by}` : ''}: ${cleanReason}]`;
    const existing = jo.description?.trim();
    base.description = existing ? `${existing}\n${stamp}` : stamp;
  }
  return base;
}

/**
 * Mirrors migration 086 `sync_job_order_on_activity_review()` in client memory so the Job Orders list
 * reflects verify/flag/undo activity transitions immediately without a full page reload.
 */
export function applyActivityReviewToJobOrders(
  jobOrders: readonly JobOrderRow[],
  reviewedActivities: readonly Pick<DailyActivityRow, 'job_order_id' | 'status' | 'is_sample' | 'completed_at' | 'verified_signature_data'>[],
): JobOrderRow[] {
  if (reviewedActivities.length === 0) return [...jobOrders];
  const byJoId = new Map<string, Pick<DailyActivityRow, 'job_order_id' | 'status' | 'is_sample' | 'completed_at' | 'verified_signature_data'>>();
  for (const act of reviewedActivities) {
    if (!act.is_sample && act.job_order_id) byJoId.set(act.job_order_id, act);
  }
  if (byJoId.size === 0) return [...jobOrders];

  return jobOrders.map((jo) => {
    if (jo.is_sample) return jo;
    const act = byJoId.get(jo.id);
    if (!act) return jo;
    if (act.status === 'verified' && jo.status === 'submitted') {
      return {
        ...jo,
        status: 'completed',
        completed_at: jo.completed_at ?? act.completed_at ?? new Date().toISOString(),
        verified_signature_data: act.verified_signature_data ?? jo.verified_signature_data ?? null,
      };
    }
    if (act.status === 'flagged' && jo.status === 'submitted') {
      return {
        ...jo,
        status: 'in_progress',
        completed_at: null,
        verified_signature_data: null,
      };
    }
    if (act.status === 'submitted' && jo.status === 'completed') {
      return {
        ...jo,
        status: 'submitted',
        verified_signature_data: null,
      };
    }
    return jo;
  });
}
