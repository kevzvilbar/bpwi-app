import type { JobOrderRow } from './activity-types.ts';

function formatManilaStamp(date: Date): string {
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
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
