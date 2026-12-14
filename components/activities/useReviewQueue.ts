import { useMemo } from 'react';
import type { DailyActivityRow } from '@/lib/activity-types';
import { flaggedForMe, mergeReviewRows, revisedForReviewer } from '@/lib/activity-review-queue';

/**
 * Flagged logs the user must fix and revised logs the reviewer must re-check, across the whole review
 * window (not just the day on screen). `live` (this session's edits and realtime) overrides the server
 * snapshot, so a log disappears from the queue as soon as it is fixed or verified.
 */
export function useReviewQueue(opts: {
  enabled: boolean;
  snapshot: readonly DailyActivityRow[];
  live: readonly DailyActivityRow[];
  userId: string | null | undefined;
  operatorId?: string | null;
  isAdmin: boolean;
  canVerify: boolean;
}) {
  const { enabled, snapshot, live, userId, operatorId, isAdmin, canVerify } = opts;
  return useMemo(() => {
    if (!enabled) return { flaggedMine: [] as DailyActivityRow[], revisedToReview: [] as DailyActivityRow[] };
    const rows = mergeReviewRows(snapshot, live);
    return {
      flaggedMine: flaggedForMe(rows, userId, isAdmin, operatorId),
      revisedToReview: revisedForReviewer(rows, canVerify, userId, { isAdmin, operatorId }),
    };
  }, [enabled, snapshot, live, userId, operatorId, isAdmin, canVerify]);
}
