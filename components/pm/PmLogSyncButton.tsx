'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { syncPmTasksFromActivityLogs } from '@/lib/pm-activity-sync-api';

interface Props {
  /** Visible month, `YYYY-MM`. */
  month: string;
  today: string;
  activityTypes: Array<{ code: string; label: string; short_label?: string }>;
}

function monthRange(month: string, today: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  // A log cannot fulfil a PM task in the future.
  return { from: `${month}-01`, to: last < today ? last : today };
}

/** Completes planned PM tasks that already have a matching activity log (same day, type and site). */
export default function PmLogSyncButton({ month, today, activityTypes }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);

  async function run() {
    const range = monthRange(month, today);
    if (range.to < range.from) {
      setNote('Nothing to sync yet for this month.');
      return;
    }
    setBusy(true);
    setNote(null);
    setReview([]);
    try {
      const res = await syncPmTasksFromActivityLogs(supabaseBrowser, range, activityTypes);
      setReview(res.review);
      const summary = res.completed ? `Marked ${res.completed} PM task${res.completed === 1 ? '' : 's'} done from activity logs.`
        : 'No planned PM tasks have a matching activity log.';
      setNote(res.firstError ? (res.completed ? summary + ' ' : 'Could not sync: ') + res.firstError : summary);
      if (res.completed) router.refresh();
    } catch {
      setNote('Sync interrupted. Refresh PM Plan before trying again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        className="btn"
        onClick={run}
        disabled={busy}
        title="Mark planned PM tasks done when an activity log already exists for the same day, type and site"
      >
        {busy ? 'Syncing…' : 'Sync from logs'}
      </button>
      {review.length > 0 && <details className="field-subpanel">
        <summary>{review.length} logs need review</summary>
        <p>Check the scheduled task and use Link log to confirm the correct activity.</p>
        {review.map((line,i) => <div key={i}>{line}</div>)}
      </details>}
      {note && (
        <span role="status" className="text-muted-sm">
          {note}
        </span>
      )}
    </>
  );
}
