import type { DailyActivityRow } from './activity-types.ts';
import { canEditActivity } from './activity-types.ts';
import { canVerifyActivityRow } from './sample-logs.ts';

/** Flagged logs stay editable for the 14-day backdate window, so the review queue looks back that far. */
export const REVIEW_WINDOW_DAYS = 14;

type ReviewRow = Pick<DailyActivityRow, 'id' | 'status' | 'review_note' | 'activity_date'> &
  Partial<Pick<DailyActivityRow, 'created_at' | 'logged_by' | 'lead_operator_id' | 'is_sample'>>;

/** A log an operator corrected after it was flagged: back to `submitted`, supervisor note still attached. */
export function isRevisedLog(a: Pick<DailyActivityRow, 'status' | 'review_note'>): boolean {
  return a.status === 'submitted' && Boolean(a.review_note);
}

/** 0 = flagged (needs the operator), 1 = revised (needs the reviewer), 2 = everything else. */
export function reviewRank(a: Pick<DailyActivityRow, 'status' | 'review_note'>): 0 | 1 | 2 {
  if (a.status === 'flagged') return 0;
  return isRevisedLog(a) ? 1 : 2;
}

/** Flagged first, then revised, then the rest. Stable: ties keep the incoming order. */
export function sortForReview<T extends Pick<DailyActivityRow, 'status' | 'review_note'>>(rows: readonly T[]): T[] {
  return rows
    .map((row, index) => ({ row, index, rank: reviewRank(row) }))
    .sort((x, y) => x.rank - y.rank || x.index - y.index)
    .map((x) => x.row);
}

function byOldestFirst(a: ReviewRow, b: ReviewRow): number {
  return (
    a.activity_date.localeCompare(b.activity_date) ||
    String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')) ||
    a.id.localeCompare(b.id)
  );
}

/** Rows that should be in the review queue at all (used for the server query and realtime). */
export function needsReviewAttention(a: Pick<DailyActivityRow, 'status' | 'review_note'>): boolean {
  return a.status === 'flagged' || isRevisedLog(a);
}

/** Merge the live day list over the 14-day queue snapshot so edits made on screen win. Deduped by id. */
export function mergeReviewRows<T extends ReviewRow>(queue: readonly T[], live: readonly T[]): T[] {
  const byId = new Map<string, T>();
  for (const r of queue) byId.set(r.id, r);
  for (const r of live) byId.set(r.id, r);
  return [...byId.values()];
}

/**
 * Apply one realtime update for a log on another day to the 14-day review list: keep it only while it still
 * needs attention (flagged or revised) and is inside the window, otherwise drop it. Returns `prev` unchanged
 * (same reference) when nothing changes, so React skips a re-render.
 */
export function applyReviewRealtime<T extends ReviewRow>(prev: T[], rec: T, today: string): T[] {
  const has = prev.some((x) => x.id === rec.id);
  if (!inReviewWindow(rec.activity_date, today) || !needsReviewAttention(rec)) {
    return has ? prev.filter((x) => x.id !== rec.id) : prev;
  }
  return has ? prev.map((x) => (x.id === rec.id ? rec : x)) : [...prev, rec];
}

/** Flagged logs this user can fix, oldest first (oldest is closest to leaving the edit window). */
export function flaggedForMe<T extends ReviewRow>(
  rows: readonly T[],
  userId: string | null | undefined,
  isAdmin: boolean,
  operatorId?: string | null,
): T[] {
  return rows
    .filter(
      (a) =>
        a.status === 'flagged' &&
        canEditActivity(
          {
            logged_by: a.logged_by ?? null,
            lead_operator_id: a.lead_operator_id ?? null,
            is_sample: a.is_sample,
            status: a.status,
          },
          userId,
          isAdmin,
          operatorId,
        ),
    )
    .sort(byOldestFirst);
}

/** Revised logs this reviewer can re-verify (never their own unless admin proxy-logged), oldest first. */
export function revisedForReviewer<T extends ReviewRow>(
  rows: readonly T[],
  canVerify: boolean,
  userId: string | null | undefined,
  opts?: { isAdmin?: boolean; operatorId?: string | null },
): T[] {
  return rows.filter((a) => isRevisedLog(a) && canVerifyActivityRow(a, canVerify, userId, opts)).sort(byOldestFirst);
}

/** First day (inclusive) of the review window ending at `today` (YYYY-MM-DD). */
export function reviewWindowStart(today: string, days = REVIEW_WINDOW_DAYS): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** True when `date` is inside the review window ending at `today`. */
export function inReviewWindow(date: string, today: string, days = REVIEW_WINDOW_DAYS): boolean {
  return date >= reviewWindowStart(today, days) && date <= today;
}

/** "Dec 8" for a log on another day than `currentDate`; empty when it is on the day already on screen. */
export function otherDayLabel(date: string, currentDate?: string): string {
  if (!currentDate || date === currentDate) return '';
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** Drops rows that fell out of the review window (a phone that stayed offline for days). */
export function pruneReviewWindow<T extends { activity_date: string }>(rows: readonly T[], today: string): T[] {
  return rows.filter((r) => inReviewWindow(r.activity_date, today));
}
