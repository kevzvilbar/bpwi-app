'use client';

import { AlertBanner } from '@/components/ui';
import { ACTIVITY_BY_ID, type DailyActivityRow } from '@/lib/activity-types';
import { resolveActivityReviewer, type ActivityProfileLookup } from '@/lib/activity-report-parameters';
import { otherDayLabel } from '@/lib/activity-review-queue';

/**
 * Field-view banner for flagged logs the user must correct. `flagged` is already scoped to the user and
 * sorted oldest first, and spans the review window, so a log flagged on an earlier day still shows here.
 */
export default function MobileFlaggedBanner({
  flagged,
  profiles,
  currentDate,
  onFix,
}: {
  flagged: readonly DailyActivityRow[];
  profiles?: readonly ActivityProfileLookup[];
  currentDate: string;
  onFix: (act: DailyActivityRow) => void;
}) {
  if (flagged.length === 0) return null;
  const first = flagged[0];
  const label = ACTIVITY_BY_ID[first.activity_type]?.label ?? first.activity_type;
  const reviewer = resolveActivityReviewer(first, new Map((profiles ?? []).map((u) => [u.id, u])));
  const day = otherDayLabel(first.activity_date, currentDate);
  const one = flagged.length === 1;
  return (
    <AlertBanner
      tone="danger"
      action={
        <button type="button" className="btn btn-sm btn-primary" onClick={() => onFix(first)}>
          {one ? 'Fix & Resubmit' : `Fix oldest (${flagged.length})`}
        </button>
      }
    >
      {one ? (
        <span>
          <b>Flagged log{reviewer ? ` (${reviewer.name})` : ''}:</b> {label}
          {first.site_or_well ? ` — ${first.site_or_well}` : ''}
          {day ? ` (${day})` : ''}
          {first.review_note ? ` · "${first.review_note}"` : ' — needs correction.'}
        </span>
      ) : (
        <span>
          <b>{flagged.length} flagged logs need correction.</b>
          {day ? ` Oldest is from ${day}.` : ''}
          {first.review_note ? ` Oldest note: "${first.review_note}"` : ''}
        </span>
      )}
    </AlertBanner>
  );
}
